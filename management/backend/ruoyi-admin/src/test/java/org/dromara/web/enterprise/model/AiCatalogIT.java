package org.dromara.web.enterprise.model;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.integration.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;
import java.nio.file.Path;
import java.util.*;
import java.util.concurrent.CompletableFuture;
import static org.junit.jupiter.api.Assertions.*;
import static org.dromara.web.enterprise.model.AiCatalogContracts.*;

/** Production services and schema on real PostgreSQL; no network or business substitutes. */
@Tag("integration")
@Testcontainers
class AiCatalogIT {
    private static final String PASSWORD=UUID.randomUUID().toString();
    private static final JsonMapper JSON=JsonMapper.builder().build();
    private final AiJson json=new AiJson(JSON);
    private final EnterpriseActor actor=new EnterpriseActor(1,"fixture.admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    private JdbcTemplate jdbc;private EnterpriseStore store;private AiImpactService impacts;
    private ProviderConfigurationService providers;private ModelCatalogService models;private CommandDigest digest;
    private final AiCatalogPolicy policy=new AiCatalogPolicy("api.provider.test","USD");
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","ai_catalog_test").withEnv("POSTGRES_USER","ai_catalog_test").withEnv("POSTGRES_PASSWORD",PASSWORD).withExposedPorts(5432)
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/bootstrap.sh").toAbsolutePath().normalize()),"/docker-entrypoint-initdb.d/000-enterprise-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    @BeforeAll static void context(){var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",JSON);new SpringUtil().postProcessBeanFactory(beans);}
    @BeforeEach void setup(){
        var source=new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/ai_catalog_test","ai_catalog_test",PASSWORD);
        jdbc=new JdbcTemplate(source);
        jdbc.execute("truncate enterprise_ai_control_outbox,enterprise_ai_model_grant_item,enterprise_ai_model_grant,enterprise_ai_price_source_ref,enterprise_ai_price_item,enterprise_ai_price_revision,enterprise_ai_price_source,enterprise_ai_model_revision,enterprise_ai_model,enterprise_ai_provider_config_revision,enterprise_ai_provider,enterprise_command,enterprise_command_claim,enterprise_audit,sys_oper_log,sys_user_role,sys_user restart identity cascade");
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status) values (1,'fixture.admin','管理员','ACTIVE')");
        jdbc.update("insert into sys_user_role(user_id,role_id) select 1,role_id from sys_role where role_key='ENTERPRISE_ADMIN'");
        jdbc.update("update enterprise_instance set organization_version=1,version=1 where id=1");
        jdbc.update("update enterprise_ai_control_state set version=1,policy_epoch=1,catalog_version=1,organization_version=1 where instance_id=1");
        digest=new CommandDigest(JSON,"key","key:"+Base64.getEncoder().encodeToString(new byte[32]));
        store=new EnterpriseStore(jdbc,new DataSourceTransactionManager(source),digest);
        impacts=new AiImpactService(store,json,digest,List.of(new ProviderImpactSource(store,json,policy)));
        providers=new ProviderConfigurationService(store,json,policy,impacts,List.of(),new AiControlService(jdbc));models=new ModelCatalogService(store,json,List.of(),new AiControlService(jdbc));
    }
    @Test void concurrentCommandsCreateOnceAndReplaysRetainTheirOriginalSnapshot(){
        var request=new CreateProvider(command(),"创建","供应商",null,AiCatalogPolicy.PROTOCOL,"https://api.provider.test/v1");
        var requests=java.util.stream.IntStream.range(0,8).mapToObj(i->CompletableFuture.supplyAsync(()->providers.create(actor,request))).toList();
        ProviderView provider=requests.getFirst().join();requests.forEach(result->assertEquals(provider,result.join()));
        assertCount(1,"enterprise_ai_provider");assertCount(1,"enterprise_command");assertCount(1,"enterprise_audit");
        var changed=providers.update(actor,provider.id(),new UpdateProvider(command(),"改名",provider.version(),"新名称","",AiCatalogPolicy.PROTOCOL,provider.endpoint(),null));
        assertEquals("2",changed.version());assertEquals(provider,providers.create(actor,request));
        assertCode("COMMAND_CONFLICT",()->providers.create(actor,new CreateProvider(request.commandId(),"创建","另一供应商",null,AiCatalogPolicy.PROTOCOL,request.endpoint())));
    }
    @Test void historicalMappingReadsKeepTheirOriginalProviderConfiguration(){
        ProviderView provider=provider();ModelView model=model("stable-alias");
        var original=historicalRevision(model,provider);
        var preview=impacts.preview(actor,ProviderConfigurationService.configPreview(provider.id(),provider.version(),AiCatalogPolicy.PROTOCOL,"https://api.provider.test/v2"));
        providers.update(actor,provider.id(),new UpdateProvider(command(),"地址升级",provider.version(),provider.name(),"",AiCatalogPolicy.PROTOCOL,"https://api.provider.test/v2",preview.previewId()));
        var restarted=new ModelCatalogService(store,json,List.of(),new AiControlService(jdbc));
        assertEquals(original,restarted.getRevision(actor,model.id(),"1"));
        assertEquals("https://api.provider.test/v1",providers.configs(actor,provider.id(),1,20).items().stream().filter(v->v.revision().equals("1")).findFirst().orElseThrow().endpoint());
    }
    @Test void previewRechecksCatalogAndArchivePreservesImmutableHistory(){
        ProviderView provider=provider();var preview=impacts.preview(actor,ProviderConfigurationService.deletePreview(provider.id(),provider.version()));
        model("unrelated-change");
        assertCode("PREVIEW_STALE",()->providers.archive(actor,provider.id(),new DeleteProvider(command(),"归档",provider.version(),preview.previewId())));
        var fresh=impacts.preview(actor,ProviderConfigurationService.deletePreview(provider.id(),provider.version()));
        var archived=providers.archive(actor,provider.id(),new DeleteProvider(command(),"归档",provider.version(),fresh.previewId()));assertEquals(ProviderState.ARCHIVED,archived.state());
        assertEquals(1L,providers.configs(actor,provider.id(),1,20).total());
        assertCode("OBJECT_ARCHIVED",()->providers.update(actor,provider.id(),new UpdateProvider(command(),"更新",archived.version(),"新名","",AiCatalogPolicy.PROTOCOL,provider.endpoint(),null)));
    }
    @Test void metadataEditsDoNotChangeInferenceDigestAndAuthorityIsCurrent(){
        var provider=provider();var model=model("digest-stable");var mapping=historicalRevision(model,provider);
        var renamed=models.update(actor,model.id(),new UpdateModel(command(),"显示名","2","新的显示名","说明"));
        assertEquals(mapping.configDigest(),models.getRevision(actor,model.id(),"1").configDigest());
        assertCode("VERSION_CONFLICT",()->models.update(actor,model.id(),new UpdateModel(command(),"过期",model.version(),"名称","")));
        jdbc.update("update sys_user set auth_version=auth_version+1 where user_id=1");
        assertCode("AUTH_REVOKED",()->models.get(actor,renamed.id(),null,null));
    }
    @Test void auditFailureDoesNotInventSuccessfulModelIdentity(){
        var provider=provider();var model=model("secret-gate");
        assertCount(0,"enterprise_ai_model_revision");
        jdbc.execute("create function ai_catalog_audit_fault() returns trigger language plpgsql as $$ begin raise exception 'injected'; end; $$");
        jdbc.execute("create trigger ai_catalog_audit_fault before insert on enterprise_audit for each row execute function ai_catalog_audit_fault()");
        try{assertThrows(org.springframework.dao.DataAccessException.class,()->model("rollback"));}
        finally{jdbc.execute("drop trigger ai_catalog_audit_fault on enterprise_audit;drop function ai_catalog_audit_fault()");}
        assertCount(1,"enterprise_ai_model");assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_model where alias='rollback'",Long.class));
    }
    private ProviderView provider(){return providers.create(actor,new CreateProvider(command(),"创建","Provider","",AiCatalogPolicy.PROTOCOL,"https://api.provider.test/v1"));}
    private ModelView model(String alias){return models.create(actor,new CreateModel(command(),"创建",alias,alias,""));}
    private RevisionView historicalRevision(ModelView model,ProviderView provider){
        var snapshot=new RevisionView(model.id(),"1",provider.id(),"1",null,"historical-model","v1",List.of("TEXT"),100L,50L,List.of(),"a".repeat(64),List.of("credentialVersion"),null);
        store.tx(()->{
            jdbc.update("insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,config_digest,snapshot) values(?,1,?,1,?,?::jsonb)",Long.parseLong(model.id()),Long.parseLong(provider.id()),snapshot.configDigest(),json.write(snapshot));
            jdbc.update("update enterprise_ai_model set version=2,next_revision=2 where id=?",Long.parseLong(model.id()));return null;
        });return snapshot;
    }
    private static String command(){return UUID.randomUUID().toString();}
    private void assertCount(long count,String table){assertEquals(count,jdbc.queryForObject("select count(*) from "+table,Long.class));}
    private static void assertCode(String code,Runnable work){assertEquals(code,assertThrows(EnterpriseException.class,work::run).code());}
}
