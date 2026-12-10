package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.AiCatalogContracts.ModelRevisionSnapshot;
import java.util.*;

/** Local task/mapping metadata only. Native credentials, prices and activation belong to each scenario's explicit source fixture. */
final class NativeGatewayFixture {
    static String setup(EnterpriseStore store,AiJson json){return setup(store,json,null);}
    static String setup(EnterpriseStore store,AiJson json,org.dromara.web.enterprise.execution.HistoricalTaskExecutionLimitFixture limits){return store.tx(()->{var jdbc=store.jdbc();
        // A populated Java catalog keeps its owner when V070 upgrades an existing deployment.
        jdbc.update("update enterprise_ai_control_state set catalog_owner='JAVA' where instance_id=1");
        jdbc.update("insert into enterprise_ai_provider(id,name,current_config_version) values(30,'synthetic-native',1)");
        jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(30,1,'OPENAI_CHAT_COMPLETIONS_V1','https://api.deepseek.com')");
        jdbc.update("insert into enterprise_ai_model(id,alias,display_name) values(200,'synthetic-native','测试原生模型')");
        var mapping=new ModelRevisionSnapshot("200","1","30","1",null,"deepseek-flash","fixture-version",List.of("TEXT"),1000L,100L,List.of(),"c".repeat(64),List.of(),null);
        jdbc.update("insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,config_digest,snapshot) values(200,1,30,1,?,?::jsonb)",mapping.configDigest(),json.write(mapping));
        String task=uuid(),binding=uuid();
        jdbc.update("insert into enterprise_ai_task(id,instance_id,subject_type,subject_id,created_session_ref,created_instance_id) values(?::uuid,1,'USER','1',?::uuid,?::uuid)",task,uuid(),uuid());
        if(limits!=null)limits.freezeConfigured(task);
        jdbc.update("insert into enterprise_ai_generation(task_id,generation,session_ref,execution_instance_id,model_id,model_revision,policy_epoch,state,thread_id) values(?::uuid,1,?::uuid,?::uuid,200,1,1,?,?)",task,uuid(),uuid(),limits==null?"READY":"RUNNING",limits==null?null:"native-thread-fixture");
        jdbc.update("insert into enterprise_ai_binding(id,task_id,generation,model_id,model_revision,purpose,state) values(?::uuid,?::uuid,1,200,1,'BUSINESS','ACTIVE')",binding,task);return binding;});}
    private static String uuid(){return UUID.randomUUID().toString();}
}
