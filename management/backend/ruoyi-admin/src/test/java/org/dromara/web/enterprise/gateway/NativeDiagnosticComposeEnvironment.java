package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.deployment.DeploymentTestTls;
import org.dromara.web.enterprise.integration.AiJson;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;

/** Owns a unique local Compose project; never reads existing deployment credentials or volumes. */
final class NativeDiagnosticComposeEnvironment implements AutoCloseable {
    private final AiJson json;
    private final Path root,compose=Path.of("../../testing/compose.native-workbench.yml").toAbsolutePath().normalize();
    private final Path gatewayCompose=Path.of("../../testing/compose.native-workbench-gateway.yml").toAbsolutePath().normalize();
    private final String project="daswork-native-workbench-"+UUID.randomUUID().toString().substring(0,8);
    private final String gatewayProject="daswork-native-workbench-"+UUID.randomUUID().toString().substring(0,8);
    private final String password=UUID.randomUUID().toString(),master="sk-explicit-compose-workbench-"+UUID.randomUUID();
    private final String salt=UUID.randomUUID().toString();
    private final Map<String,String> settings=new LinkedHashMap<>();
    private final List<String> owned=new ArrayList<>();
    private NativeDiagnosticEnginePidCollector enginePid;
    private final boolean gatewayTransport;
    private final String imageId;
    NativeWorkerChannelService workerAuthority(){return enginePid.workerAuthority();}
    NativeDirectIngressService ingressAuthority(){return enginePid.ingressAuthority();}
    private boolean closed;

    NativeDiagnosticComposeEnvironment(AiJson json) throws Exception {
        this(json,false,NativeDiagnosticWorkbenchRuntime.IMAGE,NativeDiagnosticWorkbenchRuntime.IMAGE_ID);
    }
    NativeDiagnosticComposeEnvironment(AiJson json,boolean gatewayTransport,String image,String imageId) throws Exception {
        this.json=json;
        this.gatewayTransport=gatewayTransport;
        assertNotNull(image);assertTrue(image.startsWith("daswork/"));assertNotNull(imageId);assertTrue(imageId.matches("sha256:[0-9a-f]{64}"));
        if(!gatewayTransport){assertEquals(NativeDiagnosticWorkbenchRuntime.IMAGE,image);assertEquals(NativeDiagnosticWorkbenchRuntime.IMAGE_ID,imageId);}
        this.imageId=imageId;
        assertTrue(gatewayTransport?Boolean.getBoolean("daswork.native.gateway-transport"):
            Boolean.getBoolean("daswork.native.desktop-diagnostic-litellm")&&Boolean.getBoolean("daswork.native.desktop-diagnostic-worker"),
            "Compose requires the explicit gateway-transport or real-native/production-worker test mode");
        root=Files.createTempDirectory(Path.of("target").toAbsolutePath(),"native-workbench-compose-");
        Files.setPosixFilePermissions(root,PosixFilePermissions.fromString("rwx------"));
        Files.createDirectory(root.resolve("native"),PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rwx------")));
        if(Boolean.getBoolean("daswork.native.postgres-planning-profile"))Files.writeString(root.resolve("postgres-observation.yml"),"""
            services:
              postgres:
                command: [postgres, -c, shared_preload_libraries=pg_stat_statements, -c, pg_stat_statements.track=all, -c, pg_stat_statements.track_planning=on]
            """);
        settings.put("NATIVE_WORKBENCH_RUN",project);settings.put("NATIVE_WORKBENCH_PASSWORD",password);
        settings.put("NATIVE_WORKBENCH_MASTER",master);settings.put("NATIVE_WORKBENCH_SALT",salt);
        settings.put("NATIVE_WORKBENCH_IMAGE",image);
        settings.put("NATIVE_WORKBENCH_ENTERPRISE",UUID.randomUUID().toString());
        settings.put("NATIVE_WORKBENCH_NETWORK",project+"_default");
        settings.put("NATIVE_WORKBENCH_CONTROL_PORT","1");settings.put("NATIVE_WORKBENCH_CONTROL_PIN","unconfigured");
        settings.put("NATIVE_WORKBENCH_CONTENT_PROOF_FILE","");
        settings.put("NATIVE_WORKBENCH_REQUEST_ADMISSION_PROFILE",Boolean.getBoolean("daswork.native.desktop-diagnostic-atomic-admission")?NativeRequestAdmissionStore.PROFILE:"NATIVE_REQUEST_HOLD_STORE_V1");
        settings.put("NATIVE_WORKBENCH_ROOT",root.toString());
        settings.put("NATIVE_WORKBENCH_DATABASE_ROOT",Path.of("../../database/enterprise").toAbsolutePath().normalize().toString());
        try {
            writeEnvironment();
            assertEquals(imageId,docker("image","inspect","--format","{{.Id}}",image).strip());
            compose("up","-d","--wait","--wait-timeout","180","postgres","redis");
            owned.add(container("postgres"));owned.add(container("redis"));
        }catch(Exception|AssertionError failure){try{close();}catch(Exception cleanup){failure.addSuppressed(cleanup);}throw failure;}
    }
    String password(){return password;}
    String master(){return master;}
    int port(String service,int port) throws Exception {
        String value=serviceCompose(service,"port",service,Integer.toString(port)).strip();
        assertTrue(value.matches("127\\.0\\.0\\.1:[0-9]{1,5}"),"Compose fixture may publish only on loopback");
        return Integer.parseInt(value.substring(value.lastIndexOf(':')+1));
    }
    String container(String service) throws Exception {
        String id=serviceCompose(service,"ps","--all","--quiet",service).strip();assertTrue(id.matches("[a-f0-9]{64}"));return id;
    }
    void startNative(DeploymentTestTls tls,Path config,int controlPort,String pin,String enterprise) throws Exception {
        assertEquals(enterprise,UUID.fromString(enterprise).toString());
        for(String name:List.of("server.key","server.crt","ca.crt","worker.crt","worker.key"))privateCopy(tls.root.resolve(name),root.resolve("native").resolve(name));
        privateCopy(config,root.resolve("native/config.yaml"));
        if(!gatewayTransport&&Boolean.getBoolean("daswork.native.desktop-diagnostic-configuration")) {
            privateCopy(tls.root.resolve("content-proof.json"),root.resolve("native/content-proof.json"));
            settings.put("NATIVE_WORKBENCH_CONTENT_PROOF_FILE","/tests/content-proof.json");
        }
        for(var entry:Map.of("enterprise/litellm-native-java-server.py","native_java_server.py",
            "enterprise/litellm-native-workbench-server.py","workbench.py",
            "enterprise/litellm-native-workbench-sitecustomize.py","sitecustomize.py").entrySet()) {
            try(var input=getClass().getClassLoader().getResourceAsStream(entry.getKey())) {
                assertNotNull(input);Path target=root.resolve("native").resolve(entry.getValue());Files.copy(input,target);
                Files.setPosixFilePermissions(target,PosixFilePermissions.fromString("rw-------"));
            }
        }
        settings.put("NATIVE_WORKBENCH_CONTROL_PORT",Integer.toString(controlPort));settings.put("NATIVE_WORKBENCH_CONTROL_PIN",pin);
        settings.put("NATIVE_WORKBENCH_ENTERPRISE",enterprise);
        writeEnvironment();compose("up","-d","native-schema");compose("wait","native-schema");
        gatewayCompose("up","-d","--wait","--wait-timeout","180","native");
        owned.add(container("native-postgres"));owned.add(container("native-schema"));owned.add(container("native"));
        assertEquals(imageId,docker("container","inspect","--format","{{.Image}}",container("native")).strip());
    }
    String nativeExec(String... arguments) throws Exception {
        var args=new ArrayList<>(List.of("exec","-T","native"));args.addAll(List.of(arguments));return gatewayCompose(args.toArray(String[]::new));
    }
    void stopNative() throws Exception {gatewayCompose("stop","--timeout","15","native");}
    Map<String,Object> observeEnginePid() throws Exception {
        if(enginePid==null)enginePid=new NativeDiagnosticEnginePidCollector(json,this::docker,owned::add,gatewayProject,
            settings.get("NATIVE_WORKBENCH_ENTERPRISE"),"https://127.0.0.1:"+port("native",4000),root);
        return enginePid.collect();
    }
    Map<String,Object> ingestEnginePid(org.dromara.web.enterprise.EnterpriseStore store,
        org.dromara.web.enterprise.EnterpriseActor actor,Map<String,Object> capture) throws Exception {
        return enginePid.ingest(store,actor,capture);
    }
    Map<String,Object> observeWorkers(org.dromara.web.enterprise.EnterpriseStore store,
        Map<String,Object> capture,NativeWorkerChannelService.Probe probe) throws Exception {
        return observeWorkers(store,capture,probe,null);
    }
    Map<String,Object> observeWorkers(org.dromara.web.enterprise.EnterpriseStore store,
        Map<String,Object> capture,NativeWorkerChannelService.Probe probe,NativeDiagnosticWorkbenchConfiguration configuration) throws Exception {
        return enginePid.observeWorkers(store,capture,settings.get("NATIVE_WORKBENCH_CONTROL_PIN"),probe,configuration);
    }
    Map<String,Object> observeDirectIngress() throws Exception {
        // Collector output contains only bounded Docker metadata. Keep it after fixture cleanup, including on failure.
        Path output=Path.of("target",project+"-direct-ingress-"+UUID.randomUUID()+".json").toAbsolutePath();
        Path log=Path.of(output+".log");
        Files.createFile(log,PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------")));
        var args=List.of(System.getProperty("daswork.native.desktop-diagnostic-python","python3"),
            Path.of("../../testing/fleet/observe_native_workbench_ingress.py").toAbsolutePath().normalize().toString(),
            "--project",gatewayProject,"--enterprise-id",settings.get("NATIVE_WORKBENCH_ENTERPRISE"),
            "--image-id",NativeDiagnosticWorkbenchRuntime.IMAGE_ID,"--origin","https://127.0.0.1:"+port("native",4000),
            "--output",output.toString());
        var child=new ProcessBuilder(args).redirectErrorStream(true).redirectOutput(log.toFile()).start();
        try {
            assertTrue(child.waitFor(60,TimeUnit.SECONDS),"Owned Compose ingress observation timed out");
            String code=Files.readString(log).strip();
            assertEquals(0,child.exitValue(),"Owned Compose ingress observation failed: "+
                (code.matches("[A-Z][A-Z0-9_]{0,95}")?code:"SEE_RETAINED_DIAGNOSTIC")+"; diagnostic="+log);
            return json.read(Files.readString(output),Map.class);
        }finally{if(child.isAlive()){child.destroy();if(!child.waitFor(5,TimeUnit.SECONDS))child.destroyForcibly();}}
    }
    Map<String,Object> evidence() throws Exception {
        var rows=new ArrayList<Map<String,Object>>();
        for(String service:List.of("postgres","redis","native-postgres","native-schema","native")) {
            String id=container(service);
            var row=new LinkedHashMap<String,Object>();row.put("service",service);row.put("containerId",id);
            row.put("imageId",docker("container","inspect","--format","{{.Image}}",id).strip());
            row.put("state",docker("container","inspect","--format","{{.State.Status}}",id).strip());rows.add(row);
        }
        return Map.of("project",project,"composeFile",compose.toString(),"composeSha256",HexFormat.of().formatHex(
            MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(compose))),"services",rows,
            "gatewayProject",gatewayProject,"gatewayComposeFile",gatewayCompose.toString(),"gatewayComposeSha256",HexFormat.of().formatHex(
            MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(gatewayCompose))),
            "mockLicense",true,"javaAndElectronOnHost",!gatewayTransport,"directIngressProfileQualified",false);
    }
    private static void privateCopy(Path source,Path target) throws Exception {
        Files.copy(source,target);Files.setPosixFilePermissions(target,PosixFilePermissions.fromString("rw-------"));
    }
    private void writeEnvironment() throws Exception {
        var body=new StringBuilder();settings.forEach((name,value)->{
            if(value.contains("\n")||value.contains("\r")||value.contains("$")||value.contains("'"))throw new IllegalArgumentException("Invalid fixture environment value");
            body.append(name).append("='").append(value).append("'\n");
        });
        Path target=root.resolve("run.env");
        if(!Files.exists(target))Files.createFile(target,PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------")));
        Files.writeString(target,body.toString());
    }
    private String compose(String... arguments) throws Exception {
        return composeProject(project,compose,arguments);
    }
    private String gatewayCompose(String... arguments) throws Exception {
        return composeProject(gatewayProject,gatewayCompose,arguments);
    }
    private String serviceCompose(String service,String... arguments) throws Exception {
        return "native".equals(service)?gatewayCompose(arguments):compose(arguments);
    }
    private String composeProject(String selectedProject,Path selectedCompose,String... arguments) throws Exception {
        var args=new ArrayList<>(List.of("compose","--env-file",root.resolve("run.env").toString(),"-p",selectedProject,"-f",selectedCompose.toString()));
        if(selectedProject.equals(project)&&Boolean.getBoolean("daswork.native.postgres-planning-profile"))
            args.addAll(List.of("-f",root.resolve("postgres-observation.yml").toString()));
        args.addAll(List.of(arguments));return docker(args.toArray(String[]::new));
    }
    private String docker(String... arguments) throws Exception {
        var args=new ArrayList<String>();args.add(System.getProperty("daswork.native.desktop-diagnostic-docker","docker"));args.addAll(List.of(arguments));
        Path output=Files.createTempFile(root,"command-",".log",PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------")));
        Path error=Files.createTempFile(root,"error-",".log",PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------")));
        var builder=new ProcessBuilder(args).redirectOutput(output.toFile()).redirectError(error.toFile());
        if("logs".equals(arguments[0]))builder.redirectErrorStream(true);
        builder.environment().keySet().removeIf(name->name.startsWith("NATIVE_WORKBENCH_"));
        var child=builder.start();
        try {
            assertTrue(child.waitFor(240,TimeUnit.SECONDS),"Owned Compose command timed out");
            assertEquals(0,child.exitValue(),"Owned Compose command failed: "+arguments[0]+"; private diagnostic="+error);
            return Files.readString(output);
        }finally {if(child.isAlive()){child.destroy();if(!child.waitFor(5,TimeUnit.SECONDS))child.destroyForcibly();}}
    }
    @Override public void close() throws Exception {
        if(closed)return;
        try {
            // Down is scoped to this fresh project; no existing services or volumes are selected.
            for(String id:compose("ps","--all","--quiet").strip().split("\\s+"))if(!id.isEmpty()&&!owned.contains(id))owned.add(id);
            for(String id:gatewayCompose("ps","--all","--quiet").strip().split("\\s+"))if(!id.isEmpty()&&!owned.contains(id))owned.add(id);
            gatewayCompose("down","--volumes","--remove-orphans","--timeout","15");
            compose("down","--volumes","--remove-orphans","--timeout","15");
            var pending=new LinkedHashMap<String,String>();
            for(String selected:List.of(project,gatewayProject)) {
                pending.put(selected+".containers",docker("ps","--all","--quiet","--filter","label=com.docker.compose.project="+selected).strip());
                pending.put(selected+".networks",docker("network","ls","--quiet","--filter","label=com.docker.compose.project="+selected).strip());
                pending.put(selected+".volumes",docker("volume","ls","--quiet","--filter","label=com.docker.compose.project="+selected).strip());
            }
            String report=gatewayTransport?"gateway-transport":Boolean.getBoolean("daswork.native.desktop-diagnostic-employee")?"employee":Boolean.getBoolean("daswork.native.desktop-diagnostic-activation")?"activation":
                Boolean.getBoolean("daswork.native.desktop-diagnostic-admission")?"admission":
                Boolean.getBoolean("daswork.native.desktop-diagnostic-configuration")?"configuration":
                Boolean.getBoolean("daswork.native.desktop-diagnostic-process-profile")?"profile":
                Boolean.getBoolean("daswork.native.desktop-diagnostic-pid")?"pid":Boolean.getBoolean("daswork.native.desktop-diagnostic-ingress")?"ingress":
                Boolean.getBoolean("daswork.native.desktop-diagnostic-subjects")?"subjects":"compose";
            Files.writeString(Path.of("target/native-diagnostic-workbench-"+report+"-cleanup.json"),json.write(Map.of(
                "project",project,"gatewayProject",gatewayProject,"ownedContainerIds",owned,"finishedAt",Instant.now().toString(),"pending",pending)));
            assertTrue(pending.values().stream().allMatch(String::isEmpty),"Owned Compose resources remain");closed=true;
        }finally {
            try{if(enginePid!=null)enginePid.close();}
            finally{if(closed)try(var files=Files.walk(root)){for(var path:files.sorted(Comparator.reverseOrder()).toList())Files.delete(path);}}
        }
    }
}
