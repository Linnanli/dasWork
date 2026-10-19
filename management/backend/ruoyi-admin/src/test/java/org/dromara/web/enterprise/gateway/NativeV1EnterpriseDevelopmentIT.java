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

/** Test-only simulated enterprise license. Real fixed-source HTTP/PG; no inference or formal acceptance. */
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
    @Test void simulatedLicenseLauncherRefusesANonFixtureDatabase() throws Exception {
        assertTrue(litellm.getLogs().contains("DASWORK TEST ONLY: MOCK ENTERPRISE LICENSE; NOT LICENSE ACCEPTANCE"));
        var rejected=litellm.execInContainer("env","DATABASE_URL=postgresql://unused@not-fixture:5432/native_keys","python","/test-fixture/start_proxy.py");
        assertNotEquals(0,rejected.getExitCode());assertTrue(rejected.getStderr().contains("requires the isolated native contract fixture"));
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
            for(String tag:tags){String budget="dw-budget-"+UUID.randomUUID();adapter.createBudget(budget,new java.math.BigDecimal("100"),NativeV1Contracts.Subject.DEPARTMENT,intent);adapter.createDepartment(tag,budget);}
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
