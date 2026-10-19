package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.deployment.DeploymentTestTls;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;
import java.net.URI;
import java.nio.file.*;
import java.security.MessageDigest;
import java.security.cert.*;
import java.time.Duration;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

/** Actual fixed native ASGI image, Java pinned TLS and isolated control-plane PG journal.
 * No native database, Provider, business Key, fleet authority or outbound Main/control acceptance is claimed. */
@Tag("integration")
@org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="daswork.native.process",matches="true")
class NativeProcessControlIT {
    private static final AiJson JSON=new AiJson(JsonMapper.builder().build());
    @Test void actualProcessQuiescenceIsOneWayAndCannotBeReusedAfterRestart() throws Exception {
        String image=System.getProperty("daswork.native.process-image","");assertFalse(image.isBlank(),"Provide an explicitly built and frozen local image");
        String master="sk-"+UUID.randomUUID();String password=UUID.randomUUID().toString();
        try(var postgres=journalPostgres(password);var tls=new DeploymentTestTls()){
            postgres.start();
            var dataSource=new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/native_process_control","native_process_control",password);
            var jdbc=new JdbcTemplate(dataSource);
            var store=new EnterpriseStore(jdbc,new DataSourceTransactionManager(dataSource),new CommandDigest(JsonMapper.builder().build(),"fixture","fixture:"+Base64.getEncoder().encodeToString(new byte[32])));
            var journal=new NativeProcessQuiescenceRepository(store);
            NativeProcessQuiescenceRepository.Intent original=null;int hostPort=0;
            Path config=tls.root.resolve("process-config.yaml");Files.writeString(config,"model_list: []\ngeneral_settings: {}\n");
            String pin;try(var input=Files.newInputStream(tls.root.resolve("server.crt"))){pin=GatewayServiceIdentity.fingerprint((X509Certificate)CertificateFactory.getInstance("X.509").generateCertificate(input));}
            for(int attempt=0;attempt<2;attempt++){
                try(var nativeProcess=container(image,tls,master,pin,config,hostPort)){
                    nativeProcess.start();
                    hostPort=nativeProcess.getMappedPort(4000);
                    try {
                        assertEquals("v1",nativeProcess.getDockerClient().inspectContainerCmd(nativeProcess.getContainerId()).exec().getConfig().getLabels().get("org.daswork.native-process-control"));
                        var manifest=nativeProcess.execInContainer("python","/app/daswork/verify-runtime.py","--expect","/app/daswork/build-manifest.json");
                        assertEquals(0,manifest.getExitCode());assertTrue(manifest.getStdout().contains("\"status\": \"PASS\""));
                        var versions=nativeProcess.execInContainer("python","-c","import importlib.metadata as m; print(m.version('litellm')); print(m.version('litellm-enterprise'))");
                        assertEquals(0,versions.getExitCode());assertEquals("1.106.0\n0.1.76",versions.getStdout().strip());
                        var identity=nativeProcess.execInContainer("python","-c","""
                            import hashlib,json,pathlib
                            root=pathlib.Path('/opt/daswork-policy/daswork_native_policy')
                            print(json.dumps({p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in root.glob('*.py')}))
                            """);
                        assertEquals(0,identity.getExitCode());var installed=JSON.read(identity.getStdout().strip(),Map.class);
                        Path source=Path.of("../../litellm-runtime/native-policy-v1/daswork_native_policy");
                        try(var files=Files.list(source)){
                            var expected=new TreeMap<String,String>();
                            for(var p:files.filter(p->p.toString().endsWith(".py")).toList())expected.put(p.getFileName().toString(),HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(p))));
                            assertEquals(expected,installed,"The actual image must carry this exact source");
                        }
                        try(var transport=transport(nativeProcess,tls,pin,master)){
                            var adapter=new NativeProcessApiAdapter(transport);var processIdentity=adapter.inspect();var live=processIdentity.observation();
                            assertTrue(processIdentity.namespacePid()>0);
                            assertTrue(processIdentity.hostStartTicks()>0);
                            var namespace=nativeProcess.execInContainer("python","-c","import os; print(os.readlink('/proc/self/ns/pid'))");
                            assertEquals(0,namespace.getExitCode());
                            assertEquals("pid:["+processIdentity.pidNamespaceInode()+"]",namespace.getStdout().strip());
                            assertEquals("ACCEPTING",live.state());assertFalse(live.handlerDrained());assertNull(live.quiesceId());
                            if(attempt==0){
                                String previous=live.processId();
                                var first=new NativeProcessQuiescenceService(journal,adapter).begin(previous);original=first.intent();
                                assertEquals("ACK",first.facts().getFirst().kind());var stopped=first.facts().getFirst().observation();
                                assertTrue(stopped.handlerDrained());assertEquals(original.quiesceId(),stopped.quiesceId());
                                assertEquals(original.quiesceId(),new JdbcTemplate(dataSource).queryForObject("select quiesce_id::text from enterprise_ai_native_process_quiesce",String.class));
                                var replay=new NativeProcessQuiescenceService(new NativeProcessQuiescenceRepository(store),adapter).begin(previous);
                                assertEquals(original,replay.intent());assertEquals(1,replay.facts().stream().filter(f->f.kind().equals("ACK")).count());
                                assertEquals("OBSERVATION",replay.facts().getLast().kind());
                                assertEquals(stopped.processId(),adapter.observe(previous).processId());assertEquals(original.quiesceId(),adapter.observe(previous).quiesceId());
                                var wrong=assertThrows(EnterpriseException.class,()->adapter.quiesce(previous,UUID.randomUUID().toString()));assertEquals("NATIVE_PROCESS_RESULT_UNKNOWN",wrong.code());
                                for(String path:List.of("/v1/responses","/model/new","/credentials","/key/generate"))
                                    assertEquals(503,transport.exchange("POST",path,"{}").status(),path);
                                assertEquals(200,transport.exchange("GET","/health/liveliness",null).status());
                                // Management is still subject to native auth and actual native endpoint semantics.
                                assertEquals(200,transport.exchange("GET","/model/info",null).status());
                            }else{
                                var saved=Objects.requireNonNull(original);assertNotEquals(saved.processId(),live.processId());
                                assertEquals(saved.channelDigest(),adapter.channelDigest(),"Restart must keep the same pinned endpoint for this check");
                                var service=new NativeProcessQuiescenceService(new NativeProcessQuiescenceRepository(store),adapter);
                                var reconciled=service.reconcile(saved.id());assertEquals("UNKNOWN",reconciled.facts().getLast().kind());
                                assertEquals(saved,reconciled.intent());assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_process_quiesce",Integer.class));
                                assertThrows(EnterpriseException.class,()->service.begin(saved.processId()));
                                assertThrows(EnterpriseException.class,()->adapter.observe(saved.processId()));
                                assertThrows(EnterpriseException.class,()->adapter.quiesce(saved.processId(),saved.quiesceId()));
                                assertEquals("ACCEPTING",adapter.observe().state());
                            }
                            assertEquals(404,transport.exchange("POST","/v1/chat/completions","{}").status());
                        }
                        try(var denied=transport(nativeProcess,tls,pin,"sk-"+UUID.randomUUID())){
                            assertThrows(EnterpriseException.class,()->new NativeProcessApiAdapter(denied).observe());
                            // The fixed native no-DB authentication branch rejects non-master keys with this exact error.
                            var nativeDenied=denied.exchange("GET","/model/info",null);
                            assertEquals(400,nativeDenied.status());
                            assertTrue(JSON.write(denied.decode(nativeDenied.body())).contains("No connected db."));
                        }
                    }finally{
                        var logs=Path.of("target/native-process-control");Files.createDirectories(logs);Files.writeString(logs.resolve("native-"+attempt+".log"),nativeProcess.getLogs());
                    }
                }
            }
        }
    }
    private static GenericContainer<?> journalPostgres(String password){
        return new GenericContainer<>("postgres:17-alpine").withExposedPorts(5432)
            .withEnv("POSTGRES_DB","native_process_control").withEnv("POSTGRES_USER","native_process_control").withEnv("POSTGRES_PASSWORD",password)
            .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
            .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/bootstrap.sh").toAbsolutePath().normalize()),"/docker-entrypoint-initdb.d/001-bootstrap.sh")
            .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    }
    private static GenericContainer<?> container(String image,DeploymentTestTls tls,String master,String pin,Path config,int port){
        var result=new GenericContainer<>(image).withImagePullPolicy(ignored->false).withExposedPorts(4000)
            .withCreateContainerCmdModifier(c->c.getHostConfig().withPortBindings(new com.github.dockerjava.api.model.PortBinding(
                com.github.dockerjava.api.model.Ports.Binding.bindIpAndPort("127.0.0.1",port),new com.github.dockerjava.api.model.ExposedPort(4000))))
            .withEnv("CONFIG_FILE_PATH","/fixture/config.yaml").withEnv("LITELLM_MASTER_KEY",master)
            .withEnv("LITELLM_LOCAL_MODEL_COST_MAP","True").withEnv("LITELLM_TELEMETRY","False")
            .withEnv("DASWORK_NATIVE_CONTROL_ORIGIN","https://localhost:4000").withEnv("DASWORK_NATIVE_CONTROL_CERTIFICATE_SHA256",pin)
            .withEnv("DASWORK_NATIVE_CONTROL_CA_FILE","/fixture/ca.crt").withEnv("DASWORK_NATIVE_CONTROL_CLIENT_CERTIFICATE_FILE","/fixture/worker.crt")
            .withEnv("DASWORK_NATIVE_CONTROL_CLIENT_KEY_FILE","/fixture/worker.key")
            .withCopyToContainer(MountableFile.forHostPath(config),"/fixture/config.yaml")
            .withCommand("--host","0.0.0.0","--port","4000","--lifespan","on","--ssl-keyfile","/fixture/server.key","--ssl-certfile","/fixture/server.crt")
            .waitingFor(Wait.forLogMessage(".*Application startup complete.*\\n",1).withStartupTimeout(Duration.ofMinutes(3)));
        for(String name:List.of("server.key","server.crt","ca.crt","worker.crt","worker.key"))result.withCopyToContainer(MountableFile.forHostPath(tls.root.resolve(name)),"/fixture/"+name);
        return result;
    }
    private static LiteLlmAdminAdapter transport(GenericContainer<?> process,DeploymentTestTls tls,String pin,String master) throws Exception {
        return new LiteLlmAdminAdapter(URI.create("https://localhost:"+process.getMappedPort(4000)),tls.client(null).sslContext(),pin,master.toCharArray(),JSON);
    }
}
