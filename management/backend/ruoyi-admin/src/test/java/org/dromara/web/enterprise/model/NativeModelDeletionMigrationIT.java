package org.dromara.web.enterprise.model;

import org.junit.jupiter.api.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import java.nio.file.Path;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;

/** Real V060 upgrades and transactional V061 rollback; earlier migrations and model history remain intact. */
@Tag("integration") @Testcontainers
class NativeModelDeletionMigrationIT {
    private String database;
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine").withImagePullPolicy(ignored->false)
        .withEnv("POSTGRES_DB","model_delete_migration").withEnv("POSTGRES_USER","model_delete_migration").withEnv("POSTGRES_PASSWORD",UUID.randomUUID().toString())
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    @BeforeEach void baseline() throws Exception {
        database="deletion_"+UUID.randomUUID().toString().replace("-","");
        assertEquals(0,postgres.execInContainer("createdb","-U","model_delete_migration",database).getExitCode());
        assertEquals(0,shell("mkdir -p /tmp/model-delete-baseline/migrations && cp /opt/enterprise-database/migrate.sh /tmp/model-delete-baseline/ && "
            +"cp /opt/enterprise-database/migrations/V0[0-5][0-9]__*.sql /opt/enterprise-database/migrations/V060__*.sql /tmp/model-delete-baseline/migrations/ && "
            +environment()+" bash /tmp/model-delete-baseline/migrate.sh").getExitCode());
        sql("insert into enterprise_ai_model(id,alias,display_name) values(71,'retained-model','保留模型')");
    }
    @Test void upgradeAndRepeatedMigratePreserveOriginalModelAndAllAppliedChecksums() throws Exception {
        String before=sql("select to_jsonb(m)::text from enterprise_ai_model m where id=71");
        String history=sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history");
        migrate();migrate();assertEquals("61",sql("select count(*) from enterprise_schema_history"));
        assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history where version<>'V061'"));
        assertEquals(before,sql("select (to_jsonb(m)-'native_deletion_command_id'-'native_deleted_at')::text from enterprise_ai_model m where id=71"));
        assertEquals("0",sql("select count(*) from enterprise_ai_model where native_deleted_at is not null or native_deletion_command_id is not null"));
        assertEquals("0",sql("select count(*) from enterprise_ai_native_model_deletion"));
    }
    @Test void failedFileRollsBackNewColumnsTableAndHistoryThenResumes() throws Exception {
        assertEquals(0,shell("mkdir -p /tmp/model-delete-failure/migrations && cp /opt/enterprise-database/migrate.sh /tmp/model-delete-failure/ && "
            +"cp /opt/enterprise-database/migrations/*.sql /tmp/model-delete-failure/migrations/ && "
            +"printf '%s\\n' 'select 1/0;' >> /tmp/model-delete-failure/migrations/V061__current_native_model_manual_deletion.sql").getExitCode());
        assertNotEquals(0,shell(environment()+" bash /tmp/model-delete-failure/migrate.sh").getExitCode());
        assertEquals("60",sql("select count(*) from enterprise_schema_history"));
        assertEquals("0",sql("select count(*) from information_schema.columns where table_name='enterprise_ai_model' and column_name in ('native_deletion_command_id','native_deleted_at')"));
        assertEquals("",sql("select to_regclass('enterprise_ai_native_model_deletion')"));
        assertEquals("1",sql("select count(*) from enterprise_ai_model where id=71"));migrate();assertEquals("61",sql("select count(*) from enterprise_schema_history"));
    }
    private String environment(){return "POSTGRES_HOST=/var/run/postgresql POSTGRES_DB="+database;}
    private org.testcontainers.containers.Container.ExecResult shell(String command) throws Exception {return postgres.execInContainer("bash","-c",command);}
    private void migrate() throws Exception {
        // This historical upgrade test remains scoped through V061 when later migrations are added.
        var result=shell("mkdir -p /tmp/model-delete-through-61/migrations && cp /opt/enterprise-database/migrate.sh /tmp/model-delete-through-61/ && "
            +"cp /tmp/model-delete-baseline/migrations/*.sql /opt/enterprise-database/migrations/V061__*.sql /tmp/model-delete-through-61/migrations/ && "
            +environment()+" bash /tmp/model-delete-through-61/migrate.sh");assertEquals(0,result.getExitCode(),result.getStderr());
    }
    private String sql(String statement) throws Exception {var result=postgres.execInContainer("psql","-X","-At","-v","ON_ERROR_STOP=1","-U","model_delete_migration","-d",database,"-c",statement);assertEquals(0,result.getExitCode(),result.getStderr());return result.getStdout().strip();}
}
