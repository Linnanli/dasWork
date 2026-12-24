package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.junit.jupiter.api.Test;
import java.util.*;

import static org.dromara.web.enterprise.gateway.SkillsHubService.*;
import static org.dromara.web.enterprise.gateway.NativeHubClient.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class SkillsHubServiceTest {
    private static final EnterpriseActor ADMIN = new EnterpriseActor(1, "a", EnterpriseActor.ADMIN, "NORMAL", 1, "WEB");
    private static final EnterpriseActor MEMBER = new EnterpriseActor(2, "b", EnterpriseActor.EMPLOYEE, "NORMAL", 1, "WEB");
    private static final String SHA = "a".repeat(64);
    private static final String ITEM = SUBMISSIONS + "/s1";
    private final NativeHubClient client = mock(NativeHubClient.class);
    private final NativeSubjectService subjects = mock(NativeSubjectService.class);
    private final SkillsHubService hub = new SkillsHubService(client, mock(EnterpriseStore.class), subjects);
    private final Map<String,Object> report = new HashMap<>(Map.of("complete",true,"risk_score",0,
        "scan_mode","static-only","findings",List.of(),"limitations",List.of()));
    private final Map<String,Object> scan = new HashMap<>(Map.of("id","test","archive_sha256",SHA,"status","completed","report",report));
    private final Map<String,Object> state = new HashMap<>(Map.of("configured",true,"scan",scan));
    private final Map<String,Object> skill = Map.of("name","sample","visibility","public","version","1.0.0",
        "security_scan_passed",true,"source",Map.of("url","private"));
    private final Map<String,Object> plugin = Map.of("name","office","visibility","public","version","1.0.0",
        "security_scan_passed",true,"source",Map.of("sha256",SHA),"keywords",List.of(PLUGIN_TAG,"reports"));
    private final Map<String,Object> submission = Map.of("id","s1","status","pending_review","skill_name","sample",
        "submitted_by","user1","has_archive",true,"revision",1,"proposal",skill);
    private final Decision decision = new Decision(1,"test",SHA,null);

    SkillsHubServiceTest() {
        for (int id : List.of(1,2)) {
            var mapping = mock(NativeSubjectService.Mapping.class);
            when(mapping.nativeId()).thenReturn("user"+id);
            when(subjects.verified(NativeV1Contracts.Subject.USER,id)).thenReturn(mapping);
        }
        when(client.get(ITEM)).thenReturn(Map.of("submission",submission));
        when(client.get(ITEM+"/scan")).thenReturn(state);
        when(client.get(SKILLS+"/sample")).thenReturn(skill);
        when(client.get(SKILLS+"/office")).thenReturn(plugin);
    }

    @Test void requiresCompleteKnownCleanResult() {
        assertTrue(passed(state));
        for (var status : List.of("running","failed","unknown")) {
            scan.put("status",status);
            assertFalse(passed(state));
        }
        scan.put("status","completed");
        Map.of("complete",false,"risk_score",1,"scan_mode","unknown","findings",List.of("warning"),
            "limitations",List.of("partial")).forEach((key,value) -> {
                var original = report.put(key,value);
                assertFalse(passed(state));
                report.remove(key);
                assertFalse(passed(state));
                report.put(key,original);
            });
        state.put("configured",false);
        assertFalse(passed(state));
    }

    @Test void rolesAndStaleRevisionsCannotApprove() {
        assertThrows(EnterpriseException.class, () -> hub.review(MEMBER,"s1",decision,true));
        assertThrows(EnterpriseException.class, () -> hub.scan(MEMBER,"s1",null));
        assertThrows(EnterpriseException.class, () -> hub.revise(MEMBER,"s1",1,null,true));
        assertThrows(EnterpriseException.class, () -> hub.submission(MEMBER,"s1"));
        for (var invalid : List.of(new Decision(2,"test",SHA,null),new Decision(1,"old",SHA,null),
            new Decision(1,"test","b".repeat(64),null))) {
            assertThrows(EnterpriseException.class, () -> hub.review(ADMIN,"s1",invalid,true));
        }
        report.put("risk_score",5);
        assertThrows(EnterpriseException.class, () -> hub.review(ADMIN,"s1",decision,true));
        verify(client,never()).request(eq("PUT"),anyString(),any(),any());
    }

    @Test void rescanCannotInvalidateTheCheckedReportDuringApproval() {
        when(client.get(ITEM+"/scan")).thenAnswer(call -> {
            assertThrows(EnterpriseException.class, () -> hub.scan(ADMIN,"s1",1));
            return state;
        });
        hub.review(ADMIN,"s1",decision,true);
        verify(client,never()).request(eq("POST"),eq(ITEM+"/scan"),any(),any());
        verify(client).request("PUT",ITEM+"/approve",Map.of("expected_revision",1),null);
    }

    @Test void missingRevisionIsNotAnImplicitZero() {
        assertThrows(EnterpriseException.class, () -> hub.review(ADMIN,"s1",new Decision(null,"test",SHA,null),true));
        assertThrows(EnterpriseException.class, () -> new SkillsHubController.Edit(null,null));
    }

    @Test void lostApprovalResponseIsReadBackNeverRetried() {
        var approved = new HashMap<>(submission);
        approved.put("status","approved");
        when(client.get(ITEM)).thenReturn(Map.of("submission",submission)).thenReturn(Map.of("submission",approved));
        when(client.request("PUT",ITEM+"/approve",Map.of("expected_revision",1),null))
            .thenThrow(new EnterpriseException("NATIVE_CREDENTIAL_RESULT_UNKNOWN",503,"unknown"));
        hub.review(ADMIN,"s1",decision,true);
        assertThrows(EnterpriseException.class, () -> hub.review(ADMIN,"s1",decision,true));
        verify(client,times(1)).request(eq("PUT"),eq(ITEM+"/approve"),any(),isNull());
    }

    @Test void filterBeforePaginationAndStripInternalMetadata() {
        when(client.get(endsWith("offset=0"))).thenReturn(Map.of("skills",List.of(plugin),"next_offset",1));
        when(client.get(endsWith("offset=1"))).thenReturn(Map.of("skills",List.of(skill,Map.of("visibility","private"))));
        var page = hub.market(Kind.SKILL,"","","name","asc",1,20);
        assertEquals(1,page.total());
        assertEquals("sample",page.items().getFirst().get("name"));
        assertFalse(page.items().getFirst().containsKey("source"));
        var plugins = hub.market(Kind.PLUGIN,"","reports","name","desc",1,20);
        assertEquals(1,plugins.total());
        assertEquals(List.of("reports"),plugins.items().getFirst().get("tags"));
    }

    @Test void downloadOnlyExactVisibleVerifiedArchive() {
        when(client.download(anyString())).thenReturn(new byte[]{1});
        assertThrows(EnterpriseException.class, () -> hub.download("office","1.0.0"));
        verify(client).download("/claude-code/plugins/office/archive/"+SHA+".zip");
        assertThrows(EnterpriseException.class, () -> hub.download("sample","0.5.0"));
        when(client.get(SKILLS+"/sample")).thenReturn(Map.of("visibility","private","security_scan_passed",true));
        assertThrows(EnterpriseException.class, () -> hub.download("sample","1.0.0"));
        verify(client,never()).download(SKILLS+"/sample/archive");
    }

    @Test void uploadUsesMemberForBothRolesAndReservesType() {
        for (var actor : List.of(ADMIN,MEMBER)) {
            var spec = new Upload(Kind.PLUGIN,"office","1.0.0","","",null,null,null);
            when(client.upload(eq("POST"),eq(PLUGINS+"/upload"),anyMap(),any(),eq("user"+actor.userId())))
                .thenReturn(Map.of("status","pending_review","submission_id","s1"));
            assertEquals("pending_review",hub.upload(actor,spec,new byte[]{1}).get("status"));
            assertThrows(EnterpriseException.class, () -> hub.upload(actor,spec,new byte[10*1024*1024+1]));
            var forged = new Upload(Kind.SKILL,"office","","",PLUGIN_TAG,null,null,null);
            assertThrows(EnterpriseException.class, () -> hub.upload(actor,forged,new byte[]{1}));
        }
    }
}
