package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.junit.jupiter.api.*;
import org.springframework.dao.DataAccessException;
import org.testcontainers.junit.jupiter.Testcontainers;
import java.security.*;
import java.time.Instant;
import java.time.format.DateTimeFormatter;
import java.util.Base64;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Actual PostgreSQL guards and signed readiness intake; a Main's local probe is an explicit fixture here. */
@Tag("integration")
@Testcontainers
class NativeDiagnosticReadinessIT extends NativeDiagnosticResultFixture {
    private NativeDiagnosticReadinessService readiness;
    private EnterpriseActor web;
    private KeyPair readyKey;
    private String enterprise;
    private static final DateTimeFormatter TIME=DateTimeFormatter.ofPattern("uuuu-MM-dd'T'HH:mm:ss.SSS'Z'").withZone(java.time.ZoneOffset.UTC);

    @BeforeEach void ready() throws Exception {
        readyKey=KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
        enterprise=jdbc.queryForObject("select public_id::text from enterprise_ai_desktop_identity where instance_id=1",String.class);
        store.tx(()->{jdbc.execute("set local session_replication_role=replica");jdbc.update("update enterprise_ai_execution_instance set public_key=? where id=?::uuid",
            Base64.getEncoder().encodeToString(readyKey.getPublic().getEncoded()),outcome.executionInstanceId());return null;});
        var sessions=mock(EnterpriseSessions.class);
        var desktop=new EnterpriseActor(1,"result.admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP);
        web=new EnterpriseActor(1,"result.admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
        var origin=new EnterpriseSessions.DesktopOrigin(outcome.sessionRef(),enterprise,1,1,EnterpriseActor.NORMAL,Instant.now().plusSeconds(120));
        when(sessions.requireDesktop()).thenReturn(desktop);when(sessions.desktopOriginReference()).thenReturn(outcome.sessionRef());
        when(sessions.requireDesktopOrigin(1,1,outcome.sessionRef())).thenReturn(origin);
        when(sessions.requireDesktopOriginCommit(1,1,outcome.sessionRef())).thenReturn(origin);
        readiness=new NativeDiagnosticReadinessService(store,sessions,json);
    }

    @Test void signedCurrentReadinessIsObservedAndExactReplayDoesNotRenewIt() throws Exception {
        var value=value(1,"READY");var receipt=readiness.submit(value,signature(value));
        var source=readiness.observe(web);
        assertEquals(value.id(),source.id());assertEquals(value.executionInstanceId(),source.executionInstanceId());
        store.tx(()->{readiness.requireCurrentCommit(web,source);return null;});
        var retry=readiness.submit(value,signature(value));
        assertEquals(receipt.id(),retry.id());assertEquals(Instant.parse(receipt.expiresAt()),Instant.parse(retry.expiresAt()));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_diagnostic_readiness",Integer.class));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_activation_receipt",Integer.class));
        assertThrows(IllegalStateException.class,()->readiness.requireCurrentCommit(web,source));
        assertThrows(DataAccessException.class,()->jdbc.update("delete from enterprise_ai_native_diagnostic_readiness"));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_native_diagnostic_readiness set state='UNAVAILABLE'"));
    }

    @Test void newerUnavailabilityClosesOldReadyAndAnOldRetryCannotRestoreIt() throws Exception {
        var first=value(1,"READY");readiness.submit(first,signature(first));var old=readiness.observe(web);
        var next=value(2,"UNAVAILABLE");readiness.submit(next,signature(next));
        assertThrows(EnterpriseException.class,()->readiness.observe(web));
        assertThrows(EnterpriseException.class,()->store.tx(()->{readiness.requireCurrentCommit(web,old);return null;}));
        readiness.submit(first,signature(first));
        assertThrows(EnterpriseException.class,()->readiness.observe(web));
        var recovered=value(3,"READY");readiness.submit(recovered,signature(recovered));
        assertEquals(recovered.id(),readiness.observe(web).id());
        var reordered=value(2,"READY");
        assertThrows(EnterpriseException.class,()->readiness.submit(reordered,signature(reordered)));
    }

    @Test void forgedStaleWrongSuiteAndMismatchedSessionCannotPublish() throws Exception {
        var value=value(1,"READY");
        assertThrows(EnterpriseException.class,()->readiness.submit(value,Base64.getEncoder().encodeToString(new byte[64])));
        var stale=new NativeDiagnosticReadinessObservation(1,value.profile(),value.id(),value.executionInstanceId(),value.sessionRef(),
            enterprise,"1",value.suiteId(),value.suiteVersion(),"READY",TIME.format(Instant.now().minusSeconds(20)),value.expiresAt());
        assertThrows(EnterpriseException.class,()->readiness.submit(stale,signature(stale)));
        var wrong=new NativeDiagnosticReadinessObservation(1,value.profile(),value.id(),value.executionInstanceId(),UUID.randomUUID().toString(),
            enterprise,"1",value.suiteId(),value.suiteVersion(),"READY",value.observedAt(),value.expiresAt());
        assertThrows(EnterpriseException.class,()->readiness.submit(wrong,signature(wrong)));
        var changed=json.map(value);changed.put("suiteVersion","2");
        assertThrows(EnterpriseException.class,()->json.read(json.write(changed),NativeDiagnosticReadinessObservation.class).payload());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_diagnostic_readiness",Integer.class));
    }

    @Test void revocationExpiryAndOtherActorCannotReuseAnObservation() throws Exception {
        var value=value(1,"READY");readiness.submit(value,signature(value));var source=readiness.observe(web);
        var changedAuth=new EnterpriseActor(1,"result.admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,2,EnterpriseActor.WEB);
        assertThrows(EnterpriseException.class,()->readiness.observe(changedAuth));
        store.tx(()->{jdbc.execute("set local session_replication_role=replica");
            jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",value.sessionRef());return null;});
        assertThrows(EnterpriseException.class,()->readiness.observe(web));
        assertThrows(EnterpriseException.class,()->store.tx(()->{readiness.requireCurrentCommit(web,source);return null;}));
        store.tx(()->{jdbc.execute("set local session_replication_role=replica");
            jdbc.update("update enterprise_ai_desktop_session set revoked_at=null where ref=?::uuid",value.sessionRef());
            jdbc.update("update enterprise_ai_native_diagnostic_readiness set observed_at=clock_timestamp()-interval '30 seconds',expires_at=clock_timestamp()-interval '1 second'");return null;});
        assertThrows(EnterpriseException.class,()->readiness.observe(web));
    }

    private NativeDiagnosticReadinessObservation value(int sequence,String state) {
        Instant now=Instant.now();
        return new NativeDiagnosticReadinessObservation(1,NativeDiagnosticReadinessObservation.PROFILE,UUID.randomUUID().toString(),
            outcome.executionInstanceId(),outcome.sessionRef(),enterprise,Integer.toString(sequence),NativeModelDiagnosticSuite.ID,
            NativeModelDiagnosticSuite.VERSION,state,TIME.format(now),TIME.format(now.plusSeconds(60)));
    }
    private String signature(NativeDiagnosticReadinessObservation value) throws Exception {
        var signer=Signature.getInstance("Ed25519");signer.initSign(readyKey.getPrivate());signer.update(value.payload());
        return Base64.getEncoder().encodeToString(signer.sign());
    }
}
