package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.deployment.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.*;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import java.io.*;
import java.net.URI;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.security.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import static org.dromara.web.enterprise.gateway.GatewayAccountingService.*;
import static org.junit.jupiter.api.Assertions.*;

/** Actual Spring/Jetty mTLS, PG and Redis; trusted accounting/task fixtures never stand for admission, pricing or dispatch evidence. */
@Tag("integration") @Testcontainers @ActiveProfiles({"management","enterprise"})
@SpringBootTest(classes=org.dromara.DromaraApplication.class,webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT)
class GatewayServiceHttpIT {
    private static final DeploymentTestTls TLS=new DeploymentTestTls();private static final String PASSWORD=UUID.randomUUID().toString();
    private static final KeyPair SIGNER=key();
    private static final Path DATABASE=Path.of("../../database/enterprise").toAbsolutePath().normalize();
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","gateway_test").withEnv("POSTGRES_USER","gateway_test").withEnv("POSTGRES_PASSWORD",PASSWORD).withExposedPorts(5432)
        .withCopyToContainer(MountableFile.forHostPath(DATABASE),"/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(DATABASE.resolve("bootstrap.sh")),"/docker-entrypoint-initdb.d/000-enterprise-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    @Container static final GenericContainer<?> redis=new GenericContainer<>("redis:7.4-alpine").withExposedPorts(6379)
        .withCommand("redis-server","--requirepass",PASSWORD,"--save","","--appendonly","no").waitingFor(Wait.forLogMessage(".*Ready to accept connections.*\\n",1));
    @DynamicPropertySource static void properties(DynamicPropertyRegistry p){
        p.add("spring.datasource.dynamic.datasource.master.url",()->"jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/gateway_test");p.add("spring.datasource.dynamic.datasource.master.username",()->"gateway_test");p.add("spring.datasource.dynamic.datasource.master.password",()->PASSWORD);
        p.add("spring.data.redis.host",redis::getHost);p.add("spring.data.redis.port",()->redis.getMappedPort(6379));p.add("spring.data.redis.password",()->PASSWORD);
        p.add("MANAGEMENT_JWT_SECRET",()->PASSWORD+PASSWORD);p.add("ENTERPRISE_COMMAND_KEY_ID",()->"outer");p.add("ENTERPRISE_COMMAND_KEYS",()->"outer:"+material(1));p.add("ENTERPRISE_DELIVERY_KEY",()->material(2));p.add("ENTERPRISE_DELIVERY_REDIS_PASSWORD",()->PASSWORD);
        p.add("enterprise.delivery.redis.host",redis::getHost);p.add("enterprise.delivery.redis.port",()->redis.getMappedPort(6379));p.add("enterprise.import.validated",()->true);
        p.add("enterprise.ai.allowed-provider-hosts",()->"provider.test");p.add("enterprise.ai.settlement-currency",()->"CNY");
        p.add("enterprise.ai.secrets.root",()->TLS.root.resolve("vault").toString());p.add("enterprise.ai.secrets.encryption-key-id",()->"enc");p.add("enterprise.ai.secrets.encryption-keys",()->"enc:"+material(3));p.add("enterprise.ai.secrets.fingerprint-key-id",()->"fp");p.add("enterprise.ai.secrets.fingerprint-keys",()->"fp:"+material(4));
        p.add("enterprise.ai.gateway.enabled",()->true);p.add("enterprise.ai.gateway.accounting-timezone",()->"Asia/Shanghai");
        p.add("enterprise.ai.gateway.tls.port",()->0);p.add("enterprise.ai.gateway.tls.key-store",()->TLS.server.toString());p.add("enterprise.ai.gateway.tls.key-store-password",()->TLS.password);p.add("enterprise.ai.gateway.tls.trust-store",()->TLS.trust.toString());p.add("enterprise.ai.gateway.tls.trust-store-password",()->TLS.password);
        p.add("enterprise.ai.gateway.service-identities",()->"gateway-a:gateway-a:"+pin("worker")+",gateway-b:gateway-b:"+pin("diagnostic"));
        p.add("enterprise.ai.gateway.acceptance.required",()->true);p.add("enterprise.ai.gateway.acceptance.id",()->"a04-http");
        p.add("enterprise.ai.gateway.acceptance.authorization-scope",()->"SYNTHETIC_HTTP_ACCEPTANCE");p.add("enterprise.ai.gateway.acceptance.limit",()->"1.00");
        p.add("enterprise.ai.deployment.enabled",()->true);p.add("enterprise.ai.deployment.artifact-root",()->TLS.root.resolve("artifacts").toString());p.add("enterprise.ai.deployment.signing-key-id",()->"release");p.add("enterprise.ai.deployment.signing-key",()->Base64.getEncoder().encodeToString(SIGNER.getPrivate().getEncoded()));
        String publicKey="release:"+Base64.getEncoder().encodeToString(SIGNER.getPublic().getEncoded());
        p.add("enterprise.ai.deployment.verification-keys",()->publicKey);p.add("enterprise.ai.deployment.node-verification-keys",()->publicKey);p.add("enterprise.ai.deployment.proxy-verification-keys",()->publicKey);p.add("enterprise.ai.deployment.endpoint-origins",()->"https://provider.test");
        p.add("enterprise.ai.deployment.tls.port",()->0);p.add("enterprise.ai.deployment.tls.key-store",()->TLS.server.toString());p.add("enterprise.ai.deployment.tls.key-store-password",()->TLS.password);p.add("enterprise.ai.deployment.tls.trust-store",()->TLS.trust.toString());p.add("enterprise.ai.deployment.tls.trust-store-password",()->TLS.password);
        p.add("enterprise.ai.deployment.environments",()->"business:BUSINESS:2:1:60");p.add("enterprise.ai.deployment.service-identities",()->"deployment-only:worker:"+pin("outsider")+":business");
        p.add("logging.file.path",()->"target/gateway-integration-logs");
    }
    @Autowired EnterpriseStore store;@Autowired JdbcTemplate jdbc;@Autowired AiJson json;@Autowired GatewayServiceIdentity identities;
    @Autowired GatewayTlsTransport transport;@Autowired DeploymentTlsTransport deployment;@Autowired GatewayAccountingService accounting;@Autowired GatewayExchangeService exchanges;
    @Autowired GatewayAcceptanceEnvelope acceptance;
    @Autowired GatewayPricedAccountingService priced;
    @Autowired @Qualifier("gatewayIdentityProvisioning") org.springframework.boot.ApplicationRunner provisioning;
    @Value("${local.server.port}") int webPort;
    private Receipt receipt;private String binding;private HttpClient client;
    @BeforeEach void setup() throws Exception {
        jdbc.execute("truncate enterprise_ai_task,enterprise_ai_provider,enterprise_ai_budget_account,enterprise_ai_body_capacity,enterprise_ai_gateway_service_identity,enterprise_ai_acceptance_envelope restart identity cascade");
        store.tx(()-> {
            identities.register(new GatewayServiceIdentity.Registration("gateway-a","gateway-a",pin("worker")));identities.register(new GatewayServiceIdentity.Registration("gateway-b","gateway-b",pin("diagnostic")));
            jdbc.update("insert into enterprise_ai_provider(id,name,current_config_version) values(20,'fixture',1)");jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://provider.test/v1')");
            jdbc.update("insert into enterprise_ai_model(id,alias,display_name) values(100,'fixture','模型')");jdbc.update("insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,config_digest,snapshot) values(100,1,20,1,?,'{}')","a".repeat(64));
            jdbc.update("insert into enterprise_ai_price_revision(id,model_id,revision,model_revision,currency,effective_at,snapshot) values(1,100,1,1,'CNY',now(),'{}')");
            String task=uuid();binding=uuid();jdbc.update("insert into enterprise_ai_task(id,instance_id,subject_type,subject_id,created_session_ref,created_instance_id) values(?::uuid,1,'USER','1',?::uuid,?::uuid)",task,uuid(),uuid());
            jdbc.update("insert into enterprise_ai_generation(task_id,generation,session_ref,execution_instance_id,model_id,model_revision,policy_epoch,state) values(?::uuid,1,?::uuid,?::uuid,100,1,1,'READY')",task,uuid(),uuid());
            jdbc.update("insert into enterprise_ai_binding(id,task_id,generation,model_id,model_revision,purpose,state) values(?::uuid,?::uuid,1,100,1,'BUSINESS','ACTIVE')",binding,task);return null;
        });
        acceptance.configure("a04-http","SYNTHETIC_HTTP_ACCEPTANCE","1.00",List.of("gateway-a","gateway-b"));
        accounting.configureCapacity(new Capacity(10000,1000,2000,60,30));accounting.configureAccount(new Scope(ScopeType.ENTERPRISE,"1"),"2026-10","1.00",0);
        byte[] request="{\"input\":\"你好\"}".getBytes(StandardCharsets.UTF_8);
        receipt=accounting.recordReservation(new RecordedRequest("gateway-a",uuid(),binding,1,"0.6",Instant.parse("2026-10-12T09:00:00Z"),request,GatewayAccountingService.hash(request),100,1,Map.of(),List.of(new Scope(ScopeType.ENTERPRISE,"1"),new Scope(ScopeType.USER,"1"))));client=TLS.client("worker");
    }
    @Test void physicalGatewayChannelRejectsPlainPortForgedHeadersAndDeploymentConnector() throws Exception {
        error(send(HttpClient.newHttpClient(),"http://localhost:"+webPort+recovery(),"GET",null),403,"SERVICE_CHANNEL_REQUIRED");
        error(send(client,"https://localhost:"+deployment.localPort()+recovery(),"GET",null),403,"SERVICE_ROUTE_DENIED");
        error(send(client,origin()+"/enterprise/auth/me","GET",null),403,"SERVICE_ROUTE_DENIED");
        error(send(client,origin()+"/internal/ai/deployment/claims","POST","{}"),403,"SERVICE_CHANNEL_REQUIRED");
        error(send(TLS.client("outsider"),origin()+recovery(),"GET",null),401,"SERVICE_IDENTITY_UNTRUSTED");
        assertEquals(200,send(client,origin()+recovery(),"GET",null).statusCode());
    }
    @Test void nativeHoldRoutesRequireThePhysicalGatewayConnectorAndCurrentCertificate() throws Exception {
        String path="/enterprise/internal/ai/native-request-holds/"+uuid();
        error(send(HttpClient.newHttpClient(),"http://localhost:"+webPort+path,"GET",null),403,"SERVICE_CHANNEL_REQUIRED");
        error(send(client,"https://localhost:"+deployment.localPort()+path,"GET",null),403,"SERVICE_ROUTE_DENIED");
        error(send(TLS.client("outsider"),origin()+path,"GET",null),401,"SERVICE_IDENTITY_UNTRUSTED");
        assertThrows(IOException.class,()->send(TLS.client(null),origin()+path,"GET",null));
        error(send(client,origin()+path,"GET",null),404,"NOT_FOUND");assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_native_request_hold",Long.class));
        String failure="/enterprise/internal/ai/native-request-holds/credential-authentication-failed",body=json.write(new GatewayRequestHoldController.CredentialFailure(1,"f".repeat(64)));
        error(send(HttpClient.newHttpClient(),"http://localhost:"+webPort+failure,"POST",body),403,"SERVICE_CHANNEL_REQUIRED");
        error(send(client,"https://localhost:"+deployment.localPort()+failure,"POST",body),403,"SERVICE_ROUTE_DENIED");
        error(send(TLS.client("outsider"),origin()+failure,"POST",body),401,"SERVICE_IDENTITY_UNTRUSTED");
        error(send(client,origin()+failure,"POST",body),409,"REQUEST_HOLD_NATIVE_KEY_UNAVAILABLE");
        error(send(client,origin()+failure,"POST",body.substring(0,body.length()-1)+",\"taskId\":\""+uuid()+"\"}"),400,"VALIDATION_ERROR");
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_native_credential_authentication_failure",Long.class));
    }
    @Test void nativeHoldHttpRejectsForgedCredentialScopeAndStrictlyBoundsControlBody() throws Exception {
        String base="/enterprise/internal/ai/native-request-holds";
        String body=json.write(new GatewayRequestHoldController.Observation(1,"f".repeat(64),uuid(),"native-thread","native-turn","b".repeat(64)));
        var response=send(client,origin()+base,"POST",body);error(response,409,"REQUEST_HOLD_NATIVE_KEY_UNAVAILABLE");assertEquals("no-store",response.headers().firstValue("cache-control").orElseThrow());
        error(send(client,origin()+base,"POST",body.substring(0,body.length()-1)+",\"credentialId\":\""+uuid()+"\"}"),400,"VALIDATION_ERROR");
        error(send(client,origin()+base+"/"+uuid()+":claim","POST","{\"schemaVersion\":1,\"schemaVersion\":1}"),400,"VALIDATION_ERROR");
        error(send(client,origin()+base+"/"+uuid()+":finish","POST","{\"schemaVersion\":1}"),400,"VALIDATION_ERROR");
        error(send(client,origin()+base+"/"+uuid()+":cancel","POST","x".repeat(2049)),413,"VALIDATION_ERROR");
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_native_request_hold",Long.class));
    }
    @Test void actualHostProvisioningReplayKeepsCumulativeHistoryAndMissingRequiredPolicyRefusesStartup() throws Exception {
        provisioning.run(new org.springframework.boot.DefaultApplicationArguments());
        assertEquals(0,jdbc.queryForObject("select reserved from enterprise_ai_acceptance_envelope",java.math.BigDecimal.class).compareTo(new java.math.BigDecimal("0.6")));
        assertEquals(3L,jdbc.queryForObject("select count(*) from enterprise_ai_acceptance_event",Long.class));
        var invalid=new GatewayServiceConfiguration().gatewayIdentityProvisioning(store,identities,acceptance,"gateway-a:gateway-a:"+pin("worker"),true,"","","1.00");
        assertEquals("GATEWAY_SERVICE_CONFIGURATION_UNAVAILABLE",assertThrows(EnterpriseException.class,()->invalid.run(new org.springframework.boot.DefaultApplicationArguments())).code());
        assertEquals(200,send(client,origin()+recovery(),"GET",null).statusCode());
        assertEquals(0,jdbc.queryForObject("select reserved from enterprise_ai_acceptance_envelope",java.math.BigDecimal.class).compareTo(new java.math.BigDecimal("0.6")));
    }
    @Test void noClientAndExpiredCertificatesFailDuringTheRealTlsHandshake() throws Exception {
        assertThrows(IOException.class,()->send(TLS.client(null),origin()+recovery(),"GET",null));
        assertThrows(IOException.class,()->send(TLS.client("expired"),origin()+recovery(),"GET",null));
    }
    @Test void validOtherGatewayCannotReadOrWriteThisInstancesAttempt() throws Exception {
        var other=TLS.client("diagnostic");error(send(other,origin()+recovery(),"GET",null),404,"GATEWAY_ATTEMPT_UNAVAILABLE");
        error(send(other,origin()+bodyPath(0),"PUT",body(new byte[]{1},0,true)),404,"GATEWAY_ATTEMPT_UNAVAILABLE");
        assertEquals(0L,jdbc.queryForObject("select captured_through from enterprise_ai_body_manifest where direction='RESPONSE'",Long.class));
    }
    @Test void bodyHttpPersistsBinarySplitsIdempotentlyAndRecoveryHasNoPayloadOrPermission() throws Exception {
        byte[] bytes="汉".getBytes(StandardCharsets.UTF_8);String first=body(new byte[]{bytes[0]},0,false),last=body(new byte[]{bytes[1],bytes[2]},1,true);
        var saved=send(client,origin()+bodyPath(0),"PUT",first);assertEquals(200,saved.statusCode(),saved.body());assertEquals(saved.body(),send(client,origin()+bodyPath(0),"PUT",first).body());
        error(send(client,origin()+bodyPath(2),"PUT",last),409,"BODY_SEQUENCE_CONFLICT");assertEquals(200,send(client,origin()+bodyPath(1),"PUT",last).statusCode());
        var recovery=send(client,origin()+recovery(),"GET",null);var data=json.map(json.read(recovery.body(),Map.class).get("data"));
        assertEquals(Set.of("attemptId","requestId","dispatchState","accountingState","version","bodies"),data.keySet());assertFalse(recovery.body().contains("forged-credential"));assertFalse(recovery.body().contains("input"));
        assertEquals(0L,jdbc.queryForObject("select reserved_bytes from enterprise_ai_body_capacity",Long.class));
        assertArrayEquals(new byte[]{bytes[0]},jdbc.queryForObject("select c.payload from enterprise_ai_body_chunk c join enterprise_ai_body_manifest m on m.id=c.manifest_id where m.direction='RESPONSE' and c.sequence=0",byte[].class));
    }
    @Test void strictBodySchemaCannotSmuggleIdentityAmountMissingTerminalOrBadHash() throws Exception {
        var valid=json.read(body(new byte[]{1},0,true),Map.class);var forged=new LinkedHashMap<String,Object>(valid);forged.put("gatewayId","gateway-b");forged.put("amount","0");
        error(send(client,origin()+bodyPath(0),"PUT",json.write(forged)),400,"VALIDATION_ERROR");
        forged=new LinkedHashMap<>(valid);forged.remove("terminal");error(send(client,origin()+bodyPath(0),"PUT",json.write(forged)),400,"VALIDATION_ERROR");
        forged=new LinkedHashMap<>(valid);forged.put("hash","a".repeat(64));error(send(client,origin()+bodyPath(0),"PUT",json.write(forged)),400,"VALIDATION_ERROR");
        error(send(client,origin()+recovery()+"?gatewayId=gateway-b","GET",null),400,"VALIDATION_ERROR");
        assertEquals(0L,jdbc.queryForObject("select captured_through from enterprise_ai_body_manifest where direction='RESPONSE'",Long.class));
    }
    @Test void concurrentIdenticalBodySavesCommitOneChunkAndOneCapacityTransfer() throws Exception {
        String body=body(new byte[]{1,2},0,true);try(var pool=Executors.newFixedThreadPool(2)){
            var one=pool.submit(()->send(client,origin()+bodyPath(0),"PUT",body));var two=pool.submit(()->send(client,origin()+bodyPath(0),"PUT",body));
            assertEquals(200,one.get(15,TimeUnit.SECONDS).statusCode());assertEquals(200,two.get(15,TimeUnit.SECONDS).statusCode());
        }
        assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_ai_body_chunk c join enterprise_ai_body_manifest m on m.id=c.manifest_id where m.direction='RESPONSE'",Long.class));
        assertEquals(2L,jdbc.queryForObject("select captured_through from enterprise_ai_body_manifest where direction='RESPONSE'",Long.class));
    }
    @Test void currentRevocationRejectsExistingConnectionsAndPreviouslyAuthenticatedPrincipal() throws Exception {
        var principal=identities.authenticate(TLS.certificate("worker"));assertEquals(200,send(client,origin()+recovery(),"GET",null).statusCode());
        store.tx(()-> {identities.revoke("gateway-a");identities.revoke("gateway-a");return null;});
        error(send(client,origin()+recovery(),"GET",null),401,"SERVICE_IDENTITY_UNTRUSTED");
        assertEquals("SERVICE_IDENTITY_UNTRUSTED",assertThrows(EnterpriseException.class,()->exchanges.recovery(principal,receipt.attemptId())).code());
        assertThrows(EnterpriseException.class,()->store.tx(()-> {identities.register(new GatewayServiceIdentity.Registration("gateway-a","gateway-a",pin("worker")));return null;}));
        assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_ai_gateway_service_event where identity_id='gateway-a' and event_type='IDENTITY_REVOKED'",Long.class));
    }
    @Test void revokedBindingAndUnknownKeepEvidenceAccessWithoutResettingBudgetOrGrantingDispatch() throws Exception {
        jdbc.update("update enterprise_ai_attempt set dispatch_state='DISPATCHED' where id=?::uuid",receipt.attemptId());accounting.markUnknown(receipt.attemptId(),uuid(),"test:lost-provider-evidence");
        jdbc.update("update enterprise_ai_binding set state='REVOKED' where id=?::uuid",binding);
        assertEquals(200,send(client,origin()+bodyPath(0),"PUT",body(new byte[]{1},0,true)).statusCode());var response=send(client,origin()+recovery(),"GET",null);assertEquals(200,response.statusCode());assertTrue(response.body().contains("UNKNOWN"));
        assertEquals(0,jdbc.queryForObject("select reserved from enterprise_ai_budget_account",java.math.BigDecimal.class).compareTo(new java.math.BigDecimal("0.6")));
        assertEquals(0,jdbc.queryForObject("select settled from enterprise_ai_budget_account",java.math.BigDecimal.class).signum());
    }
    @Test void databaseFailureRollsBackAllBytesAndWatermarksAndReturnsNoAcknowledgement() throws Exception {
        jdbc.execute("create function gateway_test_fail() returns trigger language plpgsql as $$ begin raise exception 'injected capacity failure'; end $$");
        jdbc.execute("create trigger gateway_test_fail before update on enterprise_ai_body_capacity for each row execute function gateway_test_fail()");
        try{error(send(client,origin()+bodyPath(0),"PUT",body(new byte[]{1},0,true)),503,"SERVICE_UNAVAILABLE");assertEquals(0L,jdbc.queryForObject("select captured_through from enterprise_ai_body_manifest where direction='RESPONSE'",Long.class));}
        finally{jdbc.execute("drop trigger gateway_test_fail on enterprise_ai_body_capacity");jdbc.execute("drop function gateway_test_fail()");}
        assertEquals(200,send(client,origin()+bodyPath(0),"PUT",body(new byte[]{1},0,true)).statusCode());
    }
    @Test void immutableGatewayOwnershipAndEventsCannotBeRepurposedByOtherSqlWriters() {
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_gateway_service_identity set gateway_id='other' where id='gateway-a'"));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("delete from enterprise_ai_gateway_service_event where identity_id='gateway-a'"));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("insert into enterprise_ai_gateway_service_identity(id,gateway_id,certificate_fingerprint) values('new','gateway-a',?)","c".repeat(64)));
    }
    @Test void declaredAndChunkedOversizedEnvelopesAreBoundedBeforeJsonParsing() throws Exception {
        String oversized="x".repeat(6*1024*1024+1);error(send(client,origin()+bodyPath(0),"PUT",oversized),413,"GATEWAY_BODY_ENVELOPE_TOO_LARGE");
        var request=HttpRequest.newBuilder(URI.create(origin()+bodyPath(0))).timeout(Duration.ofSeconds(15)).header("Content-Type","application/json")
            .PUT(HttpRequest.BodyPublishers.ofInputStream(()->new ByteArrayInputStream(oversized.getBytes(StandardCharsets.UTF_8)))).build();
        error(client.send(request,HttpResponse.BodyHandlers.ofString()),413,"GATEWAY_BODY_ENVELOPE_TOO_LARGE");
    }
    @Test void actualUsageRoutePricesOriginalDurableResponseExactlyOnceUnderConcurrentReplay() throws Exception {
        pricing(GatewayPricedAccountingService.WireProfile.CHAT_JSON);byte[] raw=chatUsage(GatewayPricingFixture.CHAT_USAGE);save(raw);String event=uuid(),payload=usage(event,raw,1,raw.length);
        HttpResponse<String> first;try(var pool=Executors.newFixedThreadPool(2)){var one=pool.submit(()->send(client,origin()+usagePath(),"POST",payload));var two=pool.submit(()->send(client,origin()+usagePath(),"POST",payload));first=one.get(15,TimeUnit.SECONDS);assertEquals(200,first.statusCode(),first.body());assertEquals(first.body(),two.get(15,TimeUnit.SECONDS).body());}
        var data=json.map(json.read(first.body(),Map.class).get("data"));assertEquals("SETTLED",data.get("result"));assertEquals("0.000030120000",data.get("observedCost"));assertEquals("UNVERIFIED",data.get("providerBillingEvidence"));
        assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_ai_usage_evidence",Long.class));
        assertEquals(0,jdbc.queryForObject("select reserved from enterprise_ai_acceptance_envelope",java.math.BigDecimal.class).compareTo(new java.math.BigDecimal("0.6")));
        assertEquals(0,jdbc.queryForObject("select settled from enterprise_ai_acceptance_envelope",java.math.BigDecimal.class).compareTo(new java.math.BigDecimal("0.00003012")));
        error(send(client,origin()+usagePath(),"POST",payload.replace("req-1","req-2")),409,"USAGE_EVENT_CONFLICT");
    }
    @Test void completeSseBodyAcrossChunksSuppliesUniqueTerminalUsageWithoutDoneForResponses() throws Exception {
        pricing(GatewayPricedAccountingService.WireProfile.RESPONSES_SSE);
        String counts="{\"input_tokens\":10,\"input_tokens_details\":{\"cached_tokens\":3},\"output_tokens\":2,\"output_tokens_details\":{\"reasoning_tokens\":1},\"total_tokens\":12}";
        byte[] raw=(GatewayProviderUsageTest.event("response.created",0,GatewayProviderUsageTest.response("in_progress","null"))+GatewayProviderUsageTest.event("response.completed",12,GatewayProviderUsageTest.response("completed",counts))).getBytes(StandardCharsets.UTF_8);save(raw);
        var response=send(client,origin()+usagePath(),"POST",usage(uuid(),raw,1,raw.length));assertEquals(200,response.statusCode(),response.body());assertTrue(response.body().contains("0.000030120000"));
        assertEquals("SETTLED",jdbc.queryForObject("select accounting_state from enterprise_ai_attempt where id=?::uuid",String.class,receipt.attemptId()));
    }
    @Test void missingBillableUsageAndForeignProviderIdRetainReservationAsUnknown() throws Exception {
        pricing(GatewayPricedAccountingService.WireProfile.CHAT_JSON);byte[] raw=chatUsage("{}");save(raw);
        var response=send(client,origin()+usagePath(),"POST",usage(uuid(),raw,1,raw.length));assertEquals(200,response.statusCode(),response.body());assertTrue(response.body().contains("UNKNOWN"));
        assertNull(jdbc.queryForObject("select confirmed_cost from enterprise_ai_attempt where id=?::uuid",java.math.BigDecimal.class,receipt.attemptId()));
        assertEquals("USAGE_INCOMPLETE",jdbc.queryForObject("select reason from enterprise_ai_usage_evidence",String.class));
        String foreign=usage(uuid(),raw,1,raw.length).replace("req-1","other");assertEquals(200,send(client,origin()+usagePath(),"POST",foreign).statusCode());
        assertEquals(0,jdbc.queryForObject("select reserved from enterprise_ai_acceptance_envelope",java.math.BigDecimal.class).compareTo(new java.math.BigDecimal("0.6028")));
    }
    @Test void onlyOwnedCompleteExactResponseReferenceIsAcceptedAndIdentityIsRechecked() throws Exception {
        pricing(GatewayPricedAccountingService.WireProfile.CHAT_JSON);byte[] raw=chatUsage(GatewayPricingFixture.CHAT_USAGE);String payload=usage(uuid(),raw,1,raw.length);
        error(send(client,origin()+usagePath(),"POST",payload),409,"USAGE_SOURCE_UNAVAILABLE");save(raw);
        error(send(TLS.client("diagnostic"),origin()+usagePath(),"POST",payload),404,"GATEWAY_ATTEMPT_UNAVAILABLE");
        error(send(client,origin()+usagePath(),"POST",payload.replace(hash(raw),"a".repeat(64))),409,"USAGE_SOURCE_MISMATCH");
        error(send(client,origin()+usagePath(),"POST",usage(uuid(),raw,0,raw.length)),409,"USAGE_SOURCE_UNAVAILABLE");
        store.tx(()->{identities.revoke("gateway-a");return null;});error(send(client,origin()+usagePath(),"POST",payload),401,"SERVICE_IDENTITY_UNTRUSTED");
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_usage_evidence",Long.class));
    }
    @Test void usageSchemaRejectsClientAmountsUnknownFieldsQueriesAndOversizedKnownOrChunkedBodies() throws Exception {
        pricing(GatewayPricedAccountingService.WireProfile.CHAT_JSON);byte[] raw=chatUsage(GatewayPricingFixture.CHAT_USAGE);save(raw);String payload=usage(uuid(),raw,1,raw.length);
        var forged=new LinkedHashMap<String,Object>(json.read(payload,Map.class));forged.put("amount","0");error(send(client,origin()+usagePath(),"POST",json.write(forged)),400,"VALIDATION_ERROR");
        error(send(client,origin()+usagePath()+"?gatewayId=other","POST",payload),400,"VALIDATION_ERROR");error(send(client,origin()+usagePath(),"POST",payload.replace("\"terminalSequence\":1","\"terminalSequence\":\"1\"")),400,"VALIDATION_ERROR");
        String oversized="x".repeat(8193);error(send(client,origin()+usagePath(),"POST",oversized),413,"GATEWAY_BODY_ENVELOPE_TOO_LARGE");
        var request=HttpRequest.newBuilder(URI.create(origin()+usagePath())).header("Content-Type","application/json").POST(HttpRequest.BodyPublishers.ofInputStream(()->new ByteArrayInputStream(oversized.getBytes(StandardCharsets.UTF_8)))).build();error(client.send(request,HttpResponse.BodyHandlers.ofString()),413,"GATEWAY_BODY_ENVELOPE_TOO_LARGE");
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_usage_evidence",Long.class));
    }
    @Test void usageEvidenceCommitFailureReturnsNoAckAndRollsBackBudgetLedgerAndEventThenRetrySucceeds() throws Exception {
        pricing(GatewayPricedAccountingService.WireProfile.CHAT_JSON);byte[] raw=chatUsage(GatewayPricingFixture.CHAT_USAGE);save(raw);String payload=usage(uuid(),raw,1,raw.length);
        jdbc.execute("create function gateway_usage_fail() returns trigger language plpgsql as $$ begin raise exception 'injected usage failure'; end $$");jdbc.execute("create trigger gateway_usage_fail before insert on enterprise_ai_usage_evidence for each row execute function gateway_usage_fail()");
        try{error(send(client,origin()+usagePath(),"POST",payload),503,"SERVICE_UNAVAILABLE");assertEquals("RESERVED",jdbc.queryForObject("select accounting_state from enterprise_ai_attempt where id=?::uuid",String.class,receipt.attemptId()));assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_accounting_event",Long.class));assertEquals(0,jdbc.queryForObject("select settled from enterprise_ai_acceptance_envelope",java.math.BigDecimal.class).signum());}
        finally{jdbc.execute("drop trigger gateway_usage_fail on enterprise_ai_usage_evidence");jdbc.execute("drop function gateway_usage_fail()");}
        assertEquals(200,send(client,origin()+usagePath(),"POST",payload).statusCode());assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_ai_usage_evidence",Long.class));
    }
    @Test void overBoundObservedCostPausesModelAndRetainsBothCumulativeAndMonthlyOccupancy() throws Exception {
        pricing(GatewayPricedAccountingService.WireProfile.CHAT_JSON);byte[] raw=chatUsage(GatewayPricingFixture.CHAT_USAGE.replace("\"prompt_tokens\":10","\"prompt_tokens\":10000").replace("\"prompt_cache_miss_tokens\":7","\"prompt_cache_miss_tokens\":9997").replace("\"total_tokens\":12","\"total_tokens\":10002"));save(raw);
        var response=send(client,origin()+usagePath(),"POST",usage(uuid(),raw,1,raw.length));assertEquals(200,response.statusCode(),response.body());assertTrue(response.body().contains("REVIEW_REQUIRED"));
        assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_ai_billing_model_pause where model_id=200",Long.class));assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_ai_cost_anomaly",Long.class));
        assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_ai_control_outbox where event_type='BILLING_MODEL_PAUSED' and target_id=200",Long.class));
        assertEquals("BILLING_MODEL_PAUSED",assertThrows(EnterpriseException.class,()->priced.record(GatewayPricingFixture.request(binding,"gateway-a",uuid(),GatewayPricedAccountingService.WireProfile.CHAT_JSON,1))).code());
        assertEquals(0,jdbc.queryForObject("select reserved from enterprise_ai_acceptance_envelope",java.math.BigDecimal.class).compareTo(new java.math.BigDecimal("0.6028")));
        assertEquals(0,jdbc.queryForObject("select settled from enterprise_ai_acceptance_envelope",java.math.BigDecimal.class).signum());
    }
    private void pricing(GatewayPricedAccountingService.WireProfile profile){binding=GatewayPricingFixture.setup(store,json);receipt=priced.record(GatewayPricingFixture.request(binding,"gateway-a",uuid(),profile,1));jdbc.update("update enterprise_ai_attempt set dispatch_state='DISPATCHED' where id=?::uuid",receipt.attemptId());}
    private static byte[] chatUsage(String counts){return GatewayProviderUsageTest.chat(false,counts,"stop").getBytes(StandardCharsets.UTF_8);}
    private void save(byte[] raw) throws Exception {int split=raw.length/2;assertEquals(200,send(client,origin()+bodyPath(0),"PUT",body(Arrays.copyOfRange(raw,0,split),0,false)).statusCode());assertEquals(200,send(client,origin()+bodyPath(1),"PUT",body(Arrays.copyOfRange(raw,split,raw.length),split,true)).statusCode());}
    private String usagePath(){return "/enterprise/internal/ai/attempts/"+receipt.attemptId()+"/usage-events";}
    private String usage(String event,byte[] raw,long sequence,long watermark){return json.write(new GatewayExchangeController.UsageWrite(1,event,"req-1",new GatewayPricedAccountingService.SourceReference(hash(raw),sequence,watermark)));}
    private String origin(){return "https://localhost:"+transport.localPort();}private String recovery(){return "/enterprise/internal/ai/attempts/"+receipt.attemptId()+"/recovery";}
    private String bodyPath(long sequence){return "/enterprise/internal/ai/attempts/"+receipt.attemptId()+"/body/RESPONSE/"+sequence;}
    private String body(byte[] bytes,long offset,boolean terminal){return json.write(new GatewayExchangeController.BodyWrite(1,offset,Base64.getEncoder().encodeToString(bytes),GatewayAccountingService.hash(bytes),terminal));}
    private HttpResponse<String> send(HttpClient client,String url,String method,String body) throws Exception {
        var request=HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(15)).header("Content-Type","application/json")
            .header("Authorization","Bearer forged-credential").header("X-Gateway-Id","gateway-b").header("X-SSL-Client-Verify","SUCCESS").header("X-SSL-Client-CN","enterprise.admin")
            .method(method,body==null?HttpRequest.BodyPublishers.noBody():HttpRequest.BodyPublishers.ofString(body)).build();return client.send(request,HttpResponse.BodyHandlers.ofString());
    }
    private void error(HttpResponse<String> response,int status,String code){assertEquals(status,response.statusCode(),response.body());assertEquals(code,json.read(response.body(),Map.class).get("errorCode"));}
    private static String pin(String name){try{return GatewayServiceIdentity.fingerprint(TLS.certificate(name));}catch(Exception failure){throw new IllegalStateException(failure);}}
    private static String material(int value){byte[] bytes=new byte[32];Arrays.fill(bytes,(byte)value);return Base64.getEncoder().encodeToString(bytes);}
    private static KeyPair key(){try{return KeyPairGenerator.getInstance("Ed25519").generateKeyPair();}catch(Exception failure){throw new IllegalStateException(failure);}}
    private static String uuid(){return UUID.randomUUID().toString();}
    @AfterAll static void cleanup() throws Exception {TLS.close();}
}
