package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseException;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataAccessException;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.util.Base64;
import java.util.concurrent.CompletableFuture;

import static org.junit.jupiter.api.Assertions.*;

/** Real PG migrations/guards and Ed25519 result intake. */
@Tag("integration")
@Testcontainers
class DesktopNativeDiagnosticResultIT extends NativeDiagnosticResultFixture {
    @Test void originalSignedResultIsImmutableAndDoesNotAssertBillingOrQualification() throws Exception {
        String signature = sign(outcome);
        var receipt = service.submit(outcome.operationId(), outcome, signature);
        assertEquals(receipt, service.get(outcome.operationId()));
        assertEquals(receipt, service.submit(outcome.operationId(), outcome, signature));
        var view = service.view(outcome.operationId());
        assertEquals("PASSED", view.state()); assertEquals(7, view.sendClaimCount());
        assertEquals("UNKNOWN", view.actualUpstreamSendCount()); assertEquals("UNKNOWN", view.providerStopped());
        assertEquals("UNVERIFIED", view.costState()); assertFalse(view.productionQualified());
        assertEquals(java.util.List.of("QUALIFICATION_NOT_CONNECTED"),view.qualificationBlockedReasons());
        assertThrows(DataAccessException.class, () -> jdbc.update("delete from enterprise_ai_native_model_check_result"));
        assertThrows(DataAccessException.class, () -> jdbc.update("update enterprise_ai_native_model_check_result set signature_hash=repeat('0',64)"));
    }

    @Test void concurrentExactSubmissionsReturnOneOriginalReceipt() throws Exception {
        String signature = sign(outcome);
        var first = CompletableFuture.supplyAsync(() -> service.submit(outcome.operationId(), outcome, signature));
        var second = CompletableFuture.supplyAsync(() -> service.submit(outcome.operationId(), outcome, signature));
        assertEquals(first.join(), second.join());
        assertEquals(1, jdbc.queryForObject("select count(*) from enterprise_ai_native_model_check_result", Integer.class));
    }

    @Test void forgedSignatureAndSuccessfulCasesWithoutOriginalClaimsAreRejected() throws Exception {
        assertThrows(EnterpriseException.class, () -> service.submit(outcome.operationId(), outcome, Base64.getEncoder().encodeToString(new byte[64])));
        store.tx(() -> { jdbc.execute("set local session_replication_role=replica"); jdbc.update("delete from enterprise_ai_native_model_check_call_claim"); return null; });
        String signature = sign(outcome);
        assertThrows(EnterpriseException.class, () -> service.submit(outcome.operationId(), outcome, signature));
        assertEquals(0, jdbc.queryForObject("select count(*) from enterprise_ai_native_model_check_result", Integer.class));
    }

    @Test void expiredMainCanReadTheOriginalReceiptButCannotCreateANewOne() throws Exception {
        var receipt = service.submit(outcome.operationId(), outcome, sign(outcome));
        store.tx(() -> {
            jdbc.execute("set local session_replication_role=replica");
            jdbc.update("update enterprise_ai_execution_instance set expires_at=clock_timestamp()-interval '1 second',registered_at=clock_timestamp()-interval '10 seconds'");
            return null;
        });
        assertEquals(receipt, service.get(outcome.operationId()));
        assertEquals(receipt, service.submit(outcome.operationId(), outcome, sign(outcome)));
    }

    @Test void databaseRejectsNullIdentityAndMissingOriginalSendClaim() {
        var input = json.map(outcome); input.put("sessionRef", null);
        assertThrows(DataAccessException.class, () -> insert(json.write(input)));
        store.tx(() -> { jdbc.execute("set local session_replication_role=replica"); jdbc.update("delete from enterprise_ai_native_model_check_call_claim"); return null; });
        assertThrows(DataAccessException.class, () -> insert(json.write(outcome)));
    }

    @Test void terminalResultFenceSupportsInsertRowsWithoutAStateColumn() throws Exception {
        service.submit(outcome.operationId(), outcome, sign(outcome));
        store.tx(() -> {
            jdbc.execute("create temporary table result_fence_probe(operation_id uuid)");
            jdbc.execute("create trigger fence before insert on result_fence_probe for each row execute function enterprise_ai_native_model_check_result_closes_calls()");
            var error = assertThrows(DataAccessException.class, () -> jdbc.update("insert into result_fence_probe values(?::uuid)", outcome.operationId()));
            assertTrue(error.getMostSpecificCause().getMessage().contains("closed original call authority"));
            return null;
        });
        assertEquals(3, jdbc.queryForObject("select count(*) from pg_trigger where tgname like 'z_native_check_result_closes_%'", Integer.class));
    }

}
