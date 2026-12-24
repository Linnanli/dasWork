package org.dromara.web.enterprise;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.MountableFile;

import java.nio.file.Path;
import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import static org.junit.jupiter.api.Assertions.*;

/** Installs the native-only schema and checks refusal before DDL against incompatible histories. */
@Tag("integration")
@Testcontainers
class NativeBaselineIT {
    private static final String USER = "native_baseline";
    @Container static final GenericContainer<?> POSTGRES = new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB", USER).withEnv("POSTGRES_USER", USER)
        .withEnv("POSTGRES_PASSWORD", UUID.randomUUID().toString())
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),
            "/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n", 2));

    @Test void freshInstallIsRepeatableAndCreatesNoExecutionAuthority() throws Exception {
        String db = database();
        migrate(db, "/opt/enterprise-database");
        String before = history(db);
        String identity = sql(db, "select public_id from enterprise_ai_desktop_identity where instance_id=1");
        migrate(db, "/opt/enterprise-database");
        assertEquals(before, history(db));
        assertEquals(identity, sql(db, "select public_id from enterprise_ai_desktop_identity where instance_id=1"));
        assertEquals(IntStream.rangeClosed(1, 75).mapToObj(version -> "V%03d".formatted(version)).collect(Collectors.joining(",")),
            sql(db, "select string_agg(version,',' order by version) from enterprise_schema_history"));
        assertEquals("monitor,system", sql(db, "select string_agg(path,',' order by path) from sys_menu where parent_id=0"));
        assertEquals("0", sql(db, """
            select count(*) from sys_menu
            where path in ('snailjob','snailai') or component like 'tool/%' or component like 'demo/%'
               or perms like 'tool:gen:%' or perms like 'demo:%'
            """));
        assertEquals("0", sql(db, "select count(*) from enterprise_desktop_release"));
        assertEquals("LITELLM|t", catalogOwner(db));
        for (String table : List.of("enterprise_ai_task", "enterprise_ai_generation", "enterprise_ai_binding",
            "enterprise_ai_desktop_session", "enterprise_ai_operation", "enterprise_ai_native_subject",
            "enterprise_ai_native_provider_credential", "enterprise_ai_native_credential",
            "enterprise_ai_native_request_hold", "enterprise_ai_native_model_check_intent", "enterprise_ai_native_model_check_fee_observation",
            "enterprise_ai_native_model_check_cost_source", "enterprise_ai_native_direct_ingress", "enterprise_ai_native_model_check_fleet_source",
            "enterprise_ai_native_model_rollback_intent", "enterprise_ai_native_credential_replacement", "enterprise_ai_credential_replacement_challenge", "enterprise_ai_credential_replacement_receipt", "enterprise_ai_replacement_key_challenge", "enterprise_ai_replacement_key_receipt", "enterprise_ai_native_authenticated_request", "enterprise_ai_native_credential_adoption",
            "enterprise_ai_native_permission_batch", "enterprise_ai_native_permission_scope", "enterprise_ai_native_permission_head", "enterprise_ai_native_permission_calculation", "enterprise_ai_native_permission_key_revocation", "enterprise_ai_native_permission_team_write", "enterprise_ai_native_permission_authentication",
            "enterprise_ai_session_key", "enterprise_ai_session_key_access_write", "enterprise_ai_native_model_mapping", "enterprise_ai_native_model_configuration", "enterprise_ai_native_model_health", "enterprise_ai_native_current_activation")) {
            assertEquals("0", sql(db, "select count(*) from " + table), table);
        }
        for (String table : List.of("enterprise_ai_request", "enterprise_ai_attempt", "enterprise_ai_task_attempt_call",
            "enterprise_ai_budget_account", "enterprise_ai_ledger_entry", "enterprise_ai_billing_model_pause",
            "enterprise_ai_secret_version", "enterprise_ai_secret_staging", "enterprise_ai_secret_reference",
            "enterprise_ai_package_request", "enterprise_ai_deployment_resource", "enterprise_ai_deployment_release")) {
            assertEquals("", sql(db, "select to_regclass('" + table + "')"), table);
        }
        assertEquals("0", sql(db, "select count(*) from information_schema.columns where table_schema='public' "
            + "and ((table_name='enterprise_ai_model' and column_name='active_release_id') "
            + "or (table_name='enterprise_ai_operation' and column_name='release_id'))"));
        assertEquals("0", sql(db, "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace "
            + "where n.nspname='public' and p.prokind='f' and p.prosrc ~ "
            + "'enterprise_ai_(request|attempt|task_attempt_call|billing_model_pause|package_request|deployment_resource|deployment_release)([^a-z_]|$)'"));
        sql(db, "insert into enterprise_ai_model(id,alias,display_name) values(100,'baseline','基线')");
        assertNotEquals(0, query(db, "update enterprise_ai_model set active_revision=1 where id=100").getExitCode());
        assertNotEquals(0, query(db, "update enterprise_ai_model set active_revision=1,active_price_revision=1 where id=100").getExitCode());
        String backendConstraint = sql(db, "select pg_get_constraintdef(oid) from pg_constraint "
            + "where conrelid='enterprise_ai_operation'::regclass and conname='enterprise_ai_operation_execution_backend_check'");
        assertTrue(backendConstraint.contains("LITELLM_DB_API"));
        assertFalse(backendConstraint.contains("LEGACY_PACKAGE"));
    }

    @Test void templateMenuUpgradePreservesCustomMenusAndTheirGrants() throws Exception {
        String db = database(), dir = directory(db);
        copy(dir, "V0[0-6][0-9]__*.sql");
        copy(dir, "V07[0-4]__*.sql");
        migrate(db, dir);
        sql(db, """
            insert into sys_menu(menu_id,menu_name,parent_id,path) values
                (901,'测试菜单',1761400000000000003,'custom'), (902,'自定义页面',901,'child');
            update sys_menu set parent_id=0,menu_name='旧入口' where component='tool/gen/editTable';
            insert into sys_role_menu(role_id,menu_id) select 1761300000000001001,menu_id from sys_menu;
            """);
        int original = Integer.parseInt(sql(db, "select count(*) from sys_menu"));
        copy(dir, "V075__*.sql");
        migrate(db, dir);
        migrate(db, dir);
        assertEquals(original - 26, Integer.parseInt(sql(db, "select count(*) from sys_menu")));
        assertEquals("0,901", sql(db, "select string_agg(parent_id::text,',' order by menu_id) from sys_menu where menu_id in (901,902)"));
        assertEquals("0", sql(db, """
            select count(*) from sys_menu m full join sys_role_menu r using (menu_id)
            where m.menu_id is null or r.menu_id is null
            """));
        assertEquals("0", sql(db, "select count(*) from sys_menu where parent_id <> 0 and parent_id not in (select menu_id from sys_menu)"));
    }

    @Test void nativeCatalogUpgradePreservesHistoricalModelsAndEmployees() throws Exception {
        for (String history : List.of("", """
            insert into enterprise_ai_model(id,alias,display_name) values(100,'legacy-model','旧模型');
            """, """
            insert into sys_user(user_id,user_name,nick_name,account_status) values(100,'legacy.employee','既有员工','ACTIVE');
            insert into sys_user_role(user_id,role_id) select 100,role_id from sys_role where role_key='EMPLOYEE';
            """)) {
            String db = database(), dir = directory(db);
            copy(dir, "V00[1-9]__*.sql");
            copy(dir, "V0[1-6][0-9]__*.sql");
            migrate(db, dir);
            assertEquals("JAVA|t", catalogOwner(db));
            if (!history.isEmpty()) sql(db, history);
            String inventory = sql(db, "select (select count(*) from enterprise_ai_model), (select count(*) from sys_user_role)");
            migrate(db, "/opt/enterprise-database");
            assertEquals(history.isEmpty() ? "LITELLM|t" : "JAVA|t", catalogOwner(db));
            assertEquals(inventory, sql(db, "select (select count(*) from enterprise_ai_model), (select count(*) from sys_user_role)"));
        }
    }

    private String catalogOwner(String db) throws Exception {
        return sql(db, "select catalog_owner,catalog_migration is null from enterprise_ai_control_state where instance_id=1");
    }

    @Test void lateBaselineFailureRollsBackEveryNativeObjectAndCanRetry() throws Exception {
        String db = database(), dir = directory(db);
        copy(dir, "V00[1-8]__*.sql");
        migrate(db, dir);
        String before = history(db);
        assertEquals(0, shell("cp /opt/enterprise-database/migrations/V009__litellm_native_baseline.sql " + dir
            + "/migrations/ && printf '\nselect 1/0;\n' >> " + dir + "/migrations/V009__litellm_native_baseline.sql").getExitCode());
        assertNotEquals(0, migration(db, dir).getExitCode());
        assertEquals(before, history(db));
        assertEquals("0", sql(db, "select count(*) from pg_tables where schemaname='public' and tablename like 'enterprise_ai_%'"));
        assertEquals(0, shell("cp /opt/enterprise-database/migrations/V009__litellm_native_baseline.sql " + dir + "/migrations/").getExitCode());
        migrate(db, dir);
        assertEquals("9", sql(db, "select count(*) from enterprise_schema_history"));
    }

    @Test void workerCleanupUpgradePreservesBaselineAndRollsBackAsOneMigration() throws Exception {
        String db = database(), dir = directory(db);
        copy(dir, "V00[1-9]__*.sql");
        migrate(db, dir);
        String before = history(db);
        String migration = "V010__native_diagnostic_worker_cleanup.sql";
        assertEquals(0, shell("cp /opt/enterprise-database/migrations/" + migration + " " + dir
            + "/migrations/ && printf '\nselect 1/0;\n' >> " + dir + "/migrations/" + migration).getExitCode());
        assertNotEquals(0, migration(db, dir).getExitCode());
        assertEquals(before, history(db));
        assertEquals("0", sql(db, """
            select count(*) from information_schema.columns where table_schema='public'
                and table_name='enterprise_ai_native_model_check_key_cleanup_claim' and column_name='sender_event_id'
            """));
        assertEquals(0, shell("cp /opt/enterprise-database/migrations/" + migration + " " + dir + "/migrations/").getExitCode());
        migrate(db, dir); migrate(db, dir);
        assertEquals("10", sql(db, "select count(*) from enterprise_schema_history"));
        assertEquals(before, sql(db, "select string_agg(row_to_json(h)::text,'|' order by version) from enterprise_schema_history h where version<='V009'"));
    }

    @Test void resultUpgradePreservesHistoryAndRollsBackAsOneMigration() throws Exception {
        String db = database(), dir = directory(db);
        copy(dir, "V00[1-9]__*.sql"); copy(dir, "V010__*.sql");
        migrate(db, dir);
        String before = history(db), migration = "V011__native_diagnostic_results.sql";
        assertEquals(0, shell("cp /opt/enterprise-database/migrations/" + migration + " " + dir
            + "/migrations/ && printf '\nselect 1/0;\n' >> " + dir + "/migrations/" + migration).getExitCode());
        assertNotEquals(0, migration(db, dir).getExitCode());
        assertEquals(before, history(db));
        assertEquals("", sql(db, "select to_regclass('enterprise_ai_native_model_check_result')"));
        assertEquals(0, shell("cp /opt/enterprise-database/migrations/" + migration + " " + dir + "/migrations/").getExitCode());
        migrate(db, dir); migrate(db, dir);
        assertEquals("11", sql(db, "select count(*) from enterprise_schema_history"));
        assertEquals(before, sql(db, "select string_agg(row_to_json(h)::text,'|' order by version) from enterprise_schema_history h where version<='V010'"));
    }

    @Test void activationUpgradePreservesHistoryAndRollsBackAsOneMigration() throws Exception {
        String db = database(), dir = directory(db);
        copy(dir, "V00[1-9]__*.sql"); copy(dir, "V010__*.sql"); copy(dir, "V011__*.sql");
        migrate(db, dir);
        String before = history(db), migration = "V012__native_model_activation.sql";
        assertEquals(0, shell("cp /opt/enterprise-database/migrations/" + migration + " " + dir
            + "/migrations/ && printf '\nselect 1/0;\n' >> " + dir + "/migrations/" + migration).getExitCode());
        assertNotEquals(0, migration(db, dir).getExitCode());
        assertEquals(before, history(db));
        assertEquals("", sql(db, "select to_regclass('enterprise_ai_native_model_activation_intent')"));
        assertEquals("", sql(db, "select to_regclass('enterprise_ai_native_model_activation_receipt')"));
        assertEquals(0, shell("cp /opt/enterprise-database/migrations/" + migration + " " + dir + "/migrations/").getExitCode());
        migrate(db, dir); migrate(db, dir);
        assertEquals("12", sql(db, "select count(*) from enterprise_schema_history"));
        assertEquals(before, sql(db, "select string_agg(row_to_json(h)::text,'|' order by version) from enterprise_schema_history h where version<='V011'"));
    }

    @Test void reportBindingUpgradePreservesHistoricalUnknownAndRollsBackAsOneMigration() throws Exception {
        String db=database(),dir=directory(db);
        copy(dir,"V00[1-9]__*.sql");copy(dir,"V01[0-2]__*.sql");migrate(db,dir);
        String legacy=UUID.randomUUID().toString();
        sql(db,"""
            begin; set local session_replication_role=replica;
            insert into enterprise_ai_native_model_check_intent(operation_id,check_id,origin_command_id,actor_id,
                model_id,model_revision,price_revision,expected_model_version,deployment_id,config_digest,effective_cost_digest,
                suite_id,suite_version,diagnostic_organization_id,diagnostic_user_id,diagnostic_team_id,ancestry_tags,
                organization_version,policy_epoch,max_calls,max_budget,expires_at,diagnostic_protocol)
            values('%s','%s','%s',1,100,1,1,1,'%s',repeat('c',64),repeat('e',64),'main-client-appserver','1',
                'dw-org','dw-user','dw-team','["dw-root"]',1,1,7,0.10,now()+interval '120 seconds','RESPONSES');
            commit;
            """.formatted(legacy,UUID.randomUUID(),UUID.randomUUID(),UUID.randomUUID()));
        String before=history(db),original=sql(db,"select row_to_json(i)::text from enterprise_ai_native_model_check_intent i where operation_id='"+legacy+"'");
        String file="V013__native_check_business_binding.sql";
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/ && printf '\nselect 1/0;\n' >> "+dir+"/migrations/"+file).getExitCode());
        assertNotEquals(0,migration(db,dir).getExitCode());assertEquals(before,history(db));
        assertEquals("0",sql(db,"select count(*) from information_schema.columns where table_name='enterprise_ai_native_model_check_intent' and column_name='qualification_binding'"));
        assertEquals(original,sql(db,"select row_to_json(i)::text from enterprise_ai_native_model_check_intent i where operation_id='"+legacy+"'"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/").getExitCode());
        migrate(db,dir);migrate(db,dir);
        assertEquals("13",sql(db,"select count(*) from enterprise_schema_history"));
        assertEquals("t",sql(db,"select qualification_binding is null from enterprise_ai_native_model_check_intent where operation_id='"+legacy+"'"));
        assertEquals(before,sql(db,"select string_agg(row_to_json(h)::text,'|' order by version) from enterprise_schema_history h where version<='V012'"));
    }

    @Test void readinessUpgradePreservesHistoryAndFailureRollsBackCompletely() throws Exception {
        String db=database(),dir=directory(db);
        copy(dir,"V00[1-9]__*.sql");
        for(String file:List.of("V010__*.sql","V011__*.sql","V012__*.sql","V013__*.sql"))copy(dir,file);
        migrate(db,dir);String before=history(db),file="V014__native_diagnostic_readiness.sql";
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/ && printf '\nselect 1/0;\n' >> "+dir+"/migrations/"+file).getExitCode());
        assertNotEquals(0,migration(db,dir).getExitCode());assertEquals(before,history(db));
        assertEquals("",sql(db,"select to_regclass('enterprise_ai_native_diagnostic_readiness')"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/").getExitCode());
        migrate(db,dir);migrate(db,dir);
        assertEquals("14",sql(db,"select count(*) from enterprise_schema_history"));
        assertEquals("0",sql(db,"select count(*) from enterprise_ai_native_diagnostic_readiness"));
        assertEquals(before,sql(db,"select string_agg(row_to_json(h)::text,'|' order by version) from enterprise_schema_history h where version<='V013'"));
    }

    @Test void nativeFeeUpgradePreservesHistoryAndFailureRollsBackCompletely() throws Exception {
        String db=database(),dir=directory(db);
        copy(dir,"V00[1-9]__*.sql");
        for(String file:List.of("V010__*.sql","V011__*.sql","V012__*.sql","V013__*.sql","V014__*.sql"))copy(dir,file);
        migrate(db,dir);String before=history(db),file="V015__native_diagnostic_fee_observations.sql";
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/ && printf '\nselect 1/0;\n' >> "+dir+"/migrations/"+file).getExitCode());
        assertNotEquals(0,migration(db,dir).getExitCode());assertEquals(before,history(db));
        assertEquals("",sql(db,"select to_regclass('enterprise_ai_native_model_check_fee_observation')"));
        assertEquals("0",sql(db,"select count(*) from pg_proc where proname='enterprise_ai_native_model_check_fee_observation_guard'"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/").getExitCode());
        migrate(db,dir);migrate(db,dir);
        assertEquals("15",sql(db,"select count(*) from enterprise_schema_history"));
        assertEquals("0",sql(db,"select count(*) from enterprise_ai_native_model_check_fee_observation"));
        assertEquals(before,sql(db,"select string_agg(row_to_json(h)::text,'|' order by version) from enterprise_schema_history h where version<='V014'"));
    }

    @Test void directIngressUpgradePreservesHistoryAndFailureRollsBackCompletely() throws Exception {
        String db=database(),dir=directory(db);
        copy(dir,"V00[1-9]__*.sql");
        for(String file:List.of("V010__*.sql","V011__*.sql","V012__*.sql","V013__*.sql","V014__*.sql","V015__*.sql","V016__*.sql"))copy(dir,file);
        migrate(db,dir);String before=history(db),file="V017__native_direct_ingress_observations.sql";
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/ && printf '\nselect 1/0;\n' >> "+dir+"/migrations/"+file).getExitCode());
        assertNotEquals(0,migration(db,dir).getExitCode());assertEquals(before,history(db));
        assertEquals("",sql(db,"select to_regclass('enterprise_ai_native_direct_ingress')"));
        assertEquals("",sql(db,"select to_regclass('enterprise_ai_native_model_check_fleet_source')"));
        assertEquals("0",sql(db,"select count(*) from pg_proc where proname='enterprise_ai_native_direct_ingress_guard'"));
        assertEquals("0",sql(db,"select count(*) from pg_proc where proname='enterprise_ai_native_model_check_fleet_source_guard'"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/").getExitCode());
        migrate(db,dir);migrate(db,dir);
        assertEquals("17",sql(db,"select count(*) from enterprise_schema_history"));
        assertEquals("0",sql(db,"select count(*) from enterprise_ai_native_direct_ingress"));
        assertEquals("0",sql(db,"select count(*) from enterprise_ai_native_model_check_fleet_source"));
        assertEquals(before,sql(db,"select string_agg(row_to_json(h)::text,'|' order by version) from enterprise_schema_history h where version<='V016'"));
    }

    @Test void nativeCostSourceUpgradePreservesHistoryAndFailureRollsBackCompletely() throws Exception {
        String db=database(),dir=directory(db);
        copy(dir,"V00[1-9]__*.sql");
        for(String file:List.of("V010__*.sql","V011__*.sql","V012__*.sql","V013__*.sql","V014__*.sql","V015__*.sql"))copy(dir,file);
        migrate(db,dir);String before=history(db),file="V016__native_check_cost_sources.sql";
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/ && printf '\nselect 1/0;\n' >> "+dir+"/migrations/"+file).getExitCode());
        assertNotEquals(0,migration(db,dir).getExitCode());assertEquals(before,history(db));
        assertEquals("",sql(db,"select to_regclass('enterprise_ai_native_model_check_cost_source')"));
        assertEquals("0",sql(db,"select count(*) from pg_proc where proname='enterprise_ai_native_model_check_cost_source_guard'"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/").getExitCode());
        migrate(db,dir);migrate(db,dir);
        assertEquals("16",sql(db,"select count(*) from enterprise_schema_history"));
        assertEquals("0",sql(db,"select count(*) from enterprise_ai_native_model_check_cost_source"));
        assertEquals(before,sql(db,"select string_agg(row_to_json(h)::text,'|' order by version) from enterprise_schema_history h where version<='V015'"));
    }

    @Test void rollbackUpgradePreservesHistoryAndRestoresTheOriginalGuardAfterFailure() throws Exception {
        String db=database(),dir=directory(db);
        copy(dir,"V00[1-9]__*.sql");copy(dir,"V01[0-7]__*.sql");migrate(db,dir);
        String before=history(db),file="V018__native_model_rollback.sql";
        String guard=sql(db,"select pg_get_functiondef('enterprise_ai_native_activation_command_guard()'::regprocedure)");
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/ && printf '\nselect 1/0;\n' >> "+dir+"/migrations/"+file).getExitCode());
        assertNotEquals(0,migration(db,dir).getExitCode());assertEquals(before,history(db));
        assertEquals("",sql(db,"select to_regclass('enterprise_ai_native_model_rollback_intent')"));
        assertEquals(guard,sql(db,"select pg_get_functiondef('enterprise_ai_native_activation_command_guard()'::regprocedure)"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/").getExitCode());
        migrate(db,dir);migrate(db,dir);
        assertEquals("18",sql(db,"select count(*) from enterprise_schema_history"));
        assertEquals(before,sql(db,"select string_agg(row_to_json(h)::text,'|' order by version) from enterprise_schema_history h where version<='V017'"));
    }

    @Test void usageExportUpgradeRollsBackAndPreservesPreviousMigrationHistory() throws Exception {
        String db=database(),dir=directory(db);copy(dir,"V00[1-9]__*.sql");copy(dir,"V01[0-8]__*.sql");migrate(db,dir);
        String before=history(db),file="V019__native_usage_exports.sql";
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/ && printf '\nselect 1/0;\n' >> "+dir+"/migrations/"+file).getExitCode());
        assertNotEquals(0,migration(db,dir).getExitCode());assertEquals(before,history(db));
        assertEquals("",sql(db,"select to_regclass('enterprise_ai_usage_export')"));
        assertEquals("",sql(db,"select to_regprocedure('enterprise_ai_usage_export_guard()')"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/").getExitCode());
        migrate(db,dir);migrate(db,dir);assertEquals("19",sql(db,"select count(*) from enterprise_schema_history"));
        assertEquals(before,sql(db,"select string_agg(row_to_json(h)::text,'|' order by version) from enterprise_schema_history h where version<='V018'"));
    }

    @Test void credentialReplacementUpgradeRollsBackAndRetainsEveryPreviousMigration() throws Exception {
        String db=database(),dir=directory(db);copy(dir,"V00[1-9]__*.sql");copy(dir,"V01[0-9]__*.sql");migrate(db,dir);
        String before=history(db),file="V020__native_credential_replacement_intents.sql";
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/ && printf '\nselect 1/0;\n' >> "+dir+"/migrations/"+file).getExitCode());
        assertNotEquals(0,migration(db,dir).getExitCode());assertEquals(before,history(db));
        assertEquals("",sql(db,"select to_regclass('enterprise_ai_native_credential_replacement')"));
        assertEquals("",sql(db,"select to_regprocedure('enterprise_ai_native_credential_replacement_guard()')"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/").getExitCode());
        migrate(db,dir);migrate(db,dir);assertEquals("20",sql(db,"select count(*) from enterprise_schema_history"));
        assertEquals(before,sql(db,"select string_agg(row_to_json(h)::text,'|' order by version) from enterprise_schema_history h where version<='V019'"));
        assertEquals("0",sql(db,"select count(*) from enterprise_ai_native_credential_replacement"));
    }
    @Test void signedReplacementUpgradeRollsBackNamespaceAndKeepsPriorHistory() throws Exception {
        String db=database(),dir=directory(db);copy(dir,"V00[1-9]__*.sql");copy(dir,"V01[0-9]__*.sql");copy(dir,"V020__*.sql");migrate(db,dir);
        String before=history(db),file="V021__signed_credential_replacement.sql";
        String namespace=sql(db,"select pg_get_functiondef('enterprise_ai_control_operation_namespace_guard()'::regprocedure)");
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/ && printf '\nselect 1/0;\n' >> "+dir+"/migrations/"+file).getExitCode());
        assertNotEquals(0,migration(db,dir).getExitCode());assertEquals(before,history(db));
        assertEquals("",sql(db,"select to_regclass('enterprise_ai_credential_replacement_challenge')"));
        assertEquals(namespace,sql(db,"select pg_get_functiondef('enterprise_ai_control_operation_namespace_guard()'::regprocedure)"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/").getExitCode());
        migrate(db,dir);migrate(db,dir);assertEquals("21",sql(db,"select count(*) from enterprise_schema_history"));
        assertEquals(before,sql(db,"select string_agg(row_to_json(h)::text,'|' order by version) from enterprise_schema_history h where version<='V020'"));
    }


    @Test void replacementDeliveryUpgradeRollsBackAllGuardsAndKeepsPriorHistory() throws Exception {
        String db=database(),dir=directory(db);copy(dir,"V00[1-9]__*.sql");copy(dir,"V01[0-9]__*.sql");copy(dir,"V02[01]__*.sql");migrate(db,dir);
        String before=history(db),file="V022__signed_replacement_key_delivery.sql";
        var guards=new java.util.LinkedHashMap<String,String>();
        for(String name:List.of("enterprise_ai_control_operation_namespace_guard","enterprise_ai_prepared_credential_guard","enterprise_ai_native_credential_replacement_unsent_guard"))guards.put(name,sql(db,"select pg_get_functiondef('"+name+"()'::regprocedure)"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/ && printf '\nselect 1/0;\n' >> "+dir+"/migrations/"+file).getExitCode());
        assertNotEquals(0,migration(db,dir).getExitCode());assertEquals(before,history(db));
        assertEquals("",sql(db,"select to_regclass('enterprise_ai_replacement_key_challenge')"));
        assertEquals("",sql(db,"select to_regprocedure('enterprise_ai_native_replacement_source_is_current(uuid)')"));
        for(var guard:guards.entrySet())assertEquals(guard.getValue(),sql(db,"select pg_get_functiondef('"+guard.getKey()+"()'::regprocedure)"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/").getExitCode());
        migrate(db,dir);migrate(db,dir);assertEquals("22",sql(db,"select count(*) from enterprise_schema_history"));
        assertEquals(before,sql(db,"select string_agg(row_to_json(h)::text,'|' order by version) from enterprise_schema_history h where version<='V021'"));
    }

    @Test void authenticatedObservationUpgradeRollsBackAllObjectsAndKeepsPriorHistory() throws Exception {
        String db=database(),dir=directory(db);copy(dir,"V00[1-9]__*.sql");copy(dir,"V01[0-9]__*.sql");copy(dir,"V02[012]__*.sql");migrate(db,dir);
        String before=history(db),file="V023__native_authenticated_request_observation.sql";
        String holdGuard=sql(db,"select pg_get_functiondef('enterprise_ai_native_request_hold_guard()'::regprocedure)");
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/ && printf '\nselect 1/0;\n' >> "+dir+"/migrations/"+file).getExitCode());
        assertNotEquals(0,migration(db,dir).getExitCode());assertEquals(before,history(db));
        assertEquals("",sql(db,"select to_regclass('enterprise_ai_native_authenticated_request')"));
        for(String function:List.of("enterprise_ai_native_authenticated_request_guard","enterprise_ai_native_candidate_hold_guard","enterprise_ai_native_candidate_hold_authentication_guard"))
            assertEquals("",sql(db,"select to_regprocedure('"+function+"()')"));
        assertEquals("0",sql(db,"select count(*) from pg_trigger where tgname in ('enterprise_ai_native_candidate_hold_guard','enterprise_ai_native_candidate_hold_authentication')"));
        assertEquals(holdGuard,sql(db,"select pg_get_functiondef('enterprise_ai_native_request_hold_guard()'::regprocedure)"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/").getExitCode());
        migrate(db,dir);migrate(db,dir);assertEquals("23",sql(db,"select count(*) from enterprise_schema_history"));
        assertEquals(before,sql(db,"select string_agg(row_to_json(h)::text,'|' order by version) from enterprise_schema_history h where version<='V022'"));
        assertEquals("0",sql(db,"select count(*) from enterprise_ai_native_authenticated_request"));
    }

    @Test void nativeAdoptionUpgradeRollsBackFunctionsAndKeepsPriorHistory() throws Exception {
        String db=database(),dir=directory(db);copy(dir,"V00[1-9]__*.sql");copy(dir,"V01[0-9]__*.sql");copy(dir,"V02[0123]__*.sql");migrate(db,dir);
        String before=history(db),file="V024__native_credential_adoption.sql";var functions=new java.util.LinkedHashMap<String,String>();
        for(String name:List.of("enterprise_ai_native_turn_hold_source_is_current(uuid,boolean)","enterprise_ai_native_authenticated_request_guard()","enterprise_ai_native_candidate_hold_guard()"))functions.put(name,sql(db,"select pg_get_functiondef('"+name+"'::regprocedure)"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/ && printf '\nselect 1/0;\n' >> "+dir+"/migrations/"+file).getExitCode());
        assertNotEquals(0,migration(db,dir).getExitCode());assertEquals(before,history(db));assertEquals("",sql(db,"select to_regclass('enterprise_ai_native_credential_adoption')"));
        for(String name:List.of("enterprise_ai_native_adopted_key_is_current(uuid)","enterprise_ai_native_candidate_source_is_current(uuid)","enterprise_ai_native_credential_adoption_guard()","enterprise_ai_native_credential_adoption_commit_guard()","enterprise_ai_native_candidate_confirmation_commit_guard()"))assertEquals("",sql(db,"select to_regprocedure('"+name+"')"));
        for(var function:functions.entrySet())assertEquals(function.getValue(),sql(db,"select pg_get_functiondef('"+function.getKey()+"'::regprocedure)"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/").getExitCode());migrate(db,dir);migrate(db,dir);
        assertEquals("24",sql(db,"select count(*) from enterprise_schema_history"));assertEquals(before,sql(db,"select string_agg(row_to_json(h)::text,'|' order by version) from enterprise_schema_history h where version<='V023'"));assertEquals("0",sql(db,"select count(*) from enterprise_ai_native_credential_adoption"));
    }

    @Test void replacementCleanupUpgradeRollsBackSourceAndRestoresOriginalGuard() throws Exception {
        String db=database(),dir=directory(db);copy(dir,"V00[1-9]__*.sql");copy(dir,"V01[0-9]__*.sql");copy(dir,"V02[01234]__*.sql");migrate(db,dir);
        String before=history(db),file="V025__native_replacement_key_cleanup.sql",guard=sql(db,"select pg_get_functiondef('enterprise_ai_credential_cleanup_receipt_guard()'::regprocedure)");
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/ && printf '\nselect 1/0;\n' >> "+dir+"/migrations/"+file).getExitCode());
        assertNotEquals(0,migration(db,dir).getExitCode());assertEquals(before,history(db));
        assertEquals("",sql(db,"select to_regprocedure('enterprise_ai_credential_cleanup_source(uuid,uuid)')"));
        assertEquals(guard,sql(db,"select pg_get_functiondef('enterprise_ai_credential_cleanup_receipt_guard()'::regprocedure)"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/").getExitCode());migrate(db,dir);migrate(db,dir);
        assertEquals("25",sql(db,"select count(*) from enterprise_schema_history"));assertEquals(before,sql(db,"select string_agg(row_to_json(h)::text,'|' order by version) from enterprise_schema_history h where version<='V024'"));
        assertEquals("0",sql(db,"select count(*) from enterprise_ai_credential_cleanup_source(gen_random_uuid(),gen_random_uuid())"));
    }

    @Test void pendingRequestBarrierUpgradeRollsBackAndRetainsPriorHistory() throws Exception {
        String db=database(),dir=directory(db);copy(dir,"V00[1-9]__*.sql");copy(dir,"V01[0-9]__*.sql");copy(dir,"V02[012345]__*.sql");migrate(db,dir);
        String before=history(db),file="V026__native_lease_pending_request_barrier.sql";
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/ && printf '\nselect 1/0;\n' >> "+dir+"/migrations/"+file).getExitCode());
        assertNotEquals(0,migration(db,dir).getExitCode());assertEquals(before,history(db));
        for(String function:List.of("enterprise_ai_binding_lease_has_pending_request(uuid)","enterprise_ai_binding_lease_pending_request_guard()"))assertEquals("",sql(db,"select to_regprocedure('"+function+"')"));
        assertEquals("0",sql(db,"select count(*) from pg_trigger where tgname='enterprise_ai_binding_lease_pending_request_guard'"));
        assertEquals("",sql(db,"select to_regclass('enterprise_ai_native_request_hold_pending_lease')"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/").getExitCode());migrate(db,dir);migrate(db,dir);
        assertEquals("26",sql(db,"select count(*) from enterprise_schema_history"));assertEquals(before,sql(db,"select string_agg(row_to_json(h)::text,'|' order by version) from enterprise_schema_history h where version<='V025'"));
        assertEquals("f",sql(db,"select enterprise_ai_binding_lease_has_pending_request(gen_random_uuid())"));
    }

    @Test void claimedCandidateExpiryUpgradeRollsBackFunctionsAndKeepsStrictControlSource() throws Exception {
        String db=database(),dir=directory(db);copy(dir,"V00[1-9]__*.sql");copy(dir,"V01[0-9]__*.sql");copy(dir,"V02[0123456]__*.sql");migrate(db,dir);
        String before=history(db),file="V027__claimed_candidate_independent_expiry.sql";
        var functions=new java.util.LinkedHashMap<String,String>();
        for(String signature:List.of("enterprise_ai_native_candidate_source_is_current(uuid)","enterprise_ai_native_credential_adoption_guard()","enterprise_ai_native_replacement_source_is_current(uuid)"))
            functions.put(signature,sql(db,"select pg_get_functiondef('"+signature+"'::regprocedure)"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/ && printf '\nselect 1/0;\n' >> "+dir+"/migrations/"+file).getExitCode());
        assertNotEquals(0,migration(db,dir).getExitCode());assertEquals(before,history(db));
        assertEquals("",sql(db,"select to_regprocedure('enterprise_ai_native_claimed_candidate_is_current(uuid)')"));
        for(var function:functions.entrySet())assertEquals(function.getValue(),sql(db,"select pg_get_functiondef('"+function.getKey()+"'::regprocedure)"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/").getExitCode());migrate(db,dir);migrate(db,dir);
        assertEquals("27",sql(db,"select count(*) from enterprise_schema_history"));assertEquals(before,sql(db,"select string_agg(row_to_json(h)::text,'|' order by version) from enterprise_schema_history h where version<='V026'"));
        assertEquals(functions.get("enterprise_ai_native_replacement_source_is_current(uuid)"),sql(db,"select pg_get_functiondef('enterprise_ai_native_replacement_source_is_current(uuid)'::regprocedure)"));
        assertEquals("f",sql(db,"select enterprise_ai_native_claimed_candidate_is_current(gen_random_uuid())"));
    }

    @Test void preparedAuthorizationPlannerUpgradeRollsBackWithoutChangingFunctionBodies() throws Exception {
        String db=database(),dir=directory(db);copy(dir,"V00[1-9]__*.sql");copy(dir,"V01[0-9]__*.sql");copy(dir,"V02[01234567]__*.sql");migrate(db,dir);
        String before=history(db),file="V028__bounded_prepared_authorization_planning.sql";
        String bodies="select md5(string_agg(p.oid::regprocedure::text||':'||p.prosrc,'|' order by p.oid::regprocedure::text)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'";
        String functions=sql(db,bodies),definition=sql(db,"select pg_get_functiondef('enterprise_ai_prepared_credential_source_is_current(uuid)'::regprocedure)");
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/ && printf '\nselect 1/0;\n' >> "+dir+"/migrations/"+file).getExitCode());
        assertNotEquals(0,migration(db,dir).getExitCode());assertEquals(before,history(db));
        assertEquals(definition,sql(db,"select pg_get_functiondef('enterprise_ai_prepared_credential_source_is_current(uuid)'::regprocedure)"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/").getExitCode());migrate(db,dir);migrate(db,dir);
        assertEquals("28",sql(db,"select count(*) from enterprise_schema_history"));
        assertEquals(before,sql(db,"select string_agg(row_to_json(h)::text,'|' order by version) from enterprise_schema_history h where version<='V027'"));
        assertEquals(functions,sql(db,bodies));
        assertEquals("{join_collapse_limit=1}",sql(db,"select proconfig::text from pg_proc where oid='enterprise_ai_prepared_credential_source_is_current(uuid)'::regprocedure"));
    }

    @Test void credentialCleanupRetryUpgradeIsAtomicAndDoesNotChangeAuthorizationFunctions() throws Exception {
        String db=database(),dir=directory(db);copy(dir,"V00[1-9]__*.sql");copy(dir,"V01[0-9]__*.sql");copy(dir,"V02[0-8]__*.sql");migrate(db,dir);
        String before=history(db),file="V029__native_credential_cleanup_retry.sql";
        String definitions="select md5(string_agg(pg_get_functiondef(p.oid),'|' order by p.oid::regprocedure::text)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f'";
        String functions=sql(db,definitions);
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/ && printf '\nselect 1/0;\n' >> "+dir+"/migrations/"+file).getExitCode());
        assertNotEquals(0,migration(db,dir).getExitCode());assertEquals(before,history(db));assertEquals("",sql(db,"select to_regclass('enterprise_ai_native_credential_cleanup_retry')"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/").getExitCode());migrate(db,dir);migrate(db,dir);
        assertEquals("29",sql(db,"select count(*) from enterprise_schema_history"));assertEquals("0",sql(db,"select count(*) from enterprise_ai_native_credential_cleanup_retry"));
        assertEquals(before,sql(db,"select string_agg(row_to_json(h)::text,'|' order by version) from enterprise_schema_history h where version<='V028'"));assertEquals(functions,sql(db,definitions));
    }

    @Test void credentialSuccessorUpgradeIsAtomicAndPreservesOriginalHistories() throws Exception {
        String db=database(),dir=directory(db);copy(dir,"V00[1-9]__*.sql");copy(dir,"V01[0-9]__*.sql");copy(dir,"V02[0-9]__*.sql");migrate(db,dir);
        String before=history(db),file="V030__native_credential_successor_chain.sql";
        String definitions="select md5(string_agg(pg_get_functiondef(p.oid),'|' order by p.oid::regprocedure::text)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f'";
        String functions=sql(db,definitions),prepared=sql(db,"select pg_get_functiondef('enterprise_ai_prepared_credential_source_is_current(uuid)'::regprocedure)");
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/ && printf '\nselect 1/0;\n' >> "+dir+"/migrations/"+file).getExitCode());
        assertNotEquals(0,migration(db,dir).getExitCode());assertEquals(before,history(db));assertEquals(functions,sql(db,definitions));
        assertEquals("",sql(db,"select to_regprocedure('enterprise_ai_native_credential_is_execution_leaf(uuid)')"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/").getExitCode());migrate(db,dir);migrate(db,dir);
        assertEquals("30",sql(db,"select count(*) from enterprise_schema_history"));
        assertEquals(before,sql(db,"select string_agg(row_to_json(h)::text,'|' order by version) from enterprise_schema_history h where version<='V029'"));
        assertEquals(prepared,sql(db,"select pg_get_functiondef('enterprise_ai_prepared_credential_source_is_current(uuid)'::regprocedure)"));
        assertEquals("f",sql(db,"select enterprise_ai_native_credential_is_execution_leaf(gen_random_uuid())"));
    }

    @Test void permissionProjectionUpgradePreservesExistingAuthorityAndRollsBackAsOneMigration() throws Exception {
        String db=database(),dir=directory(db);copy(dir,"V00[1-9]__*.sql");copy(dir,"V01[0-9]__*.sql");copy(dir,"V02[0-9]__*.sql");copy(dir,"V030__*.sql");migrate(db,dir);
        String before=history(db),file="V031__native_model_permission_projection.sql";
        String definitions="select md5(string_agg(pg_get_functiondef(p.oid),'|' order by p.oid::regprocedure::text)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f' and p.proname not like 'enterprise_ai_native_permission_%'";
        String functions=sql(db,definitions);
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/ && printf '\nselect 1/0;\n' >> "+dir+"/migrations/"+file).getExitCode());
        assertNotEquals(0,migration(db,dir).getExitCode());assertEquals(before,history(db));assertEquals(functions,sql(db,definitions));
        assertEquals("",sql(db,"select to_regclass('enterprise_ai_native_permission_batch')"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/").getExitCode());migrate(db,dir);migrate(db,dir);
        assertEquals("31",sql(db,"select count(*) from enterprise_schema_history"));
        assertEquals(before,sql(db,"select string_agg(row_to_json(h)::text,'|' order by version) from enterprise_schema_history h where version<='V030'"));
        assertEquals(functions,sql(db,definitions));assertEquals("0",sql(db,"select count(*) from enterprise_ai_native_permission_head"));
    }

    @Test void permissionRevocationUpgradePreservesExistingFunctionsAndRollsBackAsOneMigration() throws Exception {
        String db=database(),dir=directory(db);copy(dir,"V00[1-9]__*.sql");copy(dir,"V01[0-9]__*.sql");copy(dir,"V02[0-9]__*.sql");copy(dir,"V03[01]__*.sql");migrate(db,dir);
        String before=history(db),file="V032__native_permission_key_revocation.sql";
        String definitions="select md5(string_agg(pg_get_functiondef(p.oid),'|' order by p.oid::regprocedure::text)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f' and p.proname not in ('enterprise_ai_native_permission_current_binding','enterprise_ai_native_permission_key_revocation_guard','enterprise_ai_native_permission_key_revocation_complete')";
        String functions=sql(db,definitions);
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/ && printf '\nselect 1/0;\n' >> "+dir+"/migrations/"+file).getExitCode());
        assertNotEquals(0,migration(db,dir).getExitCode());assertEquals(before,history(db));assertEquals(functions,sql(db,definitions));
        assertEquals("",sql(db,"select to_regclass('enterprise_ai_native_permission_key_revocation')"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/").getExitCode());migrate(db,dir);migrate(db,dir);
        assertEquals("32",sql(db,"select count(*) from enterprise_schema_history"));
        assertEquals(before,sql(db,"select string_agg(row_to_json(h)::text,'|' order by version) from enterprise_schema_history h where version<='V031'"));
        assertEquals(functions,sql(db,definitions));assertEquals("0",sql(db,"select count(*) from enterprise_ai_native_permission_key_revocation"));
        assertEquals("",sql(db,"select enterprise_ai_native_permission_current_binding(999)"));
    }

    @Test void teamPermissionSyncUpgradePreservesExistingFunctionsAndRollsBackAsOneMigration() throws Exception {
        String db=database(),dir=directory(db);copy(dir,"V00[1-9]__*.sql");copy(dir,"V01[0-9]__*.sql");copy(dir,"V02[0-9]__*.sql");copy(dir,"V03[0-2]__*.sql");migrate(db,dir);
        String before=history(db),file="V033__native_team_permission_sync.sql";
        String definitions="select md5(string_agg(pg_get_functiondef(p.oid),'|' order by p.oid::regprocedure::text)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f' and p.proname not in ('enterprise_ai_native_permission_batch_current','enterprise_ai_native_permission_team_guard')";
        String functions=sql(db,definitions);
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/ && printf '\nselect 1/0;\n' >> "+dir+"/migrations/"+file).getExitCode());
        assertNotEquals(0,migration(db,dir).getExitCode());assertEquals(before,history(db));assertEquals(functions,sql(db,definitions));
        assertEquals("",sql(db,"select to_regclass('enterprise_ai_native_permission_team_write')"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/").getExitCode());migrate(db,dir);migrate(db,dir);
        assertEquals("33",sql(db,"select count(*) from enterprise_schema_history"));
        assertEquals(before,sql(db,"select string_agg(row_to_json(h)::text,'|' order by version) from enterprise_schema_history h where version<='V032'"));
        assertEquals(functions,sql(db,definitions));assertEquals("0",sql(db,"select count(*) from enterprise_ai_native_permission_team_write"));
    }

    @Test void teamPermissionProcessUpgradePreservesHistoryAndExistingFunctions() throws Exception {
        String db=database(),dir=directory(db);copy(dir,"V00[1-9]__*.sql");copy(dir,"V01[0-9]__*.sql");copy(dir,"V02[0-9]__*.sql");copy(dir,"V03[0-3]__*.sql");migrate(db,dir);
        String before=history(db),file="V034__native_team_permission_sender_process.sql";
        String definitions="select md5(string_agg(pg_get_functiondef(p.oid),'|' order by p.oid::regprocedure::text)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f' and p.proname<>'enterprise_ai_native_permission_team_process_guard'";
        String functions=sql(db,definitions);
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/ && printf '\nselect 1/0;\n' >> "+dir+"/migrations/"+file).getExitCode());
        assertNotEquals(0,migration(db,dir).getExitCode());assertEquals(before,history(db));assertEquals(functions,sql(db,definitions));
        assertEquals("0",sql(db,"select count(*) from information_schema.columns where table_name='enterprise_ai_native_permission_team_write' and column_name='sender_process_id'"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/").getExitCode());migrate(db,dir);migrate(db,dir);
        assertEquals("34",sql(db,"select count(*) from enterprise_schema_history"));
        assertEquals(before,sql(db,"select string_agg(row_to_json(h)::text,'|' order by version) from enterprise_schema_history h where version<='V033'"));
        assertEquals(functions,sql(db,definitions));
    }

    @Test void permissionEligibilityUpgradePreservesUnknownHistoryAndRollsBackCompletely() throws Exception {
        String db=database(),dir=directory(db);copy(dir,"V00[1-9]__*.sql");copy(dir,"V01[0-9]__*.sql");copy(dir,"V02[0-9]__*.sql");copy(dir,"V03[0-4]__*.sql");migrate(db,dir);
        String original=UUID.randomUUID().toString();
        sql(db,"begin; insert into enterprise_ai_native_permission_batch(id,control_version,policy_epoch,organization_version,digest,scope_count) select '"+original+"',version,policy_epoch,organization_version,repeat('a',64),1 from enterprise_ai_control_state where instance_id=1; "
            +"insert into enterprise_ai_native_permission_scope(batch_id,subject_type,subject_id,removed,models) values('"+original+"','ENTERPRISE',1,false,'[]'); "
            +"insert into enterprise_ai_native_permission_head(instance_id,batch_id) values(1,'"+original+"'); commit;");
        String before=history(db),file="V035__native_permission_eligibility_poll.sql";
        String definitions="select md5(string_agg(pg_get_functiondef(p.oid),'|' order by p.oid::regprocedure::text)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f' and p.proname not in ('enterprise_ai_native_permission_eligibility_guard','enterprise_ai_native_permission_scope_eligibility_guard')";
        String functions=sql(db,definitions),batch=sql(db,"select to_jsonb(b)::text from enterprise_ai_native_permission_batch b");
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/ && printf '\nselect 1/0;\n' >> "+dir+"/migrations/"+file).getExitCode());
        assertNotEquals(0,migration(db,dir).getExitCode());assertEquals(before,history(db));assertEquals(functions,sql(db,definitions));
        assertEquals("0",sql(db,"select count(*) from information_schema.columns where table_name='enterprise_ai_native_permission_batch' and column_name='eligible_routes'"));
        assertEquals(batch,sql(db,"select to_jsonb(b)::text from enterprise_ai_native_permission_batch b"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/").getExitCode());migrate(db,dir);migrate(db,dir);
        assertEquals("35",sql(db,"select count(*) from enterprise_schema_history"));
        assertEquals(before,sql(db,"select string_agg(row_to_json(h)::text,'|' order by version) from enterprise_schema_history h where version<='V034'"));
        assertEquals(functions,sql(db,definitions));
        assertEquals(batch,sql(db,"select (to_jsonb(b)-'eligible_routes')::text from enterprise_ai_native_permission_batch b"));
        assertEquals("1",sql(db,"select count(*) from enterprise_ai_native_permission_batch where eligible_routes is null"));
        assertNotEquals(0,query(db,"update enterprise_ai_native_permission_batch set eligible_routes='[]'::jsonb where id='"+original+"'").getExitCode());
        assertNotEquals(0,query(db,"insert into enterprise_ai_native_permission_batch(id,control_version,policy_epoch,organization_version,digest,scope_count) select gen_random_uuid(),version,policy_epoch,organization_version,repeat('b',64),1 from enterprise_ai_control_state where instance_id=1").getExitCode());
    }

    @Test void permissionReaderUpgradePreservesOriginalGuardsAndRollsBackCompletely() throws Exception {
        String db=database(),dir=directory(db);copy(dir,"V00[1-9]__*.sql");copy(dir,"V01[0-9]__*.sql");copy(dir,"V02[0-9]__*.sql");copy(dir,"V03[0-5]__*.sql");migrate(db,dir);
        String before=history(db),file="V036__native_permission_reader_process.sql";
        String definitions="select md5(string_agg(pg_get_functiondef(p.oid),'|' order by p.oid::regprocedure::text)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f' and p.proname<>'enterprise_ai_native_permission_team_reader_guard'";
        String functions=sql(db,definitions);
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/ && printf '\nselect 1/0;\n' >> "+dir+"/migrations/"+file).getExitCode());
        assertNotEquals(0,migration(db,dir).getExitCode());assertEquals(before,history(db));assertEquals(functions,sql(db,definitions));
        assertEquals("0",sql(db,"select count(*) from information_schema.columns where table_name='enterprise_ai_native_permission_team_write' and column_name='reader_process_id'"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/").getExitCode());migrate(db,dir);migrate(db,dir);
        assertEquals("36",sql(db,"select count(*) from enterprise_schema_history"));
        assertEquals(before,sql(db,"select string_agg(row_to_json(h)::text,'|' order by version) from enterprise_schema_history h where version<='V035'"));
        assertEquals(functions,sql(db,definitions));
        assertEquals("1",sql(db,"select count(*) from information_schema.columns where table_name='enterprise_ai_native_permission_team_write' and column_name='reader_process_id'"));
    }

    @Test void permissionAuthenticationUpgradeRollsBackNewEvidenceWithoutChangingOriginalAuthority() throws Exception {
        String db=database(),dir=directory(db);copy(dir,"V00[1-9]__*.sql");copy(dir,"V01[0-9]__*.sql");copy(dir,"V02[0-9]__*.sql");copy(dir,"V03[0-6]__*.sql");migrate(db,dir);
        String before=history(db),file="V037__native_permission_authentication_observation.sql";
        String definitions="select md5(string_agg(pg_get_functiondef(p.oid),'|' order by p.oid::regprocedure::text)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f' and p.proname<>'enterprise_ai_native_permission_authentication_guard'";
        String functions=sql(db,definitions);
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/ && printf '\nselect 1/0;\n' >> "+dir+"/migrations/"+file).getExitCode());
        assertNotEquals(0,migration(db,dir).getExitCode());assertEquals(before,history(db));assertEquals(functions,sql(db,definitions));
        assertEquals("",sql(db,"select to_regclass('enterprise_ai_native_permission_authentication')"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/").getExitCode());migrate(db,dir);migrate(db,dir);
        assertEquals("37",sql(db,"select count(*) from enterprise_schema_history"));assertEquals(functions,sql(db,definitions));
        assertEquals(before,sql(db,"select string_agg(row_to_json(h)::text,'|' order by version) from enterprise_schema_history h where version<='V036'"));
        assertEquals("0",sql(db,"select count(*) from enterprise_ai_native_permission_authentication"));
    }

    @Test void permissionFailureUpgradeIsAtomicAndPreservesAuthenticationAndAuthority() throws Exception {
        String db=database(),dir=directory(db);copy(dir,"V00[1-9]__*.sql");copy(dir,"V01[0-9]__*.sql");copy(dir,"V02[0-9]__*.sql");copy(dir,"V03[0-7]__*.sql");migrate(db,dir);
        String before=history(db),file="V038__native_permission_authentication_failure.sql";
        String definitions="select md5(string_agg(pg_get_functiondef(p.oid),'|' order by p.oid::regprocedure::text)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f' and p.proname<>'enterprise_ai_native_permission_authentication_failure_guard'";
        String functions=sql(db,definitions);
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/ && printf '\nselect 1/0;\n' >> "+dir+"/migrations/"+file).getExitCode());
        assertNotEquals(0,migration(db,dir).getExitCode());assertEquals(before,history(db));assertEquals(functions,sql(db,definitions));
        assertEquals("",sql(db,"select to_regclass('enterprise_ai_native_permission_authentication_failure')"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/").getExitCode());migrate(db,dir);migrate(db,dir);
        assertEquals("38",sql(db,"select count(*) from enterprise_schema_history"));assertEquals(functions,sql(db,definitions));
        assertEquals(before,sql(db,"select string_agg(row_to_json(h)::text,'|' order by version) from enterprise_schema_history h where version<='V037'"));
        assertEquals("0",sql(db,"select count(*) from enterprise_ai_native_permission_authentication_failure"));
    }

    @Test void registrationUpgradeIsAtomicAndChangesOnlyThePendingLeaseBarrier() throws Exception {
        String db=database(),dir=directory(db);copy(dir,"V00[1-9]__*.sql");copy(dir,"V01[0-9]__*.sql");copy(dir,"V02[0-9]__*.sql");copy(dir,"V03[0-8]__*.sql");migrate(db,dir);
        String before=history(db),file="V039__native_request_registration.sql";
        String definitions="select md5(string_agg(pg_get_functiondef(p.oid),'|' order by p.oid::regprocedure::text)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f' and p.proname not like 'enterprise_ai_native_registration_%' and p.proname<>'enterprise_ai_binding_lease_has_pending_request'";
        String functions=sql(db,definitions),barrier=sql(db,"select pg_get_functiondef('enterprise_ai_binding_lease_has_pending_request(uuid)'::regprocedure)");
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/ && printf '\nselect 1/0;\n' >> "+dir+"/migrations/"+file).getExitCode());
        assertNotEquals(0,migration(db,dir).getExitCode());assertEquals(before,history(db));assertEquals(functions,sql(db,definitions));
        assertEquals(barrier,sql(db,"select pg_get_functiondef('enterprise_ai_binding_lease_has_pending_request(uuid)'::regprocedure)"));
        assertEquals("",sql(db,"select to_regclass('enterprise_ai_native_request_registration')"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/").getExitCode());migrate(db,dir);migrate(db,dir);
        assertEquals("39",sql(db,"select count(*) from enterprise_schema_history"));
        assertEquals(before,sql(db,"select string_agg(row_to_json(h)::text,'|' order by version) from enterprise_schema_history h where version<='V038'"));
        assertEquals(functions,sql(db,definitions));assertEquals("0",sql(db,"select count(*) from enterprise_ai_native_request_registration"));
        assertEquals("f",sql(db,"select enterprise_ai_binding_lease_has_pending_request('00000000-0000-0000-0000-000000000001')"));
        String routeCheck=sql(db,"select pg_get_expr(conbin,conrelid) from pg_constraint where conrelid='enterprise_ai_native_request_registration'::regclass and conname='enterprise_ai_native_request_registration_route_check'");
        assertEquals("{t,t,f,f,f}",sql(db,"select array_agg(("+routeCheck+") order by n)::text from (values(1,'x'),(2,repeat('x',256)),(3,repeat('x',257)),(4,E'x\\ny'),(5,'')) v(n,route)"));
    }

    @Test void atomicAdmissionUpgradeIsAtomicAndPreservesOriginalTurnAndLimitSources() throws Exception {
        String db=database(),dir=directory(db);copy(dir,"V00[1-9]__*.sql");copy(dir,"V01[0-9]__*.sql");copy(dir,"V02[0-9]__*.sql");copy(dir,"V03[0-9]__*.sql");migrate(db,dir);
        String before=history(db),file="V040__native_request_atomic_admission.sql";
        String definitions="select md5(string_agg(pg_get_functiondef(p.oid),'|' order by p.oid::regprocedure::text)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f' and p.proname not like 'enterprise_ai_native_request_admission_%' and p.proname not in ('enterprise_ai_native_registration_admitted_guard','enterprise_ai_native_registration_no_legacy_hold','enterprise_ai_binding_lease_has_pending_request','enterprise_ai_native_turn_activation_complete')";
        String functions=sql(db,definitions),barrier=sql(db,"select pg_get_functiondef('enterprise_ai_binding_lease_has_pending_request(uuid)'::regprocedure)"),bridge=sql(db,"select pg_get_functiondef('enterprise_ai_native_registration_no_legacy_hold()'::regprocedure)");
        String activation=sql(db,"select pg_get_functiondef('enterprise_ai_native_turn_activation_complete()'::regprocedure)");
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/ && printf '\nselect 1/0;\n' >> "+dir+"/migrations/"+file).getExitCode());
        assertNotEquals(0,migration(db,dir).getExitCode());assertEquals(before,history(db));assertEquals(functions,sql(db,definitions));
        assertEquals(barrier,sql(db,"select pg_get_functiondef('enterprise_ai_binding_lease_has_pending_request(uuid)'::regprocedure)"));
        assertEquals(bridge,sql(db,"select pg_get_functiondef('enterprise_ai_native_registration_no_legacy_hold()'::regprocedure)"));
        assertEquals(activation,sql(db,"select pg_get_functiondef('enterprise_ai_native_turn_activation_complete()'::regprocedure)"));
        assertEquals("",sql(db,"select to_regclass('enterprise_ai_native_request_admission')"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/").getExitCode());migrate(db,dir);migrate(db,dir);
        assertEquals("40",sql(db,"select count(*) from enterprise_schema_history"));
        assertEquals(before,sql(db,"select string_agg(row_to_json(h)::text,'|' order by version) from enterprise_schema_history h where version<='V039'"));
        assertEquals(functions,sql(db,definitions));assertEquals("0",sql(db,"select count(*) from enterprise_ai_native_request_admission"));
        assertNotEquals(activation,sql(db,"select pg_get_functiondef('enterprise_ai_native_turn_activation_complete()'::regprocedure)"));
    }

    @Test void permissionDirectoryUpgradePreservesLegacyUnknownsAndRollsBackAllMetadata() throws Exception {
        String db=database(),dir=directory(db);copy(dir,"V00[1-9]__*.sql");copy(dir,"V01[0-9]__*.sql");copy(dir,"V02[0-9]__*.sql");copy(dir,"V03[0-9]__*.sql");copy(dir,"V04[0-2]__*.sql");migrate(db,dir);
        String original=UUID.randomUUID().toString();
        sql(db,"begin; insert into enterprise_ai_native_permission_batch(id,control_version,policy_epoch,organization_version,digest,scope_count,eligible_routes) select '"+original+"',version,policy_epoch,organization_version,repeat('a',64),1,'[]' from enterprise_ai_control_state where instance_id=1; "
            +"insert into enterprise_ai_native_permission_scope(batch_id,subject_type,subject_id,removed,models) values('"+original+"','ENTERPRISE',1,false,'[]'); "
            +"insert into enterprise_ai_native_permission_head(instance_id,batch_id) values(1,'"+original+"'); commit;");
        String before=history(db),file="V043__native_permission_directory_projection.sql";
        String definitions="select md5(string_agg(pg_get_functiondef(p.oid),'|' order by p.oid::regprocedure::text)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f'";
        String functions=sql(db,definitions),batch=sql(db,"select to_jsonb(b)::text from enterprise_ai_native_permission_batch b"),scope=sql(db,"select to_jsonb(s)::text from enterprise_ai_native_permission_scope s");
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/ && printf '\nselect 1/0;\n' >> "+dir+"/migrations/"+file).getExitCode());
        assertNotEquals(0,migration(db,dir).getExitCode());assertEquals(before,history(db));assertEquals(functions,sql(db,definitions));
        assertEquals(batch,sql(db,"select to_jsonb(b)::text from enterprise_ai_native_permission_batch b"));assertEquals(scope,sql(db,"select to_jsonb(s)::text from enterprise_ai_native_permission_scope s"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/").getExitCode());migrate(db,dir);migrate(db,dir);
        assertEquals("43",sql(db,"select count(*) from enterprise_schema_history"));assertEquals(functions,sql(db,definitions));
        assertEquals(before,sql(db,"select string_agg(row_to_json(h)::text,'|' order by version) from enterprise_schema_history h where version<='V042'"));
        assertEquals(batch,sql(db,"select (to_jsonb(b)-'catalog_digest')::text from enterprise_ai_native_permission_batch b"));
        assertEquals(scope,sql(db,"select (to_jsonb(s)-'reason_codes'-'evaluation_digest')::text from enterprise_ai_native_permission_scope s"));
        assertEquals("1",sql(db,"select count(*) from enterprise_ai_native_permission_scope where reason_codes is null and evaluation_digest is null"));
        assertNotEquals(0,query(db,"update enterprise_ai_native_permission_scope set reason_codes='[]' where batch_id='"+original+"'").getExitCode());
        assertNotEquals(0,query(db,"update enterprise_ai_native_permission_batch set catalog_digest=repeat('b',64) where id='"+original+"'").getExitCode());
    }

    @Test void sourcePlanUpgradePreservesEveryPredicateAndRollsBackAllFunctionChanges() throws Exception {
        String db=database(),dir=directory(db);copy(dir,"V00[1-9]__*.sql");copy(dir,"V01[0-9]__*.sql");copy(dir,"V02[0-9]__*.sql");copy(dir,"V03[0-9]__*.sql");copy(dir,"V04[0-3]__*.sql");migrate(db,dir);
        var signatures=List.of("enterprise_ai_prepared_credential_source_is_current(uuid)","enterprise_ai_native_execution_key_is_current(uuid)",
            "enterprise_ai_native_replacement_source_is_current(uuid)","enterprise_ai_native_claimed_candidate_is_current(uuid)",
            "enterprise_ai_native_adopted_key_is_current(uuid)","enterprise_ai_native_turn_hold_source_is_current(uuid,boolean)");
        var original=new java.util.LinkedHashMap<String,String>();var bodies=new java.util.LinkedHashMap<String,String>();
        for(String signature:signatures){
            original.put(signature,sql(db,"select pg_get_functiondef('"+signature+"'::regprocedure)"));
            bodies.put(signature,sql(db,"select prosrc from pg_proc where oid='"+signature+"'::regprocedure"));
        }
        String unchanged="select md5(string_agg(pg_get_functiondef(p.oid),'|' order by p.oid::regprocedure::text)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f' and p.oid not in ("+
            signatures.stream().map(s->"'"+s+"'::regprocedure").collect(java.util.stream.Collectors.joining(","))+")";
        String others=sql(db,unchanged),before=history(db),file="V044__reuse_native_source_check_plans.sql";
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/ && printf '\nselect 1/0;\n' >> "+dir+"/migrations/"+file).getExitCode());
        assertNotEquals(0,migration(db,dir).getExitCode());assertEquals(before,history(db));assertEquals(others,sql(db,unchanged));
        for(String signature:signatures)assertEquals(original.get(signature),sql(db,"select pg_get_functiondef('"+signature+"'::regprocedure)"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/").getExitCode());migrate(db,dir);migrate(db,dir);
        assertEquals("44",sql(db,"select count(*) from enterprise_schema_history"));assertEquals(others,sql(db,unchanged));
        assertEquals(before,sql(db,"select string_agg(row_to_json(h)::text,'|' order by version) from enterprise_schema_history h where version<='V043'"));
        for(String signature:signatures){
            assertEquals("#variable_conflict use_column\nbegin\n    return (\n"+bodies.get(signature).strip().replaceFirst(";\\s*$","")+"\n    );\nend",
                sql(db,"select prosrc from pg_proc where oid='"+signature+"'::regprocedure"));
            assertEquals("plpgsql|v|f|f|u|join_collapse_limit=1,plan_cache_mode=force_generic_plan",sql(db,
                "select l.lanname||'|'||p.provolatile::text||'|'||(case when p.prosecdef then 't' else 'f' end)||'|'||(case when p.proisstrict then 't' else 'f' end)||'|'||p.proparallel::text||'|'||array_to_string(p.proconfig,',') from pg_proc p join pg_language l on l.oid=p.prolang where p.oid='"+signature+"'::regprocedure"));
        }
        assertEquals("0",sql(db,"select count(*) from enterprise_ai_native_request_admission"));
    }

    @Test void registrationTaskDeadlineUpgradeRollsBackAndPreservesOtherFunctions() throws Exception {
        String db=database(),dir=directory(db);copy(dir,"V00[1-9]__*.sql");copy(dir,"V01[0-9]__*.sql");copy(dir,"V02[0-9]__*.sql");copy(dir,"V03[0-9]__*.sql");copy(dir,"V040__*.sql");migrate(db,dir);
        String before=history(db),file="V041__native_registration_task_deadline.sql";
        String source="select pg_get_functiondef('enterprise_ai_native_registration_source(text,uuid,text,text,text)'::regprocedure)";
        String original=sql(db,source),definitions="select md5(string_agg(pg_get_functiondef(p.oid),'|' order by p.oid::regprocedure::text)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f' and p.proname<>'enterprise_ai_native_registration_source'";
        String functions=sql(db,definitions);
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/ && printf '\nselect 1/0;\n' >> "+dir+"/migrations/"+file).getExitCode());
        assertNotEquals(0,migration(db,dir).getExitCode());assertEquals(before,history(db));assertEquals(original,sql(db,source));assertEquals(functions,sql(db,definitions));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/").getExitCode());migrate(db,dir);migrate(db,dir);
        assertEquals("41",sql(db,"select count(*) from enterprise_schema_history"));
        assertEquals(before,sql(db,"select string_agg(row_to_json(h)::text,'|' order by version) from enterprise_schema_history h where version<='V040'"));
        assertNotEquals(original,sql(db,source));assertEquals(functions,sql(db,definitions));
        assertEquals("0",sql(db,"select count(*) from enterprise_ai_native_request_registration"));assertEquals("0",sql(db,"select count(*) from enterprise_ai_native_request_admission"));
    }

    @Test void currentPermissionRouteUpgradeRollsBackAndRetainsHistoricalScopesAndOtherGuards() throws Exception {
        String db=database(),dir=directory(db);
        for(String pattern:List.of("V00[1-9]__*.sql","V01[0-9]__*.sql","V02[0-9]__*.sql","V03[0-9]__*.sql","V04[0-9]__*.sql","V05[0-8]__*.sql"))copy(dir,pattern);
        migrate(db,dir);
        String original=UUID.randomUUID().toString();
        sql(db,"begin; insert into enterprise_ai_native_permission_batch(id,control_version,policy_epoch,organization_version,digest,scope_count,eligible_routes,catalog_digest) "
            +"select '"+original+"',version,policy_epoch,organization_version,repeat('a',64),1,'[]'::jsonb,repeat('b',64) from enterprise_ai_control_state where instance_id=1; "
            +"insert into enterprise_ai_native_permission_scope(batch_id,subject_type,subject_id,removed,models) values('"+original+"','ENTERPRISE',1,false,'[]'); "
            +"insert into enterprise_ai_native_permission_head(instance_id,batch_id) values(1,'"+original+"'); commit;");
        String before=history(db),file="V059__current_configuration_permission_routes.sql";
        String definitions="select md5(string_agg(pg_get_functiondef(p.oid),'|' order by p.oid::regprocedure::text)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f'";
        String functions=sql(db,definitions),batch=sql(db,"select to_jsonb(b)::text from enterprise_ai_native_permission_batch b"),scope=sql(db,"select to_jsonb(s)::text from enterprise_ai_native_permission_scope s");
        String unchanged=definitions+" and p.proname not in ('enterprise_ai_native_permission_route','enterprise_ai_native_permission_eligibility_guard','enterprise_ai_native_permission_scope_guard','enterprise_ai_native_permission_team_guard','enterprise_ai_session_key_access_guard')";
        String others=sql(db,unchanged);
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/ && printf '\nselect 1/0;\n' >> "+dir+"/migrations/"+file).getExitCode());
        assertNotEquals(0,migration(db,dir).getExitCode());assertEquals(before,history(db));assertEquals(functions,sql(db,definitions));
        assertEquals("",sql(db,"select to_regprocedure('enterprise_ai_native_permission_route(jsonb)')"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/").getExitCode());migrate(db,dir);migrate(db,dir);
        assertEquals("59",sql(db,"select count(*) from enterprise_schema_history"));assertEquals(others,sql(db,unchanged));
        assertEquals(before,sql(db,"select string_agg(row_to_json(h)::text,'|' order by version) from enterprise_schema_history h where version<='V058'"));
        assertEquals(batch,sql(db,"select to_jsonb(b)::text from enterprise_ai_native_permission_batch b"));assertEquals(scope,sql(db,"select to_jsonb(s)::text from enterprise_ai_native_permission_scope s"));
        assertNotEquals(0,query(db,"update enterprise_ai_native_permission_scope set models='[]' where batch_id='"+original+"'").getExitCode());
        assertEquals("dw-model-42",sql(db,"select enterprise_ai_native_permission_route('{\"modelId\":\"42\",\"modelRevision\":\"1\",\"configurationCommandId\":\""+UUID.randomUUID()+"\",\"route\":\"dw-model-42\"}')"));
    }

    @Test void currentEnableUpgradeIsAtomicAndRetainsHistoricalAuthorities() throws Exception {
        String db=database(),dir=directory(db);
        for(String pattern:List.of("V00[1-9]__*.sql","V01[0-9]__*.sql","V02[0-9]__*.sql","V03[0-9]__*.sql","V04[0-9]__*.sql","V05[0-9]__*.sql"))copy(dir,pattern);
        migrate(db,dir);
        sql(db,"insert into enterprise_ai_model(id,alias,display_name) values(90,'retained','原模型')");
        String before=history(db),model=sql(db,"select to_jsonb(m)::text from enterprise_ai_model m where id=90");
        String definitions="select md5(string_agg(pg_get_functiondef(p.oid),'|' order by p.oid::regprocedure::text)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f'";
        String functions=sql(db,definitions),file="V060__current_native_model_activation.sql";
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/ && printf '\nselect 1/0;\n' >> "+dir+"/migrations/"+file).getExitCode());
        assertNotEquals(0,migration(db,dir).getExitCode());assertEquals(before,history(db));assertEquals(functions,sql(db,definitions));
        assertEquals(model,sql(db,"select to_jsonb(m)::text from enterprise_ai_model m where id=90"));
        assertEquals("",sql(db,"select to_regclass('enterprise_ai_native_current_activation')"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/"+file+" "+dir+"/migrations/").getExitCode());migrate(db,dir);migrate(db,dir);
        assertEquals("60",sql(db,"select count(*) from enterprise_schema_history"));
        assertEquals(before,sql(db,"select string_agg(row_to_json(h)::text,'|' order by version) from enterprise_schema_history h where version<='V059'"));
        assertEquals("0",sql(db,"select count(*) from enterprise_ai_native_current_activation"));
        assertEquals("0",sql(db,"select count(*) from enterprise_ai_model where current_native_activation_command_id is not null"));
        assertEquals(model,sql(db,"select (to_jsonb(m)-'current_native_activation_command_id')::text from enterprise_ai_model m where id=90"));
    }

    @Test void incompatibleHistoriesAreRejectedWithoutDdlOrDataChanges() throws Exception {
        for (String mutation : List.of(
            "insert into enterprise_schema_history(version,description,checksum) values('V009','old_ai_catalog',repeat('a',64))",
            "insert into enterprise_schema_history(version,description,checksum) values('V082','old_goal_upgrade',repeat('a',64))",
            "insert into enterprise_schema_history(version,description,checksum) values('V999','unknown',repeat('a',64))",
            "update enterprise_schema_history set checksum=repeat('b',64) where version='V001'",
            "delete from enterprise_schema_history where version='V004'")) {
            String db = database(), dir = directory(db);
            copy(dir, "V00[1-8]__*.sql");
            migrate(db, dir);
            sql(db, "create table fixture_evidence(id integer primary key,value text); "
                + "insert into fixture_evidence values(1,'preserve-original'); " + mutation);
            String before = history(db), objects = objects(db);
            var rejected = migration(db, "/opt/enterprise-database");
            assertNotEquals(0, rejected.getExitCode(), mutation);
            assertEquals(before, history(db), mutation);
            assertEquals(objects, objects(db), mutation);
            assertEquals("preserve-original", sql(db, "select value from fixture_evidence where id=1"));
            assertEquals("", sql(db, "select to_regclass('enterprise_ai_model')"));
        }
    }

    @Test void anUnversionedExistingDatabaseIsRejectedWithoutCreatingHistory() throws Exception {
        String db = database();
        sql(db, "create table fixture_evidence(id integer primary key); insert into fixture_evidence values(1)");
        String before = objects(db);
        assertNotEquals(0, migration(db, "/opt/enterprise-database").getExitCode());
        assertEquals(before, objects(db));
        assertEquals("", sql(db, "select to_regclass('enterprise_schema_history')"));
        assertEquals("1", sql(db, "select count(*) from fixture_evidence"));
    }

    private String database() throws Exception {
        String db = "baseline_" + UUID.randomUUID().toString().replace("-", "");
        assertEquals(0, POSTGRES.execInContainer("createdb", "-U", USER, db).getExitCode());
        return db;
    }
    private String directory(String db) { return "/tmp/" + db; }
    private void copy(String directory, String pattern) throws Exception {
        var result = shell("mkdir -p " + directory + "/migrations && cp /opt/enterprise-database/migrate.sh " + directory
            + "/ && cp /opt/enterprise-database/migrations/" + pattern + " " + directory + "/migrations/");
        assertEquals(0, result.getExitCode(), result.getStderr());
    }
    private String history(String db) throws Exception {
        return sql(db, "select string_agg(row_to_json(h)::text,'|' order by version) from enterprise_schema_history h");
    }
    private String objects(String db) throws Exception {
        return sql(db, "select string_agg(c.relname||':'||c.relkind::text,',' order by c.relname) from pg_class c "
            + "join pg_namespace n on n.oid=c.relnamespace where n.nspname='public'");
    }
    private void migrate(String db, String directory) throws Exception {
        var result = migration(db, directory);
        assertEquals(0, result.getExitCode(), result.getStderr());
    }
    private org.testcontainers.containers.Container.ExecResult migration(String db, String directory) throws Exception {
        return shell("POSTGRES_HOST=/var/run/postgresql POSTGRES_DB=" + db + " bash " + directory + "/migrate.sh");
    }
    private String sql(String db, String statement) throws Exception {
        var result = query(db, statement);
        assertEquals(0, result.getExitCode(), result.getStderr());
        return result.getStdout().strip();
    }
    private org.testcontainers.containers.Container.ExecResult query(String db, String statement) throws Exception {
        return POSTGRES.execInContainer("psql", "-X", "-At", "-v", "ON_ERROR_STOP=1", "-U", USER, "-d", db, "-c", statement);
    }
    private org.testcontainers.containers.Container.ExecResult shell(String statement) throws Exception {
        return POSTGRES.execInContainer("bash", "-c", statement);
    }
}
