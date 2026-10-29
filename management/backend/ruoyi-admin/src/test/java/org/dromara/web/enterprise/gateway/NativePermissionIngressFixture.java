package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import java.nio.file.*;
import java.security.Signature;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import static org.dromara.web.enterprise.gateway.NativeFleetFixture.*;
import static org.mockito.Mockito.*;

/** Real PG/signature/ingress services with synthetic collector metadata; native probes are synthetic unless explicitly connected. */
final class NativePermissionIngressFixture {
    final NativeDirectIngressService ingress;
    final NativeWorkerChannelService channels=mock(NativeWorkerChannelService.class);
    final AtomicReference<String> process=new AtomicReference<>(UUID.randomUUID().toString());
    final AtomicReference<String> rejectedTeam=new AtomicReference<>();
    private NativeV1AdminAdapter authentication;
    private final EnterpriseStore store;private final NativeFleetFixture fixture;private final NativeFleetService fleet;
    private final NativeProcessCensusService census;private final NativeHostPidMapService maps;
    private final EnterpriseActor admin;
    NativePermissionIngressFixture(EnterpriseStore store,AiJson json,Path root,EnterpriseActor admin) throws Exception {
        this.store=store;this.admin=admin;
        fixture=new NativeFleetFixture(root,store.jdbc().queryForObject("select public_id::text from enterprise_ai_desktop_identity where instance_id=1",String.class),now(),1);
        var trust=fixture.load();fleet=new NativeFleetService(store,trust);census=new NativeProcessCensusService(store,trust);maps=new NativeHostPidMapService(store,trust);
        var route=Map.of("schemaVersion",1,"kind",NativeDirectIngress.ROUTE,"profile",NativeDirectIngress.PROFILE,"enterpriseId",fixture.enterprise,
            "environment","isolated-fixture","manifestSha256",digest(fixture.manifest),"hostId",fixture.hosts.getFirst(),"origin","https://127.0.0.1:14000");
        Path path=root.resolve("route.json");Files.write(path,bytes(route));
        ingress=new NativeDirectIngressService(store,trust,maps,json,path.toString(),digest(route),"https://127.0.0.1:14000/v1");
        var original=publishParent();var c=container(original);Instant at=now().minusMillis(100);
        var document=new LinkedHashMap<String,Object>();
        document.putAll(Map.of("schemaVersion",1,"kind",NativeDirectIngress.KIND,"profile",NativeDirectIngress.PROFILE,"captureId",UUID.randomUUID().toString(),
            "enterpriseId",fixture.enterprise,"environment","isolated-fixture","manifestSha256",digest(fixture.manifest),"routeSha256",digest(route),"sourceCaptureId",original.get("captureId"),"sourceSnapshotSha256",digest(original)));
        document.putAll(Map.of("hostId",fixture.hosts.getFirst(),"dockerEngineId","engine-0","origin","https://127.0.0.1:14000","containerId",c.get("id"),
            "imageId",c.get("imageId"),"entryEngineHostPid",c.get("pid"),"containerStartedAt",c.get("startedAt"),"restartCount",0,"commandSha256","a".repeat(64)));
        document.put("startedAt",at.minusMillis(50).toString());document.put("finishedAt",at.toString());byte[] raw=bytes(document);
        var signer=Signature.getInstance("Ed25519");signer.initSign(fixture.keys.getPrivate());signer.update(NativeDirectIngress.signaturePayload("fixture-collector",NativeFleetCodec.hash(raw)));
        ingress.ingest(admin,"fixture-collector",Base64.getEncoder().encodeToString(signer.sign()),raw);
        when(channels.observeDeclaredTeamWithin(any(),any())).thenAnswer(call->{
            if(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive())throw new AssertionError("Native probe under PG transaction");
            var scope=call.<NativeModelAccessContract.TeamScope>getArgument(0);
            if(scope.teamId().equals(rejectedTeam.get()))throw new EnterpriseException("EXPLICIT_FIXTURE_CACHE_MISMATCH",409,"synthetic stale native cache");
            var observed=authentication==null
                ? new NativeV1AdminAdapter.ProcessTeamAuthenticationObservation(process.get(),new NativeV1AdminAdapter.TeamModelAccessObservation(scope.teamId(),scope.organizationId(),scope.routes(),scope.blocked(),now()))
                : authentication.observeProcessTeamAuthentication(process.get(),scope.teamId(),scope.organizationId(),call.getArgument(1));
            var current=maps.currentMaps();var h=current.hosts().getFirst();var container=h.containers().getFirst();var p=container.processes().getFirst();Instant checked=observed.observation().observedAt();
            var worker=new NativeWorkerIdentityService.Match(process.get(),"e".repeat(64),h.hostId(),container.containerId(),h.mapCaptureId(),h.censusCaptureId(),
                p.engineHostPid(),p.namespacePid().intValue(),p.pidNamespaceInode(),p.hostStartTicks(),checked,"UNVERIFIED");
            return new NativeWorkerChannelService.TeamObserved(new NativeWorkerChannelService.Observed(current.manifestSha256(),current.trustSha256(),checked,List.of(worker),"UNVERIFIED"),
                List.of(observed));
        });
        bindTeamObservations(channels);
    }
    static void bindTeamObservations(NativeWorkerChannelService channels) {
        when(channels.observeDeclaredTeamWithin(any(),any(),any())).thenAnswer(call->{
            var observed=channels.observeDeclaredTeamWithin(call.getArgument(0),call.getArgument(1));
            java.util.function.Function<NativeWorkerChannelService.TeamObserved,NativeDirectIngressService.Source> bind=call.getArgument(2);
            return new NativeWorkerChannelService.BoundTeam<>(observed,bind.apply(observed));
        });
    }
    void useNativeAuthentication(NativeV1AdminAdapter adapter,String processId){authentication=Objects.requireNonNull(adapter);process.set(processId);}
    Map<String,Object> publishParent() throws Exception {
        Instant at=now().minusSeconds(1);var original=fixture.snapshot(at,true);byte[] raw=bytes(original);fleet.ingest(admin,"fixture-collector",fixture.sign(raw),raw);
        var process=fixture.census(original,at.plusMillis(100));raw=bytes(process);census.ingest(admin,"fixture-collector",fixture.signCensus(raw),raw);
        var mapping=fixture.pidMap(process,at.plusMillis(200));raw=bytes(mapping);maps.ingest(admin,"fixture-collector",fixture.signPidMap(raw),raw);return original;
    }
    private Instant now(){return store.jdbc().queryForObject("select clock_timestamp()",Timestamp.class).toInstant();}
}
