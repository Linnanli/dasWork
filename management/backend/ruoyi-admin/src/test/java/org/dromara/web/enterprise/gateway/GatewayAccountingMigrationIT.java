package org.dromara.web.enterprise.gateway;

import org.junit.jupiter.api.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import java.nio.file.Path;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;

/** Actual V022-to-V023 migration, repeat and whole-file rollback; no existing deployment is upgraded. */
@Tag("integration") @Testcontainers
class GatewayAccountingMigrationIT {
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","migration_test").withEnv("POSTGRES_USER","migration_test").withEnv("POSTGRES_PASSWORD",UUID.randomUUID().toString())
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private String database,directory,history,legacy;
    @BeforeEach void baseline() throws Exception {
        database="accounting_"+UUID.randomUUID().toString().replace("-","");directory="/tmp/"+database;
        assertEquals(0,postgres.execInContainer("createdb","-U","migration_test",database).getExitCode());
        var prepare=new StringBuilder("mkdir -p "+directory+"/migrations && cp /opt/enterprise-database/migrate.sh "+directory+"/ && cp");
        for(int i=1;i<=22;i++)prepare.append(" /opt/enterprise-database/migrations/V%03d__*.sql".formatted(i));
        prepare.append(" ").append(directory).append("/migrations/ && ").append(environment()).append(" bash ").append(directory).append("/migrate.sh");
        var result=shell(prepare.toString());assertEquals(0,result.getExitCode(),result.getStderr());
        sql("insert into sys_user(user_id,user_name,nick_name,account_status) values(7,'historical.user','历史用户','PENDING')");
        history=sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history");legacy=sql("select row_to_json(u)::text from sys_user u where user_id=7");
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/V023__ai_gateway_accounting.sql "+directory+"/migrations/").getExitCode());
    }
    @Test void upgradeAndRepeatPreserveExistingFactsAndGrantNoInferenceOrBudget(){
        migrate();migrate();assertPreserved();
        assertEquals("23",sql("select count(*) from enterprise_schema_history"));
        for(String table:new String[]{"enterprise_ai_task","enterprise_ai_generation","enterprise_ai_binding","enterprise_ai_request","enterprise_ai_attempt","enterprise_ai_budget_account","enterprise_ai_body_capacity"})assertEquals("0",sql("select count(*) from "+table));
        assertEquals("0",sql("select count(*) from enterprise_ai_operation"));assertEquals("0",sql("select count(*) from enterprise_ai_deployment_service_identity"));
    }
    @Test void lateFailureRollsBackTheWholeFileAndRetryKeepsHistoricalChecksums(){
        sql("create table enterprise_ai_body_capacity(injected boolean)");var result=shell(environment()+" bash "+directory+"/migrate.sh");assertNotEquals(0,result.getExitCode());
        assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history"));
        assertEquals("0",sql("select count(*) from pg_tables where schemaname='public' and tablename in ('enterprise_ai_task','enterprise_ai_attempt','enterprise_ai_ledger_entry','enterprise_ai_body_chunk')"));
        assertEquals(legacy,sql("select row_to_json(u)::text from sys_user u where user_id=7"));sql("drop table enterprise_ai_body_capacity");migrate();migrate();assertPreserved();assertEquals("23",sql("select count(*) from enterprise_schema_history"));
    }
    private void assertPreserved(){assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history where version<>'V023'"));assertEquals(legacy,sql("select row_to_json(u)::text from sys_user u where user_id=7"));}
    private String environment(){return "POSTGRES_HOST=/var/run/postgresql POSTGRES_DB="+database;}
    private void migrate(){var result=shell(environment()+" bash "+directory+"/migrate.sh");assertEquals(0,result.getExitCode(),result.getStderr());}
    private org.testcontainers.containers.Container.ExecResult shell(String statement){try{return postgres.execInContainer("bash","-c",statement);}catch(Exception failure){throw new IllegalStateException(failure);}}
    private String sql(String statement){try{var result=postgres.execInContainer("psql","-X","-At","-v","ON_ERROR_STOP=1","-U","migration_test","-d",database,"-c",statement);assertEquals(0,result.getExitCode(),result.getStderr());return result.getStdout().strip();}catch(Exception failure){throw new IllegalStateException(failure);}}
}
