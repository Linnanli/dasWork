package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.junit.jupiter.api.Test;
import java.math.BigDecimal;
import java.time.*;
import java.util.*;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.*;
import static org.junit.jupiter.api.Assertions.*;

class NativeV1ContractsTest {
    @Test void explicitCalendarMonthCrossesShanghaiMidnightAndYear(){
        assertEquals(Instant.parse("2026-10-31T16:00:00Z"),nextReset(Instant.parse("2026-10-31T15:59:59Z")));
        assertEquals(Instant.parse("2026-11-30T16:00:00Z"),nextReset(Instant.parse("2026-10-31T16:00:00Z")));
        assertEquals(Instant.parse("2026-12-31T16:00:00Z"),nextReset(Instant.parse("2026-12-31T15:59:59Z")));
        assertEquals(Instant.parse("2028-02-29T16:00:00Z"),nextReset(Instant.parse("2028-02-01T00:00:00Z")));
    }
    @Test void zeroNullAndRemoveRemainDistinctAtEveryLayer(){
        for(Subject subject:Subject.values()){
            var zero=new BudgetChange(subject,BudgetAction.LIMIT,BigDecimal.ZERO);
            assertEquals(BigDecimal.ZERO,budgetAdjustment("dw-test",zero).get("max_budget"));
        }
        var unlimited = budgetInitialization("dw-enterprise", null, Subject.ORGANIZATION, Instant.now());
        assertTrue(unlimited.containsKey("max_budget"));
        assertNull(unlimited.get("max_budget"));
        assertThrows(EnterpriseException.class,()->new BudgetChange(Subject.USER,BudgetAction.LIMIT,null));
        assertThrows(EnterpriseException.class,()->new BudgetChange(Subject.DEPARTMENT,BudgetAction.LIMIT,new BigDecimal("-1")));
        assertThrows(EnterpriseException.class,()->new BudgetChange(Subject.USER,BudgetAction.REMOVE,BigDecimal.ONE));
    }
    @Test void adjustmentNeverResetsCycleOrSpendAndRemovalSendsExplicitNull(){
        for(Subject subject:Subject.values()){
            var body=budgetAdjustment("dw-test",new BudgetChange(subject,BudgetAction.LIMIT,new BigDecimal("100")));
            assertEquals(2,body.size());assertEquals(new BigDecimal("100"),body.get("max_budget"));
            assertTrue(Collections.disjoint(body.keySet(),Set.of("spend","budget_id","budget_duration","budget_reset_at")));
        }
        var removed=budgetAdjustment("dw-department",new BudgetChange(Subject.DEPARTMENT,BudgetAction.REMOVE,null));
        assertTrue(removed.containsKey("max_budget"));assertNull(removed.get("max_budget"));
        var init=budgetInitialization("dw-budget",null,Subject.DEPARTMENT,Instant.parse("2026-10-15T00:00:00Z"));
        assertTrue(init.containsKey("max_budget"));assertNull(init.get("max_budget"));assertEquals("1mo",init.get("budget_duration"));assertEquals("2026-10-31T16:00:00Z",init.get("budget_reset_at"));
    }
    @Test void keyHasNonemptyPriceVersionRouteAllAncestorsAndNativePrincipals(){
        var tags=new ArrayList<>(List.of("dw-root","dw-parent","dw-leaf","dw-parent"));
        var binding=new KeyBinding("dw-org","dw-user","dw-team",tags,7,8);tags.clear();assertEquals(List.of("dw-root","dw-parent","dw-leaf"),binding.ancestorTags());
        var spec=new KeySpecification(UUID.randomUUID().toString(),UUID.randomUUID().toString(),"dw-model-42-r3-p2",LiteLlmAdminAdapter.Protocol.RESPONSES,binding);
        var body=spec.generateBody();assertEquals(List.of("dw-model-42-r3-p2"),body.get("models"));assertEquals("dw-org",body.get("organization_id"));
        assertEquals("dw-user",body.get("user_id"));assertEquals("dw-team",body.get("team_id"));assertEquals(binding.ancestorTags(),body.get("tags"));
        assertEquals(binding.ancestorTags(),spec.metadata().get("tags"));assertEquals(VERSION,spec.metadata().get("dw_contract"));assertEquals("300s",body.get("duration"));
        assertThrows(UnsupportedOperationException.class,()->binding.ancestorTags().clear());
        assertThrows(EnterpriseException.class,()->new KeyBinding("dw-org","dw-user","dw-team",List.of(),7,8));
        for(String route:List.of("","*","m-42-r-3","dw-model-42-r3","dw-model-42-r3-p0"))assertThrows(EnterpriseException.class,()->new KeySpecification(spec.credentialId(),spec.bindingId(),route,spec.protocol(),binding));
    }
}
