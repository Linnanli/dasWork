package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.integration.*;
import org.dromara.web.enterprise.credential.*;
import org.dromara.web.enterprise.model.AiCatalogPolicy;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.json.JsonMapper;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.*;
import static org.mockito.Mockito.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.*;

/** Native PG sources with explicit mocked admin observations, never runtime qualification or a live Key issuer. */
final class NativeRequestHoldCredentialFixture {
    private static final EnterpriseActor ADMIN=new EnterpriseActor(2,"fixture.admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    private static final JsonMapper MAPPER=JsonMapper.builder().addModule(new org.dromara.common.json.config.JacksonConfig().registerJavaTimeModule()).build();
    private static final AiJson JSON=new AiJson(MAPPER);
    private final EnterpriseStore store;
    private final JdbcTemplate jdbc;
    private final NativeSubjectService subjects;
    private NativeRequestHoldCredentialFixture(EnterpriseStore store) {
        this.store=store;this.jdbc=store.jdbc();
        var api=mock(NativeV1AdminAdapter.class);
        when(api.observeBudget(any(),any())).thenAnswer(call->{Subject subject=call.getArgument(0);String id=call.getArgument(1);var row=jdbc.queryForMap("select * from enterprise_ai_native_subject where native_id=?",id);
            return new NativeV1AdminAdapter.BudgetObservation(subject,id,(String)row.get("budget_id"),(BigDecimal)row.get("initial_limit"),EnterpriseStore.instant(row.get("initial_reset_at")),"1mo",null,Presence.SOURCE_UNAVAILABLE,Instant.now());});
        this.subjects=new NativeSubjectService(store,JSON,api);
    }
    static void setup(EnterpriseStore store) {
        var fixture=new NativeRequestHoldCredentialFixture(store);var jdbc=store.jdbc();
        jdbc.update("insert into sys_dept(dept_id,parent_id,ancestors,dept_name,dept_code) values(100,0,'0','企业','ROOT'),(101,100,'0,100','父部门','PARENT'),(102,101,'0,100,101','当前部门','LEAF') on conflict(dept_id) do nothing");
        jdbc.update("update enterprise_instance set root_dept_id=100 where id=1");
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status,dept_id) values(2,'fixture.admin','管理员','ACTIVE',100),(1,'fixture.employee','员工','ACTIVE',102) on conflict(user_id) do update set dept_id=excluded.dept_id,account_status='ACTIVE',credential_kind=null,status='0',del_flag='0',auth_version=1");
        jdbc.update("insert into sys_user_role(user_id,role_id) select 2,role_id from sys_role where role_key='ENTERPRISE_ADMIN' on conflict do nothing");
        jdbc.update("insert into sys_user_role(user_id,role_id) select 1,role_id from sys_role where role_key='EMPLOYEE' on conflict do nothing");
        fixture.readySubjects();fixture.nativeSources();
    }
    static void prepare(EnterpriseStore store,String id,String binding,String lease) {
        var ownership=new GatewayCredentialOwnership(store,"hold-fixture","https://native.fixture.invalid","e".repeat(64));
        var resolver=new NativeKeyBindingResolver(store,new NativeSubjectService(store,JSON,mock(NativeV1AdminAdapter.class)));
        new GatewayCredentialIntentService(store,new GatewayBindingLeaseService(store,JSON),resolver,ownership)
            .prepare(id,uuid(),binding,lease,LiteLlmAdminAdapter.Protocol.RESPONSES);
    }
    private void readySubjects(){for(var subject:Subject.values()){
        if(subject==Subject.ORGANIZATION)ready(subject,1,new BigDecimal("100"));
        if(subject==Subject.DEPARTMENT)for(long id:List.of(100L,101L,102L))ready(subject,id,null);
        if(subject==Subject.USER)ready(subject,1,null);
    }}
    private void ready(Subject type,long id,BigDecimal amount){var plan=subjects.plan(ADMIN,uuid(),type,id,amount,"明确的原生主体测试夹具");assertEquals("VERIFIED",subjects.provision(ADMIN,plan.id()).state());}
    private void nativeSources(){var credential=providerCredential();store.tx(()->{
        jdbc.update("insert into enterprise_ai_price_revision(id,model_id,revision,model_revision,currency,effective_at,snapshot,cost_source) values(12,200,2,1,'CNY',clock_timestamp(),'{}'::jsonb,'LITELLM_NATIVE')");
        jdbc.update("insert into enterprise_ai_native_model_revision(model_id,model_revision,price_revision,deployment_id,route,cost_catalog_id,cost_catalog_version,cost_catalog_digest,effective_cost_digest,effective_cost_snapshot,currency) values(200,1,2,?::uuid,'dw-model-200-r1-p2','synthetic','1',repeat('a',64),repeat('b',64),'{\"price\":1}'::jsonb,'CNY')",uuid());
        new NativeModelCredentialReferences(store).bind(200,1,2,credential);
        jdbc.update("update enterprise_ai_model set active_revision=1,active_price_revision=2,active_release_id=?::uuid where id=200",uuid());return null;
    });}
    private NativeCredentialApiAdapter.Reference providerCredential(){
        String origin=uuid(),key=Base64.getEncoder().encodeToString(new byte[32]);
        jdbc.update("insert into enterprise_ai_origin_session(ref,token_fingerprint,actor_id,auth_version,expires_at,last_activity) values(?::uuid,?,2,1,now()+interval '1 hour',now())",origin,AiContentHash.sha256(origin.getBytes(java.nio.charset.StandardCharsets.UTF_8)));
        var sessions=spy(new EnterpriseSessions(store));doReturn(ADMIN).when(sessions).requireAiOrigin(2,1,origin);doReturn(origin).when(sessions).aiOriginReference();
        var providerApi=mock(NativeCredentialApiAdapter.class);when(providerApi.createApiKey(any(),any())).thenAnswer(call->new NativeCredentialApiAdapter.WriteAcknowledgement(call.getArgument(0),Instant.now()));
        when(providerApi.lookup(any())).thenAnswer(call->Optional.of(new NativeCredentialApiAdapter.Observation(call.getArgument(0),List.of("api_key"),Instant.now())));
        var beans=new DefaultListableBeanFactory();beans.registerSingleton("nativeCredentialApi",providerApi);
        var intents=new NativeCredentialIntentRepository(store,JSON);
        var operations=new AiOperationService(store,sessions,JSON,List.of(new NativeProviderCredentialHandler(intents,beans.getBeanProvider(NativeCredentialApiAdapter.class))));
        var digest=new CommandDigest(MAPPER,"outer","outer:"+key);var metadata=new CredentialMetadataRepository(jdbc,JSON);
        var impacts=new AiImpactService(store,JSON,digest,List.of(new ProviderCredentialImpactSource(store,JSON,new AiCatalogPolicy("api.deepseek.com","CNY"),metadata)));
        var credentials=new NativeProviderCredentialService(store,JSON,sessions,impacts,operations,new NativeSecretContentHmac("native-fixture","native-fixture:"+key),intents,beans.getBeanProvider(NativeCredentialApiAdapter.class));
        var preview=impacts.preview(ADMIN,JSON.read(JSON.write(Map.of("action","CREDENTIAL_REPLACE","targetId","30","expectedVersion","1","proposed",Map.of("fields",List.of(Map.of("name","apiKey","action","REPLACE"))))),AiContracts.PreviewRequest.class));
        var accepted=credentials.replace(ADMIN,origin,"30",new NativeProviderCredentialContracts.Replace(VERSION,ExecutionBackend.LITELLM_DB_API,uuid(),"建立明确的原生凭据测试来源","1",null,preview.previewId(),
            List.of(new NativeProviderCredentialContracts.Field("apiKey",AiContracts.FieldAction.REPLACE,"synthetic-native-key".toCharArray()))));
        try(var worker=new AiOperationWorker(operations)){for(int i=0;i<16;i++){var work=operations.claim(UUID.randomUUID());if(work.isPresent())worker.process(work.get());}}
        var plan=intents.get(accepted.operationId());assertNotNull(plan.writeAckAt());return plan.reference();
    }
    private static String uuid(){return UUID.randomUUID().toString();}
}
