package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.gateway.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.dao.DataAccessException;

import java.math.BigDecimal;
import java.nio.file.*;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Real original-source SQL guards, pinned review and production qualification; native process/report prerequisites are explicit fixtures. */
@Tag("integration")
class NativeModelQualificationCostSourceIT extends NativeDiagnosticResultFixture {
    @BeforeAll static void jsonContext() {
        var beans=new org.springframework.beans.factory.support.DefaultListableBeanFactory();
        beans.registerSingleton("jsonMapper",tools.jackson.databind.json.JsonMapper.builder().build());
        new cn.hutool.extra.spring.SpringUtil().postProcessBeanFactory(beans);
    }
    @TempDir Path directory;
    private NativeModelQualificationCostSource costs;
    private NativeModelQualificationFleetSource fleet;
    private NativeDirectIngressService ingress;
    private NativeModelDiagnosticPreflightService.Inspection inspection;
    private Map<String,Object> reviewDocument;
    private NativeV1AdminAdapter managedAdmin;
    protected boolean managedConfiguration(){return false;}

    @Override protected void beforeKeyFixtures() {
        try {
            // Prepare catalog/credential prerequisites before the base fixture creates its Key/call records.
            String credential=UUID.randomUUID().toString(),command=UUID.randomUUID().toString(),origin=UUID.randomUUID().toString();
            jdbc.update("insert into enterprise_ai_provider(id,name,state,current_config_version) values(20,'cost-fixture','ENABLED',1)");
            jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://offline-contract.invalid/v1')");
            jdbc.update("insert into enterprise_ai_model(id,alias,display_name) values(100,'cost-fixture','Cost fixture')");
            var mapping=new AiCatalogContracts.ModelRevisionSnapshot("100","1","20","1","1","fixture","fixture",List.of("text"),
                4096L,1024L,List.of(),"c".repeat(64),List.of(),null);
            jdbc.update("insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,config_digest,snapshot) values(100,1,20,1,repeat('c',64),?::jsonb)",json.write(mapping));
            jdbc.update("insert into enterprise_ai_price_revision(id,model_id,revision,model_revision,currency,effective_at,cost_source,snapshot) values(100,100,1,1,'CNY',now()-interval '1 minute','LITELLM_NATIVE',?::jsonb)",
                json.write(Map.of("missingFields",List.of("NATIVE_CNY_SOURCE_UNVERIFIED","NATIVE_EFFECTIVE_COST_FREEZE_UNVERIFIED"))));
            var pricing=Map.<String,Object>of("input_cost_per_token",new BigDecimal("0.000001"),"output_cost_per_token",new BigDecimal("0.000002"));
            var cost=new NativeWorkerChannelService.CostExpectation("e".repeat(64),pricing);
            String deployment=jdbc.queryForObject("select deployment_id::text from enterprise_ai_native_model_check_intent where operation_id=?::uuid",String.class,outcome.operationId());
            jdbc.update("""
                insert into enterprise_ai_native_model_revision(model_id,model_revision,price_revision,deployment_id,route,cost_catalog_id,
                    cost_catalog_version,cost_catalog_digest,effective_cost_digest,effective_cost_snapshot,currency)
                values(100,1,1,?::uuid,'dw-model-100-r1-p1',?,?,?,repeat('e',64),?::jsonb,'CNY')
                """,deployment,NativeCostSchema.CATALOG_ID,NativeCostSchema.CATALOG_VERSION,NativeCostSchema.CATALOG_SHA256,json.write(cost.pricing()));
            jdbc.update("""
                insert into enterprise_ai_operation(id,origin_command_id,actor_id,actor_login,actor_auth_version,origin_session_ref,
                    kind,target_type,target_id,state,phase,intent) values(?::uuid,?,1,'result.admin',1,?::uuid,'CREDENTIAL_REPLACE','PROVIDER',20,'SUCCEEDED','COMMITTING','{}')
                """,credential,command,origin);
            jdbc.update("""
                insert into enterprise_ai_native_provider_credential(operation_id,origin_command_id,actor_id,provider_id,credential_version,
                    provider_config_version,expected_provider_version,preview_id,field_plan,content_hmac,content_key_id,content_algorithm,
                    content_canonical_version,send_state,send_claim,sender_command_id,sender_actor_id,sender_session_ref,claimed_at,write_ack_at)
                values(?::uuid,?,1,20,1,1,1,?::uuid,'[{"name":"apiKey","action":"REPLACE"}]',repeat('c',64),'fixture','HMAC_SHA256',
                    'NATIVE_SECRET_CONTENT_V1','SEND_CLAIMED',?::uuid,?,1,?::uuid,now(),now())
                """,credential,command,UUID.randomUUID(),UUID.randomUUID(),command,origin);
            jdbc.update("insert into enterprise_ai_native_model_credential(model_id,model_revision,price_revision,provider_id,credential_version,credential_operation_id) values(100,1,1,20,1,?::uuid)",credential);
            jdbc.update("update enterprise_ai_native_model_check_intent set qualification_binding=enterprise_ai_native_model_business_binding(model_id,model_revision,price_revision) where operation_id=?::uuid",outcome.operationId());
            jdbc.update("update enterprise_ai_operation set state='ACCEPTED' where id=?::uuid",outcome.operationId());

            Instant now=Instant.now(),until=now.plusSeconds(3600);
            String enterprise=jdbc.queryForObject("select public_id::text from enterprise_ai_desktop_identity where instance_id=1",String.class);
            reviewDocument=new LinkedHashMap<>(Map.of("schemaVersion",1,"kind",NativeCnyPriceSource.KIND,"enterpriseId",enterprise,
                "revision","synthetic-v1","issuedAt",now.minusSeconds(60).toString(),"validUntil",until.toString(),
                "prices",List.of(new NativeCnyPriceSource.Entry("100","1","1","c".repeat(64),cost.effectiveCostDigest(),
                    NativeCostSchema.pricingDigest(cost.pricing()),List.of("f".repeat(64)),"CNY",NativeCnyPriceSource.COVERAGE))));
            Path file=Files.writeString(directory.resolve("review.json"),json.write(reviewDocument));
            String pin=HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(file)));
            var review=NativeCnyPriceSource.load(file.toString(),pin,json);
            var currency=new NativeCnyPriceSource.Source(pin,0,enterprise,"100","1","1","c".repeat(64),cost.effectiveCostDigest(),
                NativeCostSchema.pricingDigest(cost.pricing()),until);
            var worker=new NativeWorkerIdentityService.Match(UUID.randomUUID().toString(),"a".repeat(64),UUID.randomUUID().toString(),
                "b".repeat(64),UUID.randomUUID().toString(),UUID.randomUUID().toString(),999,1,222,333,now,"UNVERIFIED");
            var retained=new NativeWorkerChannelService.ModelObserved(new NativeWorkerChannelService.Observed("a".repeat(64),"b".repeat(64),now,List.of(worker),"UNVERIFIED"),
                List.of(new NativeProcessApiAdapter.ModelAdoption(deployment,"dw-model-100-r1-p1",NativeV1Contracts.VERSION,"100","1","1",cost.effectiveCostDigest())),
                List.of(NativeProcessApiAdapter.PriceRetention.expected()));
            var view=new NativeModelCatalogContracts.DiagnosticPreflight(NativeV1Contracts.VERSION,NativeV1Contracts.ExecutionBackend.LITELLM_DB_API,
                "100","1","1","c".repeat(64),cost.effectiveCostDigest(),now.toString(),null,null,"READY",List.of());
            if(managedConfiguration()) {
                jdbc.execute("truncate enterprise_ai_native_fleet_observation cascade");
                managedAdmin=mock(NativeV1AdminAdapter.class);when(managedAdmin.channelDigest()).thenReturn("a".repeat(64));
                var managed=new NativeManagedConfigurationService(store,managedAdmin,mock(NativeProcessApiAdapter.class));
                var source=new NativeManagedConfigurationService.Observed(NativeManagedConfigurationService.PROFILE,"a".repeat(64),worker.processId(),now,
                    retained.adoptions().getFirst(),NativeProcessApiAdapter.PriceRetention.expected(),
                    new org.dromara.web.enterprise.credential.NativeSecretContentHmac.Stamp("c".repeat(64),"fixture","HMAC_SHA256","NATIVE_SECRET_CONTENT_V1"),NativeCostSchema.pricingDigest(cost.pricing()));
                inspection=new NativeModelDiagnosticPreflightService.Inspection(view,null,null,cost,currency,null,null,source);
                costs=new NativeModelQualificationCostSource(store,json,List.of(review),List.of(managed));
                fleet=new NativeModelQualificationFleetSource(store,json,List.of(),List.of(managed));
            } else {
            // Route authority is explicitly mocked here. Signed route/PID parsing is tested by NativeFleetObservationIT.
            String capture=UUID.randomUUID().toString(),parent=UUID.randomUUID().toString();
            jdbc.update("""
                insert into enterprise_ai_native_fleet_observation(capture_id,enterprise_id,environment,manifest_revision,
                    manifest_sha256,trust_sha256,collector_id,public_key_sha256,snapshot_sha256,signature,snapshot_bytes,
                    scope,observation_complete,started_at,finished_at,usable_until,host_ids)
                values(?::uuid,?::uuid,'cost-fleet-fixture',1,repeat('a',64),repeat('b',64),'fixture',repeat('c',64),repeat('d',64),?,?,'HOST_CONTAINER_METADATA_ONLY',true,
                    ?::timestamptz,?::timestamptz,?::timestamptz,array[?::uuid])
                """,parent,enterprise,new byte[64],"{}".getBytes(java.nio.charset.StandardCharsets.UTF_8),
                now.minusSeconds(3).toString(),now.minusSeconds(2).toString(),now.plusSeconds(120).toString(),worker.hostId());
            jdbc.update("""
                insert into enterprise_ai_native_direct_ingress(capture_id,source_capture_id,enterprise_id,manifest_sha256,trust_sha256,
                    route_sha256,collector_id,public_key_sha256,ingress_sha256,signature,observation_bytes,started_at,finished_at,usable_until)
                values(?::uuid,?::uuid,?::uuid,repeat('a',64),repeat('b',64),repeat('d',64),'fixture',repeat('c',64),repeat('e',64),?, ?,?::timestamptz,?::timestamptz,?::timestamptz)
                """,capture,parent,enterprise,new byte[64],"{}".getBytes(java.nio.charset.StandardCharsets.UTF_8),now.minusSeconds(1).toString(),now.toString(),now.plusSeconds(60).toString());
            var serving=new NativeDirectIngressService.Source(capture,"e".repeat(64),"d".repeat(64),worker,now,now.plusSeconds(60));
            ingress=mock(NativeDirectIngressService.class);
            fleet=new NativeModelQualificationFleetSource(store,json,List.of(ingress));
            inspection=new NativeModelDiagnosticPreflightService.Inspection(view,null,null,cost,currency,retained,serving);
            costs=new NativeModelQualificationCostSource(store,json,List.of(review));
            }
            // The new source insert itself uses all production triggers, including the original acceptance/TTL checks.
            jdbc.execute("set local session_replication_role=origin");
            costs.recordCommit(outcome.operationId(),inspection);
            fleet.recordCommit(outcome.operationId(),inspection);
            jdbc.execute("set local session_replication_role=replica");
            jdbc.update("update enterprise_ai_operation set state='RUNNING' where id=?::uuid",outcome.operationId());
        }catch(Exception failure){throw new IllegalStateException(failure);}
    }

    @BeforeEach void completeOriginalReport() throws Exception {
        service.submit(outcome.operationId(),outcome,sign(outcome));
        store.tx(()->{
            // Post-report cleanup is an explicit prerequisite fixture, not native fee or serving-fleet evidence.
            jdbc.execute("set local session_replication_role=replica");
            jdbc.update("update enterprise_ai_operation set state='SUCCEEDED',cleanup_state='CONFIRMED' where id=?::uuid",outcome.operationId());
            jdbc.update("""
                insert into enterprise_ai_native_model_check_key_claim(operation_id,send_claim,sender_event_id,sender_worker_id,
                    sender_fence,sender_operation_version,sender_command_id,sender_actor_id,sender_auth_version,sender_session_ref)
                select a.operation_id,a.send_claim,?::uuid,?::uuid,1,1,o.origin_command_id,1,1,o.origin_session_ref
                from enterprise_ai_native_model_check_key_ack a join enterprise_ai_operation o on o.id=a.operation_id
                where a.operation_id=?::uuid
                """,UUID.randomUUID(),UUID.randomUUID(),outcome.operationId());
            return null;
        });
        jdbc.update("insert into enterprise_ai_native_model_check_key_observation(id,operation_id,visibility) values(?::uuid,?::uuid,'MISSING')",
            UUID.randomUUID(),outcome.operationId());
    }

    @Test void originalCostSourceResolvesHistoricalCostGapsWithoutGrantingFleetOrFees() {
        assertTrue(costs.evaluate(check()).verified());
        var qualification=new NativeModelQualificationService(store,json,List.of(costs));
        assertEquals(Set.of("NATIVE_QUALIFICATION_FLEET_SOURCE_UNAVAILABLE"),
            new HashSet<>(qualification.blockedReasons(check().binding(),outcome.checkId())));
        assertTrue(jdbc.queryForObject("select snapshot::text from enterprise_ai_price_revision where model_id=100",String.class)
            .contains("NATIVE_CNY_SOURCE_UNVERIFIED"));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_check_cost_source",Integer.class));
    }

    @Test void anotherCheckReportDigestOrBindingCannotBorrowTheRetainedSource() {
        var original=check();
        for(var changed:List.of(new NativeModelQualificationEvidence.Check(original.binding(),UUID.randomUUID().toString(),
            original.operationId(),original.effectiveCostDigest(),original.reportPayloadSha256()),
            new NativeModelQualificationEvidence.Check(original.binding(),original.checkId(),original.operationId(),"0".repeat(64),original.reportPayloadSha256()),
            new NativeModelQualificationEvidence.Check(original.binding(),original.checkId(),original.operationId(),original.effectiveCostDigest(),"0".repeat(64))))
            assertFalse(costs.evaluate(changed).verified());
        jdbc.update("update enterprise_ai_provider set disable_epoch=disable_epoch+1,version=version+1 where id=20");
        assertFalse(costs.evaluate(original).verified());
    }

    @Test void absentOrReplacedDeploymentReviewInvalidatesTheOriginalCostSource() throws Exception {
        assertFalse(new NativeModelQualificationCostSource(store,json,List.of()).evaluate(check()).verified());
        assertFalse(new NativeModelQualificationCostSource(store,json,List.of(NativeCnyPriceSource.load("","",json))).evaluate(check()).verified());
        reviewDocument.put("revision","synthetic-v2");
        Path file=Files.writeString(directory.resolve("replaced.json"),json.write(reviewDocument));
        String pin=HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(file)));
        var replaced=new NativeModelQualificationCostSource(store,json,List.of(NativeCnyPriceSource.load(file.toString(),pin,json)));
        assertFalse(replaced.evaluate(check()).verified());
    }

    @Test void actualPriceDriftAndUnrelatedMissingFieldsRemainBlocked() {
        store.tx(()->{jdbc.execute("set local session_replication_role=replica");
            jdbc.update("update enterprise_ai_native_model_revision set effective_cost_snapshot='{\"input_cost_per_token\":0.9}' where model_id=100");return null;});
        assertFalse(costs.evaluate(check()).verified());
        assertTrue(new NativeModelQualificationService(store,json,List.of(costs)).blockedReasons(check().binding(),outcome.checkId()).contains("PRICE_INCOMPLETE"));
    }

    @Test void aValidCostSourceDoesNotResolveOtherMissingPriceFields() {
        store.tx(()->{jdbc.execute("set local session_replication_role=replica");
            jdbc.update("update enterprise_ai_price_revision set snapshot='{\"missingFields\":[\"NATIVE_CNY_SOURCE_UNVERIFIED\",\"OTHER_PRICE_GAP\"]}' where model_id=100");return null;});
        assertTrue(costs.evaluate(check()).verified());
        assertTrue(new NativeModelQualificationService(store,json,List.of(costs)).blockedReasons(check().binding(),outcome.checkId()).contains("PRICE_INCOMPLETE"));
    }

    @Test void retainedSourcesAreImmutableAndCannotBeBackfilledAfterKeyIssuance() {
        assertThrows(IllegalStateException.class,()->costs.recordCommit(outcome.operationId(),inspection));
        assertThrows(DataAccessException.class,()->store.tx(()->{costs.recordCommit(outcome.operationId(),inspection);return null;}));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_native_model_check_cost_source set config_digest=repeat('0',64)"));
        assertThrows(DataAccessException.class,()->jdbc.update("delete from enterprise_ai_native_model_check_cost_source"));
        assertTrue(costs.evaluate(check()).verified());
    }

    @Test void originalFleetSourceRequiresCurrentOriginalProcessAndStillDoesNotGrantFees() {
        assertTrue(fleet.evaluate(check()).verified());
        if(managedConfiguration()) {
            assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_direct_ingress",Integer.class));
            assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_fleet_observation",Integer.class));
            assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_check_fleet_source where capture_id is null and contract_version='NATIVE_MANAGED_CONFIGURATION_V2'",Integer.class));
        } else {
            verify(ingress).requireCurrentCommit(inspection.servingSource());
            verify(ingress).requireConfirmedConfiguration(inspection.servingSource());
        }
        assertEquals(Set.of(),new HashSet<>(
            new NativeModelQualificationService(store,json,List.of(costs,fleet)).blockedReasons(check().binding(),outcome.checkId())));
        if(managedConfiguration())when(managedAdmin.channelDigest()).thenReturn("b".repeat(64));
        else doThrow(new IllegalStateException("fixture current route unavailable")).when(ingress).requireConfirmedConfiguration(any());
        assertFalse(fleet.evaluate(check()).verified());
    }

    @Test void unrelatedReportOrChangedBusinessBindingCannotBorrowOriginalFleetSource() {
        var original=check();
        for(var changed:List.of(new NativeModelQualificationEvidence.Check(original.binding(),UUID.randomUUID().toString(),
            original.operationId(),original.effectiveCostDigest(),original.reportPayloadSha256()),
            new NativeModelQualificationEvidence.Check(original.binding(),original.checkId(),original.operationId(),"0".repeat(64),original.reportPayloadSha256()),
            new NativeModelQualificationEvidence.Check(original.binding(),original.checkId(),original.operationId(),original.effectiveCostDigest(),"0".repeat(64))))
            assertFalse(fleet.evaluate(changed).verified());
        jdbc.update("update enterprise_ai_provider set disable_epoch=disable_epoch+1,version=version+1 where id=20");
        assertFalse(fleet.evaluate(original).verified());
    }

    @Test void originalFleetSourceCannotBeMutatedDeletedOrBackfilled() {
        assertThrows(IllegalStateException.class,()->fleet.recordCommit(outcome.operationId(),inspection));
        assertThrows(DataAccessException.class,()->store.tx(()->{fleet.recordCommit(outcome.operationId(),inspection);return null;}));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_native_model_check_fleet_source set serving_source='{}'"));
        assertThrows(DataAccessException.class,()->jdbc.update("delete from enterprise_ai_native_model_check_fleet_source"));
        assertTrue(fleet.evaluate(check()).verified());
    }

    protected NativeModelQualificationEvidence.Check check() {
        var row=jdbc.queryForMap("select qualification_binding,effective_cost_digest from enterprise_ai_native_model_check_intent where operation_id=?::uuid",outcome.operationId());
        String hash=jdbc.queryForObject("select payload_sha256 from enterprise_ai_native_model_check_result where operation_id=?::uuid",String.class,outcome.operationId());
        return new NativeModelQualificationEvidence.Check(json.read(row.get("qualification_binding").toString(),AiModelQualification.Binding.class),
            outcome.checkId(),outcome.operationId(),row.get("effective_cost_digest").toString(),hash);
    }
}
