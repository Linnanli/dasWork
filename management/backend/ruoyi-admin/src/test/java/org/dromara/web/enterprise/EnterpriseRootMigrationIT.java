package org.dromara.web.enterprise;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.MountableFile;

import java.nio.file.Path;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;

/** Runs the real migration runner against isolated V006 databases with legacy organization data. */
@Tag("integration")
@Testcontainers
class EnterpriseRootMigrationIT {
    @Container
    static final GenericContainer<?> postgres = new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB", "migration_test").withEnv("POSTGRES_USER", "migration_test")
        .withEnv("POSTGRES_PASSWORD", UUID.randomUUID().toString())
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()), "/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n", 2));

    private String database;

    @BeforeEach
    void legacyDatabase() throws Exception {
        database = "legacy_" + UUID.randomUUID().toString().replace("-", "");
        assertEquals(0, postgres.execInContainer("createdb", "-U", "migration_test", database).getExitCode());
        assertEquals(0, postgres.execInContainer("bash", "-c", "mkdir -p /tmp/legacy-baseline/migrations && "
            + "cp /opt/enterprise-database/migrate.sh /tmp/legacy-baseline/ && "
            + "cp /opt/enterprise-database/migrations/V00[1-6]__*.sql /tmp/legacy-baseline/migrations/ && "
            + "POSTGRES_HOST=/var/run/postgresql POSTGRES_DB=" + database + " bash /tmp/legacy-baseline/migrate.sh").getExitCode());
        assertEquals("6", sql("select count(*) from enterprise_schema_history"));
    }

    @Test
    void uninitializedDatabaseRemainsEmptyAndCanBeMigratedRepeatedly() throws Exception {
        migrate(); migrate();
        assertEquals("7", sql("select count(*) from enterprise_schema_history"));
        assertEquals("0", sql("select count(*) from sys_dept"));
        assertEquals("NOT_INITIALIZED|t", sql("select state,root_dept_id is null from enterprise_instance"));
    }

    @Test
    void readyDatabaseGetsOneRootWhilePreservingMembershipsGrantsAndDeletedHistory() throws Exception {
        sql("""
            insert into sys_dept(dept_id,dept_code,dept_name,parent_id,ancestors,status,del_flag) values
                (10,'ENTERPRISE_ROOT','原一级部门',0,'0','0','0'),
                (11,'CHILD','原二级部门',10,'0,10','0','0'),
                (20,'DISABLED','停用部门',0,'0','1','0'),
                (30,'DELETED','历史部门',0,'0','0','1');
            insert into sys_user(user_id,user_name,nick_name,dept_id,account_status) values
                (101,'legacy.admin','首管理员',null,'ACTIVE'),(102,'legacy.manager','部门管理员',11,'ACTIVE');
            insert into sys_user_role(user_id,role_id) values(101,1761300000000001001),(102,1761300000000001002);
            insert into enterprise_management_scope(user_id,dept_id,include_children) values(102,10,true);
            update enterprise_instance set state='READY',first_admin_id=101,initialized_at=now() where id=1;
            """);
        migrate();
        String root = sql("select root_dept_id from enterprise_instance");
        assertEquals("企业|ENTERPRISE_ROOT_1|0|0", sql("select dept_name,dept_code,parent_id,status from sys_dept where dept_id=" + root));
        assertEquals("1", sql("select count(*) from sys_dept where parent_id=0 and del_flag='0'"));
        assertEquals("0," + root + ",10", sql("select ancestors from sys_dept where dept_id=11"));
        assertEquals(root, sql("select dept_id from sys_user where user_id=101"));
        assertEquals("11", sql("select dept_id from sys_user where user_id=102"));
        assertEquals("10|t", sql("select dept_id,include_children from enterprise_management_scope where user_id=102"));
        assertEquals("0|0|1", sql("select parent_id,ancestors,del_flag from sys_dept where dept_id=30"));
        String snapshot = sql("select organization_version,version from enterprise_instance");
        migrate();
        assertEquals(snapshot, sql("select organization_version,version from enterprise_instance"));
        assertEquals("1", sql("select count(*) from enterprise_audit where action='MIGRATE_ENTERPRISE_ROOT'"));
        for (String change : new String[] {"status='1'", "parent_id=10", "del_flag='1'"}) {
            assertNotEquals(0, query("update sys_dept set " + change + " where dept_id=" + root).getExitCode());
        }
        assertNotEquals(0, query("delete from sys_dept where dept_id=" + root).getExitCode());
        assertNotEquals(0, query("insert into sys_dept(dept_id,dept_code,parent_id) values(99,'EXTRA-ROOT',0)").getExitCode());
    }

    @Test
    void existingValidAdministratorDepartmentIsPreserved() throws Exception {
        sql("insert into sys_dept(dept_id,dept_code,parent_id,ancestors) values(10,'EXISTING',0,'0'); "
            + "insert into sys_user(user_id,user_name,nick_name,dept_id) values(101,'legacy.admin','管理员',10); "
            + "update enterprise_instance set state='READY',first_admin_id=101,initialized_at=now() where id=1");
        migrate();
        assertEquals("10", sql("select dept_id from sys_user where user_id=101"));
        assertEquals("1", sql("select count(*) from sys_dept where parent_id=0 and del_flag='0'"));
    }

    @Test
    void malformedTreeRollsBackTheEntireMigration() throws Exception {
        sql("insert into sys_dept(dept_id,dept_code,parent_id,ancestors) values(10,'ORPHAN',999,'0'); "
            + "insert into sys_user(user_id,user_name,nick_name) values(101,'legacy.admin','管理员'); "
            + "update enterprise_instance set state='READY',first_admin_id=101,initialized_at=now() where id=1");
        assertNotEquals(0, migration().getExitCode());
        assertEquals("6", sql("select count(*) from enterprise_schema_history"));
        assertEquals("1", sql("select count(*) from sys_dept"));
        assertEquals("999", sql("select parent_id from sys_dept where dept_id=10"));
        assertEquals("0", sql("select count(*) from information_schema.columns where table_name='enterprise_instance' and column_name='root_dept_id'"));
    }

    private org.testcontainers.containers.Container.ExecResult migration() throws Exception {
        return postgres.execInContainer("bash", "-c", "mkdir -p /tmp/root-target/migrations && cp /opt/enterprise-database/migrate.sh /tmp/root-target/ && "
            + "cp /opt/enterprise-database/migrations/V00[1-7]__*.sql /tmp/root-target/migrations/ && "
            + "POSTGRES_HOST=/var/run/postgresql POSTGRES_DB=" + database + " bash /tmp/root-target/migrate.sh");
    }

    private void migrate() throws Exception { assertEquals(0, migration().getExitCode(), "V007 migration succeeds"); }

    private org.testcontainers.containers.Container.ExecResult query(String statement) throws Exception {
        return postgres.execInContainer("psql", "-X", "-At", "-v", "ON_ERROR_STOP=1", "-U", "migration_test", "-d", database, "-c", statement);
    }

    private String sql(String statement) throws Exception {
        var result = query(statement);
        assertEquals(0, result.getExitCode(), "Migration fixture SQL succeeds");
        return result.getStdout().strip();
    }
}
