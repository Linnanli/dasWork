package org.dromara.web.enterprise.model;

import org.junit.jupiter.api.Tag;

/** Same original check/qualification guards using V2 configuration adoption, with no collector records. */
@Tag("integration")
class NativeModelManagedConfigurationSourceIT extends NativeModelQualificationCostSourceIT {
    @Override protected boolean managedConfiguration(){return true;}
    @org.junit.jupiter.api.Test void knownRuntimeReplacementAndQuiesceInvalidateRetainedConfigurationWithoutATtl() {
        var original=json.read(jdbc.queryForObject("select serving_source::text from enterprise_ai_native_model_check_fleet_source",String.class),
            org.dromara.web.enterprise.gateway.NativeManagedConfigurationService.Observed.class);
        var admin=org.mockito.Mockito.mock(org.dromara.web.enterprise.gateway.NativeV1AdminAdapter.class);
        org.mockito.Mockito.when(admin.channelDigest()).thenReturn(original.channelDigest());
        var managed=new org.dromara.web.enterprise.gateway.NativeManagedConfigurationService(store,admin,
            org.mockito.Mockito.mock(org.dromara.web.enterprise.gateway.NativeProcessApiAdapter.class));
        var aged=new org.dromara.web.enterprise.gateway.NativeManagedConfigurationService.Observed(original.profile(),original.channelDigest(),
            original.runtimeId(),original.checkedAt().minusSeconds(600),original.adoption(),original.priceRetention(),original.credentialProof(),original.pricingDigest());
        org.junit.jupiter.api.Assertions.assertDoesNotThrow(()->managed.requireCurrent(aged));
        var replacement=new org.dromara.web.enterprise.gateway.NativeManagedConfigurationService.Observed(original.profile(),original.channelDigest(),
            java.util.UUID.randomUUID().toString(),java.time.Instant.now(),original.adoption(),original.priceRetention(),original.credentialProof(),original.pricingDigest());
        // Explicit prerequisite: a later accepted configuration journal, not a process collector or a renewed TTL.
        store.tx(()->{
            jdbc.execute("set local session_replication_role=replica");
            jdbc.update("update enterprise_ai_native_model_check_fleet_source set serving_source=?::jsonb,observed_at=?",json.write(replacement),java.sql.Timestamp.from(replacement.checkedAt()));
            return null;
        });
        org.junit.jupiter.api.Assertions.assertThrows(org.dromara.web.enterprise.EnterpriseException.class,()->managed.requireCurrent(original));
        org.junit.jupiter.api.Assertions.assertDoesNotThrow(()->managed.requireCurrent(replacement));
        store.tx(()->{
            jdbc.update("insert into enterprise_ai_native_process_quiesce(id,channel_digest,process_id,quiesce_id) values(?::uuid,?,?::uuid,?::uuid)",
                java.util.UUID.randomUUID().toString(),replacement.channelDigest(),replacement.runtimeId(),java.util.UUID.randomUUID().toString());
            return null;
        });
        org.junit.jupiter.api.Assertions.assertThrows(org.dromara.web.enterprise.EnterpriseException.class,()->managed.requireCurrent(replacement));
    }
}
