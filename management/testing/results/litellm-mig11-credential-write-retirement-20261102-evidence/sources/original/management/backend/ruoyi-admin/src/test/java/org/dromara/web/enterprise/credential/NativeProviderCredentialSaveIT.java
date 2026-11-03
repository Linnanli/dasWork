package org.dromara.web.enterprise.credential;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.gateway.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;
import java.nio.file.Path;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.ExecutionBackend.LITELLM_DB_API;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Real migrations/PG/audit; native API and Web-origin checks are explicit fixtures, not formal acceptance. */
@Tag("integration") @Testcontainers
class NativeProviderCredentialSaveIT {
    private static final String PASSWORD=UUID.randomUUID().toString();
    private static final JsonMapper MAPPER=JsonMapper.builder().build();
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine").withImagePullPolicy(ignored->false)
        .withEnv("POSTGRES_DB","credential_save").withEnv("POSTGRES_USER","credential_save").withEnv("POSTGRES_PASSWORD",PASSWORD).withExposedPorts(5432)
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/bootstrap.sh").toAbsolutePath().normalize()),"/docker-entrypoint-initdb.d/000-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private final EnterpriseActor actor=new EnterpriseActor(1,"fixture.admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    private final NativeCredentialApiAdapter.ManagedReference reference=NativeCredentialApiAdapter.ManagedReference.forProvider(42);
    private JdbcTemplate jdbc;private EnterpriseStore store;private NativeProviderCredentialService service;private NativeCredentialApiAdapter api;
    private final AtomicInteger writes=new AtomicInteger();
    @BeforeAll static void context(){var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",MAPPER);new SpringUtil().postProcessBeanFactory(beans);}
    @BeforeEach void setup(){
        var data=new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/credential_save","credential_save",PASSWORD);
        jdbc=new JdbcTemplate(data);jdbc.execute("truncate enterprise_ai_provider,sys_user_role,sys_user,sys_dept,enterprise_audit,sys_oper_log restart identity cascade");
        jdbc.update("insert into sys_dept(dept_id,parent_id,ancestors,dept_name,dept_code) values(10,0,'0','fixture','fixture')");
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,dept_id,account_status) values(1,'fixture.admin','管理员甲',10,'ACTIVE'),(3,'fixture.other','管理员乙',10,'ACTIVE')");
        jdbc.update("insert into sys_user_role(user_id,role_id) select u,role_id from sys_role cross join (values(1),(3)) v(u) where role_key='ENTERPRISE_ADMIN'");
        store=new EnterpriseStore(jdbc,new DataSourceTransactionManager(data),new CommandDigest(MAPPER,"fixture","fixture:"+Base64.getEncoder().encodeToString(new byte[32])));
        store.tx(()->{jdbc.update("insert into enterprise_ai_provider(id,name,current_config_version) values(42,'fixture',1)");
            jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(42,1,'OPENAI_CHAT_COMPLETIONS_V1','https://offline.invalid/v1')");return null;});
        api=mock(NativeCredentialApiAdapter.class);var beans=new DefaultListableBeanFactory();beans.registerSingleton("native",api);
        service=new NativeProviderCredentialService(store,new AiJson(MAPPER),mock(EnterpriseSessions.class),null,null,null,null,beans.getBeanProvider(NativeCredentialApiAdapter.class),new org.dromara.web.enterprise.credential.NativeProviderIo(store));
        when(api.saveApiKey(any(),any())).thenAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());writes.incrementAndGet();
            assertEquals(0,count("enterprise_ai_native_provider_credential"));assertEquals(0,count("enterprise_ai_operation"));
            return new NativeCredentialApiAdapter.SaveAcknowledgement(call.getArgument(0),Instant.now());});
    }
    private NativeProviderCredentialContracts.Save input(){return new NativeProviderCredentialContracts.Save("LITELLM_NATIVE_V1",LITELLM_DB_API,"凭据直接保存验收","synthetic-only-secret".toCharArray());}
    private long count(String table){return jdbc.queryForObject("select count(*) from "+table,Long.class);}
    private String nativeName(){return jdbc.queryForObject("select native_credential_name from enterprise_ai_provider where id=42",String.class);}
    @Test void writesOutsidePgWithoutPreregistrationThenCommitsOnlyNativeAssociationAndExistingAudit(){
        var input=input();var result=service.save(actor,"origin","42",input);
        assertEquals("SAVED",result.state());assertEquals(reference.name(),nativeName());assertEquals(1,count("enterprise_audit"));assertEquals(1,count("sys_oper_log"));
        assertEquals(0,count("enterprise_command"));assertEquals(0,count("enterprise_command_claim"));assertEquals(0,count("enterprise_ai_operation"));assertEquals(0,count("enterprise_ai_native_provider_credential"));
        assertFalse(jdbc.queryForObject("select after_value::text from enterprise_audit",String.class).contains("synthetic-only-secret"));
        assertEquals(1,new NativeProviderCredentialQueryService(store).references(42).credentialVersions());for(char value:input.apiKey())assertEquals('\0',value);
    }
    @Test void separateAdministratorsCanReachNativeWriteConcurrentlyWithoutHoldingTheGlobalPgLock() throws Exception {
        var reached=new CountDownLatch(2);when(api.saveApiKey(any(),any())).thenAnswer(call->{
            assertFalse(TransactionSynchronizationManager.isActualTransactionActive());reached.countDown();assertTrue(reached.await(10,TimeUnit.SECONDS));
            return new NativeCredentialApiAdapter.SaveAcknowledgement(call.getArgument(0),Instant.now());});
        var other=new EnterpriseActor(3,"fixture.other",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
        try(var executor=Executors.newFixedThreadPool(2)){
            var first=executor.submit(()->service.save(actor,"origin-a","42",input()));var second=executor.submit(()->service.save(other,"origin-b","42",input()));
            assertEquals("SAVED",first.get(15,TimeUnit.SECONDS).state());assertEquals("SAVED",second.get(15,TimeUnit.SECONDS).state());
        }
        assertEquals(reference.name(),nativeName());assertEquals(2,count("enterprise_audit"));assertEquals(0,count("enterprise_ai_operation"));
    }
    @Test void unknownWriteQueriesOnlySameNameAndExplicitNewSaveMayOverwrite(){
        when(api.saveApiKey(any(),any())).thenThrow(new EnterpriseException("NATIVE_RESULT_UNKNOWN",503,"fixture"));
        assertThrows(EnterpriseException.class,()->service.save(actor,"origin","42",input()));assertNull(nativeName());assertEquals(0,count("enterprise_audit"));
        when(api.inspect(reference)).thenReturn(new NativeCredentialApiAdapter.ManagedObservation(reference,true,List.of("api_key"),Instant.now()));
        assertFalse(service.current(actor,"42").submittedValueConfirmed());assertNull(nativeName());verify(api,times(1)).saveApiKey(any(),any());
        doReturn(new NativeCredentialApiAdapter.SaveAcknowledgement(reference,Instant.now())).when(api).saveApiKey(eq(reference),any());
        assertEquals("SAVED",service.save(actor,"origin","42",input()).state());assertEquals(reference.name(),nativeName());
    }
    @Test void revokedAuthorityAfterNativeAckCannotCommitBusinessAssociation(){
        when(api.saveApiKey(any(),any())).thenAnswer(call->{jdbc.update("update sys_user set account_status='DISABLED' where user_id=1");return new NativeCredentialApiAdapter.SaveAcknowledgement(reference,Instant.now());});
        var failure=assertThrows(EnterpriseException.class,()->service.save(actor,"origin","42",input()));
        assertEquals("BUSINESS_ASSOCIATION",failure.details().get("checkpoint"));assertEquals("AUTH_REVOKED",failure.details().get("causeCode"));
        assertNull(nativeName());assertEquals(0,count("enterprise_audit"));verify(api,times(1)).saveApiKey(any(),any());
    }
    @Test void auditFailureRollsBackAssociationAndNeverReplaysNativeWrite(){
        jdbc.execute("create function fixture_reject_credential_audit() returns trigger language plpgsql as $$ begin raise exception 'fixture audit unavailable'; end $$");
        jdbc.execute("create trigger fixture_credential_audit before insert on enterprise_audit for each row execute function fixture_reject_credential_audit()");
        try{
            assertEquals("NATIVE_CREDENTIAL_SAVE_UNCONFIRMED",assertThrows(EnterpriseException.class,()->service.save(actor,"origin","42",input())).code());
            assertNull(nativeName());assertEquals(1,writes.get());assertEquals(0,count("sys_oper_log"));
        }finally{jdbc.execute("drop trigger fixture_credential_audit on enterprise_audit");jdbc.execute("drop function fixture_reject_credential_audit()");}
    }
    @Test void importedLegacyNameIsPreservedAndInvalidCrossProviderAssociationIsRejected(){
        jdbc.update("update enterprise_ai_provider set native_credential_name='dw-provider-42-c7' where id=42");
        service.save(actor,"origin","42",input());verify(api).saveApiKey(eq(new NativeCredentialApiAdapter.ManagedReference(42,"dw-provider-42-c7")),any());
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_provider set native_credential_name='dw-provider-43-managed' where id=42"));
    }
}
