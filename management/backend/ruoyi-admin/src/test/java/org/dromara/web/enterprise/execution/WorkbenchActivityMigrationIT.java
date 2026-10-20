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

/** V080-to-V081 preserves old closure records and transactionally replaces only the activity guard. */
@Tag("integration") @Testcontainers
class WorkbenchActivityMigrationIT {
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","workbench_activity_upgrade").withEnv("POSTGRES_USER","workbench_activity_upgrade").withEnv("POSTGRES_PASSWORD",UUID.randomUUID().toString())
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private String database,directory,history,guard;private int baselineCount;
    @BeforeEach void baseline() throws Exception {
        database="workbench_activity_upgrade_"+UUID.randomUUID().toString().replace("-","");directory="/tmp/"+database;
        assertEquals(0,postgres.execInContainer("createdb","-U","workbench_activity_upgrade",database).getExitCode());
        var prepare=new StringBuilder("mkdir -p "+directory+"/migrations && cp /opt/enterprise-database/migrate.sh "+directory+"/ && cp");
        try(var paths=Files.list(Path.of("../../database/enterprise/migrations"))){
            paths.map(path->path.getFileName().toString()).filter(name->name.matches("V[0-9]{3}__.*\\.sql")&&Integer.parseInt(name.substring(1,4))<=80).sorted()
                .forEach(name->prepare.append(" /opt/enterprise-database/migrations/").append(name));
        }
        prepare.append(" ").append(directory).append("/migrations/ && ").append(environment()).append(" bash ").append(directory).append("/migrate.sh");
        var result=shell(prepare.toString());assertEquals(0,result.getExitCode(),result.getStderr());
        history=sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history");
        baselineCount=Integer.parseInt(sql("select count(*) from enterprise_schema_history"));
        guard=sql("select pg_get_functiondef('enterprise_ai_generation_closure_challenge_guard()'::regprocedure)");
        copyMigration();
    }
    @Test void upgradeAndRepeatAcceptBothProfilesWithoutCreatingAuthority(){
        migrate();migrate();preserved();
        assertEquals(Integer.toString(baselineCount+1),sql("select count(*) from enterprise_schema_history"));
        String current=sql("select pg_get_functiondef('enterprise_ai_generation_closure_challenge_guard()'::regprocedure)");
        assertTrue(current.contains("MAIN_NATIVE_TEXT_ACTIVITY_V1"));assertTrue(current.contains("MAIN_NATIVE_WORKBENCH_ACTIVITY_V2"));
        for(String table:List.of("enterprise_ai_generation_closure_challenge","enterprise_ai_generation_closure_receipt","enterprise_ai_native_credential","enterprise_ai_native_request_hold","enterprise_ai_request","enterprise_ai_attempt"))assertEquals("0",sql("select count(*) from "+table));
    }
    @Test void lateFailureRestoresOriginalGuardAndHistoryThenAllowsUpgrade(){
        assertEquals(0,shell("echo \"select nonexistent_workbench_migration_function();\" >> "+directory+"/migrations/V081__ai_workbench_activity_closure.sql").getExitCode());
        var failure=shell(environment()+" bash "+directory+"/migrate.sh");assertNotEquals(0,failure.getExitCode());
        assertTrue(failure.getStderr().contains("nonexistent_workbench_migration_function"));preserved();
        assertEquals(Integer.toString(baselineCount),sql("select count(*) from enterprise_schema_history"));
        assertEquals(guard,sql("select pg_get_functiondef('enterprise_ai_generation_closure_challenge_guard()'::regprocedure)"));
        copyMigration();migrate();migrate();preserved();
    }
    private void copyMigration(){assertEquals(0,shell("cp /opt/enterprise-database/migrations/V081__ai_workbench_activity_closure.sql "+directory+"/migrations/").getExitCode());}
    private void preserved(){assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history where version<>'V081'"));}
    private String environment(){return "POSTGRES_HOST=/var/run/postgresql POSTGRES_DB="+database;}
    private void migrate(){var result=shell(environment()+" bash "+directory+"/migrate.sh");assertEquals(0,result.getExitCode(),result.getStderr());}
    private org.testcontainers.containers.Container.ExecResult shell(String command){try{return postgres.execInContainer("bash","-c",command);}catch(Exception failure){throw new IllegalStateException(failure);}}
    private String sql(String statement){try{var result=postgres.execInContainer("psql","-X","-At","-v","ON_ERROR_STOP=1","-U","workbench_activity_upgrade","-d",database,"-c",statement);assertEquals(0,result.getExitCode(),result.getStderr());return result.getStdout().strip();}catch(Exception failure){throw new IllegalStateException(failure);}}
}
