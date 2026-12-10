package org.dromara.web.enterprise.model;

import org.junit.jupiter.api.Test;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.dromara.web.enterprise.model.AiGrantContracts.*;
import static org.dromara.web.enterprise.model.ModelGrantEvaluator.*;

class ModelGrantEvaluatorTest {
    @Test void everyExplicitAncestorIntersectsAndAnyDenyWins() {
        var universe=Map.<String,List<DenialReason>>of("1",List.of(),"2",List.of(),"3",List.of(new DenialReason("MODEL_DISABLED","MODEL","3")));
        var enterprise=new Layer(new Subject(SubjectType.ENTERPRISE,"1"),AllowMode.EXPLICIT,List.of("1","2","3"),List.of(),"1");
        var parent=new Layer(new Subject(SubjectType.DEPARTMENT,"10"),AllowMode.EXPLICIT,List.of("1","2"),List.of("2"),"1");
        var child=new Layer(new Subject(SubjectType.DEPARTMENT,"11"),AllowMode.INHERIT,List.of(),List.of(),"0");
        var user=new Layer(new Subject(SubjectType.USER,"20"),AllowMode.EXPLICIT,List.of("2"),List.of(),"1");
        assertEquals(List.of("1"),evaluate(universe,List.of(enterprise,parent,child),List.of()).effective());
        var result=evaluate(universe,List.of(enterprise,parent,child,user),List.of());assertTrue(result.effective().isEmpty());
        assertTrue(result.denied().stream().filter(item->item.modelId().equals("2")).findFirst().orElseThrow().reasons().contains(new DenialReason("DENIED_BY_SUBJECT","DEPARTMENT","10")));
    }
    @Test void unconfiguredEnterpriseAndExplicitEmptyFailClosedButInheritanceDoesNotAddAnIntersection() {
        var universe=Map.<String,List<DenialReason>>of("1",List.of());
        var empty=new Layer(new Subject(SubjectType.ENTERPRISE,"1"),AllowMode.EXPLICIT,List.of(),List.of(),"0");
        assertTrue(evaluate(universe,List.of(empty),List.of()).effective().isEmpty());
        var root=new Layer(empty.subject(),AllowMode.EXPLICIT,List.of("1"),List.of(),"1");
        var inherit=new Layer(new Subject(SubjectType.USER,"2"),AllowMode.INHERIT,List.of(),List.of(),"0");
        assertEquals(List.of("1"),evaluate(universe,List.of(root,inherit),List.of()).effective());
        assertTrue(evaluate(universe,List.of(root,new Layer(inherit.subject(),AllowMode.EXPLICIT,List.of(),List.of(),"1")),List.of()).effective().isEmpty());
    }
}
