package org.dromara.web.enterprise.gateway;

import org.junit.jupiter.api.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import java.nio.file.Path;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;

/** Actual V023-to-V024 migration preserves unregistered accounting history and never creates service credentials. */
@Tag("integration") @Testcontainers
class GatewayServiceMigrationIT {
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","migration_test").withEnv("POSTGRES_USER","migration_test").withEnv("POSTGRES_PASSWORD",UUID.randomUUID().toString())
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private String database,directory,history,legacy,request;
    @BeforeEach void baseline() throws Exception {
        database="gateway_"+UUID.randomUUID().toString().replace("-","");directory="/tmp/"+database;assertEquals(0,postgres.execInContainer("createdb","-U","migration_test",database).getExitCode());
        var prepare=new StringBuilder("mkdir -p "+directory+"/migrations && cp /opt/enterprise-database/migrate.sh "+directory+"/ && cp");
        for(int i=1;i<=23;i++)prepare.append(" /opt/enterprise-database/migrations/V%03d__*.sql".formatted(i));
        prepare.append(" ").append(directory).append("/migrations/ && ").append(environment()).append(" bash ").append(directory).append("/migrate.sh");
        var result=shell(prepare.toString());assertEquals(0,result.getExitCode(),result.getStderr());
        sql("""
            begin;
            insert into sys_user(user_id,user_name,nick_name,account_status) values(7,'historical.user','历史用户','PENDING');
            insert into enterprise_ai_provider(id,name,current_config_version) values(20,'fixture',1);
            insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://provider.test/v1');
            insert into enterprise_ai_model(id,alias,display_name) values(100,'fixture','模型');
            insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,config_digest,snapshot) values(100,1,20,1,repeat('a',64),'{}');
            insert into enterprise_ai_task(id,instance_id,subject_type,subject_id,created_session_ref,created_instance_id) values(gen_random_uuid(),1,'USER','7',gen_random_uuid(),gen_random_uuid());
            insert into enterprise_ai_generation(task_id,generation,session_ref,execution_instance_id,model_id,model_revision,policy_epoch,state)
                select id,1,created_session_ref,created_instance_id,100,1,1,'READY' from enterprise_ai_task;
            insert into enterprise_ai_binding(id,task_id,generation,model_id,model_revision,purpose,state) select gen_random_uuid(),id,1,100,1,'BUSINESS','ACTIVE' from enterprise_ai_task;
            insert into enterprise_ai_request(id,gateway_id,exchange_id,task_id,generation,binding_id,purpose,model_id,model_revision,received_at,payload_hash,admission_hash,organization_snapshot)
                select gen_random_uuid(),'historical-unregistered-gateway',gen_random_uuid(),task_id,1,id,'BUSINESS',100,1,now(),repeat('a',64),repeat('b',64),'{}' from enterprise_ai_binding;
            commit;
            """);
        history=sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history");legacy=sql("select row_to_json(u)::text from sys_user u where user_id=7");request=sql("select row_to_json(r)::text from enterprise_ai_request r");
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/V024__ai_gateway_service_identity.sql "+directory+"/migrations/").getExitCode());
    }
    @Test void upgradeAndRepeatPreserveUnregisteredHistoryButNewUnknownGatewayRequestsAreRejected(){
        migrate();migrate();preserved();assertEquals("24",sql("select count(*) from enterprise_schema_history"));
        assertEquals("0",sql("select count(*) from enterprise_ai_gateway_service_identity"));assertEquals("0",sql("select count(*) from enterprise_ai_gateway_service_event"));
        var forbidden=sqlResult("""
            insert into enterprise_ai_request(id,gateway_id,exchange_id,task_id,generation,binding_id,purpose,model_id,model_revision,received_at,payload_hash,admission_hash,organization_snapshot)
            select gen_random_uuid(),gateway_id,gen_random_uuid(),task_id,generation,binding_id,purpose,model_id,model_revision,received_at,payload_hash,admission_hash,organization_snapshot from enterprise_ai_request
            """);assertNotEquals(0,forbidden.getExitCode());assertEquals("1",sql("select count(*) from enterprise_ai_request"));
    }
    @Test void lateForeignKeyNameConflictRollsBackAllNewIdentityObjectsThenRetryPreservesHistory(){
        sql("alter table enterprise_ai_request add constraint enterprise_ai_request_gateway_owner check(true)");var result=shell(environment()+" bash "+directory+"/migrate.sh");assertNotEquals(0,result.getExitCode());
        assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history"));
        assertEquals("0",sql("select count(*) from pg_tables where schemaname='public' and tablename in ('enterprise_ai_gateway_service_identity','enterprise_ai_gateway_service_event')"));
        assertEquals("0",sql("select count(*) from pg_proc where proname='enterprise_ai_gateway_service_guard'"));assertEquals(request,sql("select row_to_json(r)::text from enterprise_ai_request r"));
        sql("alter table enterprise_ai_request drop constraint enterprise_ai_request_gateway_owner");migrate();migrate();preserved();
    }
    private void preserved(){assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history where version<>'V024'"));assertEquals(legacy,sql("select row_to_json(u)::text from sys_user u where user_id=7"));assertEquals(request,sql("select row_to_json(r)::text from enterprise_ai_request r"));}
    private String environment(){return "POSTGRES_HOST=/var/run/postgresql POSTGRES_DB="+database;}
    private void migrate(){var result=shell(environment()+" bash "+directory+"/migrate.sh");assertEquals(0,result.getExitCode(),result.getStderr());}
    private org.testcontainers.containers.Container.ExecResult shell(String statement){try{return postgres.execInContainer("bash","-c",statement);}catch(Exception failure){throw new IllegalStateException(failure);}}
    private org.testcontainers.containers.Container.ExecResult sqlResult(String statement){try{return postgres.execInContainer("psql","-X","-At","-v","ON_ERROR_STOP=1","-U","migration_test","-d",database,"-c",statement);}catch(Exception failure){throw new IllegalStateException(failure);}}
    private String sql(String statement){var result=sqlResult(statement);assertEquals(0,result.getExitCode(),result.getStderr());return result.getStdout().strip();}
}
