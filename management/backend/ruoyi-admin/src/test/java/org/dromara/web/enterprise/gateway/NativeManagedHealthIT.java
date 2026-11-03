package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.deployment.DeploymentTestTls;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.AiCatalogPolicy;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.Network;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.images.builder.Transferable;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;

import java.net.URI;
import java.nio.file.*;
import java.security.MessageDigest;
import java.security.cert.*;
import java.time.*;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

/** Real pinned native /health and PostgreSQL, with a local HTTPS provider. No paid supplier or license mock. */
@Tag("integration")
@EnabledIfSystemProperty(named="daswork.native.current-health",matches="true")
class NativeManagedHealthIT {
    private static final AiJson JSON=new AiJson(JsonMapper.builder().build());
    @Test void nativeTargetedHealthTracksSameDeploymentEditsAndCachedModeCannotPass() throws Exception {
        String image=System.getProperty("daswork.native.health-image",""),imageId=System.getProperty("daswork.native.health-image-id","");
        assertFalse(image.isBlank());assertTrue(imageId.matches("sha256:[0-9a-f]{64}"));
        String password=uuid(),master="sk-"+uuid(),salt=uuid();
        try(var network=Network.newNetwork();var tls=new DeploymentTestTls();var database=postgres(network,password)){
            database.start();upstreamCertificate(tls);
            String pin;try(var input=Files.newInputStream(tls.root.resolve("server.crt"))){pin=GatewayServiceIdentity.fingerprint((X509Certificate)CertificateFactory.getInstance("X.509").generateCertificate(input));}
            var initial=spec(99801,"health-healthy");
            for(boolean cached:List.of(false,true)){
                Path config=tls.root.resolve("health-"+cached+".yaml"),proof=tls.root.resolve("health-proof.json");
                Files.writeString(config,"model_list: []\ngeneral_settings:\n  background_health_checks: "+cached+"\n  health_check_interval: 3600\nlitellm_settings:\n  num_retries: 0\n  telemetry: false\n");
                Files.writeString(proof,JSON.write(Map.of("schemaVersion",1,"kind","DASWORK_NATIVE_CONTENT_PROOF_KEYS_V1","keys",Map.of("fixture",Base64.getEncoder().encodeToString(new byte[32])))));
                try(var process=process(network,image,password,master,salt,pin,tls,config,proof)){
                    process.start();assertEquals(imageId,process.getDockerClient().inspectContainerCmd(process.getContainerId()).exec().getImageId());verifyRuntime(process);
                    try(var transport=new LiteLlmAdminAdapter(URI.create("https://localhost:"+process.getMappedPort(4000)),tls.client(null).sslContext(),pin,master.toCharArray(),JSON)){
                        var models=new NativeModelApiAdapter(transport,JSON,new AiCatalogPolicy("api.provider.test","CNY"),Clock.systemUTC());
                        var health=new NativeModelHealthApiAdapter(transport,models,Clock.systemUTC());
                        if(cached){
                            int before=calls(process,"health-healthy");var response=transport.exchange("GET","/health?model_id="+initial.identity().deploymentId(),null);
                            try{assertEquals(409,response.status());assertEquals("NATIVE_MODEL_HEALTH_LIVE_UNAVAILABLE",transport.decode(response.body()).get("error"));}
                            finally{Arrays.fill(response.body(),(byte)0);}
                            var saved=initial;assertEquals("NATIVE_MODEL_HEALTH_UNVERIFIED",assertThrows(EnterpriseException.class,()->health.check(saved)).code());
                            assertEquals(before,calls(process,"health-healthy"));
                            proof("BACKGROUND_CACHE_REFUSED",Map.of("additionalProviderCalls",0));
                        }else{
                            install(transport,models,initial);var unrelated=spec(99802,"health-unrelated");install(transport,models,unrelated);
                            var first=health.check(initial);assertEquals("PASSED",first.state(),()->healthError(database));assertEquals(1,calls(process,"health-healthy"));assertEquals(0,calls(process,"health-unrelated"));
                            var rejected=edit(initial,"health-reject");models.updateManaged(rejected);
                            var previous=initial;assertThrows(EnterpriseException.class,()->health.check(previous));assertEquals(1,calls(process,"health-healthy"));
                            var failure=health.check(rejected);assertEquals("FAILED",failure.state());assertEquals("NATIVE_MODEL_ENDPOINT_UNHEALTHY",failure.errorCode());
                            assertFalse(failure.toString().contains("synthetic credential"));assertEquals(1,calls(process,"health-reject"));assertEquals(0,calls(process,"health-unrelated"));
                            var restored=edit(rejected,"health-healthy");models.updateManaged(restored);assertEquals("PASSED",health.check(restored).state());
                            assertEquals(2,calls(process,"health-healthy"));assertEquals(0,calls(process,"health-unrelated"));
                            // Keep the final spec for the second process, which loads these same native objects.
                            initial=restored;
                            var malformed=transport.exchange("GET","/health",null);try{assertEquals(400,malformed.status());}finally{Arrays.fill(malformed.body(),(byte)0);}
                            var unlicensed=transport.exchange("POST","/organization/new","{\"organization_alias\":\"health-unlicensed\"}");try{assertEquals(403,unlicensed.status());}finally{Arrays.fill(unlicensed.body(),(byte)0);}
                            proof("LIVE_TARGETED_CONFIGURATION",Map.of("sameDeployment",true,"providerCalls",3,"unrelatedProviderCalls",0,"states",List.of("PASSED","FAILED","PASSED")));
                        }
                    }finally{
                        Path logs=Path.of("target/native-managed-health");Files.createDirectories(logs);Files.writeString(logs.resolve("native-cached-"+cached+".log"),process.getLogs());
                    }
                }
            }
        }
    }
    private static void install(LiteLlmAdminAdapter transport,NativeModelApiAdapter models,NativeModelApiAdapter.ManagedSpecification spec){
        new NativeCredentialApiAdapter(transport,JSON,Clock.systemUTC()).saveApiKey(spec.credential(),"native-price-fixture".toCharArray());models.createManaged(spec);models.observeManaged(spec);
    }
    private static NativeModelApiAdapter.ManagedSpecification spec(long id,String upstream){return new NativeModelApiAdapter.ManagedSpecification(
        new NativeModelApiAdapter.ManagedIdentity(id,uuid(),"dw-model-"+id),1,uuid(),"https://api.provider.test/v1","openai/"+upstream,
        NativeCredentialApiAdapter.ManagedReference.forProvider(id),NativeModelPricing.resolve(new NativeModelPricing.Edit("CNY",Map.of()),Map.of()));}
    private static NativeModelApiAdapter.ManagedSpecification edit(NativeModelApiAdapter.ManagedSpecification old,String upstream){return new NativeModelApiAdapter.ManagedSpecification(
        old.identity(),1,uuid(),old.apiBase(),"openai/"+upstream,old.credential(),old.pricing());}
    private static int calls(GenericContainer<?> process,String upstream){return (int)process.getLogs().lines().filter(line->line.equals("DASWORK_SYNTHETIC_USAGE_MODEL \""+upstream+"\"")).count();}
    private static String healthError(GenericContainer<?> database){try{
        var error=database.execInContainer("psql","-U","native_health","-d","native_health","-Atc","select left(split_part(error_message,E'\\n',1),400) from \"LiteLLM_HealthCheckTable\" order by checked_at desc limit 1");
        return "Synthetic native health failure: "+error.getStdout().strip().replace("native-price-fixture","[fixture]");
    }catch(Exception failure){return "Native health diagnostic unavailable";}}
    private static void proof(String scenario,Map<String,?> values){System.out.println("DASWORK_NATIVE_HEALTH "+JSON.write(Map.of("scenario",scenario,"evidence",values,"formalAcceptance",false)));}
    private static GenericContainer<?> postgres(Network network,String password){return new GenericContainer<>("postgres:17-alpine").withNetwork(network).withNetworkAliases("native-health-postgres")
        .withEnv("POSTGRES_DB","native_health").withEnv("POSTGRES_USER","native_health").withEnv("POSTGRES_PASSWORD",password)
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));}
    private static GenericContainer<?> process(Network network,String image,String password,String master,String salt,String pin,DeploymentTestTls tls,Path config,Path proof) throws Exception {
        var result=new GenericContainer<>(image).withImagePullPolicy(ignored->false).withNetwork(network).withExposedPorts(4000).withExtraHost("api.provider.test","127.0.0.1")
            .withCreateContainerCmdModifier(c->c.getHostConfig().withPortBindings(new com.github.dockerjava.api.model.PortBinding(com.github.dockerjava.api.model.Ports.Binding.bindIpAndPort("127.0.0.1",0),new com.github.dockerjava.api.model.ExposedPort(4000))))
            .withCreateContainerCmdModifier(c->c.withEntrypoint("sh","-c","python /tests/upstream.py & prisma db push --schema=/app/schema.prisma --skip-generate && exec /app/.venv/bin/python -m uvicorn daswork_native_policy.app:create_app --factory \"$@\"","--"))
            .withEnv("DATABASE_URL","postgresql://native_health:"+password+"@native-health-postgres:5432/native_health")
            .withEnv("STORE_MODEL_IN_DB","True").withEnv("CONFIG_FILE_PATH","/fixture/config.yaml").withEnv("LITELLM_MASTER_KEY",master).withEnv("LITELLM_SALT_KEY",salt)
            .withEnv("LITELLM_LOCAL_MODEL_COST_MAP","True").withEnv("LITELLM_TELEMETRY","False").withEnv("SSL_CERT_FILE","/tests/upstream.crt")
            .withEnv("DASWORK_NATIVE_CONTENT_PROOF_FILE","/fixture/content-proof.json").withEnv("DASWORK_NATIVE_CONTROL_ORIGIN","https://localhost:4000")
            .withEnv("DASWORK_NATIVE_CONTROL_CERTIFICATE_SHA256",pin).withEnv("DASWORK_NATIVE_CONTROL_CA_FILE","/fixture/ca.crt")
            .withEnv("DASWORK_NATIVE_CONTROL_CLIENT_CERTIFICATE_FILE","/fixture/worker.crt").withEnv("DASWORK_NATIVE_CONTROL_CLIENT_KEY_FILE","/fixture/worker.key")
            .withCopyToContainer(MountableFile.forHostPath(config),"/fixture/config.yaml").withCopyToContainer(Transferable.of(Files.readAllBytes(proof),0600),"/fixture/content-proof.json")
            .withCopyToContainer(MountableFile.forClasspathResource("enterprise/litellm-pricing-upstream.py"),"/tests/upstream.py")
            .withCommand("--host","0.0.0.0","--port","4000","--lifespan","on","--ssl-keyfile","/fixture/server.key","--ssl-certfile","/fixture/server.crt")
            .waitingFor(Wait.forLogMessage(".*Application startup complete.*\\n",1).withStartupTimeout(Duration.ofMinutes(3)));
        for(String name:List.of("server.key","server.crt","ca.crt","worker.crt","worker.key"))result.withCopyToContainer(MountableFile.forHostPath(tls.root.resolve(name)),"/fixture/"+name);
        for(String name:List.of("upstream.crt","upstream.key"))result.withCopyToContainer(MountableFile.forHostPath(tls.root.resolve(name)),"/tests/"+name);
        return result;
    }
    private static void verifyRuntime(GenericContainer<?> process) throws Exception {
        var manifest=process.execInContainer("python","/app/daswork/verify-runtime.py","--expect","/app/daswork/build-manifest.json");assertEquals(0,manifest.getExitCode());
        var modules=process.execInContainer("python","-c","import hashlib,json,pathlib; print(json.dumps({p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in pathlib.Path('/opt/daswork-policy/daswork_native_policy').glob('*.py')}))");assertEquals(0,modules.getExitCode());
        var expected=new TreeMap<String,String>();try(var files=Files.list(Path.of("../../litellm-runtime/native-policy-v1/daswork_native_policy"))){for(var path:files.filter(p->p.toString().endsWith(".py")).toList())expected.put(path.getFileName().toString(),HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(path))));}
        assertEquals(expected,JSON.read(modules.getStdout().strip(),Map.class));
    }
    private static void upstreamCertificate(DeploymentTestTls tls) throws Exception {
        var process=new ProcessBuilder("openssl","req","-x509","-newkey","rsa:2048","-nodes","-keyout","upstream.key","-out","upstream.crt","-subj","/CN=api.provider.test","-days","1","-addext","subjectAltName=DNS:api.provider.test").directory(tls.root.toFile()).redirectErrorStream(true).redirectOutput(ProcessBuilder.Redirect.DISCARD).start();assertEquals(0,process.waitFor());
    }
    private static String uuid(){return UUID.randomUUID().toString();}
}
