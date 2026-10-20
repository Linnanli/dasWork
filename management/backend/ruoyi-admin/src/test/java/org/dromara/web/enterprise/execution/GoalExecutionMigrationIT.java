package org.dromara.web.enterprise.execution;

import org.junit.jupiter.api.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import java.nio.file.Path;
import java.nio.file.Files;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

/** V081-to-V082 preserves existing signatures and first activations; Goal additions roll back atomically. */
@Tag("integration") @Testcontainers
class GoalExecutionMigrationIT {
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","goal_execution_upgrade").withEnv("POSTGRES_USER","goal_execution_upgrade").withEnv("POSTGRES_PASSWORD",UUID.randomUUID().toString())
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private String database,directory,history,guard;private int baselineCount;
    @BeforeEach void baseline() throws Exception {
        database="goal_execution_upgrade_"+UUID.randomUUID().toString().replace("-","");directory="/tmp/"+database;
        assertEquals(0,postgres.execInContainer("createdb","-U","goal_execution_upgrade",database).getExitCode());
        var prepare=new StringBuilder("mkdir -p "+directory+"/migrations && cp /opt/enterprise-database/migrate.sh "+directory+"/ && cp");
        try(var paths=Files.list(Path.of("../../database/enterprise/migrations"))){
            paths.map(path->path.getFileName().toString()).filter(name->name.matches("V[0-9]{3}__.*\\.sql")&&Integer.parseInt(name.substring(1,4))<=81).sorted()
                .forEach(name->prepare.append(" /opt/enterprise-database/migrations/").append(name));
        }
        prepare.append(" ").append(directory).append("/migrations/ && ").append(environment()).append(" bash ").append(directory).append("/migrate.sh");
        var result=shell(prepare.toString());assertEquals(0,result.getExitCode(),result.getStderr());
        history=sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history");
        baselineCount=Integer.parseInt(sql("select count(*) from enterprise_schema_history"));
        guard=sql("select pg_get_functiondef('enterprise_ai_generation_closure_challenge_guard()'::regprocedure)");
        copyMigration();
    }
    @Test void upgradeAndRepeatPreserveOrdinaryScopeWithoutCreatingAuthority(){
        migrate();migrate();preserved();
        assertEquals(Integer.toString(baselineCount+1),sql("select count(*) from enterprise_schema_history"));
        assertEquals(guard,sql("select pg_get_functiondef('enterprise_ai_generation_closure_challenge_guard()'::regprocedure)"));
        assertTrue(sql("select pg_get_functiondef('enterprise_ai_native_turn_hold_source_is_current(uuid,boolean)'::regprocedure)").contains("enterprise_ai_goal_turn_activation"));
        assertEquals("'TURN'::character varying",sql("select column_default from information_schema.columns where table_name='enterprise_ai_generation_preparation' and column_name='execution_mode'"));
        for(String table:List.of("enterprise_ai_generation_closure_challenge","enterprise_ai_generation_closure_receipt","enterprise_ai_native_credential","enterprise_ai_native_request_hold","enterprise_ai_native_turn_activation","enterprise_ai_goal_turn_activation"))assertEquals("0",sql("select count(*) from "+table));
    }
    @Test void lateFailureRestoresOriginalGuardAndHistoryThenAllowsUpgrade(){
        assertEquals(0,shell("echo \"select nonexistent_goal_migration_function();\" >> "+directory+"/migrations/V082__ai_goal_execution_turns.sql").getExitCode());
        var failure=shell(environment()+" bash "+directory+"/migrate.sh");assertNotEquals(0,failure.getExitCode());
        assertTrue(failure.getStderr().contains("nonexistent_goal_migration_function"));preserved();
        assertEquals(Integer.toString(baselineCount),sql("select count(*) from enterprise_schema_history"));
        assertEquals(guard,sql("select pg_get_functiondef('enterprise_ai_generation_closure_challenge_guard()'::regprocedure)"));
        assertEquals("0",sql("select count(*) from information_schema.columns where table_name='enterprise_ai_generation_preparation' and column_name='execution_mode'"));
        copyMigration();migrate();migrate();preserved();
    }
    private void copyMigration(){assertEquals(0,shell("cp /opt/enterprise-database/migrations/V082__ai_goal_execution_turns.sql "+directory+"/migrations/").getExitCode());}
    private void preserved(){assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history where version<>'V082'"));}
    private String environment(){return "POSTGRES_HOST=/var/run/postgresql POSTGRES_DB="+database;}
    private void migrate(){var result=shell(environment()+" bash "+directory+"/migrate.sh");assertEquals(0,result.getExitCode(),result.getStderr());}
    private org.testcontainers.containers.Container.ExecResult shell(String command){try{return postgres.execInContainer("bash","-c",command);}catch(Exception failure){throw new IllegalStateException(failure);}}
    private String sql(String statement){try{var result=postgres.execInContainer("psql","-X","-At","-v","ON_ERROR_STOP=1","-U","goal_execution_upgrade","-d",database,"-c",statement);assertEquals(0,result.getExitCode(),result.getStderr());return result.getStdout().strip();}catch(Exception failure){throw new IllegalStateException(failure);}}
}
