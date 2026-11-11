package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.deployment.DeploymentTestTls;
import org.dromara.web.enterprise.integration.AiJson;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.Network;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;

import java.net.URI;
import java.net.http.*;
import java.nio.file.*;
import java.security.MessageDigest;
import java.security.cert.*;
import java.time.*;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

/** Actual single native HTTPS worker/PG with explicit test license; business admission is replaced by a rejecting fixture. */
public final class NativePermissionSyncCacheFixture implements AutoCloseable {
    private static final AiJson JSON=new AiJson(JsonMapper.builder().build());
    private static final String ACCEPTED="EXPLICIT_FIXTURE_NATIVE_AUTHENTICATED_NO_BUSINESS_ADMISSION";
    private final Network network=Network.newNetwork();
    private final DeploymentTestTls tls=new DeploymentTestTls();
    private final String password=uuid(),master="sk-"+uuid(),salt=uuid();
    private final GenericContainer<?> postgres;
    private GenericContainer<?> process;
    private LiteLlmAdminAdapter transport;
    private NativeV1AdminAdapter adapter;
    private HistoricalNativeTeamPermissionAdapter historicalTeams;
    private final List<char[]> materials=new ArrayList<>();
    private final Map<char[],Instant> expiry=new IdentityHashMap<>();
    private final List<Map<String,Object>> requests=new ArrayList<>();
    private final List<Map<String,Object>> generations=new ArrayList<>();
    private final List<HistoricalNativeTeamPermissionAdapter.ProcessTeamAuthenticationObservation> authenticationSnapshots=new ArrayList<>();
    private int databaseOnlyChanges;
    private final Path artifacts=Path.of("target/native-permission-sync-cache");
    private int accepted;
    private boolean ready;
    private String activeProcessId;
    private String certificateFingerprint;

    public NativePermissionSyncCacheFixture(List<String> routes) throws Exception {
        String image=System.getProperty("daswork.native.permission-sync-image","");
        String imageId=System.getProperty("daswork.native.permission-sync-image-id","");
        assertFalse(image.isBlank(),"Provide the explicitly built current native policy image");
        assertTrue(imageId.matches("sha256:[0-9a-f]{64}"),"Freeze its actual local image ID");
        postgres=new GenericContainer<>("postgres:17-alpine").withNetwork(network).withNetworkAliases("permission-sync-postgres")
            .withEnv("POSTGRES_DB","native_permission_sync").withEnv("POSTGRES_USER","native_permission_sync").withEnv("POSTGRES_PASSWORD",password)
            .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
        try {
            postgres.start();Path config=tls.root.resolve("permission-sync.yaml");
            Files.writeString(config,JSON.write(Map.of("model_list",routes.stream().map(route->Map.of("model_name",route,"litellm_params",Map.of(
                "model","openai/offline-permission-sync","api_key","synthetic-offline-only","api_base","http://127.0.0.1:1"))).toList(),"general_settings",Map.of())));
            String pin;
            try(var input=Files.newInputStream(tls.root.resolve("server.crt"))) {
                pin=GatewayServiceIdentity.fingerprint((X509Certificate)CertificateFactory.getInstance("X.509").generateCertificate(input));
            }
            certificateFingerprint=pin;
            // Docker reassigns HostPort=0 on restart; preserve the actual private endpoint for this fixture.
            final int port;
            try(var reservation=new java.net.ServerSocket(0,0,java.net.InetAddress.getByName("127.0.0.1"))){port=reservation.getLocalPort();}
            process=new GenericContainer<>(image).withImagePullPolicy(ignored->false).withNetwork(network).withExposedPorts(4000)
                .withCreateContainerCmdModifier(c->c.getHostConfig().withPortBindings(new com.github.dockerjava.api.model.PortBinding(
                    com.github.dockerjava.api.model.Ports.Binding.bindIpAndPort("127.0.0.1",port),new com.github.dockerjava.api.model.ExposedPort(4000))))
                .withCreateContainerCmdModifier(c->c.withEntrypoint("sh","-c","prisma db push --schema=/app/schema.prisma --skip-generate && exec /app/.venv/bin/python -m uvicorn native_permission_sync_fixture:create_app --factory \"$@\"","--"))
                .withEnv("PYTHONPATH","/fixture:/opt/daswork-policy").withEnv("DASWORK_NATIVE_PERMISSION_SYNC_TEST","1")
                .withEnv("DASWORK_NATIVE_CONTRACT_MOCK_LICENSE","1")
                .withEnv("DATABASE_URL","postgresql://native_permission_sync:"+password+"@permission-sync-postgres:5432/native_permission_sync")
                .withEnv("CONFIG_FILE_PATH","/fixture/config.yaml").withEnv("LITELLM_MASTER_KEY",master).withEnv("LITELLM_SALT_KEY",salt)
                .withEnv("LITELLM_LOCAL_MODEL_COST_MAP","True").withEnv("LITELLM_TELEMETRY","False")
                .withEnv("DASWORK_NATIVE_CONTROL_ORIGIN","https://localhost:4000")
                .withEnv("DASWORK_NATIVE_CONTROL_CA_FILE","/fixture/ca.crt")
                .withCopyToContainer(MountableFile.forHostPath(config),"/fixture/config.yaml")
                .withCopyToContainer(MountableFile.forHostPath(Path.of("src/test/resources/enterprise/litellm-native-permission-sync-fixture.py")),"/fixture/native_permission_sync_fixture.py")
                .withCommand("--host","0.0.0.0","--port","4000","--lifespan","on","--ssl-keyfile","/fixture/server.key","--ssl-certfile","/fixture/server.crt")
                .waitingFor(Wait.forLogMessage(".*Application startup complete.*\\n",1).withStartupTimeout(Duration.ofMinutes(3)));
            for(String name:List.of("server.key","server.crt","ca.crt"))
                process.withCopyToContainer(MountableFile.forHostPath(tls.root.resolve(name)),"/fixture/"+name);
            process.start();
            assertTrue(process.getLogs().contains("DASWORK TEST ONLY: MOCK ENTERPRISE LICENSE; NOT LICENSE ACCEPTANCE"));
            assertEquals(imageId,process.getDockerClient().inspectContainerCmd(process.getContainerId()).exec().getImageId());
            verifyRuntime();
            transport=new LiteLlmAdminAdapter(origin(),tls.client(null).sslContext(),pin,master.toCharArray(),JSON);
            adapter=new NativeV1AdminAdapter(transport,JSON,Clock.systemUTC());
            historicalTeams=new HistoricalNativeTeamPermissionAdapter(transport,Clock.systemUTC());
            Files.createDirectories(artifacts);
            recordGeneration();
            sql("create schema fixture; create table fixture.team_updates(id bigserial primary key,team_id text,models text[],blocked boolean,permission_changed boolean,changed_fields text[]); "+
                "create function fixture.count_team_update() returns trigger language plpgsql as $body$ begin insert into fixture.team_updates(team_id,models,blocked,permission_changed,changed_fields) "+
                "select new.team_id,new.models,new.blocked,(old.models is distinct from new.models or old.blocked is distinct from new.blocked or old.organization_id is distinct from new.organization_id), "+
                "array(select key from jsonb_each(to_jsonb(new)) n where n.value is distinct from to_jsonb(old)->n.key order by key);return new;end $body$; "+
                "create trigger fixture_count_team_update after update on \"LiteLLM_TeamTable\" for each row execute function fixture.count_team_update();");
            ready=true;
        }catch(Exception | AssertionError failure){close();throw failure;}
    }

    public NativeV1AdminAdapter adapter(){return adapter;}
    public HistoricalNativeTeamPermissionAdapter historicalTeams(){return historicalTeams;}
    public String processId(){return activeProcessId;}
    String certificateFingerprint(){return certificateFingerprint;}
    /** Native user setup is explicit; Java mappings and the coordinator own the tested business Key. */
    void seedUser(NativeV1Contracts.KeyBinding binding) throws Exception {
        NativeV1Contracts.nativeId(binding.userId());NativeV1Contracts.nativeId(binding.organizationId());NativeV1Contracts.nativeId(binding.teamId());
        sql("insert into \"LiteLLM_UserTable\"(user_id,organization_id,models,user_role,teams) values('"+binding.userId()+"','"+
            binding.organizationId()+"',array[]::text[],'internal_user',array['"+binding.teamId()+"']);");
    }
    /** Temporary test recipient only; no material is serialized to reports or supplied to Renderer. */
    char[] retain(LiteLlmAdminAdapter.NativeKey key,char[] material){
        var copy=material.clone();materials.add(copy);expiry.put(copy,key.expiresAt());return copy;
    }
    public HistoricalNativeTeamPermissionAdapter.ProcessTeamAuthenticationObservation authenticationSnapshot(String team,String organization){
        var observed=historicalTeams.observeProcessTeamAuthentication(activeProcessId,team,organization,Duration.ofSeconds(5));
        authenticationSnapshots.add(observed);return observed;
    }
    /** Deliberately bypass native cache invalidation to verify that inspection cannot hide stale cache entries. */
    public void changeDatabaseTeamModels(String team,String organization,List<String> routes) throws Exception {
        var scope=new NativeModelAccessContract.TeamScope(team,organization,routes);assertFalse(scope.blocked());
        assertEquals("1",sql("with changed as (update \"LiteLLM_TeamTable\" set models=array['"+String.join("','",scope.routes())+
            "'] where team_id='"+team+"' and organization_id='"+organization+"' returning 1) select count(*) from changed"));
        databaseOnlyChanges++;
    }

    /** Restart the same real container/PG/HTTPS endpoint; original process receipts must not transfer. */
    public void restart() throws Exception {
        String original=activeProcessId;assertNoNativeSpend();
        process.getDockerClient().restartContainerCmd(process.getContainerId()).withTimeout(10).exec();
        long deadline=System.nanoTime()+Duration.ofSeconds(60).toNanos();
        while(true){
            try {
                String current=historicalTeams.teamPermissionWriterProcess();
                if(!original.equals(current))break;
            }catch(org.dromara.web.enterprise.EnterpriseException starting){/* The original socket/process is intentionally gone. */}
            if(System.nanoTime()>=deadline)fail("Restarted native process did not become ready");
            Thread.sleep(250);
        }
        verifyRuntime();recordGeneration();assertNotEquals(original,activeProcessId);
    }
    private void recordGeneration() throws Exception {
        activeProcessId=historicalTeams.teamPermissionWriterProcess();
        var container=process.getDockerClient().inspectContainerCmd(process.getContainerId()).exec();
        assertEquals(Integer.toString(process.getMappedPort(4000)),container.getNetworkSettings().getPorts().getBindings()
            .get(new com.github.dockerjava.api.model.ExposedPort(4000))[0].getHostPortSpec());
        generations.add(Map.of("processId",activeProcessId,"containerId",process.getContainerId(),"imageId",container.getImageId(),
            "origin",origin().toString(),"containerStartedAt",container.getState().getStartedAt(),"restartCount",container.getRestartCount(),"observedAt",Instant.now().toString()));
        Files.writeString(artifacts.resolve("runtime.json"),JSON.write(Map.of("imageId",container.getImageId(),"processId",activeProcessId,
            "generations",generations,"nativeContainerId",process.getContainerId(),"nativePostgresContainerId",postgres.getContainerId(),
            "boundary","TEST_ONLY_REJECT_AFTER_ACTUAL_NATIVE_AUTHENTICATION","licenseOverride",true,"paidCalls",0)));
    }

    /** SQL subjects are explicit fixtures; native provisioning and budget qualification are outside this test. */
    public void seedOrganization(String organization) throws Exception {
        NativeV1Contracts.nativeId(organization);
        sql("insert into \"LiteLLM_BudgetTable\"(budget_id,created_by,updated_by,updated_at) values('fixture-budget','fixture','fixture',now()); "+
            "insert into \"LiteLLM_OrganizationTable\"(organization_id,organization_alias,budget_id,models,created_by,updated_by,updated_at) values('"+organization+"','fixture','fixture-budget',array[]::text[],'fixture','fixture',now());");
    }
    public void seedTeam(String team,String organization,List<String> routes) throws Exception {
        var scope=new NativeModelAccessContract.TeamScope(team,organization,routes);assertFalse(scope.blocked());
        sql("insert into \"LiteLLM_TeamTable\"(team_id,organization_id,models,admins,members,members_with_roles,updated_at) values('"+team+"','"+organization+"',array['"+
            String.join("','",scope.routes())+"'],array[]::text[],array[]::text[],'[]',now());");
    }
    public char[] key(String organization,String team,String route) throws Exception {
        String user="dw-fixture-user-"+uuid();
        sql("insert into \"LiteLLM_UserTable\"(user_id,organization_id,models,user_role,teams) values('"+user+"','"+organization+"',array[]::text[],'internal_user',array['"+team+"']);");
        var spec=new NativeV1Contracts.KeySpecification(uuid(),uuid(),route,LiteLlmAdminAdapter.Protocol.RESPONSES,
            new NativeV1Contracts.KeyBinding(organization,user,team,List.of("dw-fixture-tag"),1,1));
        adapter.generate(spec,(key,material)->{var copy=material.clone();materials.add(copy);expiry.put(copy,key.expiresAt());});
        return materials.getLast();
    }
    public void request(char[] material,String route,boolean allowed) throws Exception {
        assertTrue(expiry.get(material).isAfter(Instant.now()),"A permission denial must not be explained by Key expiry");
        int before=observations().size();long start=System.nanoTime();
        var response=tls.client(null).send(HttpRequest.newBuilder(origin().resolve("/v1/responses"))
            .header("Authorization","Bearer "+new String(material)).header("Content-Type","application/json").timeout(Duration.ofSeconds(15))
            .POST(HttpRequest.BodyPublishers.ofString(JSON.write(Map.of("model",route,"input","explicit native authentication boundary fixture","stream",false))))
            .build(),HttpResponse.BodyHandlers.ofString());
        var after=observations();
        if(allowed){
            assertEquals(400,response.statusCode());assertTrue(response.body().contains(ACCEPTED),"Actual authentication must reach the rejecting admission fixture");
            assertEquals(before+1,after.size());assertEquals(route,after.getLast().get("route"));
            assertEquals(Boolean.TRUE,after.getLast().get("nativeAuthenticationCachePresent"));accepted++;
            assertEquals(Boolean.TRUE,after.getLast().get("explicitTestLicense"));
            assertEquals(activeProcessId,after.getLast().get("processId"));
        } else {
            assertTrue(Set.of(400,401,403).contains(response.statusCode()),"Expected native rejection, status="+response.statusCode());
            assertFalse(response.body().contains(ACCEPTED));assertEquals(before,after.size(),"A revoked native scope must not reach admission");
        }
        requests.add(Map.of("route",route,"expectedNativeAuthentication",allowed,"status",response.statusCode(),
            "processId",activeProcessId,"authenticationBoundaryReached",after.size()==before+1,"durationMs",Duration.ofNanos(System.nanoTime()-start).toMillis()));
    }
    public long writes() throws Exception {return writeObservations().size();}
    public void assertNoNativeSpend() throws Exception {
        var spend=spend();
        assertEquals("0",spend.get("nonZeroSpendRecords").toString());
        assertEquals("0",spend.get("successfulRecords").toString());
        assertEquals(0,dispatches());
    }
    private Map<?,?> spend() throws Exception {
        return JSON.read(sql("select json_build_object('records',count(*),'nonZeroSpendRecords',count(*) filter(where spend<>0),"+
            "'spend',coalesce(sum(spend),0)::text,'totalTokens',coalesce(sum(total_tokens),0),"+
            "'successfulRecords',count(*) filter(where status='success'),'statuses',coalesce(json_agg(distinct status),'[]'::json))::text from \"LiteLLM_SpendLogs\""),Map.class);
    }
    private int dispatches() throws Exception {
        var result=process.execInContainer("python","-c","import pathlib; p=pathlib.Path('/tmp/native-permission-sync-unexpected-dispatch.jsonl'); print(len(p.read_text().splitlines()) if p.exists() else 0)");
        assertEquals(0,result.getExitCode(),result.getStderr());return Integer.parseInt(result.getStdout().strip());
    }
    private List<Map<String,Object>> observations() throws Exception {return observations("authentication");}
    private List<Map<String,Object>> writeObservations() throws Exception {return observations("team-writes");}
    @SuppressWarnings("unchecked") private List<Map<String,Object>> observations(String name) throws Exception {
        if(!Set.of("authentication","team-writes").contains(name))throw new IllegalArgumentException();
        var result=process.execInContainer("python","-c","import pathlib; p=pathlib.Path('/tmp/native-permission-sync-"+name+".jsonl'); print(p.read_text() if p.exists() else '',end='')");
        assertEquals(0,result.getExitCode(),result.getStderr());
        return result.getStdout().lines().filter(line->!line.isBlank()).map(line->(Map<String,Object>)JSON.read(line,Map.class)).toList();
    }
    URI origin(){return URI.create("https://localhost:"+process.getMappedPort(4000));}
    private String sql(String statement) throws Exception {
        var result=postgres.execInContainer("psql","-U","native_permission_sync","-d","native_permission_sync","-v","ON_ERROR_STOP=1","-Atc",statement);
        assertEquals(0,result.getExitCode(),result.getStderr());return result.getStdout().strip();
    }
    private void verifyRuntime() throws Exception {
        var manifest=process.execInContainer("python","/app/daswork/verify-runtime.py");
        assertEquals(0,manifest.getExitCode());assertTrue(manifest.getStdout().contains("\"status\": \"PASS\""));
        var modules=process.execInContainer("python","-c","import hashlib,json,pathlib; print(json.dumps({p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in pathlib.Path('/opt/daswork-policy/daswork_native_policy').glob('*.py')}))");
        assertEquals(0,modules.getExitCode());var expected=new TreeMap<String,String>();
        try(var files=Files.list(Path.of("../../litellm-runtime/native-policy-v1/daswork_native_policy"))) {
            for(var path:files.filter(value->value.toString().endsWith(".py")).toList())
                expected.put(path.getFileName().toString(),HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(path))));
        }
        assertEquals(9,expected.size());assertEquals(expected,JSON.read(modules.getStdout().strip(),Map.class));
    }
    @Override public void close() throws Exception {
        try {
            if(process!=null && process.isRunning()){
                Files.createDirectories(artifacts);Files.writeString(artifacts.resolve("native.log"),process.getLogs());
                Files.writeString(artifacts.resolve("requests.json"),JSON.write(Map.ofEntries(Map.entry("requests",requests),Map.entry("acceptedAtFixture",accepted),Map.entry("modelDispatches",dispatches()),
                    Map.entry("authenticationObservations",observations()),Map.entry("nativeWrites",ready?writes():-1),
                    Map.entry("nativeAuthenticationSnapshots",authenticationSnapshots),Map.entry("explicitDatabaseOnlyModelChanges",databaseOnlyChanges),
                    Map.entry("nativeWriteObservations",writeObservations()),
                    Map.entry("nativeTeamDatabaseUpdates",ready?JSON.read(sql("select coalesce(json_agg(row_to_json(t) order by id),'[]'::json)::text from fixture.team_updates t"),List.class):List.of()),
                    Map.entry("nativeSpendObservation",ready?spend():Map.of()),
                    Map.entry("boundary","AUTHENTICATION_ONLY_NOT_SUCCESSFUL_CHAT_OR_MAIN"),Map.entry("fullFleetEffectiveness","UNVERIFIED"))));
            }
        } finally {
            materials.forEach(material->Arrays.fill(material,'\0'));
            if(transport!=null)transport.close();
            try {if(process!=null)process.close();}finally{try{postgres.close();}finally{try{tls.close();}finally{network.close();}}}
        }
    }
    private static String uuid(){return UUID.randomUUID().toString();}
}
