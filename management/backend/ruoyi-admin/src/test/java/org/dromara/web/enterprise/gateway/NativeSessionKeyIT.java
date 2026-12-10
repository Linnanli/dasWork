package org.dromara.web.enterprise.gateway;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.integration.AiContentHash;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.*;
import org.redisson.Redisson;
import org.redisson.api.RedissonClient;
import org.redisson.client.codec.StringCodec;
import org.redisson.config.Config;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;

import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.dromara.web.enterprise.gateway.NativeSessionKeyService.State.*;

/** Real PG/session commit authority and encrypted Redis. Native API and D01 planner are explicit fixtures, not new-chain acceptance. */
@Tag("integration") @Testcontainers
class NativeSessionKeyIT {
    private static final String PASSWORD = UUID.randomUUID().toString();
    private static final JsonMapper MAPPER = JsonMapper.builder().addModule(new org.dromara.common.json.config.JacksonConfig().registerJavaTimeModule()).build();
    private static final AiJson JSON = new AiJson(MAPPER);
    @Container static final GenericContainer<?> postgres = local(new GenericContainer<>("postgres:17-alpine"), 5432)
        .withEnv("POSTGRES_DB", "session_keys").withEnv("POSTGRES_USER", "session_keys").withEnv("POSTGRES_PASSWORD", PASSWORD)
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()), "/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/bootstrap.sh").toAbsolutePath().normalize()), "/docker-entrypoint-initdb.d/000-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n", 2));
    @Container static final GenericContainer<?> redis = local(new GenericContainer<>("redis:7.4-alpine"), 6379)
        .withCommand("redis-server", "--requirepass", PASSWORD);
    private static RedissonClient cache;
    private JdbcTemplate jdbc;
    private EnterpriseStore store;
    private EnterpriseSessions sessions;
    private NativeSessionKeyRepository repository;
    private NativeV1AdminAdapter api;
    private GatewayCredentialDeliveryStore copies;
    private NativeSessionKeyService service;
    private EnterpriseSessions.DesktopOrigin origin;
    private final Map<String, LiteLlmAdminAdapter.NativeKey> nativeKeys = new ConcurrentHashMap<>();
    private final AtomicInteger sends = new AtomicInteger(), plans = new AtomicInteger(), reads = new AtomicInteger();
    private final AtomicReference<Runnable> duringGenerate = new AtomicReference<>();
    private final AtomicReference<List<String>> authorizedRoutes = new AtomicReference<>(List.of("dw-model-1-r1-p1", "dw-model-2-r1-p1"));
    private final NativeSessionAccessService access = mock(NativeSessionAccessService.class);
    private final String secret = "sk-" + UUID.randomUUID().toString().replace("-", "");
    private long nativeLifetimeSeconds = 86405;

    private static GenericContainer<?> local(GenericContainer<?> container, int port) {
        return container.withExposedPorts(port).withLabel("daswork.validation", "mig01-session-key-20261031")
            .withCreateContainerCmdModifier(command -> command.getHostConfig().withPortBindings(new com.github.dockerjava.api.model.PortBinding(
                com.github.dockerjava.api.model.Ports.Binding.bindIpAndPort("127.0.0.1", 0), new com.github.dockerjava.api.model.ExposedPort(port))));
    }
    @BeforeAll static void context() {
        var beans = new DefaultListableBeanFactory(); beans.registerSingleton("jsonMapper", MAPPER); new SpringUtil().postProcessBeanFactory(beans);
        var config = new Config(); config.setCodec(StringCodec.INSTANCE);
        config.useSingleServer().setAddress("redis://" + redis.getHost() + ":" + redis.getMappedPort(6379)).setPassword(PASSWORD)
            .setConnectionMinimumIdleSize(1).setConnectionPoolSize(4).setRetryAttempts(0).setTimeout(2000);
        cache = Redisson.create(config);
    }
    @AfterAll static void close() { if (cache != null) cache.shutdown(0, 2, TimeUnit.SECONDS); }
    @BeforeEach void fixture() {
        var data = new DriverManagerDataSource("jdbc:postgresql://" + postgres.getHost() + ":" + postgres.getMappedPort(5432) + "/session_keys", "session_keys", PASSWORD);
        jdbc = new JdbcTemplate(data);
        assertEquals(1, jdbc.queryForObject("select count(*) from enterprise_schema_history where version='V050'", Integer.class));
        jdbc.execute("truncate enterprise_ai_session_key,enterprise_ai_desktop_session,sys_user_role,sys_user,sys_dept restart identity cascade");
        jdbc.update("insert into sys_dept(dept_id,parent_id,ancestors,dept_name,dept_code) values(100,0,'0','root','ROOT')");
        jdbc.update("update enterprise_instance set state='READY',root_dept_id=100,organization_version=1,version=1 where id=1");
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status,dept_id) values(2,'fixture.employee','Employee','ACTIVE',100)");
        jdbc.update("insert into sys_user_role select 2,role_id from sys_role where role_key='EMPLOYEE'");
        store = new EnterpriseStore(jdbc, new DataSourceTransactionManager(data), new CommandDigest(MAPPER, "fixture", "fixture:" + Base64.getEncoder().encodeToString(new byte[32])));
        sessions = new EnterpriseSessions(store); repository = new NativeSessionKeyRepository(store, sessions, JSON);
        origin = createOrigin(EnterpriseActor.NORMAL, 86400);
        copies = new GatewayCredentialDeliveryStore(cache, new byte[32]); api = mock(NativeV1AdminAdapter.class);
        doAnswer(call -> {
            assertFalse(TransactionSynchronizationManager.isActualTransactionActive()); sends.incrementAndGet();
            var spec = call.getArgument(0, NativeSessionKeyContract.Specification.class);
            var nativeExpiry = Instant.now().plusSeconds(nativeLifetimeSeconds)
                .truncatedTo(ChronoUnit.MICROS).plusNanos(999);
            var metadata = new LiteLlmAdminAdapter.NativeKey(
                AiContentHash.sha256(secret.getBytes(StandardCharsets.US_ASCII)), spec.alias(), nativeExpiry);
            nativeKeys.put(spec.alias(), metadata);
            var callback = duringGenerate.get(); if (callback != null) callback.run();
            char[] material = secret.toCharArray();
            try { call.getArgument(1, LiteLlmAdminAdapter.KeyConsumer.class).accept(metadata, material); }
            finally { Arrays.fill(material, '\0'); }
            return null;
        }).when(api).generateSession(any(), any());
        when(api.lookupSession(any())).thenAnswer(call -> {
            assertFalse(TransactionSynchronizationManager.isActualTransactionActive()); reads.incrementAndGet();
            return Optional.ofNullable(nativeKeys.get(call.getArgument(0, NativeSessionKeyContract.Specification.class).alias()));
        });
        service = service(copies, Clock.systemUTC());
    }
    private EnterpriseSessions.DesktopOrigin createOrigin(String purpose, long duration) {
        Instant issued = jdbc.queryForObject("select clock_timestamp()", Timestamp.class).toInstant();
        return createOrigin(purpose, duration, issued);
    }
    private EnterpriseSessions.DesktopOrigin createOrigin(String purpose, long duration, Instant issued) {
        String ref = UUID.randomUUID().toString();
        jdbc.update("insert into enterprise_ai_desktop_session(ref,instance_id,token_fingerprint,actor_id,auth_version,credential_generation,purpose,issued_at,expires_at) values(?::uuid,1,?,2,1,0,?,?,?)",
            ref, AiContentHash.sha256(ref.getBytes(StandardCharsets.US_ASCII)), purpose, Timestamp.from(issued), Timestamp.from(issued.plusSeconds(duration)));
        return new EnterpriseSessions.DesktopOrigin(ref, jdbc.queryForObject("select public_id::text from enterprise_ai_desktop_identity where instance_id=1", String.class), 2, 1, purpose, issued.plusSeconds(duration));
    }
    private NativeSessionKeyContract.Specification plan(EnterpriseSessions.DesktopOrigin current, Long duration) {
        assertTrue(TransactionSynchronizationManager.isActualTransactionActive()); plans.incrementAndGet();
        return new NativeSessionKeyContract.Specification(current.reference(), duration,
            new NativeV1Contracts.KeyBinding("dw-org-1", "dw-user-2", "dw-team-100", List.of("dw-tag-100"), 1, 1), authorizedRoutes.get());
    }
    private NativeSessionKeyService service(GatewayCredentialDeliveryStore delivery, Clock clock) {
        return new NativeSessionKeyService(repository, api, delivery, this::plan, access, clock);
    }
    private NativeSessionKeyService.Status deliver() { return service.deliver(origin, (metadata, material) -> assertEquals(secret, new String(material))); }
    private void revoke() { jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid", origin.reference()); }
    private String sql(String query) { return jdbc.queryForObject(query, String.class); }

    @Test void repeatedDeliveryAndServiceRestartPreserveSecretNativeExpiryAndFrozenDuration() {
        var captured = new AtomicReference<char[]>();
        var first = service.deliver(origin, (metadata, material) -> { assertEquals(secret, new String(material)); captured.set(material); });
        assertEquals(READY, first.state()); for (char value : captured.get()) assertEquals('\0', value);
        assertNotEquals(origin.expiresAt(), first.expiresAt());
        long originalTtl = cache.getBucket(GatewayCredentialDeliveryStore.sessionName(origin.reference())).remainTimeToLive();
        service = service(copies, Clock.systemUTC());
        assertEquals(first, deliver()); assertEquals(first, service.status(origin));
        assertTrue(cache.getBucket(GatewayCredentialDeliveryStore.sessionName(origin.reference())).remainTimeToLive() <= originalTtl);
        assertEquals(1, sends.get()); assertEquals(5, plans.get()); assertEquals(0, reads.get());
        var association = repository.read(origin).orElseThrow(); assertEquals(86400, association.specification().durationSeconds());
        assertEquals(nativeKeys.get(association.specification().alias()).expiresAt().minusNanos(999), first.expiresAt());
        assertFalse(sql("select row_to_json(k)::text from enterprise_ai_session_key k").contains(secret));
        assertFalse(cache.<String>getBucket(GatewayCredentialDeliveryStore.sessionName(origin.reference()), StringCodec.INSTANCE).get().contains("sk-"));
    }

    @Test void memberPreparationMustSucceedBeforeAnyKeyIsClaimedOrSent() {
        doThrow(new EnterpriseException("NATIVE_RESULT_UNKNOWN",409,"private")).doNothing()
            .when(access).prepareCreation(eq(origin),any());
        var unavailable=deliver();
        assertEquals(PENDING,unavailable.state());
        assertEquals("NATIVE_RESULT_UNKNOWN",unavailable.reasonCode());
        assertEquals("0",sql("select count(*) from enterprise_ai_session_key"));
        assertEquals(0,sends.get());

        assertEquals(READY,deliver().state());
        var ordered=inOrder(access,api);
        ordered.verify(access,times(2)).prepareCreation(eq(origin),any());
        ordered.verify(api).generateSession(any(),any());
        assertEquals(1,sends.get());
    }

    @Test void concurrentRetryCannotSendWhileOriginalCreateIsInFlight() throws Exception {
        var entered = new CountDownLatch(1); var release = new CountDownLatch(1);
        duringGenerate.set(() -> {
            entered.countDown();
            try { assertTrue(release.await(10, TimeUnit.SECONDS)); }
            catch (InterruptedException failure) { Thread.currentThread().interrupt(); throw new AssertionError(failure); }
        });
        var executor = Executors.newFixedThreadPool(2);
        try {
            var first = executor.submit(this::deliver); assertTrue(entered.await(10, TimeUnit.SECONDS));
            // Native metadata may already exist, but the in-flight callback has not published the secret.
            var second = executor.submit(this::deliver).get(10, TimeUnit.SECONDS);
            assertNotEquals(READY, second.state()); assertEquals(1, sends.get()); assertEquals(2, plans.get());
            release.countDown(); assertEquals(READY, first.get(10, TimeUnit.SECONDS).state()); assertEquals(READY, deliver().state());
            assertEquals(1, sends.get());
        } finally { release.countDown(); executor.shutdownNow(); }
    }

    @Test void authorizationChangedWhileCreatingPreventsInitialAndRecoveredDelivery() {
        duringGenerate.set(() -> authorizedRoutes.set(List.of()));
        assertEquals("SESSION_KEY_ACCESS_PENDING", service.deliver(origin, (key, material) -> fail()).reasonCode());
        var association = repository.read(origin).orElseThrow();
        assertNotNull(association.nativeKey());
        assertNotNull(association.deliveryHash());
        service = service(copies, Clock.systemUTC());
        assertEquals(PENDING, service.status(origin).state());
        assertEquals(PENDING, service.deliver(origin, (key, material) -> fail()).state());
        assertEquals(1, sends.get());
        assertEquals(0, reads.get());
        verify(access).completeLateCreation(origin);
    }

    @Test void authorizationChangedAfterFirstDeliveryPreventsRepeatedDelivery() {
        assertEquals(READY, deliver().state());
        authorizedRoutes.set(List.of());
        assertEquals(PENDING, service.deliver(origin, (key, material) -> fail()).state());
        assertEquals(1, sends.get());
        verify(access).prepareCreation(eq(origin),any());
        verifyNoMoreInteractions(access);
    }

    @Test void lostCreateResponseRecoversOnlyNativeFactsAndCannotInventTheMissingSecret() {
        duringGenerate.set(() -> { throw new EnterpriseException("NATIVE_RESULT_UNKNOWN", 503, "synthetic response loss"); });
        var first = deliver(); assertEquals(UNAVAILABLE, first.state()); assertEquals("SESSION_KEY_SECRET_UNAVAILABLE", first.reasonCode());
        assertNotNull(repository.read(origin).orElseThrow().nativeKey()); assertNull(repository.read(origin).orElseThrow().deliveryHash());
        service = service(copies, Clock.systemUTC()); assertEquals(first, deliver());
        assertEquals(1, sends.get()); assertEquals(1, reads.get()); assertEquals(2, plans.get());
        assertNull(cache.getBucket(GatewayCredentialDeliveryStore.sessionName(origin.reference())).get());
    }

    @Test void absentAliasAfterUnknownSendDoesNotProveTheRequestCanBeReplayed() {
        doAnswer(call -> { sends.incrementAndGet(); throw new EnterpriseException("NATIVE_RESULT_UNKNOWN", 503, "synthetic unresolved transport"); }).when(api).generateSession(any(), any());
        assertEquals(PENDING, deliver().state()); service = service(copies, Clock.systemUTC());
        assertEquals(PENDING, deliver().state()); assertEquals(1, sends.get()); assertEquals(2, reads.get()); assertEquals(2, plans.get());
        assertEquals("1", sql("select count(*) from enterprise_ai_session_key"));
    }

    @Test void lostRedisPublishReplyCanRecoverTheExactReservedEnvelope() {
        var delivery = spy(copies);
        doAnswer(call -> { call.callRealMethod(); throw new EnterpriseException("SESSION_KEY_DELIVERY_UNAVAILABLE", 503, "synthetic lost Redis ACK"); }).when(delivery).publishSession(any());
        service = service(delivery, Clock.systemUTC()); var first = deliver(); assertEquals(READY, first.state());
        service = service(copies, Clock.systemUTC()); assertEquals(first, deliver()); assertEquals(1, sends.get());
        verify(delivery, times(1)).publishSession(any());
    }

    @Test void missingEncryptedCopyStaysUnavailableWithoutCreatingAnotherKey() {
        var first = deliver(); copies.deleteSession(origin.reference());
        var retry = deliver(); assertEquals(UNAVAILABLE, retry.state()); assertEquals(first.expiresAt(), retry.expiresAt());
        assertEquals(UNAVAILABLE, service.status(origin).state()); assertEquals(1, sends.get()); assertNotNull(repository.read(origin).orElseThrow().nativeKey());
    }

    @Test void logoutDuringNativeCreateRetainsCleanupFactsButNeverPublishesASecret() {
        duringGenerate.set(this::revoke);
        assertEquals(401, assertThrows(EnterpriseException.class, this::deliver).status());
        assertNotNull(sql("select native_fingerprint from enterprise_ai_session_key"));
        assertNotNull(sql("select native_expires_at::text from enterprise_ai_session_key"));
        assertNull(sql("select delivery_hash from enterprise_ai_session_key"));
        assertNull(cache.getBucket(GatewayCredentialDeliveryStore.sessionName(origin.reference())).get());
        assertEquals(401, assertThrows(EnterpriseException.class, this::deliver).status()); assertEquals(1, sends.get());
    }

    @Test void logoutDuringRedisReadBlocksFinalDeliveryAndErasesTheTemporaryArray() {
        deliver(); var delivery = spy(copies); var captured = new AtomicReference<char[]>(); var consumerCalls = new AtomicInteger();
        doAnswer(call -> { char[] material = (char[]) call.callRealMethod(); captured.set(material); revoke(); return material; }).when(delivery).readSession(any(), anyString());
        var restarted = service(delivery, Clock.systemUTC());
        assertEquals(401, assertThrows(EnterpriseException.class, () -> restarted.deliver(origin, (metadata, material) -> consumerCalls.incrementAndGet())).status());
        assertEquals(0, consumerCalls.get()); for (char value : captured.get()) assertEquals('\0', value);
    }

    @Test void invalidAccountRestrictedOriginAndForgedDeadlineCannotClaim() {
        var restricted = createOrigin(EnterpriseActor.CHANGE_PASSWORD, 3600);
        assertEquals(401, assertThrows(EnterpriseException.class, () -> service.deliver(restricted, (metadata, material) -> fail())).status());
        var forged = new EnterpriseSessions.DesktopOrigin(origin.reference(), origin.enterpriseId(), origin.userId(), origin.authVersion(), origin.purpose(), origin.expiresAt().plusSeconds(1));
        assertEquals("SESSION_KEY_ASSOCIATION_CONFLICT", assertThrows(EnterpriseException.class, () -> service.deliver(forged, (metadata, material) -> fail())).code());
        jdbc.update("update sys_user set account_status='DISABLED' where user_id=2");
        assertEquals(401, assertThrows(EnterpriseException.class, this::deliver).status());
        assertEquals(0, sends.get()); assertEquals(0, plans.get()); assertEquals("0", sql("select count(*) from enterprise_ai_session_key"));
    }

    @Test void nativeExpiryCannotTriggerRenewalWhileJavaSessionRemainsValid() {
        nativeLifetimeSeconds = 3600;
        var first = deliver();
        assertTrue(first.expiresAt().isBefore(origin.expiresAt()));
        var later = service(copies, Clock.fixed(first.expiresAt().plusSeconds(1), ZoneOffset.UTC));
        var expired = later.deliver(origin, (metadata, material) -> fail("expired native Key must not be delivered"));
        assertEquals(EXPIRED, expired.state()); assertEquals(first.expiresAt(), expired.expiresAt()); assertEquals(1, sends.get());
    }

    @Test void javaSessionExpiryRejectsDeliveryWhileNativeKeyAndCleanupFactsStillExist() {
        Instant now = jdbc.queryForObject("select clock_timestamp()", Timestamp.class).toInstant();
        origin = createOrigin(EnterpriseActor.NORMAL, 86400, now.minusSeconds(86390));
        var first = deliver(); assertEquals(READY, first.state()); assertTrue(first.expiresAt().isAfter(origin.expiresAt()));
        jdbc.queryForObject("select pg_sleep(greatest(0,extract(epoch from (?::timestamptz-clock_timestamp()))+0.01))", Object.class, Timestamp.from(origin.expiresAt()));
        assertEquals(401, assertThrows(EnterpriseException.class, this::deliver).status());
        assertEquals(401, assertThrows(EnterpriseException.class, () -> service.status(origin)).status());
        assertEquals("1", sql("select count(*) from enterprise_ai_session_key where native_expires_at>clock_timestamp()"));
        assertEquals(1, sends.get());
    }

    @Test void consumerOutputFailureErasesMaterialAndRetryDeliversTheSameOriginalKey() {
        var captured = new AtomicReference<char[]>();
        assertThrows(java.io.UncheckedIOException.class, () -> service.deliver(origin, (metadata, material) -> {
            captured.set(material); throw new java.io.UncheckedIOException(new java.io.IOException("synthetic connection loss"));
        }));
        for (char value : captured.get()) assertEquals('\0', value);
        assertEquals(READY, deliver().state()); assertEquals(1, sends.get());
    }

    @Test void failedRedisPublicationKeepsTheOriginalAssociationWithoutRecreatingMaterial() {
        var delivery = spy(copies);
        doThrow(new EnterpriseException("SESSION_KEY_DELIVERY_UNAVAILABLE", 503, "synthetic unavailable Redis")).when(delivery).publishSession(any());
        service = service(delivery, Clock.systemUTC()); assertEquals(UNAVAILABLE, deliver().state());
        assertNotNull(repository.read(origin).orElseThrow().nativeKey()); assertNotNull(repository.read(origin).orElseThrow().deliveryHash());
        service = service(copies, Clock.systemUTC()); assertEquals(UNAVAILABLE, deliver().state()); assertEquals(1, sends.get());
    }

    @Test void latePgCommitFailureRollsBackTheClaimBeforeAnyExternalCreate() {
        jdbc.execute("create function session_key_test_late_failure() returns trigger language plpgsql as $$ begin raise exception 'synthetic late commit'; end $$");
        jdbc.execute("create constraint trigger session_key_test_late_failure after insert on enterprise_ai_session_key deferrable initially deferred for each row execute function session_key_test_late_failure()");
        try {
            assertThrows(org.springframework.transaction.TransactionSystemException.class, this::deliver);
            assertEquals("0", sql("select count(*) from enterprise_ai_session_key")); assertEquals(0, sends.get()); assertEquals(0, reads.get());
        } finally {
            jdbc.execute("drop trigger session_key_test_late_failure on enterprise_ai_session_key");
            jdbc.execute("drop function session_key_test_late_failure()");
        }
    }

    @Test void originalAssociationCannotBeOverwrittenDeletedOrRenewed() {
        deliver();
        for (String mutation : List.of("native_expires_at=native_expires_at+interval '1 second'", "native_fingerprint=repeat('f',64)",
            "delivery_hash=repeat('e',64)", "claimed_at=claimed_at+interval '1 second'", "specification=jsonb_set(specification,'{durationSeconds}','3600')"))
            assertThrows(DataAccessException.class, () -> jdbc.update("update enterprise_ai_session_key set " + mutation));
        assertThrows(DataAccessException.class, () -> jdbc.update("delete from enterprise_ai_session_key"));
        var original = repository.read(origin).orElseThrow();
        assertEquals("SESSION_KEY_ASSOCIATION_CONFLICT", assertThrows(EnterpriseException.class, () -> repository.observe(origin.reference(),
            new LiteLlmAdminAdapter.NativeKey(original.nativeKey().fingerprint(), original.nativeKey().alias(), original.nativeKey().expiresAt().plusSeconds(1)))).code());
    }

    @Test void wrongFrozenDurationRollsBackBeforeAnyNativeSend() {
        var invalid = new NativeSessionKeyService(repository, api, copies, (current, duration) -> {
            var correct = plan(current, duration);
            return new NativeSessionKeyContract.Specification(current.reference(), duration + 1, correct.binding(), correct.routes());
        }, access, Clock.systemUTC());
        assertThrows(EnterpriseException.class, () -> invalid.deliver(origin, (metadata, material) -> fail()));
        assertEquals("0", sql("select count(*) from enterprise_ai_session_key")); assertEquals(0, sends.get());
    }

    @Test void statusIsReadOnlyAndMigrationReplayKeepsAllOriginalFacts() throws Exception {
        assertEquals(UNAVAILABLE, service.status(origin).state()); assertEquals(0, plans.get()); assertEquals(0, sends.get());
        deliver(); String before = sql("select row_to_json(k)::text from enterprise_ai_session_key k");
        var result = postgres.execInContainer("env", "PGHOST=127.0.0.1", "PGPORT=5432", "PGUSER=session_keys", "PGDATABASE=session_keys", "PGPASSWORD=" + PASSWORD,
            "bash", "/opt/enterprise-database/migrate.sh");
        assertEquals(0, result.getExitCode()); assertEquals(before, sql("select row_to_json(k)::text from enterprise_ai_session_key k"));
        assertEquals(READY, service.status(origin).state()); assertEquals(1, sends.get());
    }
}
