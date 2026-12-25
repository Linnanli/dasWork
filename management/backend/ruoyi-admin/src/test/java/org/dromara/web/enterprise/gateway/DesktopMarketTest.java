package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.control.v1.*;
import org.dromara.web.enterprise.integration.AiContentHash;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.*;

import static org.dromara.web.enterprise.gateway.NativeHubClient.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class DesktopMarketTest {
    private static final String NAME="sample";
    private static final String PATH=SKILLS+"/"+NAME;
    private static final String CHECK="/skill-hub/daswork/policies/check";
    private static final String VERSION="1.0.0";
    private static final String UPDATED="2026-12-23T01:00:00.001Z";
    private static final String ID="market-item";
    private static final String REVISION="9007199254740993";
    private static final String OPERATION=UUID.randomUUID().toString();
    private static final byte[] ARCHIVE={1,2,3};
    private static final String SHA=AiContentHash.sha256(ARCHIVE);
    private final NativeHubClient client=mock(NativeHubClient.class);
    private final HubPolicyService policies=new HubPolicyService(client,false);
    private final DesktopMarket market=new DesktopMarket(new SkillsHubService(client,mock(EnterpriseStore.class),
        mock(NativeSubjectService.class)),client,policies);
    private final Map<String,Object> row=new HashMap<>(Map.of("id",ID,"name",NAME,"version",VERSION,"updated_at",UPDATED,
        "visibility","public","security_scan_passed",true,"source",Map.of("sha256",SHA),
        "keywords",List.of("reports",SkillsHubService.PLUGIN_TAG),"has_icon",true,"created_by","internal"));
    private final Map<String,Object> decision=new HashMap<>(Map.of("item_id",ID,"version",VERSION,
        "updated_at",UPDATED,"revocation_revision",REVISION,"operation_id",OPERATION,"source_sha256",SHA,
        "can_use",true,"can_install",true));

    DesktopMarketTest() {
        when(client.get(PATH)).thenReturn(row);
        when(client.get(PLUGINS+"/"+NAME+"/manifest")).thenReturn(Map.of("sha256",SHA,"version","0.8.1",
            "skills",List.of("inside"),"display",Map.of("icon",true,"screenshot",true,"mcp_servers",List.of("search"),
            "command","internal","env","internal")));
        when(client.request(eq("POST"),eq(CHECK),any(),isNull())).thenReturn(Map.of("items",List.of(decision)));
        when(client.download("/claude-code/plugins/"+NAME+"/archive/"+SHA+".zip")).thenReturn(ARCHIVE);
    }

    @Test void listingProjectsOnePageWithoutLoadingAnyArchivesOrPolicies() {
        when(client.get(startsWith("/skill-hub/daswork/catalog?"))).thenReturn(Map.of("skills",List.of(row),"count",1));
        var listing=market.list(SkillsHubService.Kind.PLUGIN,"","","updated_at","desc",1,20);
        assertEquals(1,listing.total());
        assertEquals(List.of("reports"),listing.items().getFirst().get("tags"));
        assertTrue(listing.items().getFirst().containsKey("iconRef"));
        assertFalse(listing.toString().contains("internal"));
        verify(client).get(startsWith("/skill-hub/daswork/catalog?visibility=public&type=PLUGIN"));
        verifyNoMoreInteractions(client);
    }

    @Test void listIconUsesCurrentReferenceEvenWhenNativeDetailsDoNotDeclareIcons() {
        var card=new HashMap<>(row);
        row.remove("has_icon");
        when(client.get(contains("&query="))).thenReturn(Map.of("skills",List.of(card),"count",1));
        var listing=market.list(SkillsHubService.Kind.PLUGIN,"","","updated_at","desc",1,20);
        var ref=(String)listing.items().getFirst().get("iconRef");
        when(client.image(ID,"icon",SHA)).thenReturn(new byte[]{1,2});
        assertArrayEquals(new byte[]{1,2},market.image(NAME,ID,"icon",ref));
        assertThrows(EnterpriseException.class,()->market.image(NAME,ID,"screenshot",ref));
        assertThrows(EnterpriseException.class,()->market.image(NAME,ID,"icon",HubPolicyService.reference(ID,"stale")));
    }

    @Test void aSingleTagCanUseTheEntireUploadAllowanceWithoutExtendingSearchText() {
        String tag="x".repeat(512);
        row.put("keywords",List.of(tag,SkillsHubService.PLUGIN_TAG));
        when(client.get(contains("&tag="+tag))).thenReturn(Map.of("skills",List.of(row),"count",1));
        var listing=market.list(SkillsHubService.Kind.PLUGIN,"",tag,"name","asc",1,20);
        assertEquals(List.of(tag),listing.items().getFirst().get("tags"));
        assertThrows(EnterpriseException.class,()->market.list(SkillsHubService.Kind.PLUGIN,"",tag+"y","name","asc",1,20));
        assertThrows(EnterpriseException.class,()->market.list(SkillsHubService.Kind.PLUGIN,tag,"","name","asc",1,20));
    }

    @Test void releasePinsPackageAndMediaWithoutLeakingNativeConfig() {
        var data=market.detail(NAME,ID);
        assertEquals("0.8.1",data.get("packageVersion"));
        assertEquals(VERSION,data.get("version"));
        assertFalse(data.toString().contains("internal"));
        assertEquals(REVISION,data.get("revocationRevision"));
        var ref=(String)data.get("releaseRef");
        when(client.image(ID,"icon",SHA)).thenReturn(new byte[]{4,5});
        assertArrayEquals(new byte[]{4,5},market.image(NAME,ID,"icon",ref));
        verify(client,never()).download(any());
        assertEquals(SHA,market.download(NAME,ID,VERSION,ref).digest());
        decision.put("revocation_revision","9007199254740994");
        assertEquals(409,assertThrows(EnterpriseException.class,()->market.download(NAME,ID,VERSION,ref)).status());
        assertThrows(EnterpriseException.class,()->market.image(NAME,ID,"icon",ref));
        assertThrows(EnterpriseException.class,()->market.image(NAME,ID,"../outside",ref));
        assertThrows(EnterpriseException.class,()->market.detail(NAME,"other"));
        verify(client,times(1)).download(any());
    }

    @Test void pausedRolloutRetainsDetailAndUseButBlocksNewDownloadsAndInstallCommits() {
        var paused=new HubPolicyService(client,true);
        var browse=new DesktopMarket(new SkillsHubService(client,mock(EnterpriseStore.class),
            mock(NativeSubjectService.class)),client,paused);
        var data=browse.detail(NAME,ID);
        assertEquals(true,data.get("installationPaused"));
        String ref=(String)data.get("releaseRef");
        assertEquals(403,assertThrows(EnterpriseException.class,()->browse.download(NAME,ID,VERSION,ref)).status());
        verify(client,never()).download(any());
        var copy=Installation.newBuilder().setItemId(ID).setRevocationRevision(Long.parseLong(REVISION)).setReleaseRef(ref);
        var request=CheckPolicy.newBuilder().setRequestId("paused").addItems(copy).build();
        var current=DesktopControlService.decide(request,paused).getItems(0);
        assertTrue(current.getCanUse());
        assertFalse(current.getCanInstall());
        decision.put("revocation_revision","9007199254740994");
        assertFalse(DesktopControlService.decide(request,paused).getItems(0).getCanUse());
    }

    @Test void downloadUsesDeliveredDigestAndRechecksVisibility() {
        row.put("keywords",List.of());
        row.put("source",Map.of("url","portable"));
        var ref=(String)market.detail(NAME,ID).get("releaseRef");
        byte[] rewrapped={9,8,7};
        when(client.download(PATH+"/archive")).thenReturn(rewrapped);
        var delivered=market.download(NAME,ID,VERSION,ref);
        assertEquals(AiContentHash.sha256(rewrapped),delivered.digest());
        assertNotEquals(SHA,delivered.digest());
        when(client.download(PATH+"/archive")).thenAnswer(call->{row.put("visibility","private");return rewrapped;});
        assertEquals(404,assertThrows(EnterpriseException.class,()->market.download(NAME,ID,VERSION,ref)).status());
    }

    @Test void missingOrFailedScanAndUnlistedAreHiddenOnEveryRoute() {
        for (var key:List.of("visibility","security_scan_passed")) {
            var saved=row.remove(key);
            assertEquals(404,assertThrows(EnterpriseException.class,()->market.detail(NAME,ID)).status());
            assertEquals(404,assertThrows(EnterpriseException.class,()->market.image(NAME,ID,"icon","old")).status());
            assertEquals(404,assertThrows(EnterpriseException.class,()->market.download(NAME,ID,VERSION,"old")).status());
            row.put(key,saved);
        }
        verify(client,never()).download(any());
        verify(client,never()).image(any(),any(),any());
    }

    @Test void staleRevisionCannotUseTheSameBytesAfterRelistAndOrdinaryUnlistRetainsUse() {
        String ref=(String)market.detail(NAME,ID).get("releaseRef");
        var copy=Installation.newBuilder().setItemId(ID).setRevocationRevision(Long.parseLong(REVISION)).setReleaseRef(ref);
        var request=CheckPolicy.newBuilder().setRequestId("check").addItems(copy).build();
        var first=DesktopControlService.decide(request,policies).getItems(0);
        assertTrue(first.getCanInstall() && first.getCanUse());
        assertEquals(REVISION,Long.toUnsignedString(first.getRevocationRevision()));
        decision.put("can_install",false);
        var ordinary=DesktopControlService.decide(request,policies).getItems(0);
        assertTrue(ordinary.getCanUse());
        assertFalse(ordinary.getCanInstall());
        decision.put("can_install",true);
        decision.put("revocation_revision","9007199254740994");
        var denied=DesktopControlService.decide(request,policies).getItems(0);
        assertFalse(denied.getCanInstall() || denied.getCanUse());
        assertThrows(IllegalArgumentException.class,()->DesktopControlService.decide(request.toBuilder().addItems(copy).build(),policies));
    }

    @Test void replayAfterExpiryCannotSubstituteTheCurrentOnlineRosterOrRevokeARelist() {
        var jdbc=mock(JdbcTemplate.class);
        when(jdbc.queryForObject(anyString(),eq(String.class))).thenReturn("enterprise");
        var store=mock(EnterpriseStore.class);
        when(store.jdbc()).thenReturn(jdbc);
        var channels=mock(DesktopControlStore.class);
        var service=new SkillsHubRevocations(channels,policies,store);
        var actor=new EnterpriseActor(1L,"admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1L,EnterpriseActor.WEB);
        var input=new SkillsHubRevocations.Request(OPERATION,ID,NAME,UPDATED,null);
        decision.put("can_use",false);
        decision.put("can_install",false);
        assertEquals(new SkillsHubRevocations.Commit(OPERATION,REVISION,false),service.revoke(actor,input));
        var pending=new DesktopControlStore.Notice("enterprise",ID,OPERATION,REVISION);
        when(channels.activate(pending)).thenReturn(true);
        assertTrue(service.revoke(actor,input).receiptsAvailable());
        when(channels.snapshot("enterprise",OPERATION))
            .thenReturn(new DesktopControlStore.Snapshot(ID,REVISION,10,List.of()));
        assertTrue(service.revoke(actor,input).receiptsAvailable());
        decision.put("can_use",true);
        assertEquals(409,assertThrows(EnterpriseException.class,()->service.revoke(actor,input)).status());
        verify(channels,never()).capture(anyString(),anyString(),anyString(),anyString());
        verify(channels,times(1)).publish(pending);
        verify(client,never()).request(eq("POST"),endsWith("/revoke"),any(),isNull());
    }

    @Test void transientReceiptFailureCannotUndoACommitOrInventAZeroRoster() {
        var jdbc=mock(JdbcTemplate.class);
        when(jdbc.queryForObject(anyString(),eq(String.class))).thenReturn("enterprise");
        var store=mock(EnterpriseStore.class);
        when(store.jdbc()).thenReturn(jdbc);
        var channels=mock(DesktopControlStore.class);
        var service=new SkillsHubRevocations(channels,policies,store);
        var actor=new EnterpriseActor(1L,"admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1L,EnterpriseActor.WEB);
        var input=new SkillsHubRevocations.Request(OPERATION,ID,NAME,UPDATED,null);
        String path="/skill-hub/daswork/items/"+ID+"/revoke";
        decision.remove("operation_id");
        var committed=Map.<String,Object>of("item_id",ID,"operation_id",OPERATION,
            "revocation_revision",REVISION,"can_install",false,"can_use",false);
        when(client.request(eq("POST"),eq(path),any(),isNull())).thenReturn(committed);
        when(channels.capture(eq("enterprise"),eq(OPERATION),eq(ID),anyString()))
            .thenThrow(new org.redisson.client.RedisException("offline")).thenReturn(true);
        assertThrows(org.redisson.client.RedisException.class,()->service.revoke(actor,input));
        verify(client,never()).request(eq("POST"),eq(path),any(),isNull());
        var notice=new DesktopControlStore.Notice("enterprise",ID,OPERATION,REVISION);
        when(channels.activate(notice)).thenThrow(new org.redisson.client.RedisException("offline")).thenReturn(true);
        assertEquals(new SkillsHubRevocations.Commit(OPERATION,REVISION,false),service.revoke(actor,input));
        assertEquals(410,assertThrows(EnterpriseException.class,()->service.results(actor,OPERATION,1,20)).status());
        decision.putAll(committed);
        assertTrue(service.revoke(actor,input).receiptsAvailable());
        verify(client,times(1)).request(eq("POST"),eq(path),any(),isNull());
        verify(channels,times(2)).capture(eq("enterprise"),eq(OPERATION),eq(ID),anyString());
        verify(channels).publish(notice);
    }

    @Test void ambiguousRevocationChecksTheCommittedOperationAndNeverRepeatsTheWrite() {
        String path="/skill-hub/daswork/items/"+ID+"/revoke";
        when(client.request(eq("POST"),eq(path),any(),isNull())).thenThrow(new EnterpriseException("TIMEOUT",503,""));
        decision.put("can_install",false);
        decision.put("can_use",false);
        assertEquals(REVISION,policies.revoke(ID,NAME,UPDATED,OPERATION).revision());
        verify(client,times(1)).request(eq("POST"),eq(path),any(),isNull());
        decision.put("operation_id",UUID.randomUUID().toString());
        assertThrows(EnterpriseException.class,()->policies.revoke(ID,NAME,UPDATED,OPERATION));
    }
}
