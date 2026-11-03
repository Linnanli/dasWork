package org.dromara.web.enterprise.credential;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.gateway.*;
import org.dromara.web.enterprise.integration.*;
import org.dromara.web.enterprise.model.AiCatalogPolicy;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import tools.jackson.databind.json.JsonMapper;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Production credential intent/send guards with a synthetic native ACK; this never establishes serving adoption or model qualification. */
public final class NativeProviderCredentialFixture {
    private NativeProviderCredentialFixture() { }
    public static AiContracts.PreviewRequest replacementPreview(String providerId,String expectedVersion,Long baseVersion){
        return NativeProviderCredentialService.preview(providerId,expectedVersion,baseVersion);
    }
    public static NativeCredentialApiAdapter.Reference acknowledged(EnterpriseStore store,AiJson json,long provider,String allowedHost){
        var jdbc=store.jdbc();
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status) values(2,'fixture.admin','管理员','ACTIVE') on conflict(user_id) do nothing");
        jdbc.update("insert into sys_user_role(user_id,role_id) select 2,role_id from sys_role where role_key='ENTERPRISE_ADMIN' on conflict do nothing");
        var actor=new EnterpriseActor(2,"fixture.admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
        String origin=UUID.randomUUID().toString(),key=Base64.getEncoder().encodeToString(new byte[32]);
        jdbc.update("insert into enterprise_ai_origin_session(ref,token_fingerprint,actor_id,auth_version,expires_at,last_activity) values(?::uuid,?,2,1,now()+interval '1 hour',now())",origin,AiContentHash.sha256(origin.getBytes(StandardCharsets.UTF_8)));
        var sessions=spy(new EnterpriseSessions(store));doReturn(actor).when(sessions).requireAiOrigin(2,1,origin);doReturn(origin).when(sessions).aiOriginReference();
        var api=mock(NativeCredentialApiAdapter.class);
        when(api.createApiKey(any(),any())).thenAnswer(call->new NativeCredentialApiAdapter.WriteAcknowledgement(call.getArgument(0),Instant.now()));
        when(api.lookup(any())).thenAnswer(call->Optional.of(new NativeCredentialApiAdapter.Observation(call.getArgument(0),List.of("api_key"),Instant.now())));
        var beans=new DefaultListableBeanFactory();beans.registerSingleton("nativeCredentialApi",api);
        var intents=new NativeCredentialIntentRepository(store,json);
        var operations=new AiOperationService(store,sessions,json,List.of(new NativeProviderCredentialHandler(intents,beans.getBeanProvider(NativeCredentialApiAdapter.class))));
        var digest=new CommandDigest(JsonMapper.builder().build(),"fixture","fixture:"+key);
        var impacts=new AiImpactService(store,json,digest,List.of(new ProviderCredentialImpactSource(store,json,new AiCatalogPolicy(allowedHost,"CNY"),new NativeProviderCredentialQueryService(store))));
        var credentials=new NativeProviderCredentialService(store,json,sessions,impacts,operations,new NativeSecretContentHmac("native-fixture","native-fixture:"+key),intents,beans.getBeanProvider(NativeCredentialApiAdapter.class),new org.dromara.web.enterprise.credential.NativeProviderIo(store));
        String id=Long.toString(provider),expected=jdbc.queryForObject("select version::text from enterprise_ai_provider where id=?",String.class,provider);
        var preview=impacts.preview(actor,NativeProviderCredentialService.preview(id,expected,null));
        var accepted=credentials.replace(actor,origin,id,new NativeProviderCredentialContracts.Replace(VERSION,ExecutionBackend.LITELLM_DB_API,UUID.randomUUID().toString(),"建立明确的原生凭据测试来源",expected,null,preview.previewId(),
            List.of(new NativeProviderCredentialContracts.Field("apiKey",AiContracts.FieldAction.REPLACE,"synthetic-native-key".toCharArray()))));
        try(var worker=new AiOperationWorker(operations)){for(int i=0;i<16;i++){var work=operations.claim(UUID.randomUUID());if(work.isPresent())worker.process(work.get());}}
        var plan=intents.get(accepted.operationId());assertNotNull(plan.writeAckAt());
        assertNull(jdbc.queryForObject("select current_credential_version from enterprise_ai_provider where id=?",Long.class,provider));
        return plan.reference();
    }
}
