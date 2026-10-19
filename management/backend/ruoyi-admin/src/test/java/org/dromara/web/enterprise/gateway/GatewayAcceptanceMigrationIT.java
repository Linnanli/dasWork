package org.dromara.web.enterprise.gateway;

import org.junit.jupiter.api.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import java.nio.file.Path;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;

/** Actual V024-to-V025 upgrade, retained precision and atomic whole-file rollback. Provisions no allowance or dispatch permission. */
@Tag("integration") @Testcontainers
class GatewayAcceptanceMigrationIT {
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","migration_test").withEnv("POSTGRES_USER","migration_test").withEnv("POSTGRES_PASSWORD",UUID.randomUUID().toString())
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private String database,directory,history,legacy,budget;
    @BeforeEach void baseline() throws Exception {
        database="envelope_"+UUID.randomUUID().toString().replace("-","");directory="/tmp/"+database;assertEquals(0,postgres.execInContainer("createdb","-U","migration_test",database).getExitCode());
        var prepare=new StringBuilder("mkdir -p "+directory+"/migrations && cp /opt/enterprise-database/migrate.sh "+directory+"/ && cp");
        for(int i=1;i<=24;i++)prepare.append(" /opt/enterprise-database/migrations/V%03d__*.sql".formatted(i));
        prepare.append(" ").append(directory).append("/migrations/ && ").append(environment()).append(" bash ").append(directory).append("/migrate.sh");
        var result=shell(prepare.toString());assertEquals(0,result.getExitCode(),result.getStderr());
        sql("insert into sys_user(user_id,user_name,nick_name,account_status) values(7,'historical.user','历史用户','PENDING')");
        budget=UUID.randomUUID().toString();sql("insert into enterprise_ai_budget_account(id,scope_type,scope_id,period,currency,limit_amount) values('"+budget+"','ENTERPRISE','1','2026-10','CNY',1.000000000001)");
        history=sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history");legacy=sql("select row_to_json(u)::text from sys_user u where user_id=7");
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/V025__ai_acceptance_envelope_and_money_precision.sql "+directory+"/migrations/").getExitCode());
    }
    @Test void upgradeAndRepeatPreserveAmountValuesAndNeverCreateAnAcceptanceAuthorization(){
        migrate();migrate();preserved();assertEquals("25",sql("select count(*) from enterprise_schema_history"));
        assertEquals("1.000000000001",sql("select limit_amount from enterprise_ai_budget_account"));
        for(String table:new String[]{"enterprise_ai_acceptance_envelope","enterprise_ai_acceptance_gateway","enterprise_ai_acceptance_attempt","enterprise_ai_acceptance_event"})assertEquals("0",sql("select count(*) from "+table));
        assertNotEquals(0,sqlResult("update enterprise_ai_budget_account set limit_amount=0.0000000000001").getExitCode());assertEquals("1.000000000001",sql("select limit_amount from enterprise_ai_budget_account"));
    }
    @Test void retainedSubTwelveDecimalAmountRefusesLossyMigrationAndLeavesWholeSchemaUntouched(){
        sql("update enterprise_ai_budget_account set limit_amount=0.0000000000001");var result=shell(environment()+" bash "+directory+"/migrate.sh");assertNotEquals(0,result.getExitCode());
        assertTrue(result.getStderr().contains("lossy migration refused"));assertEquals("0.000000000000100000",sql("select limit_amount from enterprise_ai_budget_account"));
        assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history"));
        assertEquals("0",sql("select count(*) from pg_type where typname='enterprise_ai_money_v1'"));
        sql("update enterprise_ai_budget_account set limit_amount=1.000000000001");migrate();preserved();
    }
    @Test void lateObjectConflictRollsBackPrecisionAndAllEnvelopeObjectsThenRetryPreservesHistory(){
        sql("create table enterprise_ai_acceptance_event(injected boolean)");var result=shell(environment()+" bash "+directory+"/migrate.sh");assertNotEquals(0,result.getExitCode());
        assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history"));
        assertEquals("0",sql("select count(*) from pg_type where typname='enterprise_ai_money_v1'"));
        assertEquals("0",sql("select count(*) from pg_tables where schemaname='public' and tablename in ('enterprise_ai_acceptance_envelope','enterprise_ai_acceptance_gateway','enterprise_ai_acceptance_attempt')"));
        assertEquals("1.000000000001000000",sql("select limit_amount from enterprise_ai_budget_account"));
        sql("drop table enterprise_ai_acceptance_event");migrate();migrate();preserved();
    }
    private void preserved(){assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history where version<>'V025'"));assertEquals(legacy,sql("select row_to_json(u)::text from sys_user u where user_id=7"));}
    private String environment(){return "POSTGRES_HOST=/var/run/postgresql POSTGRES_DB="+database;}
    private void migrate(){var result=shell(environment()+" bash "+directory+"/migrate.sh");assertEquals(0,result.getExitCode(),result.getStderr());}
    private org.testcontainers.containers.Container.ExecResult shell(String statement){try{return postgres.execInContainer("bash","-c",statement);}catch(Exception failure){throw new IllegalStateException(failure);}}
    private org.testcontainers.containers.Container.ExecResult sqlResult(String statement){try{return postgres.execInContainer("psql","-X","-At","-v","ON_ERROR_STOP=1","-U","migration_test","-d",database,"-c",statement);}catch(Exception failure){throw new IllegalStateException(failure);}}
    private String sql(String statement){var result=sqlResult(statement);assertEquals(0,result.getExitCode(),result.getStderr());return result.getStdout().strip();}
}
