package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.deployment.DeploymentTestTls;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.Network;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;

import javax.net.ssl.SSLSocket;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.MessageDigest;
import java.security.cert.*;
import java.time.*;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

/** Actual fixed native ASGI/Team handler, HTTPS and isolated native PG. Subjects are explicit SQL fixtures.
 * No license override, inference, enterprise budget or complete serving-fleet effectiveness is claimed. */
@Tag("integration")
@org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="daswork.native.team-recovery",matches="true")
class NativeTeamPermissionRecoveryIT {
    private static final AiJson JSON=new AiJson(JsonMapper.builder().build());
    private static final String FIRST="dw-model-42-r1-p1",SECOND="dw-model-43-r1-p1";
    private static final String TEAM="dw-team-recovery",ORG="dw-org-recovery";

    @Test void originalNativeSuccessCanBeQueriedAfterSocketLossButNotFromAReplacementProcess() throws Exception {
        String image=System.getProperty("daswork.native.team-recovery-image","");
        String imageId=System.getProperty("daswork.native.team-recovery-image-id","");
        assertFalse(image.isBlank(),"Provide the explicitly built current native policy image");
        assertTrue(imageId.matches("sha256:[0-9a-f]{64}"),"Freeze its actual local image ID");
        String password=uuid(),master="sk-"+uuid(),salt=uuid(),original=null;
        String lostIntent=uuid(),lostToken=uuid();int port=0;
        var narrowed=new NativeModelAccessContract.TeamScope(TEAM,ORG,List.of(SECOND));
        try(var network=Network.newNetwork();var tls=new DeploymentTestTls();var postgres=postgres(network,password)) {
            postgres.start();Path config=tls.root.resolve("team-recovery.yaml");
            Files.writeString(config,"""
                model_list:
                  - model_name: dw-model-42-r1-p1
                    litellm_params:
                      model: openai/offline-team-recovery
                      api_key: synthetic-offline-only
                      api_base: http://127.0.0.1:1
                  - model_name: dw-model-43-r1-p1
                    litellm_params:
                      model: openai/offline-team-recovery
                      api_key: synthetic-offline-only
                      api_base: http://127.0.0.1:1
                general_settings: {}
                """);
            String pin;
            try(var input=Files.newInputStream(tls.root.resolve("server.crt"))) {
                pin=GatewayServiceIdentity.fingerprint((X509Certificate)CertificateFactory.getInstance("X.509").generateCertificate(input));
            }
            for(int attempt=0;attempt<2;attempt++) {
                try(var nativeProcess=process(network,image,password,master,salt,pin,tls,config,port)) {
                    nativeProcess.start();port=nativeProcess.getMappedPort(4000);
                    try(var transport=transport(tls,port,pin,master)) {
                        assertEquals(imageId,nativeProcess.getDockerClient().inspectContainerCmd(nativeProcess.getContainerId()).exec().getImageId());
                        verifyRuntime(nativeProcess);
                        var adapter=new NativeV1AdminAdapter(transport,JSON,Clock.systemUTC());
                        String current=adapter.teamPermissionWriterProcess();
                        assertEquals(new NativeProcessApiAdapter(transport).inspect().observation().processId(),current);
                        if(attempt==0) {
                            original=current;seed(postgres);
                            var both=new NativeModelAccessContract.TeamScope(TEAM,ORG,List.of(FIRST,SECOND));
                            String intent=uuid(),token=uuid();
                            adapter.sendTrackedTeamModelAccess(current,intent,token,both);
                            assertEquals(List.of(FIRST,SECOND),adapter.observeTeamModelAccess(TEAM,ORG).routes());
                            assertTrue(new NativeV1AdminAdapter(transport,JSON,Clock.systemUTC()).observeTrackedTeamModelAccess(current,intent,token,both).succeeded());
                            assertThrows(EnterpriseException.class,()->adapter.sendTrackedTeamModelAccess(current,intent,token,both));
                            assertEquals("1",sql(postgres,"select count(*) from fixture.team_updates"));
                            // Confirm server-side receipt via a separate query before discarding the unread TLS response.
                            sendWithoutReading(tls,port,master,request(current,lostIntent,lostToken,narrowed),
                                ()->adapter.observeTrackedTeamModelAccess(current,lostIntent,lostToken,narrowed));
                            long deadline=System.nanoTime()+Duration.ofSeconds(15).toNanos();
                            NativeV1AdminAdapter.TeamWriteReceipt observed;
                            do {
                                observed=adapter.observeTrackedTeamModelAccess(current,lostIntent,lostToken,narrowed);
                                if(observed.succeeded())break;
                                Thread.sleep(50);
                            } while(System.nanoTime()<deadline);
                            assertTrue(observed.succeeded(),"Original result="+observed.state()+", native writes="+sql(postgres,"select count(*) from fixture.team_updates"));
                            assertEquals(List.of(SECOND),adapter.observeTeamModelAccess(TEAM,ORG).routes());
                            assertEquals("2",sql(postgres,"select count(*) from fixture.team_updates"));
                            assertThrows(EnterpriseException.class,()->adapter.sendTrackedTeamModelAccess(current,lostIntent,lostToken,narrowed));
                            var empty=new NativeModelAccessContract.TeamScope(TEAM,ORG,List.of());
                            adapter.sendTrackedTeamModelAccess(current,uuid(),uuid(),empty);
                            var blocked=adapter.observeTeamModelAccess(TEAM,ORG);assertTrue(blocked.blocked());assertEquals(List.of(SECOND),blocked.routes());
                            assertEquals("3",sql(postgres,"select count(*) from fixture.team_updates"));
                        } else {
                            String previous=Objects.requireNonNull(original);assertNotEquals(previous,current);
                            assertThrows(EnterpriseException.class,()->adapter.observeTrackedTeamModelAccess(previous,lostIntent,lostToken,narrowed));
                            assertEquals("NOT_FOUND",adapter.observeTrackedTeamModelAccess(current,lostIntent,lostToken,narrowed).state());
                            assertTrue(adapter.observeTeamModelAccess(TEAM,ORG).blocked());
                            assertEquals("3",sql(postgres,"select count(*) from fixture.team_updates"));
                        }
                        try(var denied=transport(tls,port,pin,"sk-"+uuid())) {
                            assertEquals(401,denied.exchange("POST","/daswork/native-team-permission:ready",JSON.write(Map.of("schemaVersion",1,"requestId",uuid()))).status());
                        }
                        assertEquals("0",sql(postgres,"select count(*) from \"LiteLLM_SpendLogs\""));
                    }finally {
                        Path logs=Path.of("target/native-team-permission-recovery");Files.createDirectories(logs);
                        Files.writeString(logs.resolve("native-"+attempt+".log"),nativeProcess.getLogs());
                    }
                }
            }
        }
    }

    private static String request(String process,String intent,String token,NativeModelAccessContract.TeamScope scope) {
        return JSON.write(Map.of("schemaVersion",1,"requestId",uuid(),"expectedProcessId",process,"intentId",intent,"sendToken",token,
            "scope",Map.of("teamId",scope.teamId(),"organizationId",scope.organizationId(),"routes",scope.routes())));
    }
    private static void sendWithoutReading(DeploymentTestTls tls,int port,String master,String body,
        java.util.concurrent.Callable<NativeV1AdminAdapter.TeamWriteReceipt> observe) throws Exception {
        byte[] raw=body.getBytes(StandardCharsets.UTF_8);
        try(var socket=(SSLSocket)tls.client(null).sslContext().getSocketFactory().createSocket("localhost",port)) {
            var parameters=socket.getSSLParameters();parameters.setEndpointIdentificationAlgorithm("HTTPS");parameters.setApplicationProtocols(new String[]{"http/1.1"});
            socket.setSSLParameters(parameters);socket.setSoTimeout(5000);socket.startHandshake();
            var output=socket.getOutputStream();output.write(("POST /daswork/native-team-permission:write HTTP/1.1\r\nHost: localhost:"+port+
                "\r\nAuthorization: Bearer "+master+"\r\nContent-Type: application/json\r\nConnection: close\r\nContent-Length: "+raw.length+"\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
            output.write(raw);output.flush();
            long deadline=System.nanoTime()+Duration.ofSeconds(15).toNanos();
            NativeV1AdminAdapter.TeamWriteReceipt receipt;
            do {receipt=observe.call();if(!"NOT_FOUND".equals(receipt.state()))break;Thread.sleep(50);}
            while(System.nanoTime()<deadline);
            assertNotEquals("NOT_FOUND",receipt.state(),"The test must establish original acceptance before dropping its response");
        }finally{Arrays.fill(raw,(byte)0);}
    }
    private static LiteLlmAdminAdapter transport(DeploymentTestTls tls,int port,String pin,String master) throws Exception {
        return new LiteLlmAdminAdapter(URI.create("https://localhost:"+port),tls.client(null).sslContext(),pin,master.toCharArray(),JSON);
    }
    private static void seed(GenericContainer<?> postgres) throws Exception {
        sql(postgres,"""
            insert into "LiteLLM_BudgetTable"(budget_id,created_by,updated_by,updated_at) values('fixture-budget','fixture','fixture',now());
            insert into "LiteLLM_OrganizationTable"(organization_id,organization_alias,budget_id,models,created_by,updated_by,updated_at)
                values('dw-org-recovery','fixture','fixture-budget',array[]::text[],'fixture','fixture',now());
            insert into "LiteLLM_TeamTable"(team_id,organization_id,models,admins,members,members_with_roles,updated_at)
                values('dw-team-recovery','dw-org-recovery',array['dw-model-42-r1-p1'],array[]::text[],array[]::text[],'[]',now());
            create schema fixture;
            create table fixture.team_updates(id bigserial primary key,team_id text,models text[],blocked boolean);
            create function fixture.count_team_update() returns trigger language plpgsql as $body$
            begin insert into fixture.team_updates(team_id,models,blocked) values(new.team_id,new.models,new.blocked);return new;end $body$;
            create trigger fixture_count_team_update after update on "LiteLLM_TeamTable" for each row execute function fixture.count_team_update();
            """);
    }
    private static String sql(GenericContainer<?> postgres,String statement) throws Exception {
        var result=postgres.execInContainer("psql","-U","native_team_recovery","-d","native_team_recovery","-v","ON_ERROR_STOP=1","-Atc",statement);
        assertEquals(0,result.getExitCode(),result.getStderr());return result.getStdout().strip();
    }
    private static GenericContainer<?> postgres(Network network,String password) {
        return new GenericContainer<>("postgres:17-alpine").withNetwork(network).withNetworkAliases("team-recovery-postgres")
            .withEnv("POSTGRES_DB","native_team_recovery").withEnv("POSTGRES_USER","native_team_recovery").withEnv("POSTGRES_PASSWORD",password)
            .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    }
    private static GenericContainer<?> process(Network network,String image,String password,String master,String salt,String pin,
        DeploymentTestTls tls,Path config,int port) {
        var result=new GenericContainer<>(image).withImagePullPolicy(ignored->false).withNetwork(network).withExposedPorts(4000)
            .withCreateContainerCmdModifier(c->c.getHostConfig().withPortBindings(new com.github.dockerjava.api.model.PortBinding(
                com.github.dockerjava.api.model.Ports.Binding.bindIpAndPort("127.0.0.1",port),new com.github.dockerjava.api.model.ExposedPort(4000))))
            .withCreateContainerCmdModifier(c->c.withEntrypoint("sh","-c","prisma db push --schema=/app/schema.prisma --skip-generate && exec /app/.venv/bin/python -m uvicorn daswork_native_policy.app:create_app --factory \"$@\"","--"))
            .withEnv("DATABASE_URL","postgresql://native_team_recovery:"+password+"@team-recovery-postgres:5432/native_team_recovery")
            .withEnv("CONFIG_FILE_PATH","/fixture/config.yaml").withEnv("LITELLM_MASTER_KEY",master).withEnv("LITELLM_SALT_KEY",salt)
            .withEnv("LITELLM_LOCAL_MODEL_COST_MAP","True").withEnv("LITELLM_TELEMETRY","False")
            .withEnv("DASWORK_NATIVE_CONTROL_ORIGIN","https://localhost:4000").withEnv("DASWORK_NATIVE_CONTROL_CERTIFICATE_SHA256",pin)
            .withEnv("DASWORK_NATIVE_CONTROL_CA_FILE","/fixture/ca.crt").withEnv("DASWORK_NATIVE_CONTROL_CLIENT_CERTIFICATE_FILE","/fixture/worker.crt")
            .withEnv("DASWORK_NATIVE_CONTROL_CLIENT_KEY_FILE","/fixture/worker.key")
            .withCopyToContainer(MountableFile.forHostPath(config),"/fixture/config.yaml")
            .withCommand("--host","0.0.0.0","--port","4000","--lifespan","on","--ssl-keyfile","/fixture/server.key","--ssl-certfile","/fixture/server.crt")
            .waitingFor(Wait.forLogMessage(".*Application startup complete.*\\n",1).withStartupTimeout(Duration.ofMinutes(3)));
        for(String name:List.of("server.key","server.crt","ca.crt","worker.crt","worker.key"))
            result.withCopyToContainer(MountableFile.forHostPath(tls.root.resolve(name)),"/fixture/"+name);
        return result;
    }
    private static void verifyRuntime(GenericContainer<?> process) throws Exception {
        var manifest=process.execInContainer("python","/app/daswork/verify-runtime.py","--expect","/app/daswork/build-manifest.json");
        assertEquals(0,manifest.getExitCode());assertTrue(manifest.getStdout().contains("\"status\": \"PASS\""));
        var modules=process.execInContainer("python","-c","import hashlib,json,pathlib; print(json.dumps({p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in pathlib.Path('/opt/daswork-policy/daswork_native_policy').glob('*.py')}))");
        assertEquals(0,modules.getExitCode());var expected=new TreeMap<String,String>();
        try(var files=Files.list(Path.of("../../litellm-runtime/native-policy-v1/daswork_native_policy"))) {
            for(var path:files.filter(value->value.toString().endsWith(".py")).toList())
                expected.put(path.getFileName().toString(),HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(path))));
        }
        assertEquals(expected,JSON.read(modules.getStdout().strip(),Map.class));
        var source=process.execInContainer("/app/.venv/bin/python","-c","from daswork_native_policy.app import _installed_team_permission_source; assert _installed_team_permission_source(); print('REVIEWED_NATIVE_TEAM_SOURCE')");
        assertEquals(0,source.getExitCode(),source.getStderr());assertTrue(source.getStdout().contains("REVIEWED_NATIVE_TEAM_SOURCE"));
    }
    private static String uuid(){return UUID.randomUUID().toString();}
}
