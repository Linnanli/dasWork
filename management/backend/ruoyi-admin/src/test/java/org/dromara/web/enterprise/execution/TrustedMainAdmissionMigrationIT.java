package org.dromara.web.enterprise.execution;

import org.junit.jupiter.api.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import java.nio.file.Path;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

@Tag("integration") @Testcontainers
class TrustedMainAdmissionMigrationIT {
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","admission_upgrade").withEnv("POSTGRES_USER","admission_upgrade").withEnv("POSTGRES_PASSWORD",UUID.randomUUID().toString())
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private String database,directory,history,guard,source,activation;
    @BeforeEach void baseline() throws Exception {
        database="admission_"+UUID.randomUUID().toString().replace("-","");directory="/tmp/"+database;
        assertEquals(0,postgres.execInContainer("createdb","-U","admission_upgrade",database).getExitCode());
        var prepare=new StringBuilder("mkdir -p "+directory+"/migrations && cp /opt/enterprise-database/migrate.sh "+directory+"/ && cp");
        for(int i=1;i<=54;i++)prepare.append(" /opt/enterprise-database/migrations/V%03d__*.sql".formatted(i));
        prepare.append(" ").append(directory).append("/migrations/ && ").append(environment()).append(" bash ").append(directory).append("/migrate.sh");
        var result=shell(prepare.toString());assertEquals(0,result.getExitCode(),result.getStderr());
        history=sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history");
        guard=definition("enterprise_ai_generation_preparation_guard()");source=definition("enterprise_ai_prepared_credential_source_is_current(uuid)");activation=definition("enterprise_ai_native_turn_hold_source_is_current(uuid,boolean)");copy();
    }
    @Test void upgradeAndRepeatPreserveHistoryAndInstallDistinctProfiles(){migrate();migrate();preserved();
        assertEquals("55",sql("select count(*) from enterprise_schema_history"));
        assertEquals("0",sql("select count(*) from enterprise_ai_generation_preparation"));
        assertTrue(sql("select pg_get_constraintdef(oid) from pg_constraint where conname='enterprise_ai_generation_admission_profile'").contains("TRUSTED_MAIN_V1"));
        assertTrue(sql("select column_default from information_schema.columns where table_name='enterprise_ai_generation_preparation' and column_name='admission_profile'").contains("INDEPENDENT_RUNTIME_V1"));
    }
    @Test void lateDdlFailureRollsBackColumnsFunctionsAndHistory(){
        assertEquals(0,shell("printf '\nselect 1/0;\n' >> "+directory+"/migrations/V055__ai_trusted_main_admission.sql").getExitCode());
        var failure=shell(environment()+" bash "+directory+"/migrate.sh");assertNotEquals(0,failure.getExitCode());assertTrue(failure.getStderr().contains("division by zero"));preserved();
        assertEquals("54",sql("select count(*) from enterprise_schema_history"));
        assertEquals("0",sql("select count(*) from information_schema.columns where table_name='enterprise_ai_generation_preparation' and column_name in ('admission_profile','business_checked_at')"));
        assertEquals(guard,definition("enterprise_ai_generation_preparation_guard()"));assertEquals(source,definition("enterprise_ai_prepared_credential_source_is_current(uuid)"));assertEquals(activation,definition("enterprise_ai_native_turn_hold_source_is_current(uuid,boolean)"));copy();migrate();
    }
    private String definition(String name){return sql("select pg_get_functiondef('"+name+"'::regprocedure)");}
    private void preserved(){assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history where version<>'V055'"));}
    private void copy(){assertEquals(0,shell("cp /opt/enterprise-database/migrations/V055__ai_trusted_main_admission.sql "+directory+"/migrations/").getExitCode());}
    private String environment(){return "POSTGRES_HOST=/var/run/postgresql POSTGRES_DB="+database;}
    private void migrate(){var result=shell(environment()+" bash "+directory+"/migrate.sh");assertEquals(0,result.getExitCode(),result.getStderr());}
    private org.testcontainers.containers.Container.ExecResult shell(String command){try{return postgres.execInContainer("bash","-c",command);}catch(Exception failure){throw new IllegalStateException(failure);}}
    private String sql(String statement){try{var result=postgres.execInContainer("psql","-X","-At","-v","ON_ERROR_STOP=1","-U","admission_upgrade","-d",database,"-c",statement);assertEquals(0,result.getExitCode(),result.getStderr());return result.getStdout().strip();}catch(Exception failure){throw new IllegalStateException(failure);}}
}
