package org.dromara.web.enterprise.model;

import org.junit.jupiter.api.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import java.nio.file.Path;
import java.util.*;
import java.util.concurrent.*;
import static org.junit.jupiter.api.Assertions.*;

/** Native baseline retirement and SQL admission concurrency. No runtime qualification or Provider calls. */
@Tag("integration") @Testcontainers
class ModelRetirementInvariantIT {
    private static final String PASSWORD=UUID.randomUUID().toString();
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","retirement_upgrade").withEnv("POSTGRES_USER","retirement_upgrade").withEnv("POSTGRES_PASSWORD",PASSWORD).withExposedPorts(5432)
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private String database,directory;private JdbcTemplate jdbc;
    @BeforeEach void baseline() throws Exception {
        database="retirement_"+UUID.randomUUID().toString().replace("-","");directory="/tmp/"+database;
        assertEquals(0,postgres.execInContainer("createdb","-U","retirement_upgrade",database).getExitCode());
        var result=shell("mkdir -p "+directory+"/migrations && cp /opt/enterprise-database/migrate.sh "+directory+"/ && cp /opt/enterprise-database/migrations/V*.sql "+directory+"/migrations/ && "+environment()+" bash "+directory+"/migrate.sh");
        assertEquals(0,result.getExitCode(),result.getStderr());
        jdbc=new JdbcTemplate(new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/"+database,"retirement_upgrade",PASSWORD));
        sql("""
            begin;
            insert into enterprise_ai_provider(id,name,current_config_version) values(20,'retirement-history',1);
            insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://provider.test/v1');
            insert into enterprise_ai_model(id,alias,display_name) values(100,'retirement-history','History');
            insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,config_digest,snapshot) values(100,1,20,1,repeat('a',64),'{}');
            insert into enterprise_ai_task(id,instance_id,subject_type,subject_id,created_session_ref,created_instance_id)
                values('00000000-0000-4000-8000-000000000005',1,'SERVICE','retirement-history','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000004');
            insert into enterprise_ai_generation(task_id,generation,session_ref,execution_instance_id,model_id,model_revision,policy_epoch,state)
                values('00000000-0000-4000-8000-000000000005',1,'00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000004',100,1,1,'READY');
            commit;
            """);
    }
    @Test void unresolvedGenerationBlocksRetirementWithoutManufacturingAuthority() {
        String history = sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history");
        migrate();
        migrate();
        assertEquals(history, sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history"));
        assertEquals("GENERATION_NOT_CLOSED",sql("select reason from enterprise_ai_revision_retirement_dependency where model_id=100 and revision=1"));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_model_revision set retired_at=now() where model_id=100"));
        assertEquals("t",sql("select retired_at is null from enterprise_ai_model_revision where model_id=100"));
        assertEquals("0",sql("select count(*) from enterprise_ai_operation"));
    }
    @Test void rawRetirementAndGenerationAdmissionCannotBothCommit() throws Exception {
        sql("update enterprise_ai_generation set state='CLOSED'");migrate();String task=UUID.randomUUID().toString();
        jdbc.update("insert into enterprise_ai_task(id,instance_id,subject_type,subject_id,created_session_ref,created_instance_id) values(?::uuid,1,'SERVICE','racing-admission',?::uuid,?::uuid)",task,UUID.randomUUID().toString(),UUID.randomUUID().toString());
        var start=new CountDownLatch(1);var workers=Executors.newFixedThreadPool(2);
        try {
            var retired=workers.submit(()->{start.await();try {jdbc.update("update enterprise_ai_model_revision set retired_at=now() where model_id=100");return "COMMITTED";}catch(org.springframework.dao.DataAccessException failure){return "REJECTED";}});
            var admitted=workers.submit(()->{start.await();try {jdbc.update("insert into enterprise_ai_generation(task_id,generation,session_ref,execution_instance_id,model_id,model_revision,policy_epoch,state) values(?::uuid,1,?::uuid,?::uuid,100,1,1,'READY')",task,UUID.randomUUID().toString(),UUID.randomUUID().toString());return "COMMITTED";}catch(org.springframework.dao.DataAccessException failure){return "REJECTED";}});
            start.countDown();assertEquals(Set.of("COMMITTED","REJECTED"),Set.of(retired.get(20,TimeUnit.SECONDS),admitted.get(20,TimeUnit.SECONDS)));
            boolean isRetired=jdbc.queryForObject("select retired_at is not null from enterprise_ai_model_revision where model_id=100",Boolean.class);
            assertEquals(isRetired?0:1,jdbc.queryForObject("select count(*) from enterprise_ai_generation where state<>'CLOSED'",Integer.class));
        }finally{workers.shutdownNow();}
    }
    @Test void retiredMappingCannotBeReactivatedOrAdmittedAsANewGeneration() {
        sql("update enterprise_ai_generation set state='CLOSED'");migrate();sql("update enterprise_ai_model_revision set retired_at=now() where model_id=100");
        jdbc.update("insert into enterprise_ai_price_revision(id,model_id,revision,model_revision,currency,effective_at,snapshot) values(77,100,1,1,'CNY',now(),'{}')");
        rejects(()->jdbc.update("update enterprise_ai_model set active_revision=1,active_price_revision=1 where id=100"));
        rejects(()->jdbc.update("insert into enterprise_ai_generation(task_id,generation,session_ref,execution_instance_id,model_id,model_revision,policy_epoch,state) values('00000000-0000-4000-8000-000000000005',2,?::uuid,?::uuid,100,1,1,'READY')",UUID.randomUUID().toString(),UUID.randomUUID().toString()));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_model_revision set retired_at=null where model_id=100"));
        assertEquals("1",sql("select count(*) from enterprise_ai_model_revision"));assertEquals("1",sql("select count(*) from enterprise_ai_price_revision"));
    }
    @Test void newCheckAndActivationCannotRetainARetiredPreviousMappingOrUnresolvedCleanup() {
        sql("update enterprise_ai_generation set state='CLOSED'");migrate();
        jdbc.update("insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,config_digest,snapshot) values(100,2,20,1,repeat('b',64),'{}')");
        sql("update enterprise_ai_model_revision set retired_at=now() where model_id=100 and revision=1");
        for(String state:List.of("ACCEPTED","SUCCEEDED")) {
            rejects(()->jdbc.update("""
                insert into enterprise_ai_operation(id,origin_command_id,actor_id,actor_login,actor_auth_version,origin_session_ref,
                    kind,target_type,target_id,state,phase,desired_revision,previous_revision,cleanup_state,intent)
                values(?::uuid,?,1,'retirement-fixture',1,?::uuid,?,'MODEL',100,?,'CLEANUP',2,1,?,'{}')
                """,UUID.randomUUID().toString(),UUID.randomUUID().toString(),UUID.randomUUID().toString(),"MODEL_CHECK",state,
                state.equals("SUCCEEDED")?"UNKNOWN":"NOT_REQUIRED"));
        }
        rejects(()->jdbc.update("""
            insert into enterprise_ai_operation(id,origin_command_id,actor_id,actor_login,actor_auth_version,origin_session_ref,
                kind,target_type,target_id,state,phase,desired_revision,previous_revision,cleanup_state,intent)
            values(?::uuid,?,1,'retirement-fixture',1,?::uuid,'MODEL_ACTIVATE','MODEL',100,'ACCEPTED','COMMITTING',2,1,'NOT_REQUIRED','{}')
            """,UUID.randomUUID().toString(),UUID.randomUUID().toString(),UUID.randomUUID().toString()));
        assertEquals("0",sql("select count(*) from enterprise_ai_operation"));
        assertEquals("2",sql("select count(*) from enterprise_ai_model_revision"));
    }
    private void rejects(Runnable action){var rejected=assertThrows(org.springframework.dao.DataAccessException.class,action::run);assertTrue(rejected.getMessage().contains("retired or retiring mapping"),rejected.getMessage());}
    private String environment(){return "POSTGRES_HOST=/var/run/postgresql POSTGRES_DB="+database;}
    private void migrate(){var result=shell(environment()+" bash "+directory+"/migrate.sh");assertEquals(0,result.getExitCode(),result.getStderr());}
    private org.testcontainers.containers.Container.ExecResult shell(String command){try{return postgres.execInContainer("bash","-c",command);}catch(Exception failure){throw new IllegalStateException(failure);}}
    private String sql(String statement){try{var result=postgres.execInContainer("psql","-X","-At","-v","ON_ERROR_STOP=1","-U","retirement_upgrade","-d",database,"-c",statement);assertEquals(0,result.getExitCode(),result.getStderr());return result.getStdout().strip();}catch(Exception failure){throw new IllegalStateException(failure);}}
}
