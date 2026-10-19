package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.integration.AiJson;
import java.math.BigDecimal;
import java.util.List;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.*;

/** Public business identifiers only; native references, spend and period fields cannot be supplied by a caller. */
public final class NativeSubjectManagementContracts {
    private NativeSubjectManagementContracts() { }
    public enum Action { PROVISION, RECONCILE }
    public record Create(String contractVersion,ExecutionBackend executionBackend,String commandId,String reason,
                         Subject subject,String subjectId,BudgetAction initialBudgetAction,String initialLimit) { }
    public record Mutation(String contractVersion,ExecutionBackend executionBackend,String commandId,String reason,String expectedVersion) { }
    /** The immutable receipt accepts an action, while GET reports its current original step facts. */
    public record Receipt(String contractVersion,ExecutionBackend executionBackend,String commandId,String subjectRef,
                          Action action,String expectedVersion,String state) { }
    public record Step(NativeWriteCoordinator.Action action,NativeWriteCoordinator.Outcome state,String version,String claimedAt,String observedAt) { }
    public record View(String contractVersion,ExecutionBackend executionBackend,String currency,NativeSubjectService.Mapping subject,List<Step> steps) {
        public View { steps=List.copyOf(steps); }
    }
    static BigDecimal validate(Create input){
        if(input==null)throw AiJson.invalid();version(input.contractVersion(),input.executionBackend());
        AiJson.uuid(input.commandId());EnterpriseStore.requireReason(input.reason());AiJson.version(input.subjectId(),false);
        if(input.subject()==null || input.initialBudgetAction()==null)throw AiJson.invalid();
        BigDecimal amount=null;
        if(input.initialLimit()!=null){
            if(!input.initialLimit().matches("(?:0|[1-9][0-9]{0,19})(?:[.][0-9]{1,18})?"))throw AiJson.invalid();
            amount=new BigDecimal(input.initialLimit());
        }
        new BudgetChange(input.subject(),input.initialBudgetAction(),amount);
        if(input.subject()==Subject.USER && input.initialBudgetAction()!=BudgetAction.REMOVE)throw AiJson.invalid();
        return amount;
    }
    static void validate(Mutation input){
        if(input==null)throw AiJson.invalid();version(input.contractVersion(),input.executionBackend());
        AiJson.uuid(input.commandId());EnterpriseStore.requireReason(input.reason());AiJson.version(input.expectedVersion(),false);
    }
    private static void version(String contract,ExecutionBackend backend){if(!VERSION.equals(contract) || backend!=ExecutionBackend.LITELLM_DB_API)throw AiJson.invalid();}
}
