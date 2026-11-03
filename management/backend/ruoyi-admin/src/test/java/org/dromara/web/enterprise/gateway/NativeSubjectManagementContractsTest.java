package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;
import java.math.BigDecimal;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.dromara.web.enterprise.gateway.NativeSubjectManagementContracts.*;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.*;

class NativeSubjectManagementContractsTest {
    private static final AiJson JSON=new AiJson(JsonMapper.builder().build());
    @Test void preciseInitialLimitIsAStringAndOptionalSubjectsRequireExplicitRemove(){
        assertEquals(new BigDecimal("100.123456789123456789"),validate(create(Subject.ORGANIZATION,"1",BudgetAction.LIMIT,"100.123456789123456789")));
        assertNull(validate(create(Subject.DEPARTMENT,"100",BudgetAction.REMOVE,null)));
        assertNull(validate(create(Subject.USER,"2",BudgetAction.REMOVE,null)));
        assertThrows(EnterpriseException.class,()->validate(create(Subject.DEPARTMENT,"100",null,null)));
    }
    @Test void explicitZeroRemainsAZeroLimitAndOrganizationCannotRemoveItsBudget(){
        for(String value:List.of("0","0.000"))assertEquals(new BigDecimal(value),validate(create(Subject.ORGANIZATION,"1",BudgetAction.LIMIT,value)));
        assertNull(validate(create(Subject.DEPARTMENT,"100",BudgetAction.REMOVE,null)));
        assertThrows(EnterpriseException.class,()->validate(create(Subject.ORGANIZATION,"1",BudgetAction.REMOVE,null)));
    }
    @Test void malformedAmountOrBusinessIdentityAndInitialUserLimitsAreRejected(){
        for(String value:List.of("-1","1e2","01"," 100","100.","1.0000000000000000001","100000000000000000000"))
            assertThrows(EnterpriseException.class,()->validate(create(Subject.ORGANIZATION,"1",BudgetAction.LIMIT,value)));
        for(String id:List.of("0","01","-1","9223372036854775808"))assertThrows(EnterpriseException.class,()->validate(create(Subject.USER,id,BudgetAction.REMOVE,null)));
        assertThrows(EnterpriseException.class,()->validate(create(Subject.USER,"2",BudgetAction.LIMIT,"100")));
        assertThrows(EnterpriseException.class,()->validate(create(Subject.DEPARTMENT,"100",BudgetAction.REMOVE,"100")));
    }
    @Test void unknownNativeReferencesSpendPeriodDuplicatesAndNumericAmountsAreNotDecoded(){
        String input=JSON.write(create(Subject.ORGANIZATION,"1",BudgetAction.LIMIT,"100"));
        for(String field:List.of("nativeId","budgetId","organizationId","teamId","spend","budgetDuration","budgetResetAt","tags"))
            assertThrows(EnterpriseException.class,()->JSON.read(input.substring(0,input.length()-1)+",\""+field+"\":\"caller-value\"}",Create.class));
        assertThrows(EnterpriseException.class,()->JSON.read(input.replace("\"100\"","100"),Create.class));
        assertThrows(EnterpriseException.class,()->JSON.read(input.substring(0,input.length()-1)+",\"subjectId\":\"2\"}",Create.class));
        assertThrows(EnterpriseException.class,()->JSON.read(input+" {}",Create.class));
    }
    @Test void originalMutationRequiresExactNativeContractAndPositiveVersion(){
        validate(new Mutation(VERSION,ExecutionBackend.LITELLM_DB_API,UUID.randomUUID().toString(),"核对原生主体","1"));
        for(String contract:List.of("LEGACY_PACKAGE_V1","", "LITELLM_NATIVE_V2"))assertThrows(EnterpriseException.class,()->validate(new Mutation(contract,ExecutionBackend.LITELLM_DB_API,UUID.randomUUID().toString(),"核对原生主体","1")));
        assertThrows(EnterpriseException.class,()->JSON.read(JSON.write(new Mutation(VERSION,ExecutionBackend.LITELLM_DB_API,UUID.randomUUID().toString(),"核对原生主体","1")).replace("LITELLM_DB_API","LEGACY_PACKAGE"),Mutation.class));
        assertThrows(EnterpriseException.class,()->validate(new Mutation(VERSION,ExecutionBackend.LITELLM_DB_API,UUID.randomUUID().toString(),"核对原生主体","0")));
    }
    private static Create create(Subject subject,String id,BudgetAction action,String amount){return new Create(VERSION,ExecutionBackend.LITELLM_DB_API,UUID.randomUUID().toString(),"初始化原生预算主体",subject,id,action,amount);}
}
