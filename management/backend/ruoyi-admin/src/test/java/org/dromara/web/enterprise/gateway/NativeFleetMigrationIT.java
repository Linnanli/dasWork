package org.dromara.web.enterprise.gateway;

import org.junit.jupiter.api.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import java.nio.file.Path;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

/** V064-to-V065 upgrade/repeat and transactional DDL rollback. No native worker, Key, retirement qualification or dispatch is provisioned. */
@Tag("integration") @Testcontainers
class NativeFleetMigrationIT {
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","native_fleet_upgrade").withEnv("POSTGRES_USER","native_fleet_upgrade").withEnv("POSTGRES_PASSWORD",UUID.randomUUID().toString())
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private String database,directory,history;private final Map<String,String> originals=new LinkedHashMap<>();
    @BeforeEach void baseline() throws Exception {
        database="native_fleet_upgrade_"+UUID.randomUUID().toString().replace("-","");directory="/tmp/"+database;
        assertEquals(0,postgres.execInContainer("createdb","-U","native_fleet_upgrade",database).getExitCode());
        var prepare=new StringBuilder("mkdir -p "+directory+"/migrations && cp /opt/enterprise-database/migrate.sh "+directory+"/ && cp");
        for(int i=1;i<=64;i++)prepare.append(" /opt/enterprise-database/migrations/V%03d__*.sql".formatted(i));
        prepare.append(" ").append(directory).append("/migrations/ && ").append(environment()).append(" bash ").append(directory).append("/migrate.sh");
        var result=shell(prepare.toString());assertEquals(0,result.getExitCode(),result.getStderr());
        sql("""
            begin;
            insert into enterprise_ai_provider(id,name,current_config_version) values(20,'retirement-history',1);
            insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://provider.test/v1');
            insert into enterprise_ai_model(id,alias,display_name) values(100,'retirement-history','History');
            insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,config_digest,snapshot) values(100,1,20,1,repeat('a',64),'{}');
            insert into enterprise_ai_task(id,instance_id,subject_type,subject_id,created_session_ref,created_instance_id)
                values('00000000-0000-4000-8000-000000000005',1,'SERVICE','retirement-history','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000004');
            insert into enterprise_ai_generation(task_id,generation,session_ref,execution_instance_id,model_id,model_revision,policy_epoch,state)
                values('00000000-0000-4000-8000-000000000005',1,'00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000004',100,1,1,'READY');
            commit;
            """);
        history=sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history");originals.clear();
        for(String table:List.of("enterprise_ai_control_state","enterprise_ai_desktop_identity","enterprise_ai_native_budget_control","enterprise_ai_model","enterprise_ai_model_revision","enterprise_ai_generation"))originals.put(table,sql("select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb)::text from "+table+" t"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/V065__ai_native_fleet_observations.sql "+directory+"/migrations/").getExitCode());
    }
    @Test void upgradeAndRepeatKeepEverySourceAndDoNotGrantPhysicalDeletion(){
        String census=sql("select pg_get_viewdef('enterprise_ai_revision_retirement_dependency'::regclass,true)");
        migrate();migrate();preserved();assertEquals("65",sql("select count(*) from enterprise_schema_history"));
        for(String table:List.of("enterprise_ai_native_fleet_observation"))assertEquals("0",sql("select count(*) from "+table));
        assertEquals(census,sql("select pg_get_viewdef('enterprise_ai_revision_retirement_dependency'::regclass,true)"));
        assertEquals("GENERATION_NOT_CLOSED",sql("select reason from enterprise_ai_revision_retirement_dependency where model_id=100 and revision=1"));
    }
    @Test void processCensusUpgradeFromV065IsRepeatableAndLeavesRetirementGateUntouched(){
        migrate();String gate=sql("select pg_get_viewdef('enterprise_ai_revision_retirement_dependency'::regclass,true)");
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/V066__ai_native_process_census.sql "+directory+"/migrations/").getExitCode());
        migrate();migrate();preserved();
        assertEquals("66",sql("select count(*) from enterprise_schema_history"));
        assertEquals("0",sql("select count(*) from enterprise_ai_native_process_census"));
        assertEquals("t",sql("select to_regprocedure('enterprise_ai_native_process_census_guard()') is not null"));
        assertEquals(gate,sql("select pg_get_viewdef('enterprise_ai_revision_retirement_dependency'::regclass,true)"));
        assertEquals("GENERATION_NOT_CLOSED",sql("select reason from enterprise_ai_revision_retirement_dependency where model_id=100 and revision=1"));
    }
    @Test void hostPidMapUpgradeFromV066IsRepeatableAndLeavesRetirementGateUntouched(){
        migrate();assertEquals(0,shell("cp /opt/enterprise-database/migrations/V066__ai_native_process_census.sql "+directory+"/migrations/").getExitCode());
        migrate();String gate=sql("select pg_get_viewdef('enterprise_ai_revision_retirement_dependency'::regclass,true)");
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/V067__ai_native_host_pid_map.sql "+directory+"/migrations/").getExitCode());
        migrate();migrate();preserved();
        assertEquals("67",sql("select count(*) from enterprise_schema_history"));
        assertEquals("0",sql("select count(*) from enterprise_ai_native_host_pid_map"));
        assertEquals("t",sql("select to_regprocedure('enterprise_ai_native_host_pid_map_guard()') is not null"));
        assertEquals(gate,sql("select pg_get_viewdef('enterprise_ai_revision_retirement_dependency'::regclass,true)"));
        assertEquals("GENERATION_NOT_CLOSED",sql("select reason from enterprise_ai_revision_retirement_dependency where model_id=100 and revision=1"));
    }
    @Test void legacyRetirementStillRequiresDrainAndKeepsImmutableHistory(){
        migrate();assertNotEquals(0,shell("psql -X -v ON_ERROR_STOP=1 -U native_fleet_upgrade -d "+database+" -c \"update enterprise_ai_model_revision set retired_at=now() where model_id=100\"").getExitCode());
        sql("update enterprise_ai_generation set state='CLOSED' where model_id=100");sql("update enterprise_ai_model_revision set retired_at=now() where model_id=100 and revision=1");
        assertEquals("t",sql("select retired_at is not null from enterprise_ai_model_revision where model_id=100 and revision=1"));assertEquals("1",sql("select count(*) from enterprise_ai_generation"));
    }
    @Test void lateIndexCollisionRollsBackTheEntireFleetSource(){
        String census=sql("select pg_get_viewdef('enterprise_ai_revision_retirement_dependency'::regclass,true)");
        String available=sql("select pg_get_functiondef('enterprise_ai_revision_require_available(bigint,bigint)'::regprocedure)");
        sql("create index enterprise_ai_native_fleet_current on enterprise_ai_model(id)");
        var failure=shell(environment()+" bash "+directory+"/migrate.sh");assertNotEquals(0,failure.getExitCode());assertTrue(failure.getStderr().contains("enterprise_ai_native_fleet_current"));preserved();assertEquals("64",sql("select count(*) from enterprise_schema_history"));
        for(String table:List.of("enterprise_ai_native_fleet_observation"))assertEquals("f",sql("select to_regclass('"+table+"') is not null"));
        assertEquals("f",sql("select to_regprocedure('enterprise_ai_native_fleet_observation_guard()') is not null"));
        assertEquals(available,sql("select pg_get_functiondef('enterprise_ai_revision_require_available(bigint,bigint)'::regprocedure)"));assertEquals(census,sql("select pg_get_viewdef('enterprise_ai_revision_retirement_dependency'::regclass,true)"));
        sql("drop index enterprise_ai_native_fleet_current");migrate();migrate();preserved();
    }
    private void preserved(){assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history where version not in ('V065','V066','V067')"));originals.forEach((table,value)->assertEquals(value,sql("select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb)::text from "+table+" t"),table));}
    private String environment(){return "POSTGRES_HOST=/var/run/postgresql POSTGRES_DB="+database;}
    private void migrate(){var result=shell(environment()+" bash "+directory+"/migrate.sh");assertEquals(0,result.getExitCode(),result.getStderr());}
    private org.testcontainers.containers.Container.ExecResult shell(String command){try{return postgres.execInContainer("bash","-c",command);}catch(Exception failure){throw new IllegalStateException(failure);}}
    private String sql(String statement){try{var result=postgres.execInContainer("psql","-X","-At","-v","ON_ERROR_STOP=1","-U","native_fleet_upgrade","-d",database,"-c",statement);assertEquals(0,result.getExitCode(),result.getStderr());return result.getStdout().strip();}catch(Exception failure){throw new IllegalStateException(failure);}}
}
