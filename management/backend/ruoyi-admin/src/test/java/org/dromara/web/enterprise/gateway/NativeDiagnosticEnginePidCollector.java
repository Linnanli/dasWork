package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseStore;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.*;
import java.util.function.Consumer;

import static org.junit.jupiter.api.Assertions.*;

/** Real Linux Engine collector in an owned helper; no simulated procfs, platform override or license mock. */
final class NativeDiagnosticEnginePidCollector implements AutoCloseable {
    @FunctionalInterface interface Docker {String run(String... arguments) throws Exception;}
    private final AiJson json;
    private final Docker docker;
    private final Consumer<String> own;
    private final Path root,input,captures,cli;
    private final Path privateKey;
    private final String cliSha,manifestSha,hostSha,routeSha,hostId,origin;
    private final NativeFleetTrust trust;
    private NativeWorkerChannelService workerAuthority;
    private NativeDirectIngressService ingressAuthority;
    private String helperContainer;
    private static final String COLLECTOR="workbench-engine-collector";
    // Fixed release inputs, independently retained from the earlier V1 capture; never learned from the current map.
    private static final String ENTRY_SHA="f9847572523cd46cb620272d6e77470ccf33438f5aa28dff9ddeb06393bff86d";
    private static final String HELPER_SHA="ceb43f7d85a862ce26c707534076094118040c834f2331025253c18079410626";

    NativeDiagnosticEnginePidCollector(AiJson json,Docker docker,Consumer<String> own,String project,
        String enterprise,String origin,Path privateRoot) throws Exception {
        this.json=json;this.docker=docker;this.own=own;this.origin=origin;
        cli=Path.of(System.getProperty("daswork.native.desktop-diagnostic-linux-cli-path","")).toAbsolutePath();
        cliSha=System.getProperty("daswork.native.desktop-diagnostic-linux-cli-sha256","");
        assertTrue(cliSha.matches("[a-f0-9]{64}")&&Files.isRegularFile(cli)&&!Files.isSymbolicLink(cli),
            "Explicit pinned Linux Docker CLI path/SHA required; this test never downloads or installs tools");
        assertEquals(cliSha,sha(Files.readAllBytes(cli)));
        root=Files.createTempDirectory(Path.of("target").toAbsolutePath(),project+"-engine-pid-");
        Files.setPosixFilePermissions(root,PosixFilePermissions.fromString("rwx------"));
        input=Files.createDirectory(root.resolve("input"),PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rwx------")));
        captures=Files.createDirectory(root.resolve("captures"),PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rwx------")));
        String host=UUID.randomUUID().toString();hostId=host;
        String engine=json.read(docker.run("info","--format","{{json .ID}}"),String.class);
        Instant now=Instant.now();
        long fixtureSeconds=Boolean.getBoolean("daswork.native.desktop-diagnostic-rotation-chain")?1800:600;
        var manifest=Map.of("schemaVersion",1,"enterpriseId",enterprise,"environment","native-workbench-development",
            "revision","1","issuedAt",now.minusSeconds(60).toString(),"validUntil",now.plusSeconds(fixtureSeconds).toString(),
            "nativeVersion",Map.of("core","1.106.0","enterprise","0.1.76","referenceCommit","246c0e126b6ef09654af058a9f0cb966ad78c18d"),
            "hosts",List.of(Map.of("hostId",host,"dockerContext","engine-local","dockerEngineId",engine,"composeProject",project,
                "services",List.of(Map.of("serviceName","native","releaseId","native-workbench-policy",
                    "imageDigest",NativeDiagnosticWorkbenchRuntime.IMAGE_ID,"expectedReplicas",1)))));
        manifestSha=write("fleet.json",manifest);
        hostSha=write("host.json",Map.of("schemaVersion",1,"kind","DASWORK_LITELLM_COMPOSE_HOST_BINDING_V1",
            "enterpriseId",enterprise,"environment","native-workbench-development","hostId",host,"fleetRevision","1","fleetSha256",manifestSha));
        routeSha=write("route.json",Map.of("schemaVersion",1,"kind","DASWORK_LITELLM_DIRECT_ROUTE_V1",
            "profile","DOCKER_PUBLISHED_SINGLE_WORKER_V1","enterpriseId",enterprise,"environment","native-workbench-development",
            "manifestSha256",manifestSha,"hostId",host,"origin",origin));
        var keys=java.security.KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
        privateKey=Files.createTempFile(privateRoot,"engine-collector-",".pem",PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------")));
        Files.writeString(privateKey,"-----BEGIN PRIVATE KEY-----\n"+Base64.getMimeEncoder(64,new byte[]{'\n'}).encodeToString(keys.getPrivate().getEncoded())+"\n-----END PRIVATE KEY-----\n");
        String trustSha=write("trust.json",Map.of("schemaVersion",1,"kind","DASWORK_LITELLM_FLEET_TRUST_V1",
            "enterpriseId",enterprise,"environment","native-workbench-development","fleetRevision","1","fleetSha256",manifestSha,
            "issuedAt",now.minusSeconds(60).toString(),"validUntil",now.plusSeconds(fixtureSeconds).toString(),"collectors",List.of(Map.of(
                "id",COLLECTOR,"publicKey",Base64.getEncoder().encodeToString(keys.getPublic().getEncoded()),"hostIds",List.of(host)))));
        trust=NativeFleetTrust.load(input.resolve("fleet.json").toString(),manifestSha,input.resolve("trust.json").toString(),trustSha,json);
    }

    /** One owned helper for this test run; every capture still reads and signs fresh Engine/procfs facts. */
    private void ensureHelper() throws Exception {
        if(helperContainer!=null)return;
        var args=new ArrayList<>(List.of("create","--network","none","--pid","host","--read-only","--cap-drop","ALL","--cap-add","SYS_PTRACE",
            "--security-opt","no-new-privileges","--tmpfs","/run/collector:rw,noexec,nosuid,size=16m",
            "--label","com.daswork.engine-pid-test="+root.getFileName(),
            "--mount","type=bind,source=/var/run/docker.sock,target=/var/run/docker.sock,readonly",
            "--mount","type=bind,source="+cli+",target=/tools/docker,readonly",
            "--mount","type=bind,source="+Path.of("../../scripts").toAbsolutePath().normalize()+",target=/collector/scripts,readonly",
            "--mount","type=bind,source="+Path.of("../../testing/fleet").toAbsolutePath().normalize()+",target=/collector/testing/fleet,readonly",
            "--mount","type=bind,source="+input+",target=/input,readonly",
            "--mount","type=bind,source="+privateKey+",target=/keys/collector.pem,readonly",
            "--mount","type=bind,source="+captures+",target=/output",
            "--env","PATH=/tools:/app/.venv/bin:/usr/local/bin:/usr/bin:/bin","--env","PYTHONDONTWRITEBYTECODE=1",
            "--env","TMPDIR=/run/collector",
            "--entrypoint","/app/.venv/bin/python",NativeDiagnosticWorkbenchRuntime.IMAGE_ID,
            "-c","import time; time.sleep(3600)"));
        helperContainer=docker.run(args.toArray(String[]::new)).strip();assertTrue(helperContainer.matches("[a-f0-9]{64}"));own.accept(helperContainer);
        assertEquals(NativeDiagnosticWorkbenchRuntime.IMAGE_ID,docker.run("container","inspect","--format","{{.Image}}",helperContainer).strip());
        docker.run("start",helperContainer);
    }

    synchronized Map<String,Object> collect() throws Exception {
        long started=System.nanoTime();boolean reused=helperContainer!=null;ensureHelper();
        Path output=Files.createDirectory(captures.resolve("capture-"+UUID.randomUUID()),
            PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rwx------")));
        String destination="/output/"+output.getFileName();
        // The supervisor preserves the collector's original diagnostic and exit code without shell interpolation.
        var args=new ArrayList<>(List.of("exec",helperContainer,"/app/.venv/bin/python","-c",
            "import subprocess,sys; result=subprocess.run(sys.argv[2:],stdout=open(sys.argv[1],'w'),stderr=subprocess.STDOUT); print(result.returncode)",
            destination+"/collector.log","/app/.venv/bin/python","/collector/testing/fleet/collect_native_workbench_engine_pid.py",
            "--manifest","/input/fleet.json","--manifest-sha256",manifestSha,"--host-file","/input/host.json","--host-sha256",hostSha,
            "--route","/input/route.json","--route-sha256",routeSha,"--cli-sha256",cliSha,"--output-dir",destination,
            "--private-key","/keys/collector.pem","--collector-id",COLLECTOR));
        if(Boolean.getBoolean("daswork.native.desktop-diagnostic-process-profile"))args.add("--include-executables");
        long execution=System.nanoTime();
        assertEquals("0",docker.run(args.toArray(String[]::new)).strip(),"Real Engine PID capture failed; retained diagnostic="+output.resolve("collector.log"));
        long executionMillis=java.util.concurrent.TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-execution);
        var result=new LinkedHashMap<String,Object>();
        for(var entry:Map.of("capture","capture.json","hostObservation","host-observation.json","hostCensus","host-census.json",
            "hostPidMap","host-pid-map.json","directIngress","direct-ingress.json","processBinaries","process-binaries.json").entrySet())
            result.put(entry.getKey(),json.read(Files.readString(output.resolve(entry.getValue())),Map.class));
        result.put("manifest",json.read(Files.readString(input.resolve("fleet.json")),Map.class));
        result.put("hostBinding",json.read(Files.readString(input.resolve("host.json")),Map.class));
        result.put("route",json.read(Files.readString(input.resolve("route.json")),Map.class));
        result.put("helperContainerId",helperContainer);result.put("retainedOutput",output.toString());
        result.put("reusedOwnedHelper",reused);result.put("executionMillis",executionMillis);
        result.put("durationMillis",java.util.concurrent.TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-started));
        Files.writeString(output.resolve("cleanup.json"),json.write(Map.of("containerId",helperContainer,"removed",false,"owner","COMPOSE_TEST_TEARDOWN")));
        return result;
    }

    @Override public synchronized void close() throws Exception {
        if(helperContainer==null)return;
        docker.run("rm","-f",helperContainer);
        assertEquals("",docker.run("ps","--all","--quiet","--filter","id="+helperContainer).strip(),"Owned PID helper remains");
        Files.writeString(root.resolve("helper-cleanup.json"),json.write(Map.of("containerId",helperContainer,"removed",true)));
        helperContainer=null;
    }

    Map<String,Object> ingest(EnterpriseStore store,EnterpriseActor actor,Map<String,Object> capture) throws Exception {
        Path output=Path.of(capture.get("retainedOutput").toString());
        var fleet=new NativeFleetService(store,trust);var census=new NativeProcessCensusService(store,trust);
        var maps=new NativeHostPidMapService(store,trust);
        var ingress=new NativeDirectIngressService(store,trust,maps,json,input.resolve("route.json").toString(),routeSha,
            json.read(Files.readString(input.resolve("route.json")),Map.class).get("origin")+"/v1");
        var originals=new LinkedHashMap<String,NativeObservationPublicationService.SignedOriginal>();
        for(String name:List.of("host-observation","host-census","host-pid-map","direct-ingress")) {
            byte[] bytes=Files.readAllBytes(output.resolve(name+".json"));
            String signature=json.read(Files.readString(output.resolve(name+".signature.json")),Map.class).get("signature").toString();
            originals.put(name,new NativeObservationPublicationService.SignedOriginal(signature,bytes));
        }
        var receipt=new NativeObservationPublicationService(store,fleet,census,maps,ingress).ingest(actor,COLLECTOR,
            new NativeObservationPublicationService.Batch(originals.get("host-observation"),originals.get("host-census"),
                originals.get("host-pid-map"),originals.get("direct-ingress")));
        var accepted=new LinkedHashMap<String,Object>();
        accepted.put("host-observation",receipt.fleet());accepted.put("host-census",receipt.census());
        accepted.put("host-pid-map",receipt.pidMap());accepted.put("direct-ingress",receipt.ingress());
        accepted.put("atomicPublication",true);
        accepted.put("currentPidMaps",maps.currentMaps());accepted.put("testTrustOnly",true);accepted.put("httpUploadVerified",false);
        Files.writeString(output.resolve("java-source-receipts.json"),json.write(accepted));return accepted;
    }

    Map<String,Object> observeWorkers(EnterpriseStore store,Map<String,Object> capture,
        String certificatePin,NativeWorkerChannelService.Probe probe,NativeDiagnosticWorkbenchConfiguration configuration) throws Exception {
        var direct=(Map<?,?>)capture.get("directIngress");
        var specification=new NativeWorkerChannelService.ChannelSpec(hostId,direct.get("containerId").toString(),origin,certificatePin);
        var profile=new NativeWorkerChannelService.ProcessProfile(NativeWorkerChannelService.PRISMA_PROFILE,
            NativeDiagnosticWorkbenchRuntime.IMAGE_ID,ENTRY_SHA,HELPER_SHA);
        var document=new NativeWorkerChannelService.Document(2,NativeWorkerChannelService.KIND_V2,manifestSha,List.of(specification),profile);
        byte[] raw=json.write(document).getBytes(java.nio.charset.StandardCharsets.UTF_8);String pin=sha(raw);
        Path file=input.resolve("worker-channels.json");
        if(Files.exists(file))assertArrayEquals(raw,Files.readAllBytes(file));else write("worker-channels.json",document);
        var parsed=NativeWorkerChannelService.parse(NativeFleetTrust.pinned(file.toString(),pin),json,manifestSha,
            Set.of(hostId),Set.of(NativeDiagnosticWorkbenchRuntime.IMAGE_ID));
        var maps=new NativeHostPidMapService(store,trust);
        var service=new NativeWorkerChannelService(maps::observeCurrentMaps,parsed,
            List.of(new NativeWorkerChannelService.Channel(specification,probe)));
        workerAuthority=service;
        ingressAuthority=new NativeDirectIngressService(store,trust,maps,json,input.resolve("route.json").toString(),routeSha,origin+"/v1",service);
        // The runtime owns this shared TLS transport; closing this view would close it before diagnostic calls.
        NativeWorkerChannelService.ModelObserved adopted=null;
        NativeDirectIngressService.Source serving=null;
        NativeWorkerChannelService.Observed observed;
        if(configuration==null)observed=service.observeDeclared();
        else {
            var expected=configuration.specification();
            adopted=service.observeDeclaredConfigurationWithin(expected.identity().deploymentId(),"100","1","1",
                expected.cost().effectiveDigest(),configuration.plan(),configuration.expectation(),java.time.Duration.ofSeconds(15));
            assertTrue(adopted.retainedPrices());assertEquals(1,adopted.adoptions().size());observed=adopted.channels();
            serving=ingressAuthority.observe(adopted);ingressAuthority.requireCurrent(serving);
        }
        assertEquals(1,observed.workers().size());
        assertEquals(2,maps.currentMaps().hosts().getFirst().containers().getFirst().processes().size());
        var result=new LinkedHashMap<String,Object>();result.put("workerChannels",parsed);result.put("workerChannelsSha256",pin);
        result.put("observed",observed);result.put("completeSystemProcessCount",2);result.put("observedModelWorkerCount",1);
        result.put("signedExecutableIdentitiesUsed",true);result.put("productionQualified",false);
        if(adopted!=null) {
            result.put("actualModelCredentialPriceObservation",adopted);result.put("actualDirectIngressSource",serving);
            result.put("credentialHmacMatched",true);result.put("credentialIntent",configuration.plan().content());
            result.put("credentialStamp",configuration.plan().stamp());result.put("expectedPricing",configuration.expectation());
            result.put("independentCnyReviewVerified",false);result.put("originalCheckSourceBound",false);
        }
        Files.writeString(Path.of(capture.get("retainedOutput").toString()).resolve("java-worker-topology.json"),json.write(result));
        return result;
    }

    NativeWorkerChannelService workerAuthority(){assertNotNull(workerAuthority);return workerAuthority;}
    NativeDirectIngressService ingressAuthority(){assertNotNull(ingressAuthority);return ingressAuthority;}

    private String write(String name,Object value) throws Exception {
        byte[] bytes=json.write(value).getBytes(java.nio.charset.StandardCharsets.UTF_8);
        Path path=input.resolve(name);Files.createFile(path,PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------")));
        Files.write(path,bytes);return sha(bytes);
    }
    private static String sha(byte[] value) throws Exception {return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value));}
}
