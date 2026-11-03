package org.dromara.web.enterprise.gateway;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.deployment.DeploymentTestTls;
import org.dromara.web.enterprise.execution.ExecutionProof;
import org.dromara.web.enterprise.execution.HistoricalTaskExecutionLimitFixture;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;
import java.nio.file.Path;
import java.security.*;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import static org.dromara.web.enterprise.gateway.GatewayRequestHoldStore.*;
import static org.junit.jupiter.api.Assertions.*;

/** Real PG storage/CAS and certificate pins. All positive business/runtime/turn authority is an explicit internal fixture, with no bean or inference. */
@Tag("integration") @Testcontainers
class GatewayRequestHoldIT {
    private static final String PASSWORD=UUID.randomUUID().toString();private static final JsonMapper MAPPER=JsonMapper.builder().addModule(new org.dromara.common.json.config.JacksonConfig().registerJavaTimeModule()).build();private static final AiJson JSON=new AiJson(MAPPER);
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","request_hold").withEnv("POSTGRES_USER","request_hold").withEnv("POSTGRES_PASSWORD",PASSWORD).withExposedPorts(5432)
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/bootstrap.sh").toAbsolutePath().normalize()),"/docker-entrypoint-initdb.d/000-enterprise-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private static DeploymentTestTls tls;
    private EnterpriseStore store;private JdbcTemplate jdbc;private GatewayServiceIdentity identities;private GatewayServiceIdentity.Principal principal,other;
    private KeyPair signingKey;private AtomicReference<Owner> source;private HistoricalGatewayRequestHoldFixture holds;
    private final AtomicInteger confirmations=new AtomicInteger(),dispatchChecks=new AtomicInteger();
    private Runnable confirmHook=()->{},sendHook=()->{};
    @BeforeAll static void context(){var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",MAPPER);new SpringUtil().postProcessBeanFactory(beans);tls=new DeploymentTestTls();}
    @AfterAll static void cleanup() throws Exception {if(tls!=null)tls.close();}
    @BeforeEach void setup() throws Exception {fixture("100","120","100");}
    private void fixture(String calls,String seconds,String failures) throws Exception {
        var data=new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/request_hold","request_hold",PASSWORD);jdbc=new JdbcTemplate(data);
        jdbc.execute("truncate enterprise_ai_task,enterprise_ai_provider,enterprise_ai_gateway_service_identity,enterprise_ai_native_subject,enterprise_ai_operation,enterprise_ai_origin_session restart identity cascade");
        store=new EnterpriseStore(jdbc,new DataSourceTransactionManager(data),new CommandDigest(MAPPER,"fixture","fixture:"+Base64.getEncoder().encodeToString(new byte[32])));
        identities=new GatewayServiceIdentity(store);
        store.tx(()->{identities.register(new GatewayServiceIdentity.Registration("hold-fixture","gateway-fixture",certificatePin("worker")));identities.register(new GatewayServiceIdentity.Registration("other-fixture","other-gateway",certificatePin("outsider")));return null;});
        principal=identities.authenticate(tls.certificate("worker"));other=identities.authenticate(tls.certificate("outsider"));
        String binding=NativeGatewayFixture.setup(store,JSON,new HistoricalTaskExecutionLimitFixture(store,calls,seconds,failures));var leases=new HistoricalGatewayBindingLeaseFixture(store);var lease=leases.issue(binding,uuid());String credential=uuid();
        NativeRequestHoldCredentialFixture.setup(store);
        credentialFixture(credential,binding,lease.id());
        signingKey=KeyPairGenerator.getInstance("Ed25519").generateKeyPair();String key=Base64.getEncoder().encodeToString(signingKey.getPublic().getEncoded());
        Instant deadline=jdbc.queryForObject("select clock_timestamp()+interval '60 seconds'",Timestamp.class).toInstant();
        source=new AtomicReference<>(new Owner(uuid(),credential,uuid(),lease.taskId(),"1","1","1","1",binding,lease.id(),"1",lease.sessionRef(),lease.executionInstanceId(),"1","native-thread-fixture","a".repeat(64),ExecutionProof.fingerprint(key),key,deadline.toString()));
        holds=restarted();
    }
    private void credentialFixture(String id,String binding,String lease){
        NativeRequestHoldCredentialFixture.prepare(store,id,binding,lease);
    }
    private HistoricalGatewayRequestHoldFixture restarted(){return new HistoricalGatewayRequestHoldFixture(store,JSON,identities,new Authority(){
        @Override public Owner currentCommit(String credentialId,String logicalRequestId,Phase phase){return source.get();}
        @Override public void confirmTurnCommit(Hold original){confirmations.incrementAndGet();confirmHook.run();}
        @Override public void requireDispatchCommit(Hold original){dispatchChecks.incrementAndGet();sendHook.run();}
    });}
    @Test void missingAuthorityCannotObserveOrCreateAnyRuntimeOrDispatchGrant(){
        var closed=new HistoricalGatewayRequestHoldFixture(store,JSON,identities);code("REQUEST_HOLD_AUTHORITY_UNAVAILABLE",()->closed.observe(principal,source.get().credentialId(),source.get().logicalRequestId(),"native-thread-fixture","turn-fixture","b".repeat(64)));
        assertEquals(0L,count("enterprise_ai_native_request_hold"));assertNull(jdbc.queryForObject("select to_regclass('enterprise_ai_attempt')",String.class));assertEquals(0,confirmations.get());assertEquals(0,dispatchChecks.get());
    }
    @Test void duplicateSemanticIdentityRetainsOriginalNonceDeadlineAndAttemptAfterRestart(){
        Hold first=observe();assertEquals(10,Duration.between(first.issuedAt(),first.expiresAt()).toSeconds());assertEquals(first,restarted().observe(principal,source.get().credentialId(),source.get().logicalRequestId(),source.get().nativeThreadId(),first.nativeTurnId(),first.requestDigest()));
        assertEquals(1L,count("enterprise_ai_native_request_hold"));assertEquals(1L,count("enterprise_ai_native_request_hold_event"));assertFalse(holds.claim(principal,first.id()).maySend());
    }
    @Test void concurrentRegistrationsShareOneOriginalAcrossIndependentConnections() throws Exception {
        var gate=new CountDownLatch(1);try(var pool=Executors.newFixedThreadPool(2)){var a=pool.submit(()->{gate.await();return observe();});var b=pool.submit(()->{gate.await();return restarted().observe(principal,source.get().credentialId(),source.get().logicalRequestId(),source.get().nativeThreadId(),"turn-fixture","b".repeat(64));});gate.countDown();assertEquals(a.get(10,TimeUnit.SECONDS),b.get(10,TimeUnit.SECONDS));}
        assertEquals(1L,count("enterprise_ai_native_request_hold"));
    }
    @Test void wrongSignatureCannotConsumeOrInvokeTrustedTurnBinding() throws Exception {
        Hold first=observe();var wrong=KeyPairGenerator.getInstance("Ed25519").generateKeyPair();code("INSTANCE_PROOF_INVALID",()->holds.confirm(principal,first.id(),sign(first,wrong)));
        assertEquals(first,holds.get(principal,first.id()));assertEquals(0,confirmations.get());assertEquals(1L,count("enterprise_ai_native_request_hold_event"));
    }
    @Test void signatureBindsOriginalGatewayScopeTurnDigestNonceAndDeadline() {
        Hold original=observe();String signature=sign(original,signingKey);String transcript=new String(confirmationPayload(original),java.nio.charset.StandardCharsets.UTF_8);
        for(String value:List.of(original.id(),original.serviceId(),original.gatewayId(),original.ownerHash(),original.nativeTurnId(),original.requestDigest(),original.nonce(),original.issuedAt().toString(),original.expiresAt().toString())){
            String tampered=transcript.replace(value,value+"x");code("INSTANCE_PROOF_INVALID",()->ExecutionProof.verify(original.owner().publicKey(),tampered.getBytes(java.nio.charset.StandardCharsets.UTF_8),signature));
        }
        assertEquals("CONFIRMED",holds.confirm(principal,original.id(),signature).state());assertEquals(1,confirmations.get());
    }
    @Test void everyFrozenOwnerFieldIsComparedAgainBeforeAcceptingConfirmation(){
        Hold original=observe();var owner=source.get();
        for(String field:List.of("enterpriseId","credentialId","logicalRequestId","taskId","generation","taskVersion","authVersion","policyEpoch","bindingId","leaseId","leaseSequence","sessionRef","executionInstanceId","processGeneration","nativeThreadId","nativeKeyFingerprint","expiresAt")){
            var values=new LinkedHashMap<>(EnterpriseStore.jsonMap(JSON.write(owner)));Object old=values.get(field);
            values.put(field,Set.of("enterpriseId","credentialId","logicalRequestId","taskId","bindingId","leaseId","sessionRef","executionInstanceId").contains(field)?uuid():field.equals("expiresAt")?Instant.parse(old.toString()).plusSeconds(1).toString():field.equals("nativeKeyFingerprint")?"f".repeat(64):field.equals("nativeThreadId")?"other-thread":"2");
            source.set(JSON.read(JSON.write(values),Owner.class));String expected=Set.of("credentialId","logicalRequestId").contains(field)?"REQUEST_HOLD_SOURCE_UNAVAILABLE":"REQUEST_HOLD_SCOPE_CONFLICT";
            code(expected,()->holds.confirm(principal,original.id(),sign(original,signingKey)));assertEquals(original,holds.get(principal,original.id()));
        }
        source.set(owner);assertEquals(0,confirmations.get());
    }
    @Test void concurrentConfirmationsConsumeTheSignatureOnce() throws Exception {
        Hold original=observe();var gate=new CountDownLatch(1);try(var pool=Executors.newFixedThreadPool(2)){var a=pool.submit(()->confirmWinner(original,gate));var b=pool.submit(()->confirmWinner(original,gate));gate.countDown();assertEquals(1,(a.get(10,TimeUnit.SECONDS)?1:0)+(b.get(10,TimeUnit.SECONDS)?1:0));}
        assertEquals(1,confirmations.get());assertEquals(2L,count("enterprise_ai_native_request_hold_event"));
    }
    @Test void concurrentClaimsCommitExactlyOneEphemeralPermission() throws Exception {
        Hold original=confirmed();var gate=new CountDownLatch(1);try(var pool=Executors.newFixedThreadPool(2)){var a=pool.submit(()->{gate.await();return holds.claim(principal,original.id());});var b=pool.submit(()->{gate.await();return restarted().claim(principal,original.id());});gate.countDown();assertEquals(1,(a.get(10,TimeUnit.SECONDS).maySend()?1:0)+(b.get(10,TimeUnit.SECONDS).maySend()?1:0));}
        assertEquals(1,dispatchChecks.get());assertEquals("SEND_CLAIMED",holds.get(principal,original.id()).state());assertEquals(3L,count("enterprise_ai_native_request_hold_event"));
    }
    @Test void claimReplyLossAndUnknownRetainOriginalSlotAcrossRestartAndLateCompletion(){
        Hold original=confirmed();assertTrue(holds.claim(principal,original.id()).maySend());var restart=restarted();assertFalse(restart.claim(principal,original.id()).maySend());
        assertEquals("UNKNOWN",restart.finish(principal,original.id(),false).state());assertFalse(restart.claim(principal,original.id()).maySend());
        assertEquals("UPSTREAM_FINISHED",restart.finish(principal,original.id(),true).state());assertEquals("UPSTREAM_FINISHED",restart.finish(principal,original.id(),false).state());assertFalse(restart.claim(principal,original.id()).maySend());
        assertEquals(original.id(),observe().id());assertEquals(1L,count("enterprise_ai_native_request_hold"));assertEquals(1,dispatchChecks.get());
    }
    @Test void expiryBeforeConfirmationCannotResetOriginalAttemptOrDeadline(){
        shortenSource();Hold original=observe();jdbc.execute("select pg_sleep(0.9)");assertEquals("EXPIRED",holds.confirm(principal,original.id(),sign(original,signingKey)).state());
        assertFalse(restarted().claim(principal,original.id()).maySend());assertEquals(original.expiresAt(),holds.get(principal,original.id()).expiresAt());assertEquals(0,confirmations.get());
    }
    @Test void expirationWhileWaitingForDispatchAuthorityCommitsNoPermission(){
        shortenSource();Hold original=confirmed();sendHook=()->jdbc.execute("select pg_sleep(0.9)");var result=holds.claim(principal,original.id());assertFalse(result.maySend());assertEquals("EXPIRED",result.original().state());assertNull(result.original().sendClaimedAt());
    }
    @Test void rejectedTurnAuthorityRollsBackSignatureAndAllLocalWrites(){
        Hold original=observe();confirmHook=()->{jdbc.update("update enterprise_ai_task set version=version+1 where id=?::uuid",original.owner().taskId());throw new EnterpriseException("FIXTURE_AUTHORITY_REVOKED",409,"Explicit fixture revocation");};
        code("FIXTURE_AUTHORITY_REVOKED",()->holds.confirm(principal,original.id(),sign(original,signingKey)));assertEquals(original,holds.get(principal,original.id()));assertEquals(1L,jdbc.queryForObject("select version from enterprise_ai_task",Long.class));
    }
    @Test void rejectedDispatchAuthorityLeavesNoSendClaim(){
        Hold original=confirmed();sendHook=()->{throw new EnterpriseException("FIXTURE_AUTHORITY_REVOKED",409,"Explicit fixture revocation");};code("FIXTURE_AUTHORITY_REVOKED",()->holds.claim(principal,original.id()));assertEquals(original,holds.get(principal,original.id()));
    }
    @Test void lateHistoryFailureRollsBackClaimBeforeItCanReturnTrue(){
        Hold original=confirmed();jdbc.execute("create function hold_fixture_late_failure() returns trigger language plpgsql as $$ begin if new.state='SEND_CLAIMED' then raise exception 'explicit late fixture failure'; end if; return new; end $$");
        jdbc.execute("create constraint trigger hold_fixture_late_failure after insert on enterprise_ai_native_request_hold_event deferrable initially deferred for each row execute function hold_fixture_late_failure()");
        try{assertThrows(org.springframework.transaction.TransactionSystemException.class,()->holds.claim(principal,original.id()));assertEquals(original,holds.get(principal,original.id()));assertEquals(2L,count("enterprise_ai_native_request_hold_event"));}
        finally{jdbc.execute("drop trigger hold_fixture_late_failure on enterprise_ai_native_request_hold_event");jdbc.execute("drop function hold_fixture_late_failure()");}
        assertTrue(holds.claim(principal,original.id()).maySend());assertFalse(restarted().claim(principal,original.id()).maySend());
    }
    @Test void gatewayOwnerAndCertificateRevocationAreRecheckedBeforeEveryOperation(){
        Hold original=observe();code("NOT_FOUND",()->holds.get(other,original.id()));code("NOT_FOUND",()->holds.cancel(other,original.id()));code("NATIVE_CREDENTIAL_GATEWAY_UNAVAILABLE",()->holds.observe(other,source.get().credentialId(),source.get().logicalRequestId(),source.get().nativeThreadId(),original.nativeTurnId(),original.requestDigest()));
        store.tx(()->{identities.revoke(principal.id());return null;});code("SERVICE_IDENTITY_UNTRUSTED",()->holds.get(principal,original.id()));assertEquals(1L,count("enterprise_ai_native_request_hold"));
    }
    @Test void cancellationBeforeSendAndAfterClaimNeverReopensSlot(){
        Hold original=observe();assertEquals("CANCELLED",holds.cancel(principal,original.id()).state());assertFalse(holds.claim(principal,original.id()).maySend());assertEquals(original.id(),observe().id());
        logicalRequest(uuid());Hold second=holds.observe(principal,source.get().credentialId(),source.get().logicalRequestId(),source.get().nativeThreadId(),"turn-fixture","c".repeat(64));holds.confirm(principal,second.id(),sign(second,signingKey));assertTrue(holds.claim(principal,second.id()).maySend());assertEquals("UNKNOWN",holds.cancel(principal,second.id()).state());assertFalse(holds.claim(principal,second.id()).maySend());
    }
    @Test void toolContinuationWithNewTrustedLogicalIdCanRepeatFullContent(){
        Hold first=observe();logicalRequest(uuid());Hold second=holds.observe(principal,source.get().credentialId(),source.get().logicalRequestId(),source.get().nativeThreadId(),first.nativeTurnId(),first.requestDigest());assertNotEquals(first.id(),second.id());assertEquals(first.owner().bindingId(),second.owner().bindingId());assertNotEquals(first.owner().logicalRequestId(),second.owner().logicalRequestId());assertEquals(first.requestDigest(),second.requestDigest());assertEquals("HELD",second.state());assertFalse(holds.claim(principal,second.id()).maySend());
    }
    @Test void directSqlCannotChangeScopeClockOrHistoryOrReopenTerminalAttempt(){
        Hold original=observe();
        for(String assignment:List.of("expires_at=expires_at+interval '1 second'","owner=owner||'{\"authVersion\":\"2\"}'::jsonb","native_turn_id='forged-turn'","nonce=repeat('e',64)","state='SEND_CLAIMED'"))assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_native_request_hold set "+assignment+",version=version+1 where id=?::uuid",original.id()));
        assertThrows(DataAccessException.class,()->jdbc.update("delete from enterprise_ai_native_request_hold where id=?::uuid",original.id()));assertThrows(DataAccessException.class,()->jdbc.update("delete from enterprise_ai_native_request_hold_event where hold_id=?::uuid",original.id()));
        holds.cancel(principal,original.id());assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_native_request_hold set state='HELD',version=version+1 where id=?::uuid",original.id()));
    }
    @Test void enclosingTransactionCannotObtainAnUncommittedDispatchPermission(){
        Hold original=confirmed();assertThrows(IllegalStateException.class,()->store.tx(()->holds.claim(principal,original.id())));assertEquals(original,holds.get(principal,original.id()));assertEquals(0,dispatchChecks.get());
    }
    @Test void originalMetadataQueriesWorkWithoutTurnAuthorityAndContainNoBodyKeyOrAmount(){
        Hold original=observe();var closed=new HistoricalGatewayRequestHoldFixture(store,JSON,identities);assertEquals(original,closed.get(principal,original.id()));
        String metadata=jdbc.queryForObject("select row_to_json(h)::text from enterprise_ai_native_request_hold h",String.class);
        assertFalse(metadata.contains("sk-"));assertFalse(metadata.contains("upper_bound"));assertNull(jdbc.queryForObject("select to_regclass('enterprise_ai_attempt')",String.class));assertNull(jdbc.queryForObject("select to_regclass('enterprise_ai_body_chunk')",String.class));
    }
    @Test void absentAuthorityCannotConfirmOrClaimAnExistingFixtureReceipt(){
        Hold original=observe();var closed=new HistoricalGatewayRequestHoldFixture(store,JSON,identities);
        code("REQUEST_HOLD_AUTHORITY_UNAVAILABLE",()->closed.confirm(principal,original.id(),sign(original,signingKey)));assertEquals(original,closed.get(principal,original.id()));
        Hold accepted=holds.confirm(principal,original.id(),sign(original,signingKey));code("REQUEST_HOLD_AUTHORITY_UNAVAILABLE",()->closed.claim(principal,original.id()));
        assertEquals(accepted,closed.get(principal,original.id()));assertEquals(0,dispatchChecks.get());
    }
    @Test void aReplacementPossessionKeyCannotBorrowTheOriginalConfirmationScope() throws Exception {
        Hold original=observe();var replacement=KeyPairGenerator.getInstance("Ed25519").generateKeyPair();String key=Base64.getEncoder().encodeToString(replacement.getPublic().getEncoded());
        var values=new LinkedHashMap<>(EnterpriseStore.jsonMap(JSON.write(source.get())));values.put("publicKey",key);values.put("proofKeyFingerprint",ExecutionProof.fingerprint(key));source.set(JSON.read(JSON.write(values),Owner.class));
        code("REQUEST_HOLD_SCOPE_CONFLICT",()->holds.confirm(principal,original.id(),sign(original,replacement)));assertEquals(original,holds.get(principal,original.id()));assertEquals(0,confirmations.get());
    }
    @Test void differentCredentialOnSameBindingCannotCreateASecondAttemptForTheSameRequest(){
        Hold original=confirmed();assertTrue(holds.claim(principal,original.id()).maySend());Owner first=source.get();String replacement=uuid();
        var leases=new HistoricalGatewayBindingLeaseFixture(store);credentialFixture(replacement,first.bindingId(),first.leaseId());
        var values=new LinkedHashMap<>(EnterpriseStore.jsonMap(JSON.write(first)));values.put("credentialId",replacement);values.put("nativeKeyFingerprint","f".repeat(64));source.set(JSON.read(JSON.write(values),Owner.class));
        Hold repeated=observe();assertEquals(original.id(),repeated.id());assertEquals(first.credentialId(),repeated.owner().credentialId());assertFalse(holds.claim(principal,original.id()).maySend());assertEquals(1L,count("enterprise_ai_native_request_hold"));assertEquals(1,dispatchChecks.get());
    }
    @Test void anOriginalLogicalIdCannotBeReusedForDifferentRequestContent(){
        Hold original=observe();code("REQUEST_HOLD_SCOPE_CONFLICT",()->holds.observe(principal,source.get().credentialId(),source.get().logicalRequestId(),source.get().nativeThreadId(),original.nativeTurnId(),"c".repeat(64)));
        assertEquals(original,holds.get(principal,original.id()));assertEquals(1L,count("enterprise_ai_native_request_hold"));
    }
    @Test void nativeHeldConsumedAndUnresolvedCountsUseTheOriginalFrozenPolicyAfterRestart() throws Exception {
        fixture("1","120","10");Hold original=confirmed();var before=limits().snapshot(source.get().taskId());assertEquals(1,before.heldCalls());assertEquals(0,before.consumedCalls());
        store.tx(()->{limits().requireNativeDispatchCommit(original.id());return null;});assertTrue(holds.claim(principal,original.id()).maySend());
        holds.finish(principal,original.id(),false);holds.finish(principal,original.id(),true);
        var current=new HistoricalTaskExecutionLimitFixture(store,"99","999","99").snapshot(source.get().taskId());assertEquals(before.limits(),current.limits());
        assertEquals(1,current.consumedCalls());assertEquals(1,current.unresolvedConsumedCalls());assertEquals(0,current.heldCalls());assertEquals(0,current.releasedCalls());
        logicalRequest(uuid());sqlDenied("TASK_CALL_LIMIT_EXCEEDED",this::observe);assertFalse(restarted().claim(principal,original.id()).maySend());
        for(String removed:List.of("enterprise_ai_attempt","enterprise_ai_ledger_entry","enterprise_ai_body_chunk"))assertNull(jdbc.queryForObject("select to_regclass(?)",String.class,removed));
    }
    @Test void concurrentNativeLastSlotCompetitionCommitsOneOriginalHoldAndOneHistory() throws Exception {
        fixture("1","120","10");Owner first=source.get();var values=new LinkedHashMap<>(EnterpriseStore.jsonMap(JSON.write(first)));values.put("logicalRequestId",uuid());Owner second=JSON.read(JSON.write(values),Owner.class);
        var gate=new CountDownLatch(1);try(var pool=Executors.newFixedThreadPool(2)){
            var a=pool.submit(()->observeOutcome(first,gate));var b=pool.submit(()->observeOutcome(second,gate));gate.countDown();
            assertEquals(Set.of("OK","TASK_CALL_LIMIT_EXCEEDED"),Set.of(a.get(10,TimeUnit.SECONDS),b.get(10,TimeUnit.SECONDS)));
        }
        assertEquals(1L,count("enterprise_ai_native_request_hold"));assertEquals(1L,count("enterprise_ai_native_request_hold_event"));assertEquals(1,limits().snapshot(first.taskId()).heldCalls());
    }
    @Test void expiredUnsentHoldReleasesEffectiveRoomWithoutRewritingOrReopeningOriginal() throws Exception {
        fixture("1","120","10");shortenSource();Hold original=observe();jdbc.execute("select pg_sleep(0.9)");
        var expired=limits().snapshot(source.get().taskId());assertEquals(0,expired.heldCalls());assertEquals(1,expired.releasedCalls());assertEquals("HELD",holds.get(principal,original.id()).state());
        assertFalse(holds.claim(principal,original.id()).maySend());assertEquals("EXPIRED",holds.confirm(principal,original.id(),sign(original,signingKey)).state());
        var values=new LinkedHashMap<>(EnterpriseStore.jsonMap(JSON.write(source.get())));values.put("logicalRequestId",uuid());values.put("expiresAt",jdbc.queryForObject("select clock_timestamp()+interval '60 seconds'",Timestamp.class).toInstant().toString());source.set(JSON.read(JSON.write(values),Owner.class));
        Hold next=observe();assertNotEquals(original.id(),next.id());assertEquals(1,limits().snapshot(source.get().taskId()).heldCalls());assertEquals(1,limits().snapshot(source.get().taskId()).releasedCalls());
        assertEquals(original.expiresAt(),holds.get(principal,original.id()).expiresAt());
    }
    @Test void onlyUnsentCancellationReleasesRoomAndPostClaimCancellationRemainsConsumed() throws Exception {
        fixture("1","120","10");Hold first=confirmed();holds.cancel(principal,first.id());assertEquals(1,limits().snapshot(source.get().taskId()).releasedCalls());
        logicalRequest(uuid());Hold second=confirmed();assertTrue(holds.claim(principal,second.id()).maySend());assertEquals("UNKNOWN",holds.cancel(principal,second.id()).state());
        assertEquals(1,limits().snapshot(source.get().taskId()).consumedCalls());assertEquals(1,limits().snapshot(source.get().taskId()).unresolvedConsumedCalls());
        logicalRequest(uuid());sqlDenied("TASK_CALL_LIMIT_EXCEEDED",this::observe);
    }
    @Test void transportCompletionDoesNotClearNativeFailureRoom() throws Exception {
        fixture("5","120","1");Hold original=confirmed();assertTrue(holds.claim(principal,original.id()).maySend());holds.finish(principal,original.id(),true);
        assertEquals(1,limits().snapshot(source.get().taskId()).unresolvedConsumedCalls());logicalRequest(uuid());sqlDenied("TASK_FAILURE_LIMIT_EXCEEDED",this::observe);
        code("TASK_FAILURE_LIMIT_EXCEEDED",()->store.tx(()->{limits().requireNativeHoldCommit(source.get().taskId(),1);return null;}));
    }
    @Test void originalPgActiveTimeBlocksNativeObservationAndConfirmedClaimWithoutReset() throws Exception {
        // Leave room for native source provisioning, then exceed the original PG clock while the 10s hold remains live.
        fixture("3","8","3");Hold original=confirmed();jdbc.execute("select pg_sleep(8.1)");
        code("TASK_ACTIVE_TIME_LIMIT_EXCEEDED",()->store.tx(()->{limits().requireNativeDispatchCommit(original.id());return null;}));
        sqlDenied("TASK_ACTIVE_TIME_LIMIT_EXCEEDED",()->holds.claim(principal,original.id()));assertEquals("CONFIRMED",holds.get(principal,original.id()).state());
        logicalRequest(uuid());sqlDenied("TASK_ACTIVE_TIME_LIMIT_EXCEEDED",this::observe);assertEquals(0,limits().snapshot(source.get().taskId()).consumedCalls());
    }
    @Test void retainedNativeHoldOccupiesRoomAcrossServiceReconstructionUntilUnsentCancellation() throws Exception {
        fixture("1","120","10");Hold original=observe();var before=limits().snapshot(source.get().taskId());assertEquals(1,before.heldCalls());
        var reconstructed=new HistoricalTaskExecutionLimitFixture(store,"99","999","99");assertEquals(before.limits(),reconstructed.snapshot(source.get().taskId()).limits());
        logicalRequest(uuid());sqlDenied("TASK_CALL_LIMIT_EXCEEDED",this::observe);
        holds.cancel(principal,original.id());assertEquals(1,reconstructed.snapshot(source.get().taskId()).releasedCalls());assertEquals("HELD",observe().state());
    }
    @Test void laterTransportCompletionCannotEraseEarlierNativeUnknownFromFailureRoom() throws Exception {
        fixture("5","120","2");Hold original=confirmed();assertTrue(holds.claim(principal,original.id()).maySend());holds.finish(principal,original.id(),false);
        logicalRequest(uuid());Hold second=confirmed();assertTrue(holds.claim(principal,second.id()).maySend());holds.finish(principal,second.id(),true);
        var after=limits().snapshot(source.get().taskId());assertEquals(2,after.consumedCalls());assertEquals(2,after.unresolvedConsumedCalls());
        logicalRequest(uuid());sqlDenied("TASK_FAILURE_LIMIT_EXCEEDED",this::observe);
    }
    @Test void nativeClaimRequiresRunningGenerationAndOriginalCurrentTask() {
        Hold original=confirmed();jdbc.update("update enterprise_ai_generation set state='READY' where task_id=?::uuid",source.get().taskId());
        code("TASK_NATIVE_HOLD_SOURCE_UNAVAILABLE",()->store.tx(()->{limits().requireNativeDispatchCommit(original.id());return null;}));
        sqlDenied("TASK_NATIVE_HOLD_SOURCE_UNAVAILABLE",()->holds.claim(principal,original.id()));
        jdbc.update("update enterprise_ai_generation set state='RUNNING' where task_id=?::uuid",source.get().taskId());
        jdbc.update("update enterprise_ai_task set state='CLOSED',version=version+1 where id=?::uuid",source.get().taskId());
        code("TASK_NOT_READY",()->store.tx(()->{limits().requireNativeDispatchCommit(original.id());return null;}));sqlDenied("TASK_EXECUTION_POINTER_SOURCE_UNAVAILABLE",()->holds.claim(principal,original.id()));
        assertEquals("CONFIRMED",holds.get(principal,original.id()).state());assertEquals(1,limits().snapshot(source.get().taskId()).heldCalls());
    }
    @Test void taskClosureAfterClaimStatementRollsBackWholeTransactionAtCommit() {
        Hold original=confirmed();sqlDenied("TASK_EXECUTION_POINTER_SOURCE_UNAVAILABLE",()->store.tx(()->{
            jdbc.update("update enterprise_ai_native_request_hold set state='SEND_CLAIMED',send_claimed_at=clock_timestamp(),version=version+1 where id=?::uuid",original.id());
            jdbc.update("update enterprise_ai_task set state='CLOSED',version=version+1 where id=?::uuid",source.get().taskId());return null;
        }));
        assertEquals(original,holds.get(principal,original.id()));assertEquals("READY",jdbc.queryForObject("select state from enterprise_ai_task",String.class));assertEquals(2L,count("enterprise_ai_native_request_hold_event"));
        assertTrue(holds.claim(principal,original.id()).maySend());
    }
    @Test void originalHoldDeadlineIsCheckedAgainAtCommitBeforeAnyPermissionCanReturn() {
        shortenSource();Hold original=confirmed();sqlDenied("NATIVE_REQUEST_HOLD_SEND_EXPIRED",()->store.tx(()->{
            jdbc.update("update enterprise_ai_native_request_hold set state='SEND_CLAIMED',send_claimed_at=clock_timestamp(),version=version+1 where id=?::uuid",original.id());jdbc.execute("select pg_sleep(0.9)");return null;
        }));
        assertEquals(original,holds.get(principal,original.id()));assertEquals(0,limits().snapshot(source.get().taskId()).consumedCalls());assertEquals(1,limits().snapshot(source.get().taskId()).releasedCalls());
    }
    @Test void lateConfiguredPolicyCannotCreateZeroHistoryForAnOldUnboundedNativeTask() {
        String oldTask=uuid(),oldBinding=uuid();store.tx(()->{
            jdbc.update("insert into enterprise_ai_task(id,instance_id,subject_type,subject_id,created_session_ref,created_instance_id) values(?::uuid,1,'USER','1',?::uuid,?::uuid)",oldTask,uuid(),uuid());
            jdbc.update("insert into enterprise_ai_generation(task_id,generation,session_ref,execution_instance_id,model_id,model_revision,policy_epoch,state,thread_id) values(?::uuid,1,?::uuid,?::uuid,200,1,1,'RUNNING','unfrozen-native')",oldTask,uuid(),uuid());
            jdbc.update("insert into enterprise_ai_binding(id,task_id,generation,model_id,model_revision,purpose,state) values(?::uuid,?::uuid,1,200,1,'BUSINESS','ACTIVE')",oldBinding,oldTask);return null;
        });
        var lease=new HistoricalGatewayBindingLeaseFixture(store).issue(oldBinding,uuid());String credential=uuid();credentialFixture(credential,oldBinding,lease.id());
        var values=new LinkedHashMap<>(EnterpriseStore.jsonMap(JSON.write(source.get())));values.put("taskId",oldTask);values.put("bindingId",oldBinding);values.put("leaseId",lease.id());values.put("credentialId",credential);values.put("nativeThreadId","unfrozen-native");values.put("sessionRef",lease.sessionRef());values.put("executionInstanceId",lease.executionInstanceId());source.set(JSON.read(JSON.write(values),Owner.class));
        sqlDenied("TASK_LIMITS_NOT_CONFIGURED",this::observe);code("TASK_EXECUTION_HISTORY_UNAVAILABLE",()->store.tx(()->{new HistoricalTaskExecutionLimitFixture(store,"3","120","2").freezeConfigured(oldTask);return null;}));
        assertEquals(0L,count("enterprise_ai_native_request_hold"));
    }
    @Test void oneMultiRowNativeInsertCannotBypassTheFinalTaskSlot() throws Exception {
        fixture("1","120","10");Hold old=observe();holds.cancel(principal,old.id());
        sqlDenied("TASK_CALL_LIMIT_EXCEEDED",()->jdbc.update("""
            insert into enterprise_ai_native_request_hold
            select (jsonb_populate_record(null::enterprise_ai_native_request_hold,to_jsonb(h)||jsonb_build_object(
                'id',gen_random_uuid(),'logical_request_id',gen_random_uuid(),'nonce',encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex'),
                'state','HELD','version',1))).*
            from enterprise_ai_native_request_hold h cross join generate_series(1,2) where h.id=?::uuid
            """,old.id()));
        assertEquals(1L,count("enterprise_ai_native_request_hold"));assertEquals(2L,count("enterprise_ai_native_request_hold_event"));assertEquals(0,limits().snapshot(source.get().taskId()).heldCalls());
    }
    private HistoricalTaskExecutionLimitFixture limits(){return new HistoricalTaskExecutionLimitFixture(store,"","","");}
    private String observeOutcome(Owner owner,CountDownLatch gate) throws Exception {
        gate.await();var scoped=new HistoricalGatewayRequestHoldFixture(store,JSON,identities,new Authority(){
            @Override public Owner currentCommit(String credential,String logical,Phase phase){return owner;}
            @Override public void confirmTurnCommit(Hold hold){throw new AssertionError("Observation only");}
            @Override public void requireDispatchCommit(Hold hold){throw new AssertionError("Observation only");}
        });
        try{scoped.observe(principal,owner.credentialId(),owner.logicalRequestId(),owner.nativeThreadId(),"turn-fixture","b".repeat(64));return "OK";}
        catch(RuntimeException failure){if(messages(failure).contains("TASK_CALL_LIMIT_EXCEEDED"))return "TASK_CALL_LIMIT_EXCEEDED";throw failure;}
    }
    private static String messages(Throwable failure){var messages=new StringBuilder();for(Throwable cause=failure;cause!=null;cause=cause.getCause())messages.append(cause.getMessage()).append('\n');return messages.toString();}
    private static void sqlDenied(String expected,Runnable action){assertTrue(messages(assertThrows(RuntimeException.class,action::run)).contains(expected),expected);}
    @Test void adminTraceReadsOriginalTaskGenerationAndRequestFactsWithoutNativeGuessesOrMutation() {
        long adminId=900001;
        long department=jdbc.queryForObject("select dept_id from sys_dept where parent_id=0",Long.class);
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status,dept_id) values(?,'trace.fixture','只读管理员','ACTIVE',?)",adminId,department);
        jdbc.update("insert into sys_user_role(user_id,role_id) select ?,role_id from sys_role where role_key='ENTERPRISE_ADMIN'",adminId);
        try {
            var admin=new EnterpriseActor(adminId,"trace.fixture",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
            var reads=new org.dromara.web.enterprise.execution.AdminTaskTraceReadService(store);
            Hold first=confirmed();assertTrue(holds.claim(principal,first.id()).maySend());holds.finish(principal,first.id(),false);
            logicalRequest(uuid());Hold second=confirmed();
            long history=count("enterprise_ai_native_request_hold_event");int confirmationCount=confirmations.get(),dispatchCount=dispatchChecks.get();
            String taskId=first.owner().taskId();
            var task=reads.task(admin,taskId);assertEquals(taskId,task.taskId());assertEquals("PARTIAL",task.evidenceStatus());
            assertEquals("NOT_INTEGRATED",task.businessResultState());assertEquals("UNLINKED",task.nativeAssociationState());assertNull(task.watermark());
            var generations=reads.generations(admin,taskId,1,20);assertEquals(1L,generations.total());
            assertEquals("1",generations.items().getFirst().generation());assertEquals("RUNNING",generations.items().getFirst().state());
            assertTrue(reads.generations(admin,taskId,2,20).items().isEmpty());
            var page=reads.requests(admin,taskId,"1",1,20);assertEquals(2L,page.total());
            assertEquals(Set.of(first.id(),second.id()),page.items().stream().map(org.dromara.web.enterprise.execution.AdminTaskTraceReadService.Request::requestId).collect(java.util.stream.Collectors.toSet()));
            assertTrue(reads.requests(admin,taskId,"2",1,20).items().isEmpty());
            assertTrue(reads.requests(admin,taskId,null,2,20).items().isEmpty());
            var original=reads.request(admin,first.id());assertEquals("UNKNOWN",original.state());
            assertEquals(first.owner().logicalRequestId(),original.logicalRequestId());assertEquals("UNLINKED",original.nativeAssociationState());
            assertNull(original.nativeRequestId());assertNull(original.nativeCallId());assertEquals("NOT_INTEGRATED",original.businessResultState());
            String payload=MAPPER.writeValueAsString(List.of(task,generations,page,original));
            for(String value:List.of(first.ownerHash(),first.nonce(),first.requestDigest(),first.owner().nativeKeyFingerprint(),first.owner().publicKey(),
                "\"owner\"","sessionRef","publicKey","fingerprint","messages","proxy_server_request","ciphertext")) assertFalse(payload.contains(value),value);
            code("NOT_FOUND",()->reads.task(admin,uuid()));code("NOT_FOUND",()->reads.request(admin,first.owner().logicalRequestId()));
            code("VALIDATION_ERROR",()->reads.requests(admin,taskId,"0",1,20));
            code("VALIDATION_ERROR",()->reads.generations(admin,taskId,0,20));
            for(var actor:List.of(new EnterpriseActor(1,"dept",EnterpriseActor.DEPARTMENT_ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB),
                new EnterpriseActor(1,"employee",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB),
                new EnterpriseActor(adminId,"trace.fixture",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP)))
                code(EnterpriseActor.DESKTOP.equals(actor.audience())?"WEB_SESSION_REQUIRED":"FORBIDDEN",()->reads.task(actor,taskId));
            assertEquals(history,count("enterprise_ai_native_request_hold_event"));assertEquals(confirmationCount,confirmations.get());assertEquals(dispatchCount,dispatchChecks.get());
            assertEquals("UPSTREAM_FINISHED",holds.finish(principal,first.id(),true).state());
            assertEquals("NOT_INTEGRATED",reads.request(admin,first.id()).businessResultState());
            jdbc.update("update sys_user set auth_version=auth_version+1 where user_id=?",adminId);
            code("AUTH_REVOKED",()->reads.task(admin,taskId));code("AUTH_REVOKED",()->reads.request(admin,first.id()));
        } finally {
            jdbc.update("delete from sys_user_role where user_id=?",adminId);jdbc.update("delete from sys_user where user_id=?",adminId);
        }
    }
    private void logicalRequest(String id){var values=new LinkedHashMap<>(EnterpriseStore.jsonMap(JSON.write(source.get())));values.put("logicalRequestId",id);source.set(JSON.read(JSON.write(values),Owner.class));}
    private Hold observe(){return holds.observe(principal,source.get().credentialId(),source.get().logicalRequestId(),source.get().nativeThreadId(),"turn-fixture","b".repeat(64));}
    private Hold confirmed(){Hold original=observe();return holds.confirm(principal,original.id(),sign(original,signingKey));}
    private void shortenSource(){var values=new LinkedHashMap<>(EnterpriseStore.jsonMap(JSON.write(source.get())));values.put("expiresAt",jdbc.queryForObject("select clock_timestamp()+interval '800 milliseconds'",Timestamp.class).toInstant().toString());source.set(JSON.read(JSON.write(values),Owner.class));}
    private boolean confirmWinner(Hold original,CountDownLatch gate) throws Exception {gate.await();try{holds.confirm(principal,original.id(),sign(original,signingKey));return true;}catch(EnterpriseException failure){assertEquals("REQUEST_HOLD_CONFIRMATION_REPLAYED",failure.code());return false;}}
    @Test void authenticationFailureBeforeConfirmationClosesGenerationAcrossNewLogicalIdsAndRestart(){
        Hold original=observe();var failed=holds.failAuthentication(principal,original.id());assertEquals(original.id(),failed.holdId());assertEquals("REJECTED",holds.get(principal,original.id()).state());assertFalse(holds.claim(principal,original.id()).maySend());
        assertEquals(failed,restarted().failAuthentication(principal,original.id()));assertEquals(1L,count("enterprise_ai_native_authentication_failure"));
        var next=new LinkedHashMap<>(EnterpriseStore.jsonMap(JSON.write(source.get())));next.put("logicalRequestId",uuid());next.put("nativeKeyFingerprint","f".repeat(64));source.set(JSON.read(JSON.write(next),Owner.class));
        code("NATIVE_AUTHENTICATION_TERMINATED",()->observe());assertEquals(1L,count("enterprise_ai_native_request_hold"));assertEquals(0,dispatchChecks.get());
    }
    @Test void authenticationFailureClosesOtherConfirmedRequestsAndDoesNotGrantAReplacement(){
        Hold first=observe();holds.confirm(principal,first.id(),sign(first,signingKey));
        var next=new LinkedHashMap<>(EnterpriseStore.jsonMap(JSON.write(source.get())));next.put("logicalRequestId",uuid());source.set(JSON.read(JSON.write(next),Owner.class));
        Hold second=observe();holds.confirm(principal,second.id(),sign(second,signingKey));holds.failAuthentication(principal,first.id());
        assertEquals("REJECTED",holds.get(principal,first.id()).state());assertEquals("REJECTED",holds.get(principal,second.id()).state());assertFalse(restarted().claim(principal,second.id()).maySend());assertEquals(0,dispatchChecks.get());
    }
    @Test void authenticationFailureAfterClaimKeepsUnknownOccupiedAndLateTransportCannotReopen(){
        Hold original=observe();holds.confirm(principal,original.id(),sign(original,signingKey));assertTrue(holds.claim(principal,original.id()).maySend());
        var failed=holds.failAuthentication(principal,original.id());assertEquals("UNKNOWN",holds.get(principal,original.id()).state());assertEquals(1,limits().snapshot(source.get().taskId()).consumedCalls());
        assertEquals("UPSTREAM_FINISHED",holds.finish(principal,original.id(),true).state());assertEquals(failed,holds.failAuthentication(principal,original.id()));assertFalse(restarted().claim(principal,original.id()).maySend());assertEquals(1,dispatchChecks.get());
        assertEquals(1L,count("enterprise_ai_native_authentication_failure"));assertEquals(1,limits().snapshot(source.get().taskId()).consumedCalls());
    }
    @Test void authenticationFailureCannotBeReportedByAnotherGatewayAndDoesNotNeedNewRuntimeAuthority(){
        Hold original=observe();code("NOT_FOUND",()->holds.failAuthentication(other,original.id()));assertEquals(0L,count("enterprise_ai_native_authentication_failure"));
        var denyOnly=new HistoricalGatewayRequestHoldFixture(store,JSON,identities);assertEquals(original.id(),denyOnly.failAuthentication(principal,original.id()).holdId());assertEquals("REJECTED",holds.get(principal,original.id()).state());
    }
    @Test void concurrentAuthenticationFailureAndClaimCannotReopenAfterDenialCommits() throws Exception {
        Hold original=observe();holds.confirm(principal,original.id(),sign(original,signingKey));var barrier=new CountDownLatch(1);
        try(var pool=Executors.newFixedThreadPool(2)){
            var claim=pool.submit(()->{barrier.await();return restarted().claim(principal,original.id()).maySend();});var failure=pool.submit(()->{barrier.await();return holds.failAuthentication(principal,original.id());});
            barrier.countDown();boolean won=claim.get(10,TimeUnit.SECONDS);assertEquals(original.id(),failure.get(10,TimeUnit.SECONDS).holdId());assertEquals(won?"UNKNOWN":"REJECTED",holds.get(principal,original.id()).state());assertFalse(restarted().claim(principal,original.id()).maySend());assertEquals(won?1:0,dispatchChecks.get());
        }
    }
    @Test void databaseRetainsFailureOriginAndRejectsDirectInsertConfirmationOrSendAfterFailure(){
        Hold original=observe();holds.failAuthentication(principal,original.id());
        for(String sql:List.of("delete from enterprise_ai_native_authentication_failure","update enterprise_ai_native_authentication_failure set detected_at=clock_timestamp()"))assertThrows(DataAccessException.class,()->jdbc.update(sql));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_native_request_hold set state='CONFIRMED',confirmation_hash=repeat('a',64),confirmed_at=clock_timestamp(),version=version+1 where id=?::uuid",original.id()));
        assertThrows(DataAccessException.class,()->jdbc.update("""
            insert into enterprise_ai_native_request_hold select (jsonb_populate_record(null::enterprise_ai_native_request_hold,to_jsonb(h)||jsonb_build_object('id',?,'logical_request_id',?,'nonce',repeat('e',64),'state','HELD','version',1,'confirmation_hash',null,'confirmed_at',null,'send_claimed_at',null))).*
            from enterprise_ai_native_request_hold h where h.id=?::uuid
            """,uuid(),uuid(),original.id()));
        assertEquals(1L,count("enterprise_ai_native_request_hold"));assertEquals(1L,count("enterprise_ai_native_authentication_failure"));
    }
    @Test void lateDatabaseFailureRollsBackDenialAndAllHoldTransitions(){
        Hold original=observe();jdbc.execute("create function fixture_auth_failure_rollback() returns trigger language plpgsql as $$ begin raise exception 'explicit fixture rollback'; end $$");
        jdbc.execute("create constraint trigger fixture_auth_failure_rollback after insert on enterprise_ai_native_authentication_failure deferrable initially deferred for each row execute function fixture_auth_failure_rollback()");
        try{var failure=assertThrows(org.springframework.transaction.TransactionSystemException.class,()->holds.failAuthentication(principal,original.id()));assertTrue(failure.getMostSpecificCause().getMessage().contains("explicit fixture rollback"));assertEquals(0L,count("enterprise_ai_native_authentication_failure"));assertEquals("HELD",holds.get(principal,original.id()).state());assertEquals(1L,count("enterprise_ai_native_request_hold_event"));}
        finally{jdbc.execute("drop trigger fixture_auth_failure_rollback on enterprise_ai_native_authentication_failure");jdbc.execute("drop function fixture_auth_failure_rollback()");}
        assertEquals(original.id(),holds.failAuthentication(principal,original.id()).holdId());
    }
    private static String sign(Hold original,KeyPair key){try{var signature=Signature.getInstance("Ed25519");signature.initSign(key.getPrivate());signature.update(confirmationPayload(original));return Base64.getEncoder().encodeToString(signature.sign());}catch(Exception failure){throw new IllegalStateException(failure);}}
    private static String certificatePin(String id){try{return GatewayServiceIdentity.fingerprint(tls.certificate(id));}catch(Exception failure){throw new IllegalStateException(failure);}}
    private long count(String table){return jdbc.queryForObject("select count(*) from "+table,Long.class);}
    private static String uuid(){return UUID.randomUUID().toString();}
    private static void code(String value,Runnable action){assertEquals(value,assertThrows(EnterpriseException.class,action::run).code());}
}
