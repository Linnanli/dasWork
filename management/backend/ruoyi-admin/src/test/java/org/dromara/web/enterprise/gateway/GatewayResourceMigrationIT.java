package org.dromara.web.enterprise.gateway;

import org.junit.jupiter.api.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import java.nio.file.Path;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

/** Actual V031 runner upgrade/rollback. Explicit PG-only historical fixtures do not establish runtime or dispatch qualification. */
@Tag("integration") @Testcontainers
class GatewayResourceMigrationIT {
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","migration_test").withEnv("POSTGRES_USER","migration_test").withEnv("POSTGRES_PASSWORD",UUID.randomUUID().toString())
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private static final String TASK="00000000-0000-4000-8000-000000000001",INCARNATION="00000000-0000-4000-8000-000000000002",COMMAND="00000000-0000-4000-8000-000000000003";
    private String database,directory,history;
    private final Map<String,String> original=new LinkedHashMap<>();
    @BeforeEach void baseline() throws Exception {
        database="resources_"+UUID.randomUUID().toString().replace("-","");directory="/tmp/"+database;
        assertEquals(0,postgres.execInContainer("createdb","-U","migration_test",database).getExitCode());
        var prepare=new StringBuilder("mkdir -p "+directory+"/migrations && cp /opt/enterprise-database/migrate.sh "+directory+"/ && cp");
        for(int i=1;i<=31;i++)prepare.append(" /opt/enterprise-database/migrations/V%03d__*.sql".formatted(i));
        prepare.append(" ").append(directory).append("/migrations/ && ").append(environment()).append(" bash ").append(directory).append("/migrate.sh");
        var result=shell(prepare.toString());assertEquals(0,result.getExitCode(),result.getStderr());
        sql("""
            begin;
            insert into sys_user(user_id,user_name,nick_name) values(42,'historical.resource','Historical Resource');
            insert into enterprise_ai_provider(id,name,current_config_version) values(20,'historical-resource',1);
            insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://provider.test/v1');
            insert into enterprise_ai_provider_secret_version(provider_id,secret_version,secret_ref,origin_command_id,field_names,state,created_at)
            values(20,1,'sv1.1.%s','%s','["apiKey"]','AVAILABLE',clock_timestamp());
            insert into enterprise_ai_secret_staging_claim(instance_id,command_id,actor_id,provider_id,credential_version,secret_ref,secret_fingerprint,fingerprint_key_id,algorithm,canonical_version,field_names,created_at)
            values(1,'%s',42,20,1,'sv1.1.%s',repeat('a',64),'fixture','HMAC_SHA256','SECRET_FIELDS_V1','["apiKey"]',clock_timestamp());
            insert into enterprise_ai_model(id,alias,display_name) values(100,'historical-resource','Historical Resource');
            insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,credential_version,config_digest,snapshot) values(100,1,20,1,1,repeat('a',64),'{}');
            insert into enterprise_ai_task(id,instance_id,subject_type,subject_id,created_session_ref,created_instance_id) values('%s',1,'USER','42','%s','%s');
            insert into enterprise_ai_generation(task_id,generation,session_ref,execution_instance_id,model_id,model_revision,policy_epoch,state) values('%s',1,'%s','%s',100,1,1,'READY');
            commit;
            """.formatted(COMMAND,COMMAND,COMMAND,COMMAND,TASK,COMMAND,INCARNATION,TASK,COMMAND,INCARNATION));
        history=sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history");original.clear();
        for(String table:List.of("enterprise_ai_task","enterprise_ai_generation","enterprise_ai_model","enterprise_ai_model_revision","enterprise_ai_control_state","enterprise_ai_provider_secret_version","enterprise_ai_secret_staging_claim"))original.put(table,sql("select row_to_json(s)::text from "+table+" s"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/V032__ai_gateway_resource_dependencies.sql "+directory+"/migrations/").getExitCode());
    }
    @Test void upgradeAndRepeatPreserveHistoricalOwnersAndReferencesWithoutIssuingAuthority() {
        mapping(true);String reference=sql("select row_to_json(s)::text from enterprise_ai_resource_reference s");migrate();migrate();preserved();
        assertEquals("32",sql("select count(*) from enterprise_schema_history"));assertEquals(reference,sql("select row_to_json(s)::text from enterprise_ai_resource_reference s"));
        assertEquals("GENERATION|generation:"+TASK+":1|LIVE",sql("select owner_type||'|'||owner_id||'|'||reference_state from enterprise_ai_gateway_resource_requirement"));
        for(String table:List.of("enterprise_ai_binding_lease","enterprise_ai_native_credential","enterprise_ai_desktop_task_owner","enterprise_ai_execution_instance","enterprise_ai_attempt"))assertEquals("0",sql("select count(*) from "+table));
        var denied=statement("update enterprise_ai_resource_reference set state='RELEASED'");assertNotEquals(0,denied.getExitCode());assertTrue(denied.getStderr().contains("gateway dependency requires exact live or unknown physical resource ownership"));
        assertEquals(reference,sql("select row_to_json(s)::text from enterprise_ai_resource_reference s"));
    }
    @Test void existingUnprotectedMappingStopsUpgradeUntilOriginalOwnerIsReconciled() {
        mapping(false);var result=shell(environment()+" bash "+directory+"/migrate.sh");assertNotEquals(0,result.getExitCode());assertTrue(result.getStderr().contains("existing gateway dependencies must be reconciled before upgrade"));
        assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history"));assertEquals("",sql("select to_regclass('enterprise_ai_gateway_resource_requirement')"));
        assertEquals("0",sql("select count(*) from enterprise_ai_resource_reference"));reference();migrate();migrate();preserved();
    }
    @Test void lateDdlCollisionRollsBackViewIndexesFunctionsTriggersAndMigrationReceipt() {
        sql("create function enterprise_ai_gateway_resource_owner_guard() returns trigger language plpgsql as $$begin return new;end$$");
        assertNotEquals(0,shell(environment()+" bash "+directory+"/migrate.sh").getExitCode());
        assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history"));
        assertEquals("",sql("select to_regclass('enterprise_ai_gateway_resource_requirement')"));assertEquals("",sql("select to_regclass('enterprise_ai_resource_route_mapping')"));
        assertEquals("0",sql("select count(*) from pg_trigger where tgname in ('enterprise_ai_generation_resource_owner','enterprise_ai_request_resource_owner','enterprise_ai_attempt_resource_owner')"));
        sql("drop function enterprise_ai_gateway_resource_owner_guard()");migrate();migrate();preserved();
    }
    private void mapping(boolean protectedOwner) {
        sql("""
            begin;
            insert into enterprise_ai_deployment_environment(id,purpose,max_members,lease_seconds) values('isolated','BUSINESS',2,60);
            insert into enterprise_ai_deployment_resource(environment_id,resource_id,incarnation,kind) values('isolated','m-100-r-1','%s','ROUTE');
            insert into enterprise_ai_secret_reference(reference_kind,owner_id,provider_id,credential_version) values('DEPLOYMENT','fixture-resource',20,1);
            insert into enterprise_ai_resource_secret(environment_id,resource_id,incarnation,provider_id,credential_version,secret_owner_id) values('isolated','m-100-r-1','%s',20,1,'fixture-resource');
            insert into enterprise_ai_resource_route(environment_id,resource_id,incarnation,model_id,revision) values('isolated','m-100-r-1','%s',100,1);
            commit;
            """.formatted(INCARNATION,INCARNATION,INCARNATION));if(protectedOwner)reference();
    }
    private void reference(){sql("insert into enterprise_ai_resource_reference(environment_id,resource_id,incarnation,owner_type,owner_id,state,catalog_version) values('isolated','m-100-r-1','"+INCARNATION+"','GENERATION','generation:"+TASK+":1','LIVE',1)");}
    private void preserved(){assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history where version<>'V032'"));original.forEach((table,value)->assertEquals(value,sql("select row_to_json(s)::text from "+table+" s"),table));}
    private String environment(){return "POSTGRES_HOST=/var/run/postgresql POSTGRES_DB="+database;}
    private void migrate(){var result=shell(environment()+" bash "+directory+"/migrate.sh");assertEquals(0,result.getExitCode(),result.getStderr());}
    private org.testcontainers.containers.Container.ExecResult shell(String command){try{return postgres.execInContainer("bash","-c",command);}catch(Exception failure){throw new IllegalStateException(failure);}}
    private org.testcontainers.containers.Container.ExecResult statement(String statement){try{return postgres.execInContainer("psql","-X","-At","-v","ON_ERROR_STOP=1","-U","migration_test","-d",database,"-c",statement);}catch(Exception failure){throw new IllegalStateException(failure);}}
    private String sql(String statement){var result=statement(statement);assertEquals(0,result.getExitCode(),result.getStderr());return result.getStdout().strip();}
}
