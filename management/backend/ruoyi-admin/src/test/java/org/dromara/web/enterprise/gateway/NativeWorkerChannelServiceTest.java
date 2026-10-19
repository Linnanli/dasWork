package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import static org.junit.jupiter.api.Assertions.*;

class NativeWorkerChannelServiceTest {
    private static final AiJson JSON=new AiJson(JsonMapper.builder().build());
    private static final String HOST="81b71770-ea55-448f-a0ce-b1d19763f7e9";
    private static final String MANIFEST="1".repeat(64),A="a".repeat(64),B="b".repeat(64),PIN="c".repeat(64);
    private static final String DEPLOYMENT="818de71b-9d74-47f9-a22c-5bdcf27ba617",COST="d".repeat(64);
    private static final Instant NOW=Instant.parse("2026-10-18T00:00:00Z");
    private static final NativeWorkerChannelService.ChannelSpec A_SPEC=
        new NativeWorkerChannelService.ChannelSpec(HOST,A,"https://127.0.0.1:14431",PIN);
    private static final NativeWorkerChannelService.ChannelSpec B_SPEC=
        new NativeWorkerChannelService.ChannelSpec(HOST,B,"https://127.0.0.1:14432",PIN);

    @Test void pinnedDocumentRequiresExactFieldsUniqueEndpointsAndDeclaredHost() {
        var document=document(A_SPEC,B_SPEC);
        assertEquals(document,NativeWorkerChannelService.parse(bytes(document),JSON,MANIFEST,Set.of(HOST)));
        var sameOrigin=new NativeWorkerChannelService.ChannelSpec(HOST,B,A_SPEC.origin(),PIN);
        invalid(()->NativeWorkerChannelService.parse(bytes(document(A_SPEC,sameOrigin)),JSON,MANIFEST,Set.of(HOST)));
        invalid(()->NativeWorkerChannelService.parse(bytes(document),JSON,"2".repeat(64),Set.of(HOST)));
        invalid(()->NativeWorkerChannelService.parse(bytes(document),JSON,MANIFEST,Set.of()));
        invalid(()->NativeWorkerChannelService.parse(bytes(Map.of("schemaVersion",1,"kind",NativeWorkerChannelService.KIND,
            "manifestSha256",MANIFEST,"channels",List.of(JSON.map(A_SPEC)),"extra",true)),JSON,MANIFEST,Set.of(HOST)));
    }

    @Test void allDeclaredContainersRequireDistinctStableProcessChannels() {
        var first=new FakeProbe(identity("8c1dd236-3d3e-4305-927f-5efdbb644989",1,4026534049L,100L),"digest-a");
        var second=new FakeProbe(identity("0aa682ab-82b2-45c7-a794-425fa6960362",1,4026534050L,200L),"digest-b");
        var service=service(()->maps("map-a",false),document(A_SPEC,B_SPEC),first,second);
        var observed=service.observeDeclared();
        assertEquals(2,observed.workers().size());
        assertEquals(Set.of(A,B),Set.of(observed.workers().get(0).containerId(),observed.workers().get(1).containerId()));
        assertEquals("UNVERIFIED",observed.retirementConclusion());
        assertEquals(2,first.calls);assertEquals(2,second.calls);
    }

    @Test void missingChannelProcessRestartOrSourceChangeFailsClosed() {
        var first=new FakeProbe(identity("8c1dd236-3d3e-4305-927f-5efdbb644989",1,4026534049L,100L),"digest-a");
        var second=new FakeProbe(identity("0aa682ab-82b2-45c7-a794-425fa6960362",1,4026534050L,200L),"digest-b");
        unavailable(()->service(()->maps("map-a",false),document(A_SPEC),first).observeDeclared());
        second.second=identity("e20f49c3-4aac-413c-916a-6071493fd324",1,4026534050L,200L);
        unavailable(()->service(()->maps("map-a",false),document(A_SPEC,B_SPEC),first,second).observeDeclared());
        second.second=null;
        var reads=new AtomicInteger();
        unavailable(()->service(()->maps(reads.incrementAndGet()==1?"map-a":"map-b",false),
            document(A_SPEC,B_SPEC),first,second).observeDeclared());
        unavailable(()->service(()->maps("map-a",true),document(A_SPEC,B_SPEC),first,second).observeDeclared());
    }

    @Test void modelAdoptionRequiresTheExpectedRouterRowInEveryDeclaredProcess() {
        var first=new FakeProbe(identity("8c1dd236-3d3e-4305-927f-5efdbb644989",1,4026534049L,100L),"digest-a");
        var second=new FakeProbe(identity("0aa682ab-82b2-45c7-a794-425fa6960362",1,4026534050L,200L),"digest-b");
        first.model=adoption(first.first,COST);second.model=adoption(second.first,COST);
        var service=service(()->maps("map-a",false),document(A_SPEC,B_SPEC),first,second);
        var result=service.observeDeclaredModelWithin(DEPLOYMENT,"902","1","2",COST,Duration.ofSeconds(8));
        assertEquals(2,result.channels().workers().size());assertEquals(2,result.adoptions().size());
        assertEquals("UNVERIFIED",result.channels().retirementConclusion());
        second.model=adoption(second.first,"e".repeat(64));
        unavailable(()->service.observeDeclaredModelWithin(DEPLOYMENT,"902","1","2",COST,Duration.ofSeconds(8)));
        second.model=null;
        unavailable(()->service.observeDeclaredModelWithin(DEPLOYMENT,"902","1","2",COST,Duration.ofSeconds(8)));
        second.model=adoption(identity(UUID.randomUUID().toString(),1,4026534050L,200L),COST);
        unavailable(()->service.observeDeclaredModelWithin(DEPLOYMENT,"902","1","2",COST,Duration.ofSeconds(8)));
    }

    @Test void aDeadlineCannotTurnPartialWorkerObservationIntoSuccess() {
        var first=new FakeProbe(identity("8c1dd236-3d3e-4305-927f-5efdbb644989",1,4026534049L,100L),"digest-a");
        var second=new FakeProbe(identity("0aa682ab-82b2-45c7-a794-425fa6960362",1,4026534050L,200L),"digest-b");
        var service=service(()->maps("map-a",false),document(A_SPEC,B_SPEC),first,second);
        unavailable(()->service.observeDeclaredWithin(Duration.ofNanos(1)));
        assertEquals(0,first.calls);assertEquals(0,second.calls);
        assertThrows(IllegalArgumentException.class,()->service.observeDeclaredWithin(Duration.ofMinutes(1)));
    }

    private static NativeWorkerChannelService service(java.util.function.Supplier<NativeHostPidMapService.CurrentMaps> maps,
        NativeWorkerChannelService.Document document,FakeProbe... probes) {
        var channels=new ArrayList<NativeWorkerChannelService.Channel>();
        for(int i=0;i<probes.length;i++)channels.add(new NativeWorkerChannelService.Channel(document.channels().get(i),probes[i]));
        return new NativeWorkerChannelService(maps,document,channels);
    }
    private static NativeWorkerChannelService.Document document(NativeWorkerChannelService.ChannelSpec... specs) {
        return new NativeWorkerChannelService.Document(1,NativeWorkerChannelService.KIND,MANIFEST,List.of(specs));
    }
    private static NativeHostPidMapService.CurrentMaps maps(String capture,boolean extra) {
        var p1=new NativeHostPidMap.Process(101L,0L,4026534049L,1L,100L);
        var p2=new NativeHostPidMap.Process(202L,0L,4026534050L,1L,200L);
        var extras=extra?List.of(p1,new NativeHostPidMap.Process(102L,101L,4026534049L,2L,101L)):List.of(p1);
        var host=new NativeHostPidMapService.HostMap(HOST,"collector",capture,"census",List.of(
            new NativeHostPidMap.Container(A,101L,extras),new NativeHostPidMap.Container(B,202L,List.of(p2))));
        return new NativeHostPidMapService.CurrentMaps(MANIFEST,"trust",NOW,List.of(host),"UNVERIFIED");
    }
    private static NativeProcessApiAdapter.ProcessIdentity identity(String id,int pid,long inode,long ticks) {
        return new NativeProcessApiAdapter.ProcessIdentity(
            new NativeProcessApiAdapter.Observation(id,"ACCEPTING",null,0,0,false,NOW),pid,inode,ticks);
    }
    private static NativeProcessApiAdapter.ModelInspection adoption(NativeProcessApiAdapter.ProcessIdentity process,String cost) {
        return new NativeProcessApiAdapter.ModelInspection(process,new NativeProcessApiAdapter.ModelAdoption(
            DEPLOYMENT,"dw-model-902-r1-p2","LITELLM_NATIVE_V1","902","1","2",cost));
    }
    private static byte[] bytes(Object object){return JSON.write(object).getBytes(StandardCharsets.UTF_8);}
    private static void invalid(org.junit.jupiter.api.function.Executable action){assertThrows(IllegalStateException.class,action);}
    private static void unavailable(org.junit.jupiter.api.function.Executable action){
        assertEquals("NATIVE_WORKER_CHANNELS_UNAVAILABLE",assertThrows(EnterpriseException.class,action).code());
    }
    private static final class FakeProbe implements NativeWorkerChannelService.Probe {
        private final NativeProcessApiAdapter.ProcessIdentity first;private final String digest;
        private NativeProcessApiAdapter.ProcessIdentity second;private int calls;
        private NativeProcessApiAdapter.ModelInspection model;
        FakeProbe(NativeProcessApiAdapter.ProcessIdentity first,String digest){this.first=first;this.digest=digest;}
        public NativeProcessApiAdapter.ProcessIdentity inspect(Duration timeout){assertTrue(timeout.toNanos()>0);calls++;return first;}
        public NativeProcessApiAdapter.ProcessIdentity inspect(String expected,Duration timeout){
            assertTrue(timeout.toNanos()>0);
            calls++;assertEquals(first.observation().processId(),expected);return second==null?first:second;
        }
        public NativeProcessApiAdapter.ModelInspection inspectModel(String expected,String deployment,Duration timeout){
            assertTrue(timeout.toNanos()>0);assertEquals(first.observation().processId(),expected);
            assertEquals(DEPLOYMENT,deployment);return model;
        }
        public String channelDigest(){return digest;}
        public void close(){ }
    }
}
