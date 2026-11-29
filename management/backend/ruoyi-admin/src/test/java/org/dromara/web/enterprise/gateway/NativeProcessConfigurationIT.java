package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.deployment.DeploymentTestTls;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.AiCatalogPolicy;
import org.junit.jupiter.api.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.Network;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.images.builder.Transferable;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;

import java.math.BigDecimal;
import java.net.URI;
import java.nio.file.*;
import java.security.MessageDigest;
import java.security.cert.*;
import java.time.*;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

/** Real Java/native HTTPS for DB model writes, native pricing and credential management.
 * Tariffs and secrets are synthetic. No inference, license mock, complete fleet or production qualification. */
@Tag("integration")
@org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="daswork.native.configuration",matches="true")
class NativeProcessConfigurationIT {
    private static final AiJson JSON=new AiJson(JsonMapper.builder().build());

    @Test void currentDateWritesRetainNativeAuthenticationWithoutCapabilityEndpoint() throws Exception {
        String image=System.getProperty("daswork.native.configuration-image",""),imageId=System.getProperty("daswork.native.configuration-image-id","");
        assertFalse(image.isBlank());assertTrue(imageId.matches("sha256:[0-9a-f]{64}"));
        String password=uuid(),master="sk-"+uuid();
        try(var network=Network.newNetwork();var tls=new DeploymentTestTls();var database=postgres(network,password)){
            database.start();Path config=tls.root.resolve("date-capability.yaml");
            Files.writeString(config,"model_list: []\ngeneral_settings: {}\n");
            String pin;try(var input=Files.newInputStream(tls.root.resolve("server.crt"))){pin=GatewayServiceIdentity.fingerprint((X509Certificate)CertificateFactory.getInstance("X.509").generateCertificate(input));}
            try(var process=process(network,image,password,master,uuid(),tls,config,0)){
                process.start();assertEquals(imageId,process.getDockerClient().inspectContainerCmd(process.getContainerId()).exec().getImageId());verifyRuntime(process);
                try(var transport=new LiteLlmAdminAdapter(URI.create("https://localhost:"+process.getMappedPort(4000)),tls.client(null).sslContext(),pin,master.toCharArray(),JSON)){
                    var retired=transport.exchange("POST","/daswork/native-process:pricing-extensions","{}");
                    try{assertEquals(404,retired.status());}finally{Arrays.fill(retired.body(),(byte)0);}
                    var models=new NativeModelApiAdapter(transport,JSON,new AiCatalogPolicy("offline-contract.invalid","CNY"),Clock.systemUTC(),true);
                    var observations=new NativeModelCostApiAdapter(transport,Clock.systemUTC());
                    assertEquals(true,models.pricingSchema().get("offPeakDatesSupported"));
                    var pricing=NativeModelPricing.resolve(new NativeModelPricing.Edit("CNY",Map.of("off_peak_pricing",
                        new NativeModelPricing.Change(NativeModelPricing.Action.SET,NativeModelPricing.Unit.NATIVE,null,
                            Map.of("input_cost_per_token","0.000001","weekday_timezone","UTC","off_peak_dates",List.of("2026-10-31"))))),Map.of());
                    var spec=new NativeModelApiAdapter.ManagedSpecification(new NativeModelApiAdapter.ManagedIdentity(99701,uuid(),"dw-model-99701"),1,uuid(),
                        "https://offline-contract.invalid/v1","openai/date-capability",NativeCredentialApiAdapter.ManagedReference.forProvider(99701),pricing);
                    new NativeCredentialApiAdapter(transport,JSON,Clock.systemUTC()).saveApiKey(spec.credential(),"offline-date-fixture".toCharArray());
                    models.createManaged(spec);
                    models.updateManaged(spec);
                    var observed=observations.observeManaged(spec);
                    assertEquals(List.of("2026-10-31"),((Map<?,?>)observed.overrides().get("off_peak_pricing")).get("off_peak_dates"));
                    var unlicensed=transport.exchange("POST","/organization/new","{\"organization_alias\":\"unlicensed-date-capability\"}");
                    try{assertEquals(403,unlicensed.status());}finally{Arrays.fill(unlicensed.body(),(byte)0);}
                    System.out.println("DASWORK_CURRENT_DATE_CAPABILITY "+JSON.write(Map.of("supported",true,"nativeAuthenticationRetained",true,"inferenceCalls",0,"formalCnyAcceptance",false)));
                }
            }
        }
    }

    @Test void actualDirectCredentialSaveCreatesThenOverwritesTheSameNativeObjectWithoutContentProof() throws Exception {
        String image=System.getProperty("daswork.native.configuration-image","");String imageId=System.getProperty("daswork.native.configuration-image-id","");
        assertFalse(image.isBlank());assertTrue(imageId.matches("sha256:[0-9a-f]{64}"));
        String password=uuid(),master="sk-"+uuid(),salt=uuid();var ref=NativeCredentialApiAdapter.ManagedReference.forProvider(905);
        try(var network=Network.newNetwork();var tls=new DeploymentTestTls();var database=postgres(network,password)){
            database.start();Path config=tls.root.resolve("direct.yaml");
            Files.writeString(config,"model_list: []\ngeneral_settings: {}\n");
            String pin;try(var input=Files.newInputStream(tls.root.resolve("server.crt"))){pin=GatewayServiceIdentity.fingerprint((X509Certificate)CertificateFactory.getInstance("X.509").generateCertificate(input));}
            int port=0;
            for(int lifetime=0;lifetime<2;lifetime++){
                try(var nativeProcess=process(network,image,password,master,salt,tls,config,port)){
                    nativeProcess.start();port=nativeProcess.getMappedPort(4000);
                    assertEquals(imageId,nativeProcess.getDockerClient().inspectContainerCmd(nativeProcess.getContainerId()).exec().getImageId());verifyRuntime(nativeProcess);
                    try(var transport=new LiteLlmAdminAdapter(URI.create("https://localhost:"+port),tls.client(null).sslContext(),pin,master.toCharArray(),JSON)){
                        var credentials=new NativeCredentialApiAdapter(transport,JSON,Clock.systemUTC());
                        char[] material=("synthetic-direct-"+lifetime+"-"+uuid()).toCharArray();
                        try{
                            assertEquals(ref,credentials.saveApiKey(ref,material).reference());
                            // Native hydration resolves the actual saved value, in memory only, with no value printed.
                            var verification=nativeProcess.execInContainer("python","-c","""
                                import asyncio
                                from prisma import Prisma
                                from litellm.proxy.common_utils.encrypt_decrypt_utils import decrypt_value_helper
                                async def check():
                                    db=Prisma()
                                    await db.connect()
                                    row=await db.litellm_credentialstable.find_unique(where={'credential_name':'%s'})
                                    assert row is not None
                                    assert decrypt_value_helper(row.credential_values['api_key'],key='api_key') == '%s'
                                    assert await db.litellm_credentialstable.count() == 1
                                    await db.disconnect()
                                asyncio.run(check())
                                """.formatted(ref.name(),new String(material)));
                            assertEquals(0,verification.getExitCode(),"Native encrypted DB credential must match the synthetic input");
                        }finally{Arrays.fill(material,'\0');}
                        var current=credentials.inspect(ref);assertEquals(ref,current.reference());
                        // The native GET reads only the current worker list, not the authoritative DB verified above.
                        assertEquals(current.present()?List.of("api_key"):List.of(),current.nativeFieldNames());
                        System.out.println("Direct credential fixture lifetime="+lifetime+", workerLocalPresence="+(current.present()?"PRESENT":"ABSENT"));
                    }
                }
            }
        }
    }

    @Test void actualDbModelsRetainNativePricesAcrossReloadAndRestart() throws Exception {
        String image=System.getProperty("daswork.native.configuration-image","");
        String imageId=System.getProperty("daswork.native.configuration-image-id","");
        assertFalse(image.isBlank(),"Provide the explicitly built current native policy image");
        assertTrue(imageId.matches("sha256:[0-9a-f]{64}"),"Freeze its actual local image ID");
        String password=UUID.randomUUID().toString(),master="sk-"+UUID.randomUUID();
        String salt=uuid();
        var credential=new NativeCredentialApiAdapter.Reference(902,1,uuid(),uuid());
        char[] secret=("synthetic-offline-"+uuid()).toCharArray();
        try(var network=Network.newNetwork();
            var tls=new DeploymentTestTls();var postgres=postgres(network,password)) {
            postgres.start();
            Path config=tls.root.resolve("configuration.yaml");
            Files.writeString(config,"model_list: []\ngeneral_settings: {}\n");
            String pin;
            try(var input=Files.newInputStream(tls.root.resolve("server.crt"))) {
                pin=GatewayServiceIdentity.fingerprint((X509Certificate)CertificateFactory.getInstance("X.509").generateCertificate(input));
            }
            var candidates=new ArrayList<NativeModelApiAdapter.Specification>();
            for(int price=1;price<=2;price++) {
                var identity=new NativeModelApiAdapter.Identity(902,1,price,uuid(),uuid(),uuid());
                var rates=Map.of("input_cost_per_token",new BigDecimal(price==1?"0.000002":"0.000004"),
                    "output_cost_per_token",new BigDecimal(price==1?"0.000008":"0.000016"),
                    "cache_read_input_token_cost",new BigDecimal("0.00000004"));
                var offPeak=new LinkedHashMap<String,Object>(Map.of(
                        "input_cost_per_token",new BigDecimal("0.000001"),"output_cost_per_token",new BigDecimal("0.000004"),
                        "cache_read_input_token_cost",new BigDecimal("0.00000002"),"weekday_timezone","Asia/Shanghai",
                        "windows",List.of(Map.of("hours_utc",List.of("00:00-00:00"),"weekdays",List.of(1)))));
                offPeak.put("off_peak_dates",List.of("2026-10-01"));
                var cost=new NativeModelApiAdapter.CostConfiguration(NativeCostSchema.CATALOG_ID,NativeCostSchema.CATALOG_VERSION,
                    NativeCostSchema.CATALOG_SHA256,"CNY",rates,price==1?offPeak:Map.of());
                candidates.add(new NativeModelApiAdapter.Specification(identity,1,AiCatalogPolicy.PROTOCOL,
                    "https://offline-contract.invalid/v1","openai/daswork-offline-configuration",credential,cost));
            }
            int port=0;var initialPricing=new ArrayList<Map<String,Object>>();
            for(int attempt=0;attempt<2;attempt++) {
                try(var nativeProcess=process(network,image,password,master,salt,tls,config,port)) {
                    nativeProcess.start();port=nativeProcess.getMappedPort(4000);
                    try(var transport=new LiteLlmAdminAdapter(URI.create("https://localhost:"+port),tls.client(null).sslContext(),pin,master.toCharArray(),JSON)) {
                        assertEquals(imageId,nativeProcess.getDockerClient().inspectContainerCmd(nativeProcess.getContainerId()).exec().getImageId());
                        verifyRuntime(nativeProcess);
                        var credentials=new NativeCredentialApiAdapter(transport,JSON,Clock.systemUTC());
                        var models=new NativeModelApiAdapter(transport,JSON,new AiCatalogPolicy("offline-contract.invalid","CNY"),Clock.systemUTC(),true);
                        var observations=new NativeModelCostApiAdapter(transport,Clock.systemUTC());
                        if(attempt==0) {
                            credentials.createApiKey(credential,secret);
                            for(var candidate:candidates)assertEquals(candidate.identity(),models.create(candidate).identity());
                        }
                        assertTrue(credentials.lookup(credential).isPresent());
                        for(int index=0;index<candidates.size();index++) {
                            var candidate=candidates.get(index);
                            assertEquals(candidate.identity(),models.lookup(candidate).identity());
                            var pricing=observations.observe(candidate).pricing();
                            assertEquals(candidate.cost().pricing(),pricing);
                            if(attempt==0)initialPricing.add(pricing);else assertEquals(initialPricing.get(index),pricing);
                        }
                        assertNotEquals(initialPricing.getFirst(),initialPricing.getLast());
                        var reload=transport.exchange("POST","/reload/model_cost_map","{}");
                        try{assertEquals(200,reload.status());assertEquals("success",transport.decode(reload.body()).get("status"));}
                        finally{Arrays.fill(reload.body(),(byte)0);}
                        for(int index=0;index<candidates.size();index++)
                            assertEquals(initialPricing.get(index),observations.observe(candidates.get(index)).pricing());
                        nativeProcess.copyFileToContainer(Transferable.of(Files.readAllBytes(Path.of("../../testing/native-source-contract/check-late-cost.py"))),"/fixture/check-late-cost.py");
                        nativeProcess.copyFileToContainer(Transferable.of(NativeCostSchema.writeValues(initialPricing.getFirst()).getBytes(java.nio.charset.StandardCharsets.UTF_8)),"/fixture/observed-pricing.json");
                        var delayed=nativeProcess.execInContainer("/app/.venv/bin/python","/fixture/check-late-cost.py","--pricing","/fixture/observed-pricing.json");
                        Path proofLogs=proofLogs();Files.createDirectories(proofLogs);
                        assertEquals(0,delayed.getExitCode(),delayed.getStdout()+delayed.getStderr());
                        assertTrue(delayed.getStdout().contains("DASWORK_LATE_COST_PROBE"));
                        nativeProcess.copyFileToContainer(Transferable.of(Files.readAllBytes(Path.of("../../testing/native-source-contract/check-off-peak-dates.py"))),"/fixture/check-off-peak-dates.py");
                        var dates=nativeProcess.execInContainer("/app/.venv/bin/python","/fixture/check-off-peak-dates.py","--expect","patched",
                            "--manifest","/app/daswork/runtime-patch-manifest.json","--pricing","/fixture/observed-pricing.json");
                        assertEquals(0,dates.getExitCode(),dates.getStdout()+dates.getStderr());
                        if(attempt==1) {
                            var first=candidates.getFirst();models.delete(first);
                            var afterDelete=transport.exchange("POST","/reload/model_cost_map","{}");
                            try{assertEquals(200,afterDelete.status());assertEquals("success",transport.decode(afterDelete.body()).get("status"));}
                            finally{Arrays.fill(afterDelete.body(),(byte)0);}
                            assertEquals("NOT_VISIBLE",models.observeDeletion(first).visibility());
                            var deletedCost=transport.exchange("GET","/utils/model_info?model="+first.identity().deploymentId(),null);
                            try{assertEquals(404,deletedCost.status());}
                            finally{Arrays.fill(deletedCost.body(),(byte)0);}
                            assertEquals(initialPricing.getLast(),observations.observe(candidates.getLast()).pricing());
                        }
                        var unlicensed=transport.exchange("POST","/organization/new","{\"organization_alias\":\"unlicensed-test\"}");
                        try{assertEquals(403,unlicensed.status());}finally{Arrays.fill(unlicensed.body(),(byte)0);}
                        var spend=postgres.execInContainer("psql","-U","native_configuration","-d","native_configuration","-Atc",
                            "select count(*) from \"LiteLLM_SpendLogs\"");
                        assertEquals(0,spend.getExitCode());assertEquals("0",spend.getStdout().strip());
                    }finally {
                        Path logs=proofLogs();Files.createDirectories(logs);
                        Files.writeString(logs.resolve("native-"+attempt+".log"),nativeProcess.getLogs());
                    }
                }
            }
        }finally{Arrays.fill(secret,'\0');}
    }

    private static Path proofLogs(){return Path.of("target/native-process-configuration");}

    private static GenericContainer<?> postgres(Network network,String password) {
        return new GenericContainer<>("postgres:17-alpine").withNetwork(network).withNetworkAliases("configuration-postgres")
            .withEnv("POSTGRES_DB","native_configuration").withEnv("POSTGRES_USER","native_configuration")
            .withEnv("POSTGRES_PASSWORD",password).waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    }
    private static GenericContainer<?> process(Network network,String image,String password,String master,String salt,
        DeploymentTestTls tls,Path config,int port) throws Exception {
        var result=new GenericContainer<>(image).withImagePullPolicy(ignored->false).withNetwork(network).withExposedPorts(4000)
            .withCreateContainerCmdModifier(c->c.getHostConfig().withPortBindings(new com.github.dockerjava.api.model.PortBinding(
                com.github.dockerjava.api.model.Ports.Binding.bindIpAndPort("127.0.0.1",port),new com.github.dockerjava.api.model.ExposedPort(4000))))
            .withCreateContainerCmdModifier(c->c.withEntrypoint("sh","-c","prisma db push --schema=/app/schema.prisma --skip-generate && exec /app/.venv/bin/python -m uvicorn daswork_native_policy.app:create_app --factory \"$@\"","--"))
            .withEnv("DATABASE_URL","postgresql://native_configuration:"+password+"@configuration-postgres:5432/native_configuration")
            .withEnv("STORE_MODEL_IN_DB","True").withEnv("CONFIG_FILE_PATH","/fixture/config.yaml")
            .withEnv("LITELLM_MASTER_KEY",master).withEnv("LITELLM_SALT_KEY",salt)
            .withEnv("LITELLM_LOCAL_MODEL_COST_MAP","True").withEnv("LITELLM_TELEMETRY","False")
            .withEnv("DASWORK_NATIVE_CONTROL_ORIGIN","https://localhost:4000")
            .withEnv("DASWORK_NATIVE_CONTROL_CA_FILE","/fixture/ca.crt")
            .withCopyToContainer(MountableFile.forHostPath(config),"/fixture/config.yaml")
            .withCommand("--host","0.0.0.0","--port","4000","--lifespan","on","--ssl-keyfile","/fixture/server.key","--ssl-certfile","/fixture/server.crt")
            .waitingFor(Wait.forLogMessage(".*Application startup complete.*\\n",1).withStartupTimeout(Duration.ofMinutes(3)));
        for(String name:List.of("server.key","server.crt","ca.crt"))
            result.withCopyToContainer(MountableFile.forHostPath(tls.root.resolve(name)),"/fixture/"+name);
        return result;
    }
    private static void verifyRuntime(GenericContainer<?> process) throws Exception {
        var manifest=process.execInContainer("python","/app/daswork/verify-runtime.py");
        assertEquals(0,manifest.getExitCode());assertTrue(manifest.getStdout().contains("\"status\": \"PASS\""));
        var modules=process.execInContainer("python","-c","import hashlib,json,pathlib; print(json.dumps({p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in pathlib.Path('/opt/daswork-policy/daswork_native_policy').glob('*.py')}))");
        assertEquals(0,modules.getExitCode());var expected=new TreeMap<String,String>();
        try(var files=Files.list(Path.of("../../litellm-runtime/native-policy-v1/daswork_native_policy"))) {
            for(var path:files.filter(value->value.toString().endsWith(".py")).toList())
                expected.put(path.getFileName().toString(),HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(path))));
        }
        assertEquals(expected,JSON.read(modules.getStdout().strip(),Map.class));
    }
    private static String uuid(){return UUID.randomUUID().toString();}
}
