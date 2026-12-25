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
    private final Map<String,Object> skill = Map.of("name","sample","visibility","public","version","1.0.0","id","p1","updated_at","today",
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
        when(client.get(SKILLS+"/sample/versions?limit=1")).thenReturn(Map.of("versions",List.of(version("1.0.0",true))));
        when(client.get(SKILLS+"/office")).thenReturn(plugin);
    }

    private Map<String,Object> version(String number, boolean verified) {
        return Map.of("id","v1","version",number,"content_kind","stored_archive",
            "manifest",Map.of("name","sample","version",number,"source",Map.of("source","archive","sha256",SHA),
                "_litellm_review",Map.of("security_scan_passed",verified)));
    }

    @Test void filtersEachRetainedVersionAndKeepsTheNativeCursor() {
        when(client.get(SKILLS+"/sample/versions?limit=50&offset=0")).thenReturn(
            Map.of("versions",List.of(version("1.0.0",true),version("0.4.0",false),Map.of()),"next_offset",50));
        when(client.get(SKILLS+"/sample/versions?limit=50&offset=50")).thenReturn(
            Map.of("versions",List.of(version("0.1.0",true))));
        var first=hub.detail("sample",0);
        assertEquals(50,first.get("nextOffset"));
        assertEquals(1,rows(first.get("versions")).size());
        assertFalse(rows(first.get("versions")).getFirst().containsKey("manifest"));
        assertEquals("0.1.0",rows(hub.detail("sample",50).get("versions")).getFirst().get("version"));
    }

    @Test void timeoutRequiresSameApprovedRevisionAndManagedDigest() {
        var approved=new HashMap<>(submission);
        approved.put("status","approved");
        when(client.get(ITEM)).thenReturn(Map.of("submission",submission)).thenReturn(Map.of("submission",approved));
        when(client.request("PUT",ITEM+"/approve",Map.of("expected_revision",1),null))
            .thenThrow(new EnterpriseException("SKILLS_HUB_504",503,"unknown"));
        hub.review(ADMIN,"s1",decision,true);
        verify(client,times(2)).get(ITEM);
        verify(client,times(2)).get(ITEM+"/scan");
        verify(client).get(SKILLS+"/sample/versions?limit=1");
        verify(client).request(eq("PUT"),eq(ITEM+"/approve"),any(),isNull());
    }

    @Test void pendingAfterTimeoutNeverSendsAnotherApproval() {
        when(client.request("PUT",ITEM+"/approve",Map.of("expected_revision",1),null))
            .thenThrow(new EnterpriseException("SKILLS_HUB_504",503,"unknown"));
        assertEquals("HUB_RESULT_UNKNOWN",assertThrows(EnterpriseException.class,()->hub.review(ADMIN,"s1",decision,true)).code());
        verify(client,times(2)).get(ITEM);
        verify(client).request(eq("PUT"),eq(ITEM+"/approve"),any(),isNull());
    }

    @Test void restoreNeedsAdminAndImmutableProof() {
        var approved=new HashMap<>(submission);
        approved.put("status","approved");
        when(client.get(ITEM)).thenReturn(Map.of("submission",approved));
        when(client.get(SUBMISSIONS+"?status=approved&limit=100&offset=0")).thenReturn(Map.of("submissions",List.of(approved)));
        when(client.get(SKILLS+"/sample/versions/v1")).thenReturn(version("0.5.0",true));
        var change=new Change("today","v1","s1",1,"test",SHA);
        assertThrows(EnterpriseException.class,()->hub.change(MEMBER,"sample",Action.RESTORE,change));
        assertThrows(EnterpriseException.class,()->hub.unlisted(MEMBER,1,20));
        assertEquals(SHA,hub.evidence(ADMIN,"sample","v1").get("digest"));
        scan.put("id","newer");
        assertThrows(EnterpriseException.class,()->hub.change(ADMIN,"sample",Action.RESTORE,change));
        scan.put("id","test");
        when(client.get(SKILLS+"/sample/versions/v1")).thenReturn(version("0.5.0",false));
        assertThrows(EnterpriseException.class,()->hub.change(ADMIN,"sample",Action.RESTORE,change));
        verify(client,never()).request(eq("POST"),anyString(),any(),any());
    }

    @Test void scannerErrorsAreClassifiedWithoutEchoingRawDetails() {
        scan.put("status","failed");
        Map.of("Scanner returned HTTP 401.","鉴权","Scan timed out","超时","Scanner report exceeded","1 MiB",
            "The scanner was unreachable","连接","Scanner returned HTTP 429.","过多").forEach((source,expected)->{
            scan.put("error",source+" private detail");
            var result=hub.scan(ADMIN,"s1",null);
            var message=object(result.get("scan")).get("error").toString();
            assertTrue(message.contains(expected));
            assertFalse(message.contains("private"));
            assertEquals(false,result.get("passed"));
        });
    }

    @Test void cannotConfirmAResponseThatCouldNotBeReadBack() {
        when(client.request("PUT",ITEM+"/approve",Map.of("expected_revision",1),null))
            .thenThrow(new EnterpriseException("SKILLS_HUB_504",503,"unknown"));
        when(client.get(ITEM)).thenReturn(Map.of("submission",submission))
            .thenThrow(new EnterpriseException("SKILLS_HUB_502",503,"failed read"));
        assertEquals("HUB_RESULT_UNKNOWN",assertThrows(EnterpriseException.class,()->hub.review(ADMIN,"s1",decision,true)).code());
        verify(client).request(eq("PUT"),eq(ITEM+"/approve"),any(),isNull());
    }

    @Test void sameRevisionNativeRescanCannotTurnAnUncheckedPublicationIntoSuccess() {
        var unchecked = new HashMap<>(skill);
        unchecked.put("security_scan_passed",false);
        when(client.get(SKILLS+"/sample")).thenReturn(unchecked);
        assertThrows(EnterpriseException.class,()->hub.review(ADMIN,"s1",decision,true));
        verify(client).request(eq("PUT"),eq(ITEM+"/approve"),any(),isNull());
        assertThrows(EnterpriseException.class,()->hub.download("sample","1.0.0"));
    }

    @Test void relistChecksTheCurrentItemAndTheOriginalScan() {
        var hidden=new HashMap<>(skill);
        hidden.put("visibility","private");
        var approved=new HashMap<>(submission);
        approved.put("status","approved");
        when(client.get(ITEM)).thenReturn(Map.of("submission",approved));
        when(client.get(SKILLS+"/sample")).thenReturn(hidden);
        var change=new Change("today",null,"s1",1,"test",SHA);
        assertThrows(EnterpriseException.class,()->hub.change(MEMBER,"sample",Action.RELIST,change));
        report.put("limitations",List.of("partial"));
        assertThrows(EnterpriseException.class,()->hub.change(ADMIN,"sample",Action.RELIST,change));
        report.put("limitations",List.of());
        hidden.put("updated_at","newer");
        assertThrows(EnterpriseException.class,()->hub.change(ADMIN,"sample",Action.RELIST,change));
        hidden.put("updated_at","today");
        hidden.put("source",Map.of("sha256","b".repeat(64)));
        assertThrows(EnterpriseException.class,()->hub.change(ADMIN,"sample",Action.RELIST,change));
        verify(client,never()).request(eq("POST"),anyString(),any(),any());
    }

    @Test void unlistAndRelistTargetTheSameItemAndReadBackNativeDetails() {
        var hidden=new HashMap<>(skill);
        hidden.put("visibility","private");
        hidden.put("updated_at","later");
        var approved=new HashMap<>(submission);
        approved.put("status","approved");
        when(client.get(ITEM)).thenReturn(Map.of("submission",approved));
        when(client.get(SKILLS+"/sample")).thenReturn(skill).thenReturn(hidden).thenReturn(hidden).thenReturn(skill);
        var path="/skill-hub/daswork/items/p1/visibility";
        assertEquals("p1",hub.change(ADMIN,"sample",Action.UNLIST,new Change("today",null,null,null,null,null)));
        verify(client).request("POST",path,Map.of("name","sample","expected_updated_at","today","visibility","private"),null);
        assertEquals("p1",hub.change(ADMIN,"sample",Action.RELIST,new Change("later",null,"s1",1,"test",SHA)));
        verify(client).request("POST",path,Map.of("name","sample","expected_updated_at","later","visibility","public"),null);
    }

    @Test void mixedArchivesAreRejectedAtEitherSkillRoot() throws Exception {
        for (String manifest:List.of("plugin.json","outer/.codex-plugin/plugin.json","scripts/plugin.json")) {
            var bytes=new java.io.ByteArrayOutputStream();
            try (var zip=new java.util.zip.ZipOutputStream(bytes)) {
                String root=manifest.startsWith("outer/")?"outer/":"";
                for (String path:List.of(root+"SKILL.md",manifest)) {
                    zip.putNextEntry(new java.util.zip.ZipEntry(path));
                    zip.write("{}".getBytes(java.nio.charset.StandardCharsets.UTF_8));
                    zip.closeEntry();
                }
            }
            if(manifest.startsWith("scripts/")) HubSkillArchive.checkType(bytes.toByteArray());
            else assertThrows(EnterpriseException.class,()->HubSkillArchive.checkType(bytes.toByteArray()));
        }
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
        String base="/skill-hub/daswork/catalog?visibility=public";
        String skills=base+"&type=SKILL&query=&tag=&sort_by=name&sort_order=asc&limit=20&offset=40";
        when(client.get(skills)).thenReturn(Map.of("skills",List.of(skill),"count",41));
        String packages=base+"&type=PLUGIN&query=&tag=reports&sort_by=name&sort_order=desc&limit=20&offset=0";
        when(client.get(packages)).thenReturn(Map.of("skills",List.of(plugin),"count",1));
        var page = hub.market(Kind.SKILL,"","","name","asc",3,20);
        assertEquals(41,page.total());
        assertFalse(page.more());
        assertEquals("sample",page.items().getFirst().get("name"));
        assertFalse(page.items().getFirst().containsKey("source"));
        var plugins = hub.market(Kind.PLUGIN,"","reports","name","desc",1,20);
        assertEquals(1,plugins.total());
        assertEquals(List.of("reports"),plugins.items().getFirst().get("tags"));
        verify(client).get(skills);
        verify(client).get(packages);
        verifyNoMoreInteractions(client);
    }

    @Test void inconsistentNativePageCannotDiscloseUnlistedOrUnreviewedRows() {
        for (var unsafe:List.of(Map.of("visibility","private","security_scan_passed",true),
            Map.of("visibility","public","security_scan_passed",false),plugin)) {
            when(client.get(startsWith("/skill-hub/daswork/catalog?"))).thenReturn(Map.of("skills",List.of(unsafe),"count",1));
            assertThrows(EnterpriseException.class, () -> hub.market(Kind.SKILL,"","","name","asc",1,20));
        }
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
