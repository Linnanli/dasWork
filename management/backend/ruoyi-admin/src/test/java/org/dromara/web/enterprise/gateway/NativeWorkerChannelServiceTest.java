package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.credential.NativeCredentialIntentRepository;
import org.dromara.web.enterprise.credential.NativeSecretContentHmac;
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

    @Test void prismaProfileRequiresExplicitV2ImageAndExactPinnedFields() {
        var document=profiledDocument();
        assertEquals(document,NativeWorkerChannelService.parse(bytes(document),JSON,MANIFEST,Set.of(HOST),Set.of("sha256:"+A)));
        invalid(()->NativeWorkerChannelService.parse(bytes(document),JSON,MANIFEST,Set.of(HOST)));
        invalid(()->NativeWorkerChannelService.parse(bytes(document),JSON,MANIFEST,Set.of(HOST),Set.of("sha256:"+B)));
        invalid(()->NativeWorkerChannelService.parse(bytes(document),JSON,MANIFEST,Set.of(HOST),Set.of("sha256:"+A,"sha256:"+B)));
        var raw=new LinkedHashMap<>(JSON.map(document));raw.put("kind",NativeWorkerChannelService.KIND);
        invalid(()->NativeWorkerChannelService.parse(bytes(raw),JSON,MANIFEST,Set.of(HOST),Set.of("sha256:"+A)));
        raw.put("kind",NativeWorkerChannelService.KIND_V2);raw.remove("processProfile");
        invalid(()->NativeWorkerChannelService.parse(bytes(raw),JSON,MANIFEST,Set.of(HOST),Set.of("sha256:"+A)));
        raw.put("processProfile",Map.of("kind","unknown","imageId","sha256:"+A,
            "entryExecutableSha256","e".repeat(64),"helperExecutableSha256","f".repeat(64)));
        invalid(()->NativeWorkerChannelService.parse(bytes(raw),JSON,MANIFEST,Set.of(HOST),Set.of("sha256:"+A)));
    }

    @Test void oneWorkerAndExactPrismaChildAreObservedWithoutDroppingAnyProcess() {
        var probe=new FakeProbe(identity(UUID.randomUUID().toString(),1,4026534049L,100L),"digest-a");
        var original=profiledMaps(List.of(entry(),helper()));
        var service=service(()->original,profiledDocument(),probe);
        assertEquals(1,service.observeDeclared().workers().size());assertEquals(2,probe.calls);
        assertEquals(2,original.hosts().getFirst().containers().getFirst().processes().size());
        service.requireCurrentTopology(original);
        var added=profiledMaps(List.of(entry(),helper(),new NativeHostPidMap.Process(103L,101L,4026534049L,3L,102L,"python3.13","e".repeat(64))));
        assertThrows(RuntimeException.class,()->service.requireCurrentTopology(added));
        unavailable(()->service(()->original,document(A_SPEC),probe).observeDeclared());
    }

    @Test void missingUnknownReparentedOrChangedHelperNeverQualifiesAsSingleWorker() {
        var probe=new FakeProbe(identity(UUID.randomUUID().toString(),1,4026534049L,100L),"digest-a");
        var invalid=List.of(
            List.of(entry()),
            List.of(entry(),new NativeHostPidMap.Process(102L,101L,4026534049L,2L,101L)),
            List.of(entry(),new NativeHostPidMap.Process(102L,101L,4026534049L,2L,101L,"python3.13","f".repeat(64))),
            List.of(entry(),new NativeHostPidMap.Process(102L,999L,4026534049L,2L,101L,"query-engine-debian-openssl-3.0.x","f".repeat(64))),
            List.of(entry(),new NativeHostPidMap.Process(102L,101L,4026534050L,2L,101L,"query-engine-debian-openssl-3.0.x","f".repeat(64))),
            List.of(entry(),new NativeHostPidMap.Process(102L,101L,4026534049L,1L,101L,"query-engine-debian-openssl-3.0.x","f".repeat(64))),
            List.of(entry(),new NativeHostPidMap.Process(102L,101L,4026534049L,2L,99L,"query-engine-debian-openssl-3.0.x","f".repeat(64))),
            List.of(entry(),new NativeHostPidMap.Process(102L,101L,4026534049L,2L,101L,"query-engine-debian-openssl-3.0.x","0".repeat(64))),
            List.of(new NativeHostPidMap.Process(101L,0L,4026534049L,1L,100L,"python3.13","0".repeat(64)),helper())
        );
        for(var processes:invalid)unavailable(()->service(()->profiledMaps(processes),profiledDocument(),probe).observeDeclared());
        assertEquals(0,probe.calls);
    }

    private static NativeWorkerChannelService.Document profiledDocument() {
        return new NativeWorkerChannelService.Document(2,NativeWorkerChannelService.KIND_V2,MANIFEST,List.of(A_SPEC),
            new NativeWorkerChannelService.ProcessProfile(NativeWorkerChannelService.PRISMA_PROFILE,"sha256:"+A,"e".repeat(64),"f".repeat(64)));
    }
    private static NativeHostPidMap.Process entry(){return new NativeHostPidMap.Process(101L,0L,4026534049L,1L,100L,"python3.13","e".repeat(64));}
    private static NativeHostPidMap.Process helper(){return new NativeHostPidMap.Process(102L,101L,4026534049L,2L,101L,"query-engine-debian-openssl-3.0.x","f".repeat(64));}
    private static NativeHostPidMapService.CurrentMaps profiledMaps(List<NativeHostPidMap.Process> processes) {
        return new NativeHostPidMapService.CurrentMaps(MANIFEST,"trust",NOW,List.of(new NativeHostPidMapService.HostMap(
            HOST,"collector","map-a","census",List.of(new NativeHostPidMap.Container(A,101L,processes)))),"UNVERIFIED");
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

    @Test void everyDeclaredProcessMustResolveTheOriginalCredentialContentAndKeyVersion() {
        var first=new FakeProbe(identity(UUID.randomUUID().toString(),1,4026534049L,100L),"digest-a");
        var second=new FakeProbe(identity(UUID.randomUUID().toString(),1,4026534050L,200L),"digest-b");
        var intent=new NativeSecretContentHmac.Intent(1,101,UUID.randomUUID().toString(),UUID.randomUUID().toString(),
            42,7,6L,"9",UUID.randomUUID().toString(),List.of(new NativeSecretContentHmac.FieldPlan("apiKey",NativeSecretContentHmac.Action.REPLACE)));
        var stamp=new NativeSecretContentHmac.Stamp("e".repeat(64),"v1",NativeSecretContentHmac.ALGORITHM,NativeSecretContentHmac.CANONICAL);
        var plan=new NativeCredentialIntentRepository.Plan(intent,stamp,1,"SEND_CLAIMED",1,
            UUID.randomUUID().toString(),NOW,NOW,"UNKNOWN",null);
        first.credential=new NativeProcessApiAdapter.CredentialInspection(adoption(first.first,COST),stamp);
        second.credential=new NativeProcessApiAdapter.CredentialInspection(adoption(second.first,COST),stamp);
        var service=service(()->maps("map-a",false),document(A_SPEC,B_SPEC),first,second);
        assertEquals(2,service.observeDeclaredCredentialWithin(DEPLOYMENT,"902","1","2",COST,plan,Duration.ofSeconds(8)).adoptions().size());
        var prices=Map.<String,Object>of("input_cost_per_token",new java.math.BigDecimal("0.000002"));
        var expected=new NativeWorkerChannelService.CostExpectation(COST,prices);
        var catalog=new NativeModelCostApiAdapter.Catalog(NativeCostSchema.CATALOG_VERSION,NOW);
        first.cost=new NativeProcessApiAdapter.CostInspection(adoption(first.first,COST),catalog,prices,"CNY");
        var later=new NativeProcessApiAdapter.ProcessIdentity(new NativeProcessApiAdapter.Observation(
            second.first.observation().processId(),"ACCEPTING",null,0,0,false,NOW.plusSeconds(1)),1,4026534050L,200L);
        second.cost=new NativeProcessApiAdapter.CostInspection(adoption(later,COST),catalog,prices,"CNY");
        assertEquals(2,service.observeDeclaredConfigurationWithin(DEPLOYMENT,"902","1","2",COST,plan,expected,Duration.ofSeconds(8)).adoptions().size());
        second.cost=new NativeProcessApiAdapter.CostInspection(adoption(identity(UUID.randomUUID().toString(),1,4026534050L,200L),COST),catalog,prices,"CNY");
        unavailable(()->service.observeDeclaredConfigurationWithin(DEPLOYMENT,"902","1","2",COST,plan,expected,Duration.ofSeconds(8)));
        for(var wrong:List.of(new NativeSecretContentHmac.Stamp("f".repeat(64),"v1",stamp.algorithm(),stamp.canonicalVersion()),
                              new NativeSecretContentHmac.Stamp(stamp.hash(),"v2",stamp.algorithm(),stamp.canonicalVersion()))) {
            second.credential=new NativeProcessApiAdapter.CredentialInspection(adoption(second.first,COST),wrong);
            unavailable(()->service.observeDeclaredCredentialWithin(DEPLOYMENT,"902","1","2",COST,plan,Duration.ofSeconds(8)));
        }
        second.credential=null;
        unavailable(()->service.observeDeclaredCredentialWithin(DEPLOYMENT,"902","1","2",COST,plan,Duration.ofSeconds(8)));
        second.credential=new NativeProcessApiAdapter.CredentialInspection(
            adoption(identity(UUID.randomUUID().toString(),1,4026534050L,200L),COST),stamp);
        unavailable(()->service.observeDeclaredCredentialWithin(DEPLOYMENT,"902","1","2",COST,plan,Duration.ofSeconds(8)));
    }

    @Test void everyDeclaredProcessMustLoadTheEntireFrozenPriceSnapshot() {
        var first=new FakeProbe(identity(UUID.randomUUID().toString(),1,4026534049L,100L),"digest-a");
        var second=new FakeProbe(identity(UUID.randomUUID().toString(),1,4026534050L,200L),"digest-b");
        var prices=Map.<String,Object>of("input_cost_per_token",new java.math.BigDecimal("0.000002"));
        var expected=new NativeWorkerChannelService.CostExpectation(COST,prices);
        var catalog=new NativeModelCostApiAdapter.Catalog(NativeCostSchema.CATALOG_VERSION,NOW);
        first.cost=new NativeProcessApiAdapter.CostInspection(adoption(first.first,COST),catalog,prices,"CNY");
        second.cost=new NativeProcessApiAdapter.CostInspection(adoption(second.first,COST),catalog,prices,"CNY");
        var service=service(()->maps("map-a",false),document(A_SPEC,B_SPEC),first,second);
        assertEquals(2,service.observeDeclaredConfigurationWithin(DEPLOYMENT,"902","1","2",COST,null,expected,Duration.ofSeconds(8)).adoptions().size());
        assertFalse(service.observeDeclaredConfigurationWithin(DEPLOYMENT,"902","1","2",COST,null,expected,Duration.ofSeconds(8)).retainedPrices());
        first.cost=new NativeProcessApiAdapter.CostInspection(adoption(first.first,COST),catalog,prices,"CNY",NativeProcessApiAdapter.PriceRetention.expected());
        assertFalse(service.observeDeclaredConfigurationWithin(DEPLOYMENT,"902","1","2",COST,null,expected,Duration.ofSeconds(8)).retainedPrices());
        second.cost=new NativeProcessApiAdapter.CostInspection(adoption(second.first,COST),catalog,prices,"CNY",NativeProcessApiAdapter.PriceRetention.expected());
        assertTrue(service.observeDeclaredConfigurationWithin(DEPLOYMENT,"902","1","2",COST,null,expected,Duration.ofSeconds(8)).retainedPrices());
        for(var invalid:List.of(
            new NativeProcessApiAdapter.CostInspection(adoption(second.first,COST),catalog,Map.of("input_cost_per_token",new java.math.BigDecimal("0.000003")),"CNY"),
            new NativeProcessApiAdapter.CostInspection(adoption(second.first,COST),catalog,Map.of("input_cost_per_token",new java.math.BigDecimal("0.000002"),"cache_read_input_token_cost",java.math.BigDecimal.ZERO),"CNY"),
            new NativeProcessApiAdapter.CostInspection(adoption(identity(UUID.randomUUID().toString(),1,4026534050L,200L),COST),catalog,prices,"CNY"),
            new NativeProcessApiAdapter.CostInspection(adoption(second.first,COST),catalog,prices,"USD"))) {
            second.cost=invalid;
            unavailable(()->service.observeDeclaredConfigurationWithin(DEPLOYMENT,"902","1","2",COST,null,expected,Duration.ofSeconds(8)));
        }
        second.cost=null;
        unavailable(()->service.observeDeclaredConfigurationWithin(DEPLOYMENT,"902","1","2",COST,null,expected,Duration.ofSeconds(8)));
    }

    @Test void teamAuthenticationRequiresMatchingNativeObjectsOnEveryDeclaredWorker() {
        var first=new FakeProbe(identity(UUID.randomUUID().toString(),1,4026534049L,100L),"digest-a");
        var second=new FakeProbe(identity(UUID.randomUUID().toString(),1,4026534050L,200L),"digest-b");
        var scope=new NativeModelAccessContract.TeamScope("dw-team","dw-org",List.of("dw-model-42-r3-p2"));
        first.team=team(first.first,scope.routes(),false);second.team=team(second.first,scope.routes(),false);
        var service=service(()->maps("map-a",false),document(A_SPEC,B_SPEC),first,second);
        var observed=service.observeDeclaredTeamWithin(scope,Duration.ofSeconds(8));
        assertEquals(2,observed.teams().size());assertEquals(2,observed.channels().workers().size());
        assertEquals(3,first.calls);assertEquals(3,second.calls);assertEquals("UNVERIFIED",observed.channels().retirementConclusion());
        second.team=team(second.first,List.of("dw-model-43-r1-p1"),false);
        unavailable(()->service.observeDeclaredTeamWithin(scope,Duration.ofSeconds(8)));
        second.team=null;unavailable(()->service.observeDeclaredTeamWithin(scope,Duration.ofSeconds(8)));
        second.team=team(identity(UUID.randomUUID().toString(),1,4026534050L,200L),scope.routes(),false);
        unavailable(()->service.observeDeclaredTeamWithin(scope,Duration.ofSeconds(8)));
    }

    @Test void emptyPermissionRequiresNativeBlockedAndAProcessRestartAfterCacheReadIsRejected() {
        var first=new FakeProbe(identity(UUID.randomUUID().toString(),1,4026534049L,100L),"digest-a");
        var second=new FakeProbe(identity(UUID.randomUUID().toString(),1,4026534050L,200L),"digest-b");
        var scope=new NativeModelAccessContract.TeamScope("dw-team","dw-org",List.of());
        first.team=team(first.first,List.of("dw-model-42-r3-p2"),true);second.team=team(second.first,List.of(),true);
        var service=service(()->maps("map-a",false),document(A_SPEC,B_SPEC),first,second);
        assertEquals(2,service.observeDeclaredTeamWithin(scope,Duration.ofSeconds(8)).teams().size());
        second.team=team(second.first,List.of(),false);unavailable(()->service.observeDeclaredTeamWithin(scope,Duration.ofSeconds(8)));
        second.team=team(second.first,List.of(),true);
        second.afterTeam=()->second.second=identity(UUID.randomUUID().toString(),1,4026534050L,201L);
        unavailable(()->service.observeDeclaredTeamWithin(scope,Duration.ofSeconds(8)));
    }

    @Test void teamInspectionCannotBorrowAMissingChannelChangedProcessSetOrBusinessTransaction() {
        var first=new FakeProbe(identity(UUID.randomUUID().toString(),1,4026534049L,100L),"digest-a");
        var second=new FakeProbe(identity(UUID.randomUUID().toString(),1,4026534050L,200L),"digest-b");
        var scope=new NativeModelAccessContract.TeamScope("dw-team","dw-org",List.of());
        first.team=team(first.first,List.of(),true);second.team=team(second.first,List.of(),true);
        unavailable(()->service(()->maps("map-a",false),document(A_SPEC),first).observeDeclaredTeamWithin(scope,Duration.ofSeconds(8)));
        var calls=new AtomicInteger();
        unavailable(()->service(()->maps("map-a",calls.getAndIncrement()!=0),document(A_SPEC,B_SPEC),first,second)
            .observeDeclaredTeamWithin(scope,Duration.ofSeconds(8)));
        org.springframework.transaction.support.TransactionSynchronizationManager.setActualTransactionActive(true);
        try{assertThrows(IllegalStateException.class,()->service(()->maps("map-a",false),document(A_SPEC,B_SPEC),first,second)
            .observeDeclaredTeamWithin(scope,Duration.ofSeconds(8)));}
        finally{org.springframework.transaction.support.TransactionSynchronizationManager.setActualTransactionActive(false);}
    }

    @Test void teamInspectionReobservesEveryChannelAfterIdenticalProcessesReceiveNewSignedCaptures() {
        var first=new FakeProbe(identity(UUID.randomUUID().toString(),1,4026534049L,100L),"digest-a");
        var second=new FakeProbe(identity(UUID.randomUUID().toString(),1,4026534050L,200L),"digest-b");
        var scope=new NativeModelAccessContract.TeamScope("dw-team","dw-org",List.of());
        first.team=team(first.first,List.of(),true);second.team=team(second.first,List.of(),true);
        var reads=new AtomicInteger();
        var observed=service(()->maps(reads.getAndIncrement()==0?"map-a":"map-b",false),document(A_SPEC,B_SPEC),first,second)
            .observeDeclaredTeamWithin(scope,Duration.ofSeconds(8));
        assertEquals(4,reads.get());assertEquals(6,first.calls);assertEquals(6,second.calls);
        assertEquals(2,first.teamCalls);assertEquals(2,second.teamCalls);
        assertTrue(observed.channels().workers().stream().allMatch(w->w.mapCaptureId().equals("map-b")));
    }

    @Test void teamInspectionCannotReuseAnEarlierMatchingAuthenticationObjectAfterSourceRefresh() {
        var first=new FakeProbe(identity(UUID.randomUUID().toString(),1,4026534049L,100L),"digest-a");
        var second=new FakeProbe(identity(UUID.randomUUID().toString(),1,4026534050L,200L),"digest-b");
        var scope=new NativeModelAccessContract.TeamScope("dw-team","dw-org",List.of());
        first.team=team(first.first,List.of(),true);second.team=team(second.first,List.of(),true);
        var reads=new AtomicInteger();
        unavailable(()->service(()->{
            int read=reads.getAndIncrement();if(read==1)first.team=team(first.first,List.of(),false);
            return maps(read==0?"map-a":"map-b",false);
        },document(A_SPEC,B_SPEC),first,second).observeDeclaredTeamWithin(scope,Duration.ofSeconds(8)));
        assertEquals(2,first.teamCalls);assertEquals(1,second.teamCalls);
    }

    @Test void teamInspectionDoesNotRepeatIndefinitelyWhenTheSourceKeepsRefreshing() {
        var first=new FakeProbe(identity(UUID.randomUUID().toString(),1,4026534049L,100L),"digest-a");
        var second=new FakeProbe(identity(UUID.randomUUID().toString(),1,4026534050L,200L),"digest-b");
        var scope=new NativeModelAccessContract.TeamScope("dw-team","dw-org",List.of());
        first.team=team(first.first,List.of(),true);second.team=team(second.first,List.of(),true);
        var reads=new AtomicInteger();
        unavailable(()->service(()->maps("map-"+reads.getAndIncrement(),false),document(A_SPEC,B_SPEC),first,second)
            .observeDeclaredTeamWithin(scope,Duration.ofSeconds(8)));
        assertEquals(4,reads.get());assertEquals(2,first.teamCalls);assertEquals(2,second.teamCalls);
    }

    @Test void teamInspectionCannotTreatAChangedPrismaChildAsASourceOnlyRefresh() {
        var probe=new FakeProbe(identity(UUID.randomUUID().toString(),1,4026534049L,100L),"digest-a");
        var scope=new NativeModelAccessContract.TeamScope("dw-team","dw-org",List.of());
        probe.team=team(probe.first,List.of(),true);
        var original=profiledMaps(List.of(entry(),helper()));
        var changed=profiledMaps(List.of(entry(),new NativeHostPidMap.Process(102L,101L,4026534049L,2L,102L,
            "query-engine-debian-openssl-3.0.x","f".repeat(64))));
        var reads=new AtomicInteger();
        unavailable(()->service(()->reads.getAndIncrement()==0?original:changed,profiledDocument(),probe)
            .observeDeclaredTeamWithin(scope,Duration.ofSeconds(8)));
        assertEquals(1,probe.teamCalls);assertEquals(3,probe.calls);
    }

    @Test void teamInspectionSourceRefreshSharesTheOriginalNetworkDeadline() {
        var first=new FakeProbe(identity(UUID.randomUUID().toString(),1,4026534049L,100L),"digest-a");
        var second=new FakeProbe(identity(UUID.randomUUID().toString(),1,4026534050L,200L),"digest-b");
        var scope=new NativeModelAccessContract.TeamScope("dw-team","dw-org",List.of());
        first.team=team(first.first,List.of(),true);second.team=team(second.first,List.of(),true);
        first.afterTeam=()->{try{Thread.sleep(25);}catch(InterruptedException failure){throw new IllegalStateException(failure);}};
        var reads=new AtomicInteger();
        service(()->maps(reads.getAndIncrement()==0?"map-a":"map-b",false),document(A_SPEC,B_SPEC),first,second)
            .observeDeclaredTeamWithin(scope,Duration.ofSeconds(2));
        assertEquals(6,first.timeouts.size());
        for(int i=1;i<first.timeouts.size();i++)assertTrue(first.timeouts.get(i).compareTo(first.timeouts.get(i-1))<0);
    }

    @Test void teamBindingReobservesAllChannelsWhenTheSameProcessRefreshesDuringIngressBinding() {
        var first=new FakeProbe(identity(UUID.randomUUID().toString(),1,4026534049L,100L),"digest-a");
        var second=new FakeProbe(identity(UUID.randomUUID().toString(),1,4026534050L,200L),"digest-b");
        var scope=new NativeModelAccessContract.TeamScope("dw-team","dw-org",List.of());
        first.team=team(first.first,List.of(),true);second.team=team(second.first,List.of(),true);
        first.afterTeam=()->{try{Thread.sleep(25);}catch(InterruptedException failure){throw new IllegalStateException(failure);}};
        var source=new java.util.concurrent.atomic.AtomicReference<>(maps("map-a",false));var bindings=new AtomicInteger();
        var bound=service(source::get,document(A_SPEC,B_SPEC),first,second).observeDeclaredTeamWithin(scope,Duration.ofSeconds(2),observed->{
            assertFalse(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive());
            if(bindings.incrementAndGet()==1){source.set(maps("map-b",false));throw new EnterpriseException("EXPLICIT_CAPTURE_CHANGED",409,"fixture");}
            assertTrue(observed.channels().workers().stream().allMatch(w->w.mapCaptureId().equals("map-b")));return "current-bound-source";
        });
        assertEquals("current-bound-source",bound.binding());assertEquals(2,bindings.get());
        assertEquals(2,first.teamCalls);assertEquals(2,second.teamCalls);
        assertEquals(6,first.timeouts.size());
        for(int i=1;i<first.timeouts.size();i++)assertTrue(first.timeouts.get(i).compareTo(first.timeouts.get(i-1))<0);
    }
    @Test void teamBindingDoesNotRetryAnUnchangedSourceChangedProcessOrRepeatedRefresh() {
        for(String mode:List.of("UNCHANGED","CHANGED_PROCESS","REPEATED_REFRESH")) {
            var first=new FakeProbe(identity(UUID.randomUUID().toString(),1,4026534049L,100L),"digest-a");
            var second=new FakeProbe(identity(UUID.randomUUID().toString(),1,4026534050L,200L),"digest-b");
            var scope=new NativeModelAccessContract.TeamScope("dw-team","dw-org",List.of());
            first.team=team(first.first,List.of(),true);second.team=team(second.first,List.of(),true);
            var source=new java.util.concurrent.atomic.AtomicReference<>(maps("map-a",false));var bindings=new AtomicInteger();
            unavailable(()->service(source::get,document(A_SPEC,B_SPEC),first,second).observeDeclaredTeamWithin(scope,Duration.ofSeconds(2),observed->{
                int call=bindings.incrementAndGet();
                if(!mode.equals("UNCHANGED"))source.set(maps("map-"+call,mode.equals("CHANGED_PROCESS")));
                throw new EnterpriseException("EXPLICIT_BINDING_FAILURE",409,"fixture");
            }));
            assertEquals(mode.equals("REPEATED_REFRESH")?2:1,bindings.get());
            assertEquals(bindings.get(),first.teamCalls);assertEquals(bindings.get(),second.teamCalls);
        }
    }
    private static NativeV1AdminAdapter.ProcessTeamAuthenticationObservation team(NativeProcessApiAdapter.ProcessIdentity process,List<String> routes,boolean blocked){
        return new NativeV1AdminAdapter.ProcessTeamAuthenticationObservation(process.observation().processId(),
            new NativeV1AdminAdapter.TeamModelAccessObservation("dw-team","dw-org",routes,blocked,NOW));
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
        private NativeProcessApiAdapter.ProcessIdentity second;private int calls,teamCalls;
        private final List<Duration> timeouts=new ArrayList<>();
        private NativeProcessApiAdapter.ModelInspection model;
        private NativeProcessApiAdapter.CredentialInspection credential;
        private NativeProcessApiAdapter.CostInspection cost;
        private NativeV1AdminAdapter.ProcessTeamAuthenticationObservation team;
        private Runnable afterTeam=()->{};
        FakeProbe(NativeProcessApiAdapter.ProcessIdentity first,String digest){this.first=first;this.digest=digest;}
        public NativeProcessApiAdapter.ProcessIdentity inspect(Duration timeout){assertTrue(timeout.toNanos()>0);calls++;timeouts.add(timeout);return first;}
        public NativeProcessApiAdapter.ProcessIdentity inspect(String expected,Duration timeout){
            assertTrue(timeout.toNanos()>0);
            calls++;timeouts.add(timeout);assertEquals(first.observation().processId(),expected);return second==null?first:second;
        }
        public NativeProcessApiAdapter.ModelInspection inspectModel(String expected,String deployment,Duration timeout){
            assertTrue(timeout.toNanos()>0);assertEquals(first.observation().processId(),expected);
            assertEquals(DEPLOYMENT,deployment);return model;
        }
        public NativeProcessApiAdapter.CredentialInspection inspectCredential(String expected,String deployment,
            NativeSecretContentHmac.Intent intent,String keyId,Duration timeout){
            assertTrue(timeout.toNanos()>0);assertEquals(first.observation().processId(),expected);
            assertEquals(DEPLOYMENT,deployment);assertEquals(42,intent.providerId());assertEquals("v1",keyId);
            return credential;
        }
        public String channelDigest(){return digest;}
        public NativeProcessApiAdapter.CostInspection inspectCost(String expected,String deployment,Duration timeout){
            assertTrue(timeout.toNanos()>0);assertEquals(first.observation().processId(),expected);assertEquals(DEPLOYMENT,deployment);
            return cost;
        }
        public NativeV1AdminAdapter.ProcessTeamAuthenticationObservation inspectTeamAuthentication(String expected,String teamId,String organization,Duration timeout){
            assertTrue(timeout.toNanos()>0);assertEquals(first.observation().processId(),expected);
            assertEquals("dw-team",teamId);assertEquals("dw-org",organization);teamCalls++;afterTeam.run();return team;
        }
        public void close(){ }
    }
}
