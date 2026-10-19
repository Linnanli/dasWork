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
                Instant.now().plusSeconds(3600),"1mo",BigDecimal.ZERO,Presence.KNOWN,Instant.now()));
        var resolver=new NativeDiagnosticSubjectResolver(store,subjects,api,pin());
        var result=resolver.resolve();
        assertEquals("dw-diagnostic-user-fixed",result.binding().userId());
        assertEquals("dw-diagnostic-team-fixed",result.binding().teamId());
        assertEquals(List.of("dw-root","dw-leaf"),result.binding().ancestorTags());
        assertEquals(2L,result.binding().organizationVersion());assertEquals(4L,result.binding().policyEpoch());
        assertEquals(new BigDecimal("1.00"),result.maxCheckBudgetCny());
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
        when(store.lockInstance()).thenReturn(Map.of("state","READY","organization_version",2L),
            Map.of("state","READY","organization_version",3L));
        assertEquals("NATIVE_DIAGNOSTIC_SUBJECT_UNAVAILABLE",assertThrows(EnterpriseException.class,resolver::resolve).code());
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
        return new NativeSubjectService.Mapping(VERSION,"00000000-0000-0000-0000-000000000001",subject,subjectId,
            nativeId,organizationId,budgetId,teamId,new BigDecimal("100"),"2026-11-01T00:00:00Z",
            "2026-10-18T00:00:00Z","VERIFIED","1");
    }
}
