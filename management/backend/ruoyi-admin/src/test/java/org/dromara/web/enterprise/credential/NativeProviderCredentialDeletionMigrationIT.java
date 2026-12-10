package org.dromara.web.enterprise.credential;

import org.junit.jupiter.api.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import java.nio.file.Path;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;

/** Real V061 to V062 upgrade and rollback; original SQL checksums and retained rows are unchanged. */
@Tag("integration") @Testcontainers
class NativeProviderCredentialDeletionMigrationIT {
    private String database;
    private String migrationDirectory;
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine").withImagePullPolicy(ignored->false)
        .withEnv("POSTGRES_DB","credential_delete_migration").withEnv("POSTGRES_USER","credential_delete_migration").withEnv("POSTGRES_PASSWORD",UUID.randomUUID().toString())
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    @BeforeEach void baseline() throws Exception {
        database="credential_"+UUID.randomUUID().toString().replace("-","");
        migrationDirectory = "/tmp/" + database;
        assertEquals(0,postgres.execInContainer("createdb","-U","credential_delete_migration",database).getExitCode());
        var baseline = shell("mkdir -p " + migrationDirectory + "/migrations && cp /opt/enterprise-database/migrate.sh " + migrationDirectory + "/ && "
            + "cp /opt/enterprise-database/migrations/V0[0-5][0-9]__*.sql /opt/enterprise-database/migrations/V060__*.sql /opt/enterprise-database/migrations/V061__*.sql " + migrationDirectory + "/migrations/ && "
            + environment() + " bash " + migrationDirectory + "/migrate.sh");
        assertEquals(0, baseline.getExitCode(), baseline.getStderr());
        sql("begin; insert into enterprise_ai_provider(id,name,current_config_version,native_credential_name) values(71,'retained-provider',1,'dw-provider-71-c7'); "
            +"insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(71,1,'OPENAI_CHAT_COMPLETIONS_V1','https://offline.invalid/v1'); commit;");
    }
    @Test void upgradeAndRepeatedMigratePreserveExistingCredentialAssociationAndAllPriorChecksums() throws Exception {
        String before=sql("select to_jsonb(p)::text from enterprise_ai_provider p where id=71");
        String history=sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history");
        migrate();migrate();assertEquals("62",sql("select count(*) from enterprise_schema_history"));
        assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history where version<>'V062'"));
        assertEquals(before,sql("select (to_jsonb(p)-'native_credential_deletion_command_id')::text from enterprise_ai_provider p where id=71"));
        assertEquals("0",sql("select count(*) from enterprise_ai_native_credential_deletion"));
        assertEquals("0",sql("select count(*) from enterprise_ai_current_native_credential_binding"));
    }
    @Test void failedFileRollsBackNewColumnViewTableAndHistoryThenCanResume() throws Exception {
        String failureDirectory = migrationDirectory + "-failure";
        var staged = shell("cp -R " + migrationDirectory + " " + failureDirectory + " && "
            + "cp /opt/enterprise-database/migrations/V062__*.sql " + failureDirectory + "/migrations/ && "
            + "printf '%s\\n' 'select 1/0;' >> " + failureDirectory + "/migrations/V062__current_native_credential_manual_deletion.sql");
        assertEquals(0, staged.getExitCode(), staged.getStderr());
        assertNotEquals(0, shell(environment() + " bash " + failureDirectory + "/migrate.sh").getExitCode());
        assertEquals("61",sql("select count(*) from enterprise_schema_history"));
        assertEquals("0",sql("select count(*) from information_schema.columns where table_name='enterprise_ai_provider' and column_name='native_credential_deletion_command_id'"));
        assertEquals("",sql("select to_regclass('enterprise_ai_native_credential_deletion')"));assertEquals("",sql("select to_regclass('enterprise_ai_current_native_credential_binding')"));
        assertEquals("dw-provider-71-c7",sql("select native_credential_name from enterprise_ai_provider where id=71"));migrate();assertEquals("62",sql("select count(*) from enterprise_schema_history"));
    }
    private String environment(){return "POSTGRES_HOST=/var/run/postgresql POSTGRES_DB="+database;}
    private org.testcontainers.containers.Container.ExecResult shell(String command) throws Exception {return postgres.execInContainer("bash","-c",command);}
    private void migrate() throws Exception {
        var result = shell("cp /opt/enterprise-database/migrations/V062__*.sql " + migrationDirectory + "/migrations/ && "
            + environment() + " bash " + migrationDirectory + "/migrate.sh");
        assertEquals(0, result.getExitCode(), result.getStderr());
    }
    private String sql(String statement) throws Exception {var result=postgres.execInContainer("psql","-X","-At","-v","ON_ERROR_STOP=1","-U","credential_delete_migration","-d",database,"-c",statement);assertEquals(0,result.getExitCode(),result.getStderr());return result.getStdout().strip();}
}
