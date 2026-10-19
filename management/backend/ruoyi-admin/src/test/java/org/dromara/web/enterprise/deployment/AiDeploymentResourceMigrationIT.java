package org.dromara.web.enterprise.deployment;

import org.junit.jupiter.api.*;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.MountableFile;
import java.nio.file.Path;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;

/** Bounded V015 through V021 upgrades retain historical data and checksums. */
@Tag("integration")
@Testcontainers
class AiDeploymentResourceMigrationIT {
    private String database;
    private String baselinePath,targetPath;
    private final String commandId=UUID.randomUUID().toString();
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","migration_test").withEnv("POSTGRES_USER","migration_test").withEnv("POSTGRES_PASSWORD",UUID.randomUUID().toString())
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private void baseline(int target) throws Exception {
        database="resource_"+UUID.randomUUID().toString().replace("-","");
        baselinePath="/tmp/baseline-"+database;targetPath="/tmp/target-"+database;
        assertEquals(0,postgres.execInContainer("createdb","-U","migration_test",database).getExitCode());
        assertEquals(0,shell("mkdir -p "+baselinePath+"/migrations && cp /opt/enterprise-database/migrate.sh "+baselinePath+"/ && "
            +copies(target-1,baselinePath)+environment()+" bash "+baselinePath+"/migrate.sh").getExitCode());
        assertEquals(0,shell("mkdir -p "+targetPath+"/migrations && cp /opt/enterprise-database/migrate.sh "+targetPath+"/ && "
            +copies(target,targetPath)+"true").getExitCode());
        sql("begin;insert into sys_user(user_id,user_name,nick_name,account_status) values(7,'legacy.user','历史用户','PENDING'); "
            +"insert into enterprise_command_claim(command_id,actor_id,request_hash,command_hash_key_id,hash_algorithm,canonical_version) values('"+commandId+"',7,repeat('a',64),'historical','HMAC_SHA256','COMMAND_JSON_V1'); "
            +"insert into enterprise_ai_provider(id,name,current_config_version) values(20,'legacy provider',1); "
            +"insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://api.provider.test/v1'); "
            +"insert into enterprise_ai_provider_secret_version(provider_id,secret_version,secret_ref,origin_command_id,field_names,created_at) values(20,1,'sv1.1."+commandId+"','"+commandId+"','[\"apiKey\"]'::jsonb,now()); "
            +"insert into enterprise_ai_secret_staging_claim(instance_id,command_id,actor_id,provider_id,credential_version,secret_ref,secret_fingerprint,fingerprint_key_id,algorithm,canonical_version,field_names,created_at) "
            +"values(1,'"+commandId+"',7,20,1,'sv1.1."+commandId+"',repeat('b',64),'historical-inner','HMAC_SHA256','SECRET_FIELDS_V1','[\"apiKey\"]'::jsonb,now());commit");
        if(target>=18) sql("insert into enterprise_ai_deployment_environment(id,purpose,max_members,lease_seconds) values('legacy','BUSINESS',2,60)");
        if(target>=20) sql("insert into enterprise_ai_deployment_service_identity(id,worker_id,certificate_fingerprint) values('historical-service','historical-worker',repeat('c',64)); "
            +"insert into enterprise_ai_deployment_service_scope(identity_id,environment_id) values('historical-service','legacy'); "
            +"insert into enterprise_ai_deployment_service_event(id,identity_id,environment_id,event_type) values('"+UUID.randomUUID()+"','historical-service','legacy','SCOPE_REGISTERED')");
    }
    @ParameterizedTest @ValueSource(ints={16,17,18,19,20,21,22}) void repeatedUpgradeRetainsOriginalMetadataAndCreatesNoDeploymentSuccess(int target) throws Exception {
        baseline(target);
        String claim=sql("select row_to_json(s)::text from enterprise_ai_secret_staging_claim s"),command=sql("select row_to_json(c)::text from enterprise_command_claim c");
        String user=sql("select row_to_json(u)::text from sys_user u where user_id=7"),history=sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history");
        String identity=target>=20?serviceHistory():null;
        migrate();migrate();assertEquals(String.valueOf(target),sql("select count(*) from enterprise_schema_history"));
        assertEquals(claim,sql("select row_to_json(s)::text from enterprise_ai_secret_staging_claim s"));
        assertEquals(command,sql("select row_to_json(c)::text from enterprise_command_claim c"));
        assertEquals(user,sql("select row_to_json(u)::text from sys_user u where user_id=7"));
        assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history where version<>'V0"+target+"'"));
        assertEquals(target>=18?"1":"0",sql("select count(*) from enterprise_ai_deployment_environment"));
        if(target>=18) {assertEquals("1",sql("select serving_members from enterprise_ai_deployment_environment where id='legacy'"));assertEquals("0",sql("select count(*) from enterprise_ai_serving_set"));}
        if(target==19) assertEquals("0",sql("select count(*) from enterprise_ai_deployment_service_identity"));
        if(target>=20) {
            assertEquals(identity,serviceHistory());assertEquals("0",sql("select count(*) from enterprise_ai_deployment_desired"));
            assertEquals("0",sql("select count(*) from enterprise_ai_deployment_service_claim"));
        }
        assertEquals("0",sql("select count(*) from enterprise_ai_resource_reference"));
        assertEquals("0",sql("select count(*) from enterprise_ai_operation"));
        if(target==21) assertEquals("2",sql("select count(*) from pg_trigger where tgname in ('enterprise_ai_serving_proxy_target_guard','enterprise_ai_serving_complete_target_guard') and not tgisinternal"));
        if(target==22){assertEquals("0",sql("select count(*) from enterprise_ai_resource_executor"));assertEquals("5",sql("select count(*) from pg_trigger where tgname like 'enterprise_ai_current_proxy_%' or tgname='enterprise_ai_resource_executor_guard'"));}
    }
    @Test void physicalOwnershipLateFailureRollsBackTheWholeMigrationAndResumes() throws Exception {
        baseline(22);String identity=serviceHistory(),history=sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history");
        sql("create trigger enterprise_ai_current_proxy_reference_owner before update on enterprise_ai_resource_reference for each row execute function enterprise_ai_resource_reference_guard()");
        assertNotEquals(0,shell(environment()+" bash "+targetPath+"/migrate.sh").getExitCode());
        assertEquals("0",sql("select count(*) from pg_tables where schemaname='public' and tablename='enterprise_ai_resource_executor'"));
        assertEquals("0",sql("select count(*) from pg_proc where proname in ('enterprise_ai_resource_executor_guard','enterprise_ai_current_proxy_resource_guard')"));
        assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history"));assertEquals(identity,serviceHistory());
        sql("drop trigger enterprise_ai_current_proxy_reference_owner on enterprise_ai_resource_reference");migrate();migrate();assertEquals("22",sql("select count(*) from enterprise_schema_history"));
    }
    @Test void upgradeRefusesAnUnregisteredExistingProxyInsteadOfInventingResourceOwnership() throws Exception {
        baseline(22);String incarnation=UUID.randomUUID().toString();
        sql("insert into enterprise_ai_serving_set(environment_id,proxy_incarnation,proxy_key_id,proxy_key_fingerprint) values('legacy','"+incarnation+"','historical-proxy',repeat('d',64))");
        String history=sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history");
        assertNotEquals(0,shell(environment()+" bash "+targetPath+"/migrate.sh").getExitCode());
        assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history"));
        assertEquals(incarnation,sql("select proxy_incarnation::text from enterprise_ai_serving_set where environment_id='legacy'"));
        assertEquals("0",sql("select count(*) from enterprise_ai_deployment_resource"));assertEquals("0",sql("select count(*) from enterprise_ai_resource_reference"));
        assertEquals("0",sql("select count(*) from pg_tables where schemaname='public' and tablename='enterprise_ai_resource_executor'"));
    }
    @ParameterizedTest @ValueSource(strings={"enterprise_ai_serving_proxy_target_guard","enterprise_ai_serving_complete_target_guard"})
    void proxyTargetGuardLateFailureRollsBackItsFunctionsAndResumesWithoutChangingExistingAuthority(String collision) throws Exception {
        baseline(21);String identity=serviceHistory(),history=sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history");
        sql("create trigger "+collision+" before update on enterprise_ai_serving_member for each row execute function enterprise_ai_serving_member_guard()");
        assertNotEquals(0,shell(environment()+" bash "+targetPath+"/migrate.sh").getExitCode());
        assertEquals("20",sql("select count(*) from enterprise_schema_history"));
        assertEquals("0",sql("select count(*) from pg_proc where proname in ('enterprise_ai_serving_proxy_target_guard','enterprise_ai_serving_complete_target_guard')"));
        assertEquals(identity,serviceHistory());assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history"));
        sql("drop trigger "+collision+" on enterprise_ai_serving_member");migrate();migrate();
        assertEquals("21",sql("select count(*) from enterprise_schema_history"));assertEquals(identity,serviceHistory());
        assertEquals("2",sql("select count(*) from pg_trigger where tgname in ('enterprise_ai_serving_proxy_target_guard','enterprise_ai_serving_complete_target_guard') and not tgisinternal"));
        assertEquals("0",sql("select count(*) from enterprise_ai_serving_member"));assertEquals("0",sql("select count(*) from enterprise_ai_operation"));
    }
    @ParameterizedTest @ValueSource(ints={16,17,18,19,20}) void lateDdlFailureRollsBackWholeFileAndUpgradeResumesWithoutDataReset(int target) throws Exception {
        baseline(target);String collision=switch(target){case 16->"enterprise_ai_resource_reference";case 17->"enterprise_ai_deployment_release";
            case 18->"enterprise_ai_serving_member";case 19->"enterprise_ai_deployment_service_event";default->"enterprise_ai_deployment_service_claim";};
        String identity=target==20?serviceHistory():null;
        sql("create table "+collision+"(injected boolean)");
        assertNotEquals(0,shell(environment()+" bash "+targetPath+"/migrate.sh").getExitCode());
        assertEquals(String.valueOf(target-1),sql("select count(*) from enterprise_schema_history"));
        String tables=switch(target){case 16->"'enterprise_ai_deployment_environment','enterprise_ai_deployment_claim','enterprise_ai_deployment_resource','enterprise_ai_resource_secret'";
            case 17->"'enterprise_ai_package_request','enterprise_ai_resource_route'";case 18->"'enterprise_ai_serving_set','enterprise_ai_deployment_observation'";
            case 19->"'enterprise_ai_deployment_service_identity','enterprise_ai_deployment_service_scope'";default->"'enterprise_ai_deployment_desired'";};
        assertEquals("0",sql("select count(*) from pg_tables where schemaname='public' and tablename in ("+tables+")"));
        assertEquals("1",sql("select count(*) from enterprise_ai_secret_staging_claim"));
        if(target==18) assertEquals("0",sql("select count(*) from information_schema.columns where table_name='enterprise_ai_deployment_environment' and column_name='serving_members'"));
        if(target==20) assertEquals(identity,serviceHistory());
        sql("drop table "+collision);migrate();assertEquals(String.valueOf(target),sql("select count(*) from enterprise_schema_history"));
    }
    private String serviceHistory() throws Exception {
        return sql("select row_to_json(i)::text from enterprise_ai_deployment_service_identity i")+"\n"
            +sql("select row_to_json(s)::text from enterprise_ai_deployment_service_scope s")+"\n"
            +sql("select row_to_json(e)::text from enterprise_ai_deployment_service_event e");
    }
    private String environment(){return "POSTGRES_HOST=/var/run/postgresql POSTGRES_DB="+database;}
    private static String copies(int through,String directory) {
        var command=new StringBuilder("cp");for(int version=1;version<=through;version++) command.append(" /opt/enterprise-database/migrations/V%03d__*.sql".formatted(version));
        return command.append(" ").append(directory).append("/migrations/ && ").toString();
    }
    private org.testcontainers.containers.Container.ExecResult shell(String script)throws Exception{return postgres.execInContainer("bash","-c",script);}
    private void migrate()throws Exception{var result=shell(environment()+" bash "+targetPath+"/migrate.sh");assertEquals(0,result.getExitCode(),result.getStderr());}
    private String sql(String statement)throws Exception{var result=postgres.execInContainer("psql","-X","-At","-v","ON_ERROR_STOP=1","-U","migration_test","-d",database,"-c",statement);assertEquals(0,result.getExitCode(),result.getStderr());return result.getStdout().strip();}
}
