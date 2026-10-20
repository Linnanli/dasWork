package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.gateway.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** PG preparation/receipt fixture. Credential intent is an explicit boundary stub, never a native Key issuer. */
final class DesktopGenerationPreparationFixture {
    private DesktopGenerationPreparationFixture() { }
    static DesktopGenerationPreparationService service(EnterpriseStore store,TaskExecutionLimitService limits,AiJson json) {
        try(var mocked=mockConstruction(GatewayCredentialIntentService.class,(mock,context)->doAnswer(call->{
            String id=call.getArgument(0),delivery=call.getArgument(1),binding=call.getArgument(2),lease=call.getArgument(3);
            LiteLlmAdminAdapter.Protocol protocol=call.getArgument(4);
            store.jdbc().update("""
                insert into enterprise_ai_native_credential(id,delivery_id,binding_id,lease_id,task_id,generation,session_ref,execution_instance_id,route,protocol,key_alias)
                select ?::uuid,?::uuid,l.binding_id,l.id,l.task_id,l.generation,l.session_ref,l.execution_instance_id,'m-'||b.model_id||'-r-'||b.model_revision,?,?
                from enterprise_ai_binding_lease l join enterprise_ai_binding b on b.id=l.binding_id where l.id=?::uuid and l.binding_id=?::uuid
                """,id,delivery,protocol.name(),"dw-credential-"+id,lease,binding);
            store.jdbc().update("insert into enterprise_ai_native_credential_event(credential_id,version,state,cleanup_state) select id,version,state,cleanup_state from enterprise_ai_native_credential where id=?::uuid",id);
            return null;
        }).when(mock).prepare(anyString(),anyString(),anyString(),anyString(),any()))) {
            var beans=new DefaultListableBeanFactory();
            return new DesktopGenerationPreparationService(store,limits,json,beans.getBeanProvider(NativeKeyBindingResolver.class),beans.getBeanProvider(GatewayCredentialOwnership.class));
        }
    }
}
