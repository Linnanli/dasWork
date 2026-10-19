package org.dromara.web.enterprise.gateway;

import org.junit.jupiter.api.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import java.nio.file.Path;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;

/** Actual V025-to-V026 upgrade preserves unresolved legacy cost and pauses without inventing usage or permissions. */
@Tag("integration") @Testcontainers
class GatewayPricingMigrationIT {
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","migration_test").withEnv("POSTGRES_USER","migration_test").withEnv("POSTGRES_PASSWORD",UUID.randomUUID().toString())
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private String database,directory,history,legacy;
    @BeforeEach void baseline() throws Exception {
        database="pricing_"+UUID.randomUUID().toString().replace("-","");directory="/tmp/"+database;assertEquals(0,postgres.execInContainer("createdb","-U","migration_test",database).getExitCode());
        var prepare=new StringBuilder("mkdir -p "+directory+"/migrations && cp /opt/enterprise-database/migrate.sh "+directory+"/ && cp");
        for(int i=1;i<=25;i++)prepare.append(" /opt/enterprise-database/migrations/V%03d__*.sql".formatted(i));prepare.append(" ").append(directory).append("/migrations/ && ").append(environment()).append(" bash ").append(directory).append("/migrate.sh");
        var result=shell(prepare.toString());assertEquals(0,result.getExitCode(),result.getStderr());
        sql("""
            begin;
            insert into enterprise_ai_gateway_service_identity(id,gateway_id,certificate_fingerprint) values('legacy','legacy',repeat('a',64));
            insert into enterprise_ai_provider(id,name,current_config_version) values(20,'legacy',1);
            insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://legacy.test');
            insert into enterprise_ai_model(id,alias,display_name) values(100,'legacy','历史模型');
            insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,config_digest,snapshot) values(100,1,20,1,repeat('a',64),'{}');
            insert into enterprise_ai_price_revision(id,model_id,revision,model_revision,currency,effective_at,snapshot) values(1,100,1,1,'CNY',now(),'{}');
            insert into enterprise_ai_task(id,instance_id,subject_type,subject_id,created_session_ref,created_instance_id) values('00000000-0000-0000-0000-000000000001',1,'USER','1',gen_random_uuid(),gen_random_uuid());
            insert into enterprise_ai_generation(task_id,generation,session_ref,execution_instance_id,model_id,model_revision,policy_epoch,state) values('00000000-0000-0000-0000-000000000001',1,gen_random_uuid(),gen_random_uuid(),100,1,1,'READY');
            insert into enterprise_ai_binding(id,task_id,generation,model_id,model_revision,purpose,state) values('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001',1,100,1,'BUSINESS','ACTIVE');
            insert into enterprise_ai_request(id,gateway_id,exchange_id,task_id,generation,binding_id,purpose,model_id,model_revision,received_at,payload_hash,admission_hash,organization_snapshot)
                values('00000000-0000-0000-0000-000000000003','legacy',gen_random_uuid(),'00000000-0000-0000-0000-000000000001',1,'00000000-0000-0000-0000-000000000002','BUSINESS',100,1,now(),repeat('a',64),repeat('b',64),'{}');
            insert into enterprise_ai_attempt(id,request_id,ordinal,model_id,model_revision,price_revision,period,currency,upper_bound,dispatch_state,accounting_state)
                values('00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000003',1,100,1,1,'2026-10','CNY',0.6,'DISPATCHED','REVIEW_REQUIRED');
            insert into enterprise_ai_attempt_scope(attempt_id,scope_type,scope_id,organization_version) values('00000000-0000-0000-0000-000000000004','ENTERPRISE','1',1);
            insert into enterprise_ai_budget_account(id,scope_type,scope_id,period,currency,limit_amount,reserved) values('00000000-0000-0000-0000-000000000005','ENTERPRISE','1','2026-10','CNY',1,0.6);
            insert into enterprise_ai_reservation(attempt_id,account_id,amount,remaining,state) values('00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000005',0.6,0.6,'RESERVED');
            commit;
            """);
        history=sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history");legacy=sql("select row_to_json(a)::text from enterprise_ai_attempt a");
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/V026__ai_attempt_pricing_evidence.sql "+directory+"/migrations/").getExitCode());
    }
    @Test void upgradeAndRepeatPreserveUnresolvedAmountsAndCreateOneDurablePauseAndOutbox(){
        migrate();migrate();preserved();assertEquals("26",sql("select count(*) from enterprise_schema_history"));assertEquals("0.6",sql("select reserved from enterprise_ai_budget_account"));
        assertEquals("LEGACY_REVIEW_REQUIRED",sql("select reason from enterprise_ai_billing_model_pause"));assertEquals("1",sql("select count(*) from enterprise_ai_control_outbox where event_type='BILLING_MODEL_PAUSED'"));
        assertEquals("2:2:2",sql("select version||':'||policy_epoch||':'||catalog_version from enterprise_ai_control_state"));
        for(String table:new String[]{"enterprise_ai_attempt_pricing","enterprise_ai_usage_evidence","enterprise_ai_cost_anomaly","enterprise_ai_acceptance_envelope"})assertEquals("0",sql("select count(*) from "+table));
        assertNotEquals(0,sqlResult("insert into enterprise_ai_attempt(id,request_id,ordinal,model_id,model_revision,price_revision,period,currency,upper_bound) values(gen_random_uuid(),'00000000-0000-0000-0000-000000000003',2,100,1,1,'2026-10','CNY',0.1)").getExitCode());
        assertNotEquals(0,sqlResult("delete from enterprise_ai_billing_model_pause").getExitCode());preserved();
    }
    @Test void lateObjectConflictRollsBackEveryNewPricingObjectAndPauseThenRetryRetainsHistory(){
        sql("create table enterprise_ai_billing_model_pause(injected boolean)");var result=shell(environment()+" bash "+directory+"/migrate.sh");assertNotEquals(0,result.getExitCode());
        assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history"));assertEquals("0",sql("select count(*) from pg_tables where schemaname='public' and tablename in ('enterprise_ai_attempt_pricing','enterprise_ai_usage_evidence')"));
        assertEquals("0",sql("select count(*) from enterprise_ai_control_outbox"));assertEquals("1:1:1",sql("select version||':'||policy_epoch||':'||catalog_version from enterprise_ai_control_state"));
        sql("drop table enterprise_ai_billing_model_pause");migrate();migrate();preserved();assertEquals("1",sql("select count(*) from enterprise_ai_billing_model_pause"));
    }
    private void preserved(){assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history where version<>'V026'"));assertEquals(legacy,sql("select row_to_json(a)::text from enterprise_ai_attempt a"));}
    private String environment(){return "POSTGRES_HOST=/var/run/postgresql POSTGRES_DB="+database;}
    private void migrate(){var result=shell(environment()+" bash "+directory+"/migrate.sh");assertEquals(0,result.getExitCode(),result.getStderr());}
    private org.testcontainers.containers.Container.ExecResult shell(String statement){try{return postgres.execInContainer("bash","-c",statement);}catch(Exception failure){throw new IllegalStateException(failure);}}
    private org.testcontainers.containers.Container.ExecResult sqlResult(String statement){try{return postgres.execInContainer("psql","-X","-At","-v","ON_ERROR_STOP=1","-U","migration_test","-d",database,"-c",statement);}catch(Exception failure){throw new IllegalStateException(failure);}}
    private String sql(String statement){var result=sqlResult(statement);assertEquals(0,result.getExitCode(),result.getStderr());return result.getStdout().strip();}
}
