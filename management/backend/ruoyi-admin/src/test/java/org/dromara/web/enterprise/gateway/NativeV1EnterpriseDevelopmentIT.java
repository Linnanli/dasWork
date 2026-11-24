package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.deployment.DeploymentTestTls;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.command.CommandDigest;
import cn.hutool.extra.spring.SpringUtil;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.junit.jupiter.api.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.Network;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;
import com.sun.net.httpserver.*;
import javax.net.ssl.*;
import java.net.*;
import java.net.http.*;
import java.nio.file.*;
import java.security.KeyStore;
import java.time.*;
import java.util.*;
import java.util.concurrent.atomic.*;
import static org.dromara.web.enterprise.gateway.LiteLlmAdminAdapter.*;
import static org.junit.jupiter.api.Assertions.*;

/** Test-only simulated enterprise license. Real fixed-source HTTP/PG; local mock inference is not formal acceptance. */
@Tag("integration") @Testcontainers
@org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="daswork.native.mock-license",matches="true")
class NativeV1EnterpriseDevelopmentIT {
    private static final DeploymentTestTls TLS=new DeploymentTestTls();
    private static final String PASSWORD=UUID.randomUUID().toString(),MASTER="sk-"+UUID.randomUUID().toString(),SALT=UUID.randomUUID().toString();
    private static final JsonMapper MAPPER=JsonMapper.builder().build();private static final AiJson JSON=new AiJson(MAPPER);
    private static final Network NETWORK=Network.newNetwork();
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine").withNetwork(NETWORK).withNetworkAliases("key-postgres").withExposedPorts(5432)
        .withEnv("POSTGRES_DB","native_keys").withEnv("POSTGRES_USER","native_keys").withEnv("POSTGRES_PASSWORD",PASSWORD)
        .withCreateContainerCmdModifier(c->c.getHostConfig().withPortBindings(new com.github.dockerjava.api.model.PortBinding(com.github.dockerjava.api.model.Ports.Binding.bindIpAndPort("127.0.0.1",0),new com.github.dockerjava.api.model.ExposedPort(5432))))
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    @Container static final GenericContainer<?> litellm=new GenericContainer<>("daswork/litellm-native-source-contract:246c0e12")
        .withNetwork(NETWORK).dependsOn(postgres).withExposedPorts(4000)
        .withCreateContainerCmdModifier(c->c.getHostConfig().withPortBindings(new com.github.dockerjava.api.model.PortBinding(com.github.dockerjava.api.model.Ports.Binding.bindIpAndPort("127.0.0.1",0),new com.github.dockerjava.api.model.ExposedPort(4000))))
        .withEnv("DATABASE_URL","postgresql://native_keys:"+PASSWORD+"@key-postgres:5432/native_keys")
        .withEnv("DASWORK_NATIVE_CONTRACT_TEST","1").withEnv("DASWORK_NATIVE_CONTRACT_MOCK_LICENSE","1")
        .withEnv("STORE_MODEL_IN_DB","True").withEnv("LITELLM_MASTER_KEY",MASTER).withEnv("LITELLM_SALT_KEY",SALT).withEnv("LITELLM_LOCAL_MODEL_COST_MAP","True").withEnv("LITELLM_TELEMETRY","False")
        .withCopyToContainer(MountableFile.forHostPath(configuration()),"/tests/config.yaml")
        .withCopyToContainer(MountableFile.forHostPath(TLS.root.resolve("server.key")),"/tests/server.key")
        .withCopyToContainer(MountableFile.forHostPath(TLS.root.resolve("server.crt")),"/tests/server.crt")
        .withCreateContainerCmdModifier(c->c.withEntrypoint("sh","-c","prisma db push --schema=/snapshot/schema.prisma --skip-generate && exec python /test-fixture/start_proxy.py \"$@\"","--"))
        .withCommand("--config","/tests/config.yaml","--host","0.0.0.0","--port","4000","--num_workers","1","--ssl_keyfile_path","/tests/server.key","--ssl_certfile_path","/tests/server.crt")
        .waitingFor(Wait.forLogMessage(".*Application startup complete.*\\n",1).withStartupTimeout(Duration.ofMinutes(3)));

    @AfterAll static void close() throws Exception {litellm.stop();postgres.stop();TLS.close();NETWORK.close();}
    @Test void nativeTeamAndKeyRestrictionsRejectWarmKeysImmediatelyOnTheServingWorker() throws Exception {
        String suffix=UUID.randomUUID().toString(),organization="dw-org-"+suffix,user="dw-user-"+suffix,team="dw-team-"+suffix;
        List<String> routes=List.of("dw-model-9101-r1-p1","dw-model-9102-r1-p1");List<String> deployments=new ArrayList<>();
        List<char[]> materials=new ArrayList<>();List<NativeV1Contracts.KeySpecification> specifications=new ArrayList<>();List<NativeKey> keys=new ArrayList<>();
        try(var transport=transport()){
            var adapter=new NativeV1AdminAdapter(transport,JSON,Clock.systemUTC());
            for(String route:routes){
                String deployment=UUID.randomUUID().toString();
                assertEquals(200,call("POST","/model/new",Map.of("model_name",route,"litellm_params",Map.of(
                    "model","openai/gpt-4o-mini","api_key","synthetic-offline-value","api_base","http://127.0.0.1:1",
                    "mock_response","native-model-access-fixture","input_cost_per_token",0.000001,"output_cost_per_token",0.000002),
                    "model_info",Map.of("id",deployment))).statusCode());deployments.add(deployment);
            }
            String budget="dw-budget-"+suffix;adapter.createBudget(budget,new java.math.BigDecimal("100"),NativeV1Contracts.Subject.ORGANIZATION);
            adapter.createOrganization(organization,budget);adapter.createUser(user);adapter.createTeam(team,organization);
            adapter.synchronizeDepartmentTeam(new NativeModelAccessContract.TeamScope(team,organization,routes));
            for(String route:routes){
                var spec=new NativeV1Contracts.KeySpecification(UUID.randomUUID().toString(),UUID.randomUUID().toString(),route,Protocol.CHAT,
                    new NativeV1Contracts.KeyBinding(organization,user,team,List.of("dw-tag-"+suffix),1,1));specifications.add(spec);
                adapter.generate(spec,(key,material)->{keys.add(key);materials.add(material.clone());});
            }
            // Warm both authentication entries before tightening native scope. No TTL wait or auth monkeypatch.
            for(int i=0;i<2;i++)assertModelAccess(materials.get(i),routes.get(i),true);
            assertModelAccess(materials.getFirst(),routes.getLast(),false);
            adapter.synchronizeDepartmentTeam(new NativeModelAccessContract.TeamScope(team,organization,List.of(routes.getLast())));
            assertModelAccess(materials.getFirst(),routes.getFirst(),false);assertModelAccess(materials.getLast(),routes.getLast(),true);
            adapter.synchronizeDepartmentTeam(new NativeModelAccessContract.TeamScope(team,organization,List.of()));
            assertModelAccess(materials.getLast(),routes.getLast(),false);
            assertTrue(adapter.blockKeyModelAccess(specifications.getFirst(),keys.getFirst().fingerprint()).blocked());
            adapter.synchronizeDepartmentTeam(new NativeModelAccessContract.TeamScope(team,organization,routes));
            assertModelAccess(materials.getFirst(),routes.getFirst(),false);assertModelAccess(materials.getLast(),routes.getLast(),true);
            assertThrows(EnterpriseException.class,()->adapter.lookup(specifications.getFirst()));
        }finally{
            try(var cleanup=transport()){
                var adapter=new NativeV1AdminAdapter(cleanup,JSON,Clock.systemUTC());
                for(int i=0;i<keys.size();i++)assertTrue(adapter.delete(specifications.get(i),keys.get(i).fingerprint()));
                for(String deployment:deployments)assertEquals(200,call("POST","/model/delete",Map.of("id",deployment)).statusCode());
            }finally{materials.forEach(material->Arrays.fill(material,'\0'));}
        }
    }
    private static void assertModelAccess(char[] material,String route,boolean allowed) throws Exception {
        var response=TLS.client(null).send(HttpRequest.newBuilder(origin().resolve("/v1/chat/completions"))
            .header("Authorization","Bearer "+new String(material)).header("Content-Type","application/json").timeout(Duration.ofSeconds(15))
            .POST(HttpRequest.BodyPublishers.ofString(JSON.write(Map.of("model",route,"messages",List.of(Map.of("role","user","content","local access fixture")),"stream",false))))
            .build(),HttpResponse.BodyHandlers.ofString());
        if(allowed){assertEquals(200,response.statusCode(),"Local native mock response must succeed");assertTrue(response.body().contains("native-model-access-fixture"));}
        else {assertTrue(Set.of(401,403).contains(response.statusCode()),"Native permission denial status: "+response.statusCode());assertTrue(JSON.read(response.body(),Map.class).containsKey("error"));}
    }
    @Test void simulatedLicenseLauncherRefusesANonFixtureDatabase() throws Exception {
        assertTrue(litellm.getLogs().contains("DASWORK TEST ONLY: MOCK ENTERPRISE LICENSE; NOT LICENSE ACCEPTANCE"));
        var rejected=litellm.execInContainer("env","DATABASE_URL=postgresql://unused@not-fixture:5432/native_keys","python","/test-fixture/start_proxy.py");
        assertNotEquals(0,rejected.getExitCode());assertTrue(rejected.getStderr().contains("requires the isolated native contract fixture"));
    }
    @Test void organizationUsageAggregateUsesActualNativeApiAndEveryKeyWithoutQualifyingCurrencyOrShanghaiDays() throws Exception {
        var source=litellm.execInContainer("python","-c","import hashlib,pathlib; print(hashlib.sha256(pathlib.Path('/snapshot/litellm/repositories/daily_activity_sql.py').read_bytes()).hexdigest())");
        assertEquals(0,source.getExitCode());assertEquals("d6fcf4991bb83396e64dc7eed8c0fc470c7bfbac0d1b7848680e7938ef0df5af",source.getStdout().strip());
        String org="dw-org-usage-"+UUID.randomUUID(),diagnostic="dw-org-diag-"+UUID.randomUUID(),foreign="dw-org-other-"+UUID.randomUUID();
        try(var transport=transport()){
            var subjects=new NativeV1AdminAdapter(transport,JSON,Clock.systemUTC());String budget="dw-budget-"+UUID.randomUUID();
            subjects.createBudget(budget,new java.math.BigDecimal("100"),NativeV1Contracts.Subject.ORGANIZATION,Instant.now());subjects.createOrganization(org,budget);
            // Explicit daily-record fixtures, not inference-derived spend or qualified token presence.
            String sql="""
                INSERT INTO "LiteLLM_DailyOrganizationSpend"
                (id,organization_id,date,api_key,model,prompt_tokens,completion_tokens,spend,api_requests,successful_requests,failed_requests,total_response_time_ms,timed_requests,updated_at)
                VALUES
                (gen_random_uuid()::text,'%s','2026-10-01',repeat('a',64),'fixture-model',10,2,0.25,3,2,1,1000,1,now()),
                (gen_random_uuid()::text,'%s','2026-10-01',repeat('b',64),'fixture-model',20,3,0.5,5,5,0,9000,3,now()),
                (gen_random_uuid()::text,'%s','2026-10-22',repeat('c',64),'fixture-model',4,1,0,2,1,1,0,1,now()),
                (gen_random_uuid()::text,'%s','2026-10-01',repeat('d',64),'diagnostic-fixture',999,999,999,999,999,0,999999,999,now()),
                (gen_random_uuid()::text,'%s','2026-10-01',repeat('e',64),'foreign-fixture',888,888,888,888,888,0,888888,888,now())
                """.formatted(org,org,org,diagnostic,foreign);
            var seeded=postgres.execInContainer("psql","-U","native_keys","-d","native_keys","-v","ON_ERROR_STOP=1","-c",sql);assertEquals(0,seeded.getExitCode());
            var api=new NativeUsageApiAdapter(transport,Clock.systemUTC());var range=new NativeUsageContracts.Range("2026-10-01","2026-10-22");
            var view=api.observe(org,diagnostic,range);assertEquals("10",view.totals().nativeCalls());assertEquals("8",view.totals().successfulCalls());
            assertEquals("2",view.totals().failedCalls());assertEquals("40",view.totals().totalTokens());assertEquals("0.75",view.totals().rawSpend());
            assertEquals(List.of("2026-10-01","2026-10-22"),view.days().stream().map(NativeUsageContracts.Day::nativeDate).toList());
            assertEquals("UNVERIFIED",view.dayBoundary());assertEquals("UNVERIFIED",view.currencyEvidence());assertEquals("UNVERIFIED",view.usagePresence());
            assertEquals("10000",view.timing().totalResponseTimeMs());assertEquals("5",view.timing().timedRequests());assertEquals("2000",view.timing().meanResponseTimeMs());
            assertEquals("2500",view.days().getFirst().timing().meanResponseTimeMs());assertEquals("0",view.days().getLast().timing().meanResponseTimeMs());
            var oneDay=api.observe(org,diagnostic,new NativeUsageContracts.Range("2026-10-01","2026-10-01"));assertEquals("2500",oneDay.timing().meanResponseTimeMs());assertEquals("4",oneDay.timing().timedRequests());
            // A budget-counter reset cannot erase retained daily usage.
            var reset=postgres.execInContainer("psql","-U","native_keys","-d","native_keys","-v","ON_ERROR_STOP=1","-c",
                "UPDATE \"LiteLLM_OrganizationTable\" SET spend=0 WHERE organization_id='"+org+"'");assertEquals(0,reset.getExitCode());
            var afterReset=api.observe(org,diagnostic,range);assertEquals(view.totals(),afterReset.totals());assertEquals(view.timing(),afterReset.timing());
            var empty=api.observe(org,diagnostic,new NativeUsageContracts.Range("2026-09-01","2026-09-01"));assertTrue(empty.days().isEmpty());assertEquals("NO_SAMPLES",empty.timing().state());assertNull(empty.timing().meanResponseTimeMs());
        }
    }
    @Test void originalSpendLogTimingUsesActualNativeIntegerAndTimestampFallbackWithoutModelCalls() throws Exception {
        var source=litellm.execInContainer("python","-c","import hashlib,pathlib; print(hashlib.sha256(pathlib.Path('/snapshot/litellm/proxy/spend_tracking/spend_management_endpoints.py').read_bytes()).hexdigest())");
        assertEquals(0,source.getExitCode());assertEquals("8bc11677910676eddf2f3383bc94d8dc7c55b1365c324cf55170ef73edf2bb8c",source.getStdout().strip());
        String request="fixture-"+UUID.randomUUID(),callId=UUID.randomUUID().toString(),deployment=UUID.randomUUID().toString();
        String fingerprint="a".repeat(64),route="dw-model-500-r1-p1";Instant now=Instant.now().truncatedTo(java.time.temporal.ChronoUnit.SECONDS);
        var spec=new NativeDiagnosticKeyContract.Specification(UUID.randomUUID().toString(),route,Protocol.RESPONSES,
            new NativeV1Contracts.KeyBinding("dw-org-fixture","dw-user-fixture","dw-team-fixture",List.of("dw-tag-fixture"),1,1),
            "request-timing","1",1,now.plusSeconds(120),new java.math.BigDecimal("1.00"));
        String sql="""
            INSERT INTO "LiteLLM_SpendLogs"
            (request_id,call_type,api_key,spend,"startTime","endTime","completionStartTime",model_id,model_group,"user",team_id,organization_id,litellm_call_id,status,request_duration_ms)
            VALUES ('%s','aresponses','%s',0.0123,'%s'::timestamp,'%s'::timestamp,'%s'::timestamp,'%s','%s','dw-user-fixture','dw-team-fixture','dw-org-fixture','%s','success',1234)
            """.formatted(request,fingerprint,now,now.plusSeconds(2),now.plusMillis(500),deployment,route,callId);
        var seed=postgres.execInContainer("psql","-U","native_keys","-d","native_keys","-v","ON_ERROR_STOP=1","-c",sql);assertEquals(0,seed.getExitCode());
        try(var transport=transport()){
            var adapter=new NativeV1AdminAdapter(transport,JSON,Clock.fixed(now,ZoneOffset.UTC));
            var observed=adapter.observeDiagnosticSpendByPolicyCallId(spec,fingerprint,deployment,callId).orElseThrow();
            assertEquals(1234L,observed.requestDurationMs());assertEquals(request,observed.requestId());assertEquals(callId,observed.litellmCallId());
            assertEquals("0.0123",observed.rawSpend().toPlainString());assertEquals("UNVERIFIED",observed.currencyEvidence());
            for(String value:List.of("0","NULL","-1")){
                var update=postgres.execInContainer("psql","-U","native_keys","-d","native_keys","-v","ON_ERROR_STOP=1","-c",
                    "UPDATE \"LiteLLM_SpendLogs\" SET request_duration_ms="+value+" WHERE request_id='"+request+"'");
                assertEquals(0,update.getExitCode());observed=adapter.observeDiagnosticSpendByPolicyCallId(spec,fingerprint,deployment,callId).orElseThrow();
                Long expected=switch(value){case "0"->Long.valueOf(0);case "NULL"->Long.valueOf(2000);default->null;};
                assertEquals(expected,observed.requestDurationMs());
                assertEquals("0.0123",observed.rawSpend().toPlainString());assertEquals(request,observed.requestId());
            }
        }
    }
    @Test void enterpriseAmountAdjustmentPreservesOriginalCycleAndSyntheticSpend() throws Exception {
        Instant intent=Instant.now();String organization="dw-org-"+UUID.randomUUID(),budget="dw-budget-"+UUID.randomUUID();
        try(var transport=transport()){
            var adapter=new NativeV1AdminAdapter(transport,JSON,Clock.systemUTC());
            adapter.createBudget(budget,new java.math.BigDecimal("80"),NativeV1Contracts.Subject.ORGANIZATION,intent);adapter.createOrganization(organization,budget);
            var organizationRow=JSON.read(call("GET","/organization/info?organization_id="+organization,null).body(),Map.class);
            assertFalse(((Map<?,?>)organizationRow.get("litellm_budget_table")).containsKey("budget_reset_at"));
            var seeded=postgres.execInContainer("psql","-U","native_keys","-d","native_keys","-v","ON_ERROR_STOP=1","-c",
                "UPDATE \"LiteLLM_OrganizationTable\" SET spend=60 WHERE organization_id='"+organization+"'");
            assertEquals(0,seeded.getExitCode());var before=adapter.observeBudget(NativeV1Contracts.Subject.ORGANIZATION,organization);
            assertEquals(0,new java.math.BigDecimal("60").compareTo(before.spend()));assertEquals(NativeV1Contracts.nextReset(intent),before.resetAt());
            var changed=adapter.adjustBudget(organization,new NativeV1Contracts.BudgetChange(NativeV1Contracts.Subject.ORGANIZATION,NativeV1Contracts.BudgetAction.LIMIT,new java.math.BigDecimal("100")));
            assertEquals(budget,changed.budgetId());assertEquals(before.resetAt(),changed.resetAt());assertEquals("1mo",changed.duration());assertEquals(0,before.spend().compareTo(changed.spend()));
        }
    }
    @Test void enterpriseFullAncestryAndDirectDepartmentAreReadBackBeforeKeyDelivery() throws Exception {
        String suffix=UUID.randomUUID().toString(),organization="dw-org-"+suffix,user="dw-user-"+suffix,team="dw-team-"+suffix;
        String organizationBudget="dw-orgbudget-"+suffix,model=UUID.randomUUID().toString(),route="dw-model-500-r1-p1";
        List<String> tags=List.of("dw-root-"+suffix,"dw-parent-"+suffix,"dw-leaf-"+suffix);Instant intent=Instant.now();
        var created=call("POST","/model/new",Map.of("model_name",route,"litellm_params",Map.of("model","openai/offline-contract-fixture","api_key","synthetic-offline-value","api_base","https://127.0.0.1:1",
            "input_cost_per_token",0.000001,"output_cost_per_token",0.000002),"model_info",Map.of("id",model,"dw_currency","CNY","dw_contract",NativeV1Contracts.VERSION)));
        assertEquals(200,created.statusCode());
        try(var transport=transport()){
            var adapter=new NativeV1AdminAdapter(transport,JSON,Clock.systemUTC());
            adapter.createBudget(organizationBudget,new java.math.BigDecimal("100"),NativeV1Contracts.Subject.ORGANIZATION,intent);adapter.createOrganization(organization,organizationBudget);
            adapter.createUser(user);adapter.createTeam(team,organization);adapter.requireDepartmentManagementReady();
            for (String tag : tags) {
                String budget = "dw-budget-" + UUID.randomUUID();
                adapter.createBudget(budget, new java.math.BigDecimal("100"), NativeV1Contracts.Subject.DEPARTMENT, intent);
                assertEquals(200, call("POST", "/tag/new", Map.of("name", tag, "budget_id", budget)).statusCode());
                assertEquals(budget, adapter.observeBudget(NativeV1Contracts.Subject.DEPARTMENT, tag).budgetId());
            }
            var binding=new NativeV1Contracts.KeyBinding(organization,user,team,tags,4,7);
            var spec=new NativeV1Contracts.KeySpecification(UUID.randomUUID().toString(),UUID.randomUUID().toString(),route,Protocol.RESPONSES,binding);
            var delivered=new AtomicReference<NativeKey>();var deliveredBuffer=new AtomicReference<char[]>();
            try{adapter.generate(spec,(key,material)->{assertTrue(material.length>16);delivered.set(key);deliveredBuffer.set(material);});}
            catch(EnterpriseException unknown){assertNativeKeyShape(spec);throw unknown;}
            assertNotNull(delivered.get());assertTrue(allCleared(deliveredBuffer.get()));assertEquals(delivered.get(),adapter.lookup(spec).orElseThrow());
            var row=postgres.execInContainer("psql","-U","native_keys","-d","native_keys","-tAc",
                "SELECT json_build_object('organization_id',organization_id,'team_id',team_id,'user_id',user_id,'metadata',metadata)::text FROM \"LiteLLM_VerificationToken\" WHERE key_alias='"+spec.alias()+"'");
            assertEquals(0,row.getExitCode());var stored=JSON.read(row.getStdout().trim(),Map.class);assertEquals(organization,stored.get("organization_id"));assertEquals(team,stored.get("team_id"));assertEquals(user,stored.get("user_id"));
            assertEquals(tags,((Map<?,?>)stored.get("metadata")).get("tags"));assertTrue(adapter.delete(spec,delivered.get().fingerprint()));assertTrue(adapter.lookup(spec).isEmpty());
            // The diagnostic Key is a distinct native subject and lifetime budget, even on the same candidate route.
            String diagnosticUser="dw-diagnostic-user-"+suffix,diagnosticTeam="dw-diagnostic-team-"+suffix;
            adapter.createUser(diagnosticUser);adapter.createTeam(diagnosticTeam,organization);
            var diagnostic=new NativeDiagnosticKeyContract.Specification(UUID.randomUUID().toString(),route,Protocol.RESPONSES,
                new NativeV1Contracts.KeyBinding(organization,diagnosticUser,diagnosticTeam,tags,4,7),
                "main-client-appserver","1",3,Instant.now().plusSeconds(120),new java.math.BigDecimal("1.00"));
            var diagnosticKey=new AtomicReference<NativeKey>();var diagnosticMaterial=new AtomicReference<char[]>();
            try{adapter.generateDiagnostic(diagnostic,(key,material)->{diagnosticKey.set(key);diagnosticMaterial.set(material);});}
            catch(EnterpriseException unknown){assertDiagnosticKeyShape(diagnostic);throw unknown;}
            assertNotNull(diagnosticKey.get());assertTrue(allCleared(diagnosticMaterial.get()));assertNotEquals(spec.alias(),diagnosticKey.get().alias());
            var observed=adapter.observeDiagnostic(diagnostic).orElseThrow();assertEquals(diagnosticKey.get(),observed.key());
            assertEquals(0,diagnostic.maxBudget().compareTo(observed.maxBudget()));assertEquals(0,java.math.BigDecimal.ZERO.compareTo(observed.spend()));
            assertTrue(adapter.deleteDiagnostic(diagnostic,diagnosticKey.get().fingerprint()));assertTrue(adapter.observeDiagnostic(diagnostic).isEmpty());
        }
        assertEquals(200,call("POST","/model/delete",Map.of("id",model)).statusCode());
    }
    private static void assertDiagnosticKeyShape(NativeDiagnosticKeyContract.Specification spec) throws Exception {
        var response=call("GET","/key/list?key_alias="+spec.alias()+"&substring_matching=false&return_full_object=true&page=1&size=2",null);
        assertEquals(200,response.statusCode());var rows=(List<?>)JSON.read(response.body(),Map.class).get("keys");assertEquals(1,rows.size());var row=(Map<?,?>)rows.getFirst();
        assertEquals(spec.alias(),row.get("key_alias"));assertEquals(List.of(spec.route()),row.get("models"));assertEquals(spec.endpoints(),row.get("allowed_routes"));
        assertEquals(spec.diagnosticSubject().organizationId(),row.get("org_id"));assertEquals(spec.diagnosticSubject().userId(),row.get("user_id"));
        assertEquals(spec.diagnosticSubject().teamId(),row.get("team_id"));assertEquals(spec.metadata(),row.get("metadata"));
        assertEquals(0,spec.maxBudget().compareTo(new java.math.BigDecimal(row.get("max_budget").toString())));
        assertEquals(0,java.math.BigDecimal.ZERO.compareTo(new java.math.BigDecimal(row.get("spend").toString())));
    }
    private static void assertNativeKeyShape(NativeV1Contracts.KeySpecification spec) throws Exception {
        var response=call("GET","/key/list?key_alias="+spec.alias()+"&substring_matching=false&return_full_object=true&page=1&size=2",null);
        assertEquals(200,response.statusCode());var rows=(List<?>)JSON.read(response.body(),Map.class).get("keys");assertEquals(1,rows.size());var row=(Map<?,?>)rows.getFirst();
        var binding=spec.binding();assertEquals(spec.alias(),row.get("key_alias"));assertEquals(List.of(spec.route()),row.get("models"));assertEquals(spec.endpoints(),row.get("allowed_routes"));
        assertEquals(binding.organizationId(),row.get("org_id"));assertNull(row.get("organization_id"));assertEquals(binding.userId(),row.get("user_id"));assertEquals(binding.teamId(),row.get("team_id"));
        assertNull(row.get("project_id"));assertFalse(Boolean.TRUE.equals(row.get("blocked")));assertFalse(Boolean.TRUE.equals(row.get("auto_rotate")));
        for(String field:List.of("aliases","config","permissions","router_settings")){
            var value=row.get(field);assertTrue(value==null || value instanceof Map<?,?> object && object.isEmpty(),"Unexpected native field shape: "+field+" / "+(value==null?"null":value.getClass().getSimpleName()));
        }
    }
    private static boolean allCleared(char[] material){for(char value:material)if(value!='\0')return false;return true;}
    private static URI origin(){return URI.create("https://localhost:"+litellm.getMappedPort(4000));}
    private static LiteLlmAdminAdapter transport() throws Exception {try(var input=Files.newInputStream(TLS.root.resolve("server.crt"))){var certificate=java.security.cert.CertificateFactory.getInstance("X.509").generateCertificate(input);
        return new LiteLlmAdminAdapter(origin(),TLS.client(null).sslContext(),GatewayServiceIdentity.fingerprint((java.security.cert.X509Certificate)certificate),MASTER.toCharArray(),JSON);}}
    private static HttpResponse<String> call(String method,String path,Map<String,?> body) throws Exception {
        return TLS.client(null).send(HttpRequest.newBuilder(origin().resolve(path)).header("Authorization","Bearer "+MASTER).header("Content-Type","application/json").timeout(Duration.ofSeconds(15))
            .method(method,body==null?HttpRequest.BodyPublishers.noBody():HttpRequest.BodyPublishers.ofString(JSON.write(body))).build(),HttpResponse.BodyHandlers.ofString());
    }
    private static Path configuration(){try {Path path=TLS.root.resolve("native-source-config.yaml");Files.writeString(path,"""
        model_list: []
        general_settings:
          master_key: os.environ/LITELLM_MASTER_KEY
          background_health_checks: false
          apply_user_budget_to_team_keys: true
          fail_closed_budget_enforcement: true
          disable_budget_reservation: false
          disable_reset_budget: false
        litellm_settings:
          num_retries: 0
          telemetry: false
          timezone: Asia/Shanghai
          budget_reset_time: "00:00"
        """);return path;}catch(Exception failure){throw new IllegalStateException("Cannot create isolated fixed-source configuration");}}
}
