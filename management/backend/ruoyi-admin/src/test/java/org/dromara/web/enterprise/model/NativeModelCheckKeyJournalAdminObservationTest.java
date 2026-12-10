package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseStore;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Supplier;

import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class NativeModelCheckKeyJournalAdminObservationTest {
    private final String operationId = UUID.randomUUID().toString();
    private final String sessionRef = UUID.randomUUID().toString();
    private final EnterpriseActor actor = new EnterpriseActor(1, "admin", EnterpriseActor.ADMIN,
        EnterpriseActor.NORMAL, 1, EnterpriseActor.WEB);
    private final EnterpriseStore store = mock(EnterpriseStore.class);
    private final JdbcTemplate jdbc = mock(JdbcTemplate.class);
    private final NativeModelCheckIntentRepository intents = mock(NativeModelCheckIntentRepository.class);
    private final EnterpriseSessions sessions = mock(EnterpriseSessions.class);

    @Test void currentAdminIsCheckedBeforeAnyObservationInsert() {
        prepare();
        journal().observeAsAdmin(actor, sessionRef, operationId, Optional.empty());
        var order = inOrder(store, sessions, jdbc);
        order.verify(store).requireCurrentActor(actor);
        order.verify(sessions).requireAiOriginCommit(actor.userId(), actor.authVersion(), sessionRef);
        order.verify(jdbc).update(contains("insert into enterprise_ai_native_model_check_key_observation"),
            anyString(), eq(operationId), eq("MISSING"), isNull(), isNull(), isNull());
    }

    @Test void revokedAdminCannotAppendUnknownEvenAfterNativeReadFails() {
        prepare();
        doThrow(new EnterpriseException("FORBIDDEN", 403, "revoked")).when(store).requireCurrentActor(actor);
        assertThrows(EnterpriseException.class, () -> journal().observeUnknownAsAdmin(actor, sessionRef, operationId));
        verify(jdbc, never()).update(contains("insert into enterprise_ai_native_model_check_key_observation"),
            anyString(), anyString(), anyString(), any(), any(), any());
    }

    @Test void logoutCommittedBeforeObservationTransactionPreventsInsert() {
        prepare();
        doThrow(new EnterpriseException("UNAUTHORIZED", 401, "logged out")).when(sessions)
            .requireAiOriginCommit(actor.userId(), actor.authVersion(), sessionRef);
        assertThrows(EnterpriseException.class,
            () -> journal().observeUnknownAsAdmin(actor, sessionRef, operationId));
        verify(jdbc, never()).update(contains("insert into enterprise_ai_native_model_check_key_observation"),
            anyString(), anyString(), anyString(), any(), any(), any());
    }

    private void prepare() {
        when(store.jdbc()).thenReturn(jdbc);
        when(store.tx(any())).thenAnswer(call -> ((Supplier<?>) call.getArgument(0)).get());
        when(jdbc.queryForList(contains("enterprise_ai_operation where id"), eq(operationId)))
            .thenReturn(List.of(Map.of("id", operationId)));
        when(jdbc.queryForList(contains("enterprise_ai_native_model_check_key_claim"), eq(operationId)))
            .thenReturn(List.of(Map.of("1", 1)));
        var plan = mock(NativeModelCheckIntentRepository.Plan.class);
        when(intents.get(operationId)).thenReturn(plan);
    }

    private NativeModelCheckKeyJournal journal() {
        return new NativeModelCheckKeyJournal(store, sessions, intents);
    }
}
