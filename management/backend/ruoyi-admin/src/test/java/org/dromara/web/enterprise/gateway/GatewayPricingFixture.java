package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.AiCatalogContracts.*;
import org.springframework.jdbc.core.JdbcTemplate;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.gateway.GatewayAccountingService.*;

/** Explicit complete synthetic tariff/mapping. No secrets, active model, qualification or real upstream is supplied. */
final class GatewayPricingFixture {
    static final Instant RECEIVED=Instant.parse("2026-10-12T09:00:00Z");
    static final String CHAT_USAGE="{\"prompt_tokens\":10,\"prompt_cache_hit_tokens\":3,\"prompt_cache_miss_tokens\":7,\"completion_tokens\":2,\"total_tokens\":12}";
    static String setup(EnterpriseStore store,AiJson json){return setup(store,json,null);}
    static String setup(EnterpriseStore store,AiJson json,org.dromara.web.enterprise.execution.TaskExecutionLimitService limits){return store.tx(()->{var jdbc=store.jdbc();
        jdbc.update("insert into enterprise_ai_provider(id,name,current_config_version) values(30,'synthetic-pricing',1)");
        jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(30,1,'OPENAI_CHAT_COMPLETIONS_V1','https://api.deepseek.com')");
        jdbc.update("insert into enterprise_ai_model(id,alias,display_name) values(200,'synthetic-pricing','测试费用')");
        var mapping=new RevisionView("200","1","30","1",null,"deepseek-flash","fixture-version",List.of("TEXT"),1000L,100L,List.of(),"c".repeat(64),List.of(),null);
        jdbc.update("insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,config_digest,snapshot) values(200,1,30,1,?,?::jsonb)",mapping.configDigest(),json.write(mapping));
        jdbc.update("insert into enterprise_ai_price_source(id,model_id,title,source_text,source_url,captured_at,digest) values(20,200,'Synthetic frozen tariff','Explicit fixture, no Provider billing proof','https://api-docs.deepseek.com/zh-cn/quick_start/pricing/',?,?)",java.sql.Timestamp.from(RECEIVED),"d".repeat(64));
        price(jdbc,json,1,"2","8");String task=uuid(),binding=uuid();
        jdbc.update("insert into enterprise_ai_task(id,instance_id,subject_type,subject_id,created_session_ref,created_instance_id) values(?::uuid,1,'USER','1',?::uuid,?::uuid)",task,uuid(),uuid());
        if(limits!=null)limits.freezeConfigured(task);
        jdbc.update("insert into enterprise_ai_generation(task_id,generation,session_ref,execution_instance_id,model_id,model_revision,policy_epoch,state,thread_id) values(?::uuid,1,?::uuid,?::uuid,200,1,1,?,?)",task,uuid(),uuid(),limits==null?"READY":"RUNNING",limits==null?null:"native-thread-fixture");
        jdbc.update("insert into enterprise_ai_binding(id,task_id,generation,model_id,model_revision,purpose,state) values(?::uuid,?::uuid,1,200,1,'BUSINESS','ACTIVE')",binding,task);return binding;});}
    static void price(JdbcTemplate jdbc,AiJson json,long revision,String input,String output){
        var items=List.of(new PriceItem("INPUT_TOKENS",Applicability.APPLICABLE,"TOKEN",1_000_000L,input,null),new PriceItem("OUTPUT_TOKENS",Applicability.APPLICABLE,"TOKEN",1_000_000L,output,null),new PriceItem("CACHE_READ_TOKENS",Applicability.APPLICABLE,"TOKEN",1_000_000L,"0.04",null));
        var source=new SourceView("20","Synthetic frozen tariff","Explicit fixture, no Provider billing proof","https://api-docs.deepseek.com/zh-cn/quick_start/pricing/",RECEIVED.toString(),"d".repeat(64));
        var price=new PriceView(String.valueOf(9+revision),String.valueOf(revision),"1","CNY",items,List.of(source),RECEIVED.toString(),"TOKEN_LIMIT_V1","1","PRICE_V1",List.of());
        jdbc.update("insert into enterprise_ai_price_revision(id,model_id,revision,model_revision,currency,effective_at,snapshot) values(?,200,?,1,'CNY',?,?::jsonb)",9+revision,revision,java.sql.Timestamp.from(RECEIVED),json.write(price));
        for(var item:items)jdbc.update("insert into enterprise_ai_price_item(model_id,price_revision,code,applicability,unit,unit_size,unit_price) values(200,?,?,'APPLICABLE','TOKEN',1000000,?)",revision,item.code(),new java.math.BigDecimal(item.unitPrice()));
        jdbc.update("insert into enterprise_ai_price_source_ref(model_id,price_revision,source_id,ordinal) values(200,?,20,0)",revision);
    }
    static GatewayPricedAccountingService.PricedRequest request(String binding,String gateway,String exchange,GatewayPricedAccountingService.WireProfile wire,long priceRevision){
        byte[] body="{\"input\":\"你好\"}".getBytes(StandardCharsets.UTF_8);
        return new GatewayPricedAccountingService.PricedRequest(gateway,exchange,binding,priceRevision,wire,RECEIVED,body,hash(body),1900,1,Map.of(),List.of(new Scope(ScopeType.ENTERPRISE,"1"),new Scope(ScopeType.USER,"1")));
    }
    static String uuid(){return UUID.randomUUID().toString();}
}
