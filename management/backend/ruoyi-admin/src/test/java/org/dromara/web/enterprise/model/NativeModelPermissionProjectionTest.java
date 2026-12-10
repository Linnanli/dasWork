package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseException;
import org.junit.jupiter.api.Test;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.dromara.web.enterprise.model.AiGrantContracts.*;
import static org.dromara.web.enterprise.model.ModelGrantEvaluator.*;
import static org.dromara.web.enterprise.model.NativeModelPermissionProjection.*;

class NativeModelPermissionProjectionTest {
    private static final Subject ENTERPRISE=new Subject(SubjectType.ENTERPRISE,"1"),PARENT=new Subject(SubjectType.DEPARTMENT,"10"),
        CHILD=new Subject(SubjectType.DEPARTMENT,"11"),LEAF=new Subject(SubjectType.DEPARTMENT,"12"),USER=new Subject(SubjectType.USER,"20");
    private static final List<Route> ROUTES=List.of(new Route("100","2","3"),new Route("101","4","5"));

    @Test void historicalWireShapeAndCurrentConfigurationIdentityRemainDistinct(){
        var json=new org.dromara.web.enterprise.integration.AiJson(tools.jackson.databind.json.JsonMapper.builder().build());
        String legacy="{\"modelId\":\"100\",\"modelRevision\":\"2\",\"priceRevision\":\"3\"}";
        assertEquals(legacy,json.write(ROUTES.getFirst()));assertEquals(ROUTES.getFirst(),json.read(legacy,Route.class));
        String command=UUID.randomUUID().toString();var current=Route.current("100","2",command,"dw-model-100");
        assertNull(current.priceRevision());assertEquals("dw-model-100",current.nativeRoute());
        assertEquals(Set.of("modelId","modelRevision","configurationCommandId","route"),json.map(current).keySet());
        assertEquals(current,json.read(json.write(current),Route.class));assertNotEquals(current,ROUTES.getFirst());
        assertEquals("dw-model-100-r2-p3",Route.current("100","2",command,"dw-model-100-r2-p3").nativeRoute());
    }
    @Test void currentRoutesRejectMixedLegacyIdentityMissingCommandsAndOtherModelRoutes(){
        String command=UUID.randomUUID().toString();
        assertThrows(EnterpriseException.class,()->new Route("100","2","3",command,"dw-model-100"));
        assertThrows(EnterpriseException.class,()->new Route("100","2",null,null,"dw-model-100"));
        assertThrows(EnterpriseException.class,()->Route.current("100","2",command.toUpperCase(Locale.ROOT),"dw-model-100"));
        assertThrows(EnterpriseException.class,()->Route.current("100","2",command,"dw-model-101"));
        assertThrows(EnterpriseException.class,()->Route.current("100","2",command,"https://upstream.invalid"));
        assertThrows(EnterpriseException.class,()->Route.current("100","2",command,"dw-model-100-r0-p1"));
    }
    @Test void stableNativeRouteDoesNotMakeAnOldConfigurationPermissionCurrent(){
        String command=UUID.randomUUID().toString();var selected=Route.current("100","2",command,"dw-model-100");
        var current=scope(calculate(snapshot(),List.of(selected,ROUTES.getLast())),PARENT);
        assertEquals(List.of("dw-model-100"),current.routes());assertTrue(current.permits(selected));
        assertFalse(current.permits(Route.current("100","2",UUID.randomUUID().toString(),"dw-model-100")));
        assertFalse(current.permits(ROUTES.getFirst()));
        var denied=scope(calculate(snapshot().disabled("MODEL","100"),List.of(selected,ROUTES.getLast())),PARENT);
        assertTrue(denied.models().isEmpty());
    }
    @Test void aConfigurationChangeRecalculatesD01EvenWhenItsNativeRouteIsStable(){
        var json=new org.dromara.web.enterprise.integration.AiJson(tools.jackson.databind.json.JsonMapper.builder().build());
        var first=calculate(snapshot(),List.of(Route.current("100","2",UUID.randomUUID().toString(),"dw-model-100"),ROUTES.getLast()));
        Map<Subject,Scope> previous=new HashMap<>();first.scopes().forEach(value->previous.put(value.subject(),value));
        var next=List.of(Route.current("100","2",UUID.randomUUID().toString(),"dw-model-100"),ROUTES.getLast());
        var recalculated=calculate(snapshot(),next,previous,json);
        assertEquals(calculate(snapshot(),next),recalculated);
        assertNotEquals(scope(first,PARENT).evaluationDigest(),scope(recalculated,PARENT).evaluationDigest());
        assertEquals(scope(first,PARENT).routes(),scope(recalculated,PARENT).routes());
    }

    @Test void departmentProjectionUsesEveryAncestorAndEmployeeRestrictionRemainsSeparate(){
        var snapshot=snapshot();var batch=calculate(snapshot,ROUTES);
        for(var projected:batch.scopes())assertEquals(snapshot.effective(projected.subject()).effective(),projected.modelIds());
        assertEquals(List.of("100","101"),scope(batch,ENTERPRISE).modelIds());assertEquals(List.of("100"),scope(batch,LEAF).modelIds());
        assertTrue(scope(batch,USER).modelIds().isEmpty());
        assertEquals(new Source("9","7","8"),batch.source());
        assertEquals(List.of("dw-model-100-r2-p3"),scope(batch,LEAF).team("dw-team","dw-org").routes());
        assertThrows(EnterpriseException.class,()->scope(batch,USER).team("dw-team","dw-org"));
    }
    @Test void emptyExplicitScopeBlocksAllDescendantsAndInheritanceAddsNoRestriction(){
        var snapshot=snapshot().withGrant(new Layer(CHILD,AllowMode.EXPLICIT,List.of(),List.of(),"4"));
        var batch=calculate(snapshot,ROUTES);
        for(Subject subject:List.of(CHILD,LEAF,USER))assertTrue(scope(batch,subject).models().isEmpty());
        assertEquals(Map.of("team_id","dw-team","blocked",true),scope(batch,LEAF).team("dw-team","dw-org").updateBody());
        assertEquals(List.of("100"),scope(batch,PARENT).modelIds());
    }
    @Test void aKeyRemainsBoundToExactlyItsSelectedModelAndPriceRevision(){
        var scope=scope(calculate(snapshot(),ROUTES),PARENT);
        assertTrue(scope.permits(ROUTES.getFirst()));assertFalse(scope.permits(ROUTES.getLast()));
        assertFalse(scope.permits(new Route("100","2","4")));assertFalse(scope.permits(new Route("100","3","3")));
        assertThrows(UnsupportedOperationException.class,()->scope.models().clear());
    }
    @Test void missingOrAmbiguousBindingsPreventPublishingAnIncompleteProjection(){
        assertEquals("NATIVE_PERMISSION_BINDING_UNAVAILABLE",assertThrows(EnterpriseException.class,()->calculate(snapshot(),List.of(ROUTES.getFirst()))).code());
        assertThrows(EnterpriseException.class,()->calculate(snapshot(),List.of(ROUTES.getFirst(),new Route("100","2","4"))));
    }
    @Test void departmentMoveAndAccountDisableRecomputeTheAffectedEmployee(){
        var before=snapshot();var people=new HashMap<>(before.people());people.put(20L,new ModelGrantPolicy.Person(20,30,"employee",true));
        var moved=new ModelGrantPolicy.Snapshot(before.departments(),people,before.grants(),before.universe(),before.names(),before.providerIds(),"8","10","9");
        assertEquals(List.of("101"),scope(calculate(moved,ROUTES),USER).modelIds());
        people.put(20L,new ModelGrantPolicy.Person(20,30,"employee",false));
        assertTrue(scope(calculate(moved,ROUTES),USER).models().isEmpty());
        assertEquals(List.of("100"),scope(calculate(moved,ROUTES),LEAF).modelIds());
    }
    @Test void disabledOrUnqualifiedModelCannotAppearEvenWhenAllGrantsAllowIt(){
        var before=snapshot();var universe=new HashMap<>(before.universe());universe.put("100",List.of(new DenialReason("QUALIFICATION_UNAVAILABLE","MODEL","100")));
        var unavailable=new ModelGrantPolicy.Snapshot(before.departments(),before.people(),before.grants(),universe,before.names(),before.providerIds(),"8","10","8");
        assertTrue(scope(calculate(unavailable,ROUTES),LEAF).models().isEmpty());
    }
    @Test void mixedSourceVersionsAndDuplicateSubjectsCannotBecomeOneBatch(){
        var batch=calculate(snapshot(),ROUTES);var scope=scope(batch,LEAF);
        assertThrows(EnterpriseException.class,()->new Batch(new Source("10","8","9"),List.of(scope)));
        assertThrows(EnterpriseException.class,()->new Batch(batch.source(),List.of(scope,scope)));
        assertThrows(EnterpriseException.class,()->new Scope(new Subject(null,"1"),batch.source(),List.of()));
    }
    @Test void incrementalEvaluationReusesOnlySubjectsWithIdenticalAuthorityDependencies(){
        var json=new org.dromara.web.enterprise.integration.AiJson(tools.jackson.databind.json.JsonMapper.builder().build());
        var first=calculate(snapshot(),ROUTES);Map<Subject,Scope> prior=new HashMap<>();first.scopes().forEach(scope->prior.put(scope.subject(),scope));
        var changed=org.mockito.Mockito.spy(snapshot().withGrant(new Layer(USER,AllowMode.INHERIT,List.of(),List.of(),"6")));
        var incremental=calculate(changed,ROUTES,prior,json);
        org.mockito.Mockito.verify(changed).effective(USER);
        for(Subject subject:List.of(ENTERPRISE,PARENT,CHILD,LEAF))org.mockito.Mockito.verify(changed,org.mockito.Mockito.never()).effective(subject);
        assertEquals(calculate(changed,ROUTES),incremental);
        assertEquals(List.of("100"),scope(incremental,USER).modelIds());
        assertEquals(snapshot().effective(USER).denied().stream().flatMap(item->item.reasons().stream()).map(DenialReason::code).distinct().sorted().toList(),scope(first,USER).reasonCodes());
        var movedPeople=new HashMap<>(changed.people());movedPeople.put(20L,new ModelGrantPolicy.Person(20,30,"employee",true));
        var moved=new ModelGrantPolicy.Snapshot(changed.departments(),movedPeople,changed.grants(),changed.universe(),changed.names(),changed.providerIds(),"10","11","12");
        assertEquals(calculate(moved,ROUTES),calculate(moved,ROUTES,prior,json));
        var denied=moved.disabled("MODEL","100");assertEquals(calculate(denied,ROUTES),calculate(denied,ROUTES,prior,json));
    }
    private static Scope scope(Batch batch,Subject subject){return batch.scopes().stream().filter(scope->scope.subject().equals(subject)).findFirst().orElseThrow();}
    private static ModelGrantPolicy.Snapshot snapshot(){
        var departments=Map.of(10L,new ModelGrantPolicy.Department(10,0,true),11L,new ModelGrantPolicy.Department(11,10,true),
            12L,new ModelGrantPolicy.Department(12,11,true),30L,new ModelGrantPolicy.Department(30,0,true));
        var people=Map.of(20L,new ModelGrantPolicy.Person(20,12,"employee",true));
        var grants=Map.of(ENTERPRISE,new Layer(ENTERPRISE,AllowMode.EXPLICIT,List.of("100","101"),List.of(),"2"),
            PARENT,new Layer(PARENT,AllowMode.EXPLICIT,List.of("100","101"),List.of("101"),"3"),
            LEAF,new Layer(LEAF,AllowMode.EXPLICIT,List.of("100","101"),List.of(),"4"),
            USER,new Layer(USER,AllowMode.EXPLICIT,List.of("101"),List.of(),"5"));
        return new ModelGrantPolicy.Snapshot(departments,people,grants,Map.of("100",List.of(),"101",List.of()),Map.of(),Map.of(),"7","9","8");
    }
}
