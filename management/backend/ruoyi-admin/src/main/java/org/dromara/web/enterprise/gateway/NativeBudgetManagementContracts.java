package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.integration.*;
import java.math.BigDecimal;
import java.util.*;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.*;
import static org.dromara.web.enterprise.gateway.NativeBudgetContracts.SubjectType;

/** Business-only budget commands. No client-supplied native identity, counter or cycle is accepted. */
public final class NativeBudgetManagementContracts {
    private NativeBudgetManagementContracts() { }
    public record Proposal(String contractVersion,ExecutionBackend executionBackend,String expectedVersion,
                           BudgetAction action,String maxBudget) { }
    public record Adjust(String contractVersion,ExecutionBackend executionBackend,String commandId,String reason,
                         String expectedVersion,String previewId,BudgetAction action,String maxBudget) { }
    public record Control(String contractVersion,ExecutionBackend executionBackend,SubjectType subjectType,String subjectId,
                          String version,String subjectRef,String mappingVersion,String operationId,String writeState,
                          String cacheState,String observedAt,List<String> reasonCodes) { }
    static Subject subject(SubjectType type){
        if(type==null)throw AiJson.invalid();
        return switch(type){case ENTERPRISE->Subject.ORGANIZATION;case DEPARTMENT->Subject.DEPARTMENT;case USER->Subject.USER;};
    }
    static BudgetChange change(SubjectType type,BudgetAction action,String amount){
        BigDecimal value=null;
        if(amount!=null){if(!amount.matches("(?:0|[1-9][0-9]{0,19})(?:[.][0-9]{1,18})?"))throw AiJson.invalid();value=new BigDecimal(amount);}
        return new BudgetChange(subject(type),action,value);
    }
    static void validate(Proposal input,SubjectType type){
        if(input==null)throw AiJson.invalid();version(input.contractVersion(),input.executionBackend(),input.expectedVersion());change(type,input.action(),input.maxBudget());
    }
    static void validate(Adjust input,SubjectType type){
        if(input==null)throw AiJson.invalid();version(input.contractVersion(),input.executionBackend(),input.expectedVersion());
        AiJson.uuid(input.commandId());AiJson.uuid(input.previewId());EnterpriseStore.requireReason(input.reason());change(type,input.action(),input.maxBudget());
    }
    static AiContracts.PreviewRequest preview(SubjectType type,String id,String version,BudgetAction action,String amount,AiJson json){
        AiJson.version(id,false);change(type,action,amount);
        var proposed=new LinkedHashMap<String,Object>();proposed.put("subjectType",type.name());proposed.put("subjectId",id);
        proposed.put("budgetAction",action.name());proposed.put("budgetAmount",amount);
        return new AiContracts.PreviewRequest(AiContracts.ImpactAction.BUDGET_ADJUST,type+":"+id,version,
            json.read(json.write(proposed),AiContracts.Proposed.class));
    }
    private static void version(String contract,ExecutionBackend backend,String expected){
        if(!VERSION.equals(contract) || backend!=ExecutionBackend.LITELLM_DB_API)throw AiJson.invalid();AiJson.version(expected,false);
    }
}
