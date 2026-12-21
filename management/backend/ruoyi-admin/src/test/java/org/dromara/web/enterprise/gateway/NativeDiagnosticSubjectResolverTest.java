package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import tools.jackson.databind.json.JsonMapper;

import java.math.BigDecimal;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;

import static org.dromara.web.enterprise.gateway.NativeV1Contracts.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class NativeDiagnosticSubjectResolverTest {
    private static final AiJson JSON=new AiJson(JsonMapper.builder().build());
    @TempDir Path directory;

    @Test void currentBusinessPathAndNativeIdentityAreRequiredBeforeReturningABinding() throws Exception {
        var store=mock(EnterpriseStore.class);var jdbc=mock(JdbcTemplate.class);
        var subjects=mock(NativeSubjectService.class);var api=mock(NativeV1AdminAdapter.class);
        when(store.jdbc()).thenReturn(jdbc);
        when(store.tx(any())).thenAnswer(invocation->((Supplier<?>)invocation.getArgument(0)).get());
        when(store.lockInstance()).thenReturn(Map.of("state","READY","organization_version",2L));
        when(store.rootDepartmentId()).thenReturn(1L);
        when(jdbc.queryForMap("select policy_epoch,organization_version from enterprise_ai_control_state where instance_id=1 for update"))
            .thenReturn(Map.of("policy_epoch",4L,"organization_version",2L));
        when(jdbc.queryForList(eq("select parent_id,status,del_flag from sys_dept where dept_id=?"),eq(42L)))
            .thenReturn(List.of(Map.of("parent_id",1L,"status","0","del_flag","0")));
        when(jdbc.queryForList(eq("select parent_id,status,del_flag from sys_dept where dept_id=?"),eq(1L)))
            .thenReturn(List.of(Map.of("parent_id",0L,"status","0","del_flag","0")));
        when(jdbc.queryForObject(contains("select count(*) from enterprise_ai_native_subject"),eq(Integer.class),
            eq("dw-diagnostic-user-fixed"),eq("dw-diagnostic-team-fixed"),eq("dw-diagnostic-user-fixed"),eq("dw-diagnostic-team-fixed"))).thenReturn(0);
        var organization=mapping(Subject.ORGANIZATION,"1","dw-org","dw-org","b-org",null);
        var root=mapping(Subject.DEPARTMENT,"1","dw-root","dw-org","b-root","dw-team-root");
        var leaf=mapping(Subject.DEPARTMENT,"42","dw-leaf","dw-org","b-leaf","dw-team-leaf");
        when(subjects.verified(Subject.ORGANIZATION,1L)).thenReturn(organization);
        when(subjects.verified(Subject.DEPARTMENT,1L)).thenReturn(root);
        when(subjects.verified(Subject.DEPARTMENT,42L)).thenReturn(leaf);
        for(var mapping:List.of(organization,root,leaf))
            when(api.observeBudget(mapping.subject(),mapping.nativeId())).thenReturn(new NativeV1AdminAdapter.BudgetObservation(
                mapping.subject(),mapping.nativeId(),mapping.budgetId(),new BigDecimal("100"),
                nextReset(Instant.now()),"1mo",BigDecimal.ZERO,Presence.KNOWN,Instant.now()));
        when(jdbc.queryForList(contains("from enterprise_ai_native_budget_control"),anyString())).thenAnswer(call->
            List.of(Map.of("version",1L)));
        var resolver=new NativeDiagnosticSubjectResolver(store,subjects,api,pin());
        var result=resolver.resolve();
        assertEquals("dw-diagnostic-user-fixed",result.binding().userId());
        assertEquals("dw-diagnostic-team-fixed",result.binding().teamId());
        assertEquals(List.of("dw-root","dw-leaf"),result.binding().ancestorTags());
        assertEquals(2L,result.binding().organizationVersion());assertEquals(4L,result.binding().policyEpoch());
        assertEquals(new BigDecimal("1.00"),result.maxCheckBudgetCny());
        assertTrue(result.budgetPathVerified());
        assertEquals(3,result.budgetControls().size());
        var advancedControls=new java.util.ArrayList<>(result.budgetControls());
        advancedControls.set(2,new NativeDiagnosticSubjectResolver.BudgetControl(leaf.id(),"2",null));
        assertNotEquals(result.budgetPathSha256(),new NativeDiagnosticSubjectResolver.Resolution(result.binding(),
            result.maxCheckBudgetCny(),result.sourceSha256(),result.budgetSubjects(),advancedControls).budgetPathSha256());
        assertTrue(result.budgetPathSha256().matches("[0-9a-f]{64}"));
        assertNotEquals(result.budgetPathSha256(),new NativeDiagnosticSubjectResolver.Resolution(
            result.binding(),result.maxCheckBudgetCny(),result.sourceSha256(),List.of(organization,root,
                mapping(Subject.DEPARTMENT,"42","dw-leaf","dw-org","b-leaf-new","dw-team-leaf")))
            .budgetPathSha256());
        verify(api).verifyDiagnosticUser("dw-diagnostic-user-fixed","dw-org","dw-diagnostic-team-fixed");
        verify(api).verifyTeam("dw-diagnostic-team-fixed","dw-org");
        assertThrows(IllegalStateException.class,()->resolver.requireCurrentSnapshot(result));
        TransactionSynchronizationManager.setActualTransactionActive(true);
        try {
            assertDoesNotThrow(()->resolver.requireCurrentSnapshot(result));
            when(subjects.verified(Subject.DEPARTMENT,42L)).thenReturn(
                mapping(Subject.DEPARTMENT,"42","dw-leaf","dw-org","b-leaf-new","dw-team-leaf"));
            assertEquals("NATIVE_DIAGNOSTIC_SUBJECT_UNAVAILABLE",
                assertThrows(EnterpriseException.class,()->resolver.requireCurrentSnapshot(result)).code());
        } finally {
            TransactionSynchronizationManager.setActualTransactionActive(false);
        }
        when(subjects.verified(Subject.DEPARTMENT,42L)).thenReturn(leaf);
        when(api.observeBudget(Subject.ORGANIZATION,"dw-org")).thenReturn(
            budget(Subject.ORGANIZATION,"dw-org","b-org",null,nextReset(Instant.now()),Instant.now()));
        assertDoesNotThrow(resolver::resolve);
        for(var invalid:List.of(
            budget(Subject.ORGANIZATION,"dw-org","b-org",BigDecimal.ZERO,nextReset(Instant.now()),Instant.now()),
            budget(Subject.ORGANIZATION,"dw-org","b-org",BigDecimal.ONE,Instant.now().plusSeconds(3600),Instant.now()),
            budget(Subject.ORGANIZATION,"dw-org","b-org",BigDecimal.ONE,nextReset(Instant.now()),Instant.now().minusSeconds(60)),
            budget(Subject.ORGANIZATION,"dw-org","b-org",BigDecimal.ONE,nextReset(Instant.now()),Instant.now().plusSeconds(60)),
            budget(Subject.DEPARTMENT,"dw-org","b-org",BigDecimal.ONE,nextReset(Instant.now()),Instant.now()),
            budget(Subject.ORGANIZATION,"wrong","b-org",BigDecimal.ONE,nextReset(Instant.now()),Instant.now()),
            budget(Subject.ORGANIZATION,"dw-org","wrong",BigDecimal.ONE,nextReset(Instant.now()),Instant.now()))) {
            when(api.observeBudget(Subject.ORGANIZATION,"dw-org")).thenReturn(invalid);
            assertEquals("NATIVE_DIAGNOSTIC_BUDGET_UNAVAILABLE",assertThrows(EnterpriseException.class,resolver::resolve).code());
        }
        when(api.observeBudget(Subject.ORGANIZATION,"dw-org")).thenReturn(
            budget(Subject.ORGANIZATION,"dw-org","b-org",BigDecimal.ONE,nextReset(Instant.now()),Instant.now()));
        // Removing a department limit is valid; it does not remove the stable Tag/budget identity.
        when(api.observeBudget(Subject.DEPARTMENT,"dw-leaf")).thenReturn(
            budget(Subject.DEPARTMENT,"dw-leaf","b-leaf",null,nextReset(Instant.now()),Instant.now()));
        assertTrue(resolver.resolve().budgetPathVerified());
        for(String pending:List.of("ACCEPTED","RUNNING","UNKNOWN","RECOVERY_REQUIRED","FAILED")) {
            when(jdbc.queryForList(contains("from enterprise_ai_native_budget_control"),anyString())).thenReturn(
                List.of(Map.of("version",2L,"operation_id","pending","state",pending,"send_state","SEND_CLAIMED")));
            assertEquals("NATIVE_DIAGNOSTIC_BUDGET_UNAVAILABLE",assertThrows(EnterpriseException.class,resolver::resolve).code());
        }
        when(jdbc.queryForList(contains("from enterprise_ai_native_budget_control"),anyString())).thenReturn(List.of());
        assertEquals("NATIVE_DIAGNOSTIC_BUDGET_UNAVAILABLE",assertThrows(EnterpriseException.class,resolver::resolve).code());
        when(jdbc.queryForList(contains("from enterprise_ai_native_budget_control"),anyString())).thenReturn(List.of(Map.of("version",1L)));
        when(store.lockInstance()).thenReturn(Map.of("state","READY","organization_version",2L),
            Map.of("state","READY","organization_version",3L));
        assertEquals("NATIVE_DIAGNOSTIC_SUBJECT_UNAVAILABLE",assertThrows(EnterpriseException.class,resolver::resolve).code());
    }

    private static NativeV1AdminAdapter.BudgetObservation budget(Subject subject,String id,String budget,BigDecimal limit,
                                                                 Instant reset,Instant asOf) {
        return new NativeV1AdminAdapter.BudgetObservation(subject,id,budget,limit,reset,"1mo",BigDecimal.ZERO,Presence.KNOWN,asOf);
    }

    private NativeDiagnosticSubjectPin pin() throws Exception {
        Path path=directory.resolve("subject.json");
        Files.writeString(path,JSON.write(Map.of("schemaVersion",1,"kind","DASWORK_LITELLM_DIAGNOSTIC_SUBJECT_V1",
            "departmentId",42,"organizationId","dw-org","userId","dw-diagnostic-user-fixed",
            "teamId","dw-diagnostic-team-fixed","maxCheckBudgetCny",new BigDecimal("1.00"))));
        String digest=HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(path)));
        return NativeDiagnosticSubjectPin.load(path.toString(),digest,JSON);
    }

    private static NativeSubjectService.Mapping mapping(Subject subject,String subjectId,String nativeId,String organizationId,
                                                        String budgetId,String teamId) {
        return new NativeSubjectService.Mapping(VERSION,java.util.UUID.nameUUIDFromBytes(nativeId.getBytes(java.nio.charset.StandardCharsets.UTF_8)).toString(),subject,subjectId,
            nativeId,organizationId,budgetId,teamId,new BigDecimal("100"),"2026-11-01T00:00:00Z",
            "2026-10-18T00:00:00Z","VERIFIED","1");
    }
}
