package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import tools.jackson.databind.json.JsonMapper;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.*;
import static org.dromara.web.enterprise.gateway.NativeBudgetContracts.SubjectType;
import static org.dromara.web.enterprise.gateway.NativeBudgetManagementContracts.*;

/** Strict public adjustment contract; synthetic inputs only, no native execution qualification. */
class NativeBudgetManagementContractsTest {
    private final AiJson json=new AiJson(JsonMapper.builder().build());
    @ParameterizedTest @ValueSource(strings={"1","0.000000000000000001","99999999999999999999.123456789123456789"})
    void preservesExactPositiveDecimalStrings(String amount){assertEquals(amount,change(SubjectType.USER,BudgetAction.LIMIT,amount).amount().toPlainString());}
    @ParameterizedTest @ValueSource(strings={"0","0.0","0.000000000000000000"})
    void zeroIsAnExplicitLimit(String amount){
        for(var type:SubjectType.values())assertEquals(0,change(type,BudgetAction.LIMIT,amount).amount().signum());
    }
    @ParameterizedTest @ValueSource(strings={"-1","+1","01","1e3","1.",".1"," 1","1 ","100000000000000000000","1.0000000000000000001"})
    void rejectsNoncanonicalOrOutOfRangeAmounts(String amount){assertThrows(EnterpriseException.class,()->change(SubjectType.USER,BudgetAction.LIMIT,amount));}
    @Test void removeIsExplicitNullAndOnlyOptionalSubjects(){
        for(var type:List.of(SubjectType.USER,SubjectType.DEPARTMENT))assertNull(change(type,BudgetAction.REMOVE,null).amount());
        assertThrows(EnterpriseException.class,()->change(SubjectType.ENTERPRISE,BudgetAction.REMOVE,null));
        assertThrows(EnterpriseException.class,()->change(SubjectType.USER,BudgetAction.REMOVE,"1"));
        assertThrows(EnterpriseException.class,()->change(SubjectType.USER,BudgetAction.LIMIT,null));
    }
    @Test void nativeIdentityCounterPeriodAndNumericAmountCannotEnterThePublicDto(){
        var body=new LinkedHashMap<String,Object>();body.put("contractVersion",VERSION);body.put("executionBackend","LITELLM_DB_API");body.put("expectedVersion","1");body.put("action","LIMIT");body.put("maxBudget","100");
        for(String name:List.of("nativeId","budgetId","spend","budgetDuration","budgetResetAt","tags")){
            var invalid=new LinkedHashMap<>(body);invalid.put(name,"caller-controlled");assertThrows(EnterpriseException.class,()->json.read(json.write(invalid),Proposal.class));
        }
        body.put("maxBudget",100);assertThrows(EnterpriseException.class,()->json.read(json.write(body),Proposal.class));
    }
    @Test void explicitNativeVersionAndBackendAreRequired(){
        assertThrows(EnterpriseException.class,()->validate(new Proposal(null,ExecutionBackend.LITELLM_DB_API,"1",BudgetAction.LIMIT,"1"),SubjectType.USER));
        assertThrows(EnterpriseException.class,()->json.read(json.write(new Proposal(VERSION,ExecutionBackend.LITELLM_DB_API,"1",BudgetAction.LIMIT,"1")).replace("LITELLM_DB_API","LEGACY_PACKAGE"),Proposal.class));
        assertThrows(EnterpriseException.class,()->validate(new Proposal(VERSION,ExecutionBackend.LITELLM_DB_API,"0",BudgetAction.LIMIT,"1"),SubjectType.USER));
    }
    @Test void previewBindsBusinessSubjectAndExactIntent(){
        var request=preview(SubjectType.DEPARTMENT,"102","3",BudgetAction.REMOVE,null,json);
        assertEquals(AiContracts.ImpactAction.BUDGET_ADJUST,request.action());assertEquals("DEPARTMENT:102",request.targetId());
        assertEquals("REMOVE",request.proposed().budgetAction());assertNull(request.proposed().budgetAmount());assertEquals("3",request.expectedVersion());
    }
    @Test void oldCommandReceiptWithoutTargetTypeRemainsReadableWithoutChangingItsId(){
        var old=json.read("{\"commandId\":\"11111111-1111-4111-8111-111111111111\",\"operationId\":\"22222222-2222-4222-8222-222222222222\",\"kind\":\"BUDGET_ADJUST\",\"targetId\":\"102\",\"state\":\"ACCEPTED\",\"acceptedAt\":\"2026-11-01T00:00:00Z\",\"pollAfterSeconds\":2}",AiContracts.Accepted.class);
        assertEquals("102",old.targetId());assertNull(old.targetType());
    }
}
