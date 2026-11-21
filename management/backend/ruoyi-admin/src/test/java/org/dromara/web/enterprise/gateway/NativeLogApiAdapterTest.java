package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.*;
import static org.dromara.web.enterprise.gateway.NativeLogContracts.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

/** Explicit paged native fixtures; trust boundaries, partial failures and historical ownership are exercised. */
class NativeLogApiAdapterTest {
    private static final AiJson JSON=new AiJson(JsonMapper.builder().build());
    private final LiteLlmAdminAdapter wire=mock(LiteLlmAdminAdapter.class);
    private final List<String> paths=new ArrayList<>();
    private final NativeLogApiAdapter api=new NativeLogApiAdapter(wire,Clock.fixed(Instant.parse("2026-11-01T00:00:00Z"),ZoneOffset.UTC));
    private final NativeLogApiAdapter.Scope org=new NativeLogApiAdapter.Scope("org",null,null,Set.of(),null);
    NativeLogApiAdapterTest(){when(wire.decode(any())).thenAnswer(c->JSON.read(new String((byte[])c.getArgument(0),StandardCharsets.UTF_8),Map.class));
        when(wire.decodeValue(any())).thenAnswer(c->JSON.read(new String((byte[])c.getArgument(0),StandardCharsets.UTF_8),Object.class));}
    @Test void organizationFilteringPrecedesBusinessPagingAndDoesNotExposeForeignCountsOrSecrets(){
        var a=row("a","org","2026-10-21T16:00:00Z");var b=row("b","foreign","2026-10-21T15:00:00Z");
        var c=row("c","org","2026-10-21T14:00:00Z");
        respond(List.of(a,b,c));var v=api.read(org,q(2,1));assertEquals(2,v.total());assertEquals("c",v.rows().getFirst().nativeRequestId());
        assertEquals(2,v.totalPages());assertFalse(JSON.write(v).contains("private-canary"));
        assertFalse(JSON.write(v).contains("api_key"));assertFalse(JSON.write(v).contains("foreign"));
        assertTrue(paths.getFirst().contains("start_date=2026-10-20+16%3A00%3A00"));
        assertTrue(paths.getFirst().contains("end_date=2026-10-22+16%3A00%3A00"));
    }
    @Test void historicalDepartmentUsesRecordedAncestorTagAndNotCurrentTeam(){
        var a=row("a","org","2026-10-21T16:00:00Z");a.put("request_tags","[\"ancestor\",\"old-department\"]");a.put("team_id","moved-team");
        var b=row("b","org","2026-10-21T15:00:00Z");b.put("team_id","current-team");
        respond(List.of(a,b));var v=api.read(new NativeLogApiAdapter.Scope("org",null,"ancestor",Set.of(),null),q(1,20));
        assertEquals(List.of("a"),v.rows().stream().map(Row::nativeRequestId).toList());assertEquals(1,v.total());
    }
    @Test void diagnosticHeaderTagsDoNotBlockOrAuthorizeDepartmentHistory(){
        var allowed=row("allowed","org","2026-10-21T16:00:00Z");
        allowed.put("team_id","parent-team");
        allowed.put("request_tags",JSON.write(List.of("parent-tag","User-Agent: "+"x".repeat(600))));
        var spoofed=row("spoofed","org","2026-10-21T15:00:00Z");
        spoofed.put("team_id","parent-team");
        spoofed.put("request_tags",List.of("User-Agent: parent-tag"));
        respond(List.of(allowed,spoofed));
        var scope=new NativeLogApiAdapter.Scope("org",null,"parent-tag",Set.of(),Map.of("parent-team","parent-tag"));
        assertEquals(List.of("allowed"),api.read(scope,q(1,20)).rows().stream().map(Row::nativeRequestId).toList());
    }
    @Test void scopedHistoryIntersectsRecordedOrganizationTeamAndDirectTagBeforeTotalsAndPaging(){
        var rows=new ArrayList<Map<String,Object>>();
        for(int i=0;i<22;i++){
            var r=row("history-"+i,"org",Instant.parse("2026-10-21T16:00:30Z").minusSeconds(i).toString());
            r.put("user","moved-employee");r.put("team_id",i%2==0?"parent-team":"child-team");
            r.put("request_tags",List.of("parent-tag","child-tag"));r.put("model_id",i%2==0?"allowed-deployment":"private-deployment");rows.add(r);
        }
        // A matching ancestor Tag, an unknown Team, or a Team without its direct Tag is insufficient.
        rows.get(2).put("team_id","unknown-team");rows.get(4).put("request_tags",List.of("child-tag"));rows.get(6).put("organization_id","foreign");
        respond(rows);var scope=new NativeLogApiAdapter.Scope("org",null,null,Set.of(),Map.of("parent-team","parent-tag"));
        var view=api.read(scope,q(2,3));assertEquals(8,view.total());assertEquals(3,view.totalPages());assertEquals(3,view.rows().size());
        assertEquals("history-12",view.rows().getFirst().nativeRequestId());assertEquals("8",view.deployments().groups().getFirst().totals().logRows());
        assertEquals(1,view.deployments().groups().size());assertFalse(JSON.write(view).contains("private-deployment"));
        assertNull(view.organizationDays());
        assertFalse(JSON.write(view).contains("moved-employee"));assertFalse(JSON.write(view).contains("parent-team"));assertEquals(2,paths.size());
    }
    @Test void emptyGrantsNeverMeanEnterpriseAndMissingRecordedTeamOrTagCannotBeAuthorized(){
        var a=row("a","org","2026-10-21T16:00:00Z");a.put("request_tags",List.of("parent-tag"));respond(List.of(a));
        assertEquals(0,api.read(new NativeLogApiAdapter.Scope("org",null,null,Set.of(),Map.of()),q(1,20)).total());
        assertEquals(0,api.read(new NativeLogApiAdapter.Scope("org",null,null,Set.of(),Map.of("parent-team","parent-tag")),q(1,20)).total());
        a.put("team_id","parent-team");a.put("request_tags",List.of());respond(List.of(a));
        assertEquals(0,api.read(new NativeLogApiAdapter.Scope("org",null,null,Set.of(),Map.of("parent-team","parent-tag")),q(1,20)).total());
    }
    @Test void exactRequestOrCallFilterAndTrustedEmployeeStillRequireRecordedOrganization(){
        var a=row("a","org","2026-10-21T16:00:00Z");a.put("litellm_call_id","call-a");a.put("user","employee");
        respond(List.of(a));var q=new Query("2026-10-21","2026-10-22","9007199254740993",null,null,"success","call-a",1,20);
        assertEquals(1,api.read(new NativeLogApiAdapter.Scope("org","employee",null,Set.of(),null),q).rows().size());
        assertTrue(paths.getFirst().contains("&user_id=employee"));assertTrue(paths.getFirst().contains("&request_id=call-a"));
        a.put("user","other");respond(List.of(a));assertThrows(EnterpriseException.class,()->api.read(new NativeLogApiAdapter.Scope("org","employee",null,Set.of(),null),q));
    }
    @Test void encodedResponsesRequestIdsCanBeReadByRequestOrCallWithoutChangingOwnership(){
        var sealed="resp_"+"A_-0".repeat(85)+"Yw==";
        var routing="resp_bGl0ZWxsbTpjdXN0b21fbGxtX3Byb3ZpZGVyOm9wZW5haTttb2RlbF9pZDpjbGVhbi1yb29tLXByb2JlLW1vZGVsO3Jlc3BvbnNlX2lkOnJlc3Bfc3ludGhldGljXzQ=";
        var latest=row(sealed,"org","2026-10-21T16:00:01Z");latest.put("litellm_call_id","call-json");
        var streamed=row(routing,"org","2026-10-21T16:00:00Z");streamed.put("litellm_call_id","call-sse");
        respond(List.of(latest,streamed,row("foreign","different-org","2026-10-21T16:00:00Z")));
        assertEquals(List.of(sealed,routing),api.read(org,q(1,20)).rows().stream().map(Row::nativeRequestId).toList());
        respond(List.of(latest));
        for(String lookup:List.of(sealed,"call-json")){
            var exact=new Query("2026-10-21","2026-10-22",null,null,null,null,lookup,1,20);
            assertEquals(sealed,api.read(org,exact).rows().getFirst().nativeRequestId());
            assertTrue(paths.getLast().endsWith("&request_id="+java.net.URLEncoder.encode(lookup,StandardCharsets.UTF_8)));
        }
        streamed.put("litellm_call_id",sealed);respond(List.of(streamed));
        assertThrows(EnterpriseException.class,()->api.read(org,q(1,20)));
        for(String invalid:List.of(sealed+"\n",sealed+"=", "resp_"+"a".repeat(2044))){
            assertThrows(EnterpriseException.class,()->new Query("2026-10-21","2026-10-22",null,null,null,null,invalid,1,20));
        }
    }
    @Test void timestampsTokenDecimalsAndOnlyPublicErrorCategoriesAreReturned(){
        var a=row("a","org","2026-10-21T16:00:00.001Z");a.put("prompt_tokens",9007199254740993L);a.put("spend",new java.math.BigDecimal("0.000000001"));
        a.put("metadata",Map.of("error_information",Map.of("error_code","429","error_message","private-canary")));a.put("status","failure");
        respond(List.of(a));var row=api.read(org,q(1,20)).rows().getFirst();assertEquals("9007199254740993",row.inputTokens());assertEquals(0,new java.math.BigDecimal("0.000000001").compareTo(new java.math.BigDecimal(row.rawAmount())));
        assertEquals("RATE_LIMIT",row.errorCategory());assertEquals("UNVERIFIED",row.currencyEvidence());assertEquals("STREAMING_MODE_UNVERIFIED",row.ttftState());
        a.put("request_duration_ms",-1);a.put("spend","0");respond(List.of(a));row=api.read(org,q(1,20)).rows().getFirst();assertNull(row.rawAmount());assertNull(row.durationMs());
    }
    @Test void shanghaiNextMidnightIsExcludedAndEqualSecondsSortByActualInstant(){
        respond(List.of(row("edge","org","2026-10-22T16:00:00Z"),row("fraction","org","2026-10-21T16:00:00.001Z"),row("exact","org","2026-10-21T16:00:00Z")));
        assertEquals(List.of("fraction","exact"),api.read(org,q(1,20)).rows().stream().map(Row::nativeRequestId).toList());
    }
    @Test void multiPageIsCompleteAndCappedChangedDuplicateAndMissingPagesAreRejected(){
        var all=new ArrayList<Map<String,Object>>();for(int i=0;i<21;i++)all.add(row("r"+i,"org",Instant.parse("2026-10-21T16:00:00Z").minusSeconds(i).toString()));
        respond(all);assertEquals(21,api.read(org,q(1,50)).total());assertEquals(2,paths.size());
        for(String fault:List.of("capped","count","duplicate","short")){
            when(wire.exchange(eq("GET"),anyString(),isNull(),any(Duration.class))).thenAnswer(c->{String path=c.getArgument(1);boolean second=path.contains("&page=2&");
                var data=new ArrayList<>(all.subList(second?20:0,second?21:20));var reply=page(data,second?2:1,21);
                if(fault.equals("capped"))reply.put("total_is_capped",true);
                if(second && fault.equals("count"))reply.put("total",22);
                if(second && fault.equals("duplicate"))reply.put("data",List.of(all.getFirst()));
                if(second && fault.equals("short"))reply.put("data",List.of());return response(reply);});
            assertThrows(EnterpriseException.class,()->api.read(org,q(1,20)),fault);
        }
    }
    @Test void modelAndStatusFiltersAreAppliedWithinVerifiedOrganizationAndEmptyIsNotExecutionProof(){
        var a=row("a","org","2026-10-21T16:00:00Z");a.put("model_group","route-old");
        var b=row("b","org","2026-10-21T15:00:00Z");respond(List.of(a,b));
        assertEquals("a",api.read(new NativeLogApiAdapter.Scope("org",null,null,Set.of("route-old"),null),q(1,20)).rows().getFirst().nativeRequestId());
        respond(List.of());var empty=api.read(org,q(1,20));assertEquals(0,empty.total());assertEquals("UNCONFIRMED",empty.completeness());
        assertTrue(empty.reasonCodes().contains("ABSENCE_IS_NOT_NONEXECUTION_OR_ZERO_COST_PROOF"));
    }
    @Test void unsafeIdsAndContradictoryTimeOrQueryAreNeverDisclosed(){
        for(String id:List.of("a".repeat(64),"sk-private-key-canary","bad\nrequest")){
            respond(List.of(row(id,"org","2026-10-21T16:00:00Z")));assertThrows(EnterpriseException.class,()->api.read(org,q(1,20)));}
        var a=row("a","org","2026-10-21T16:00:00Z");a.put("endTime","2026-10-20T16:00:00Z");respond(List.of(a));assertThrows(EnterpriseException.class,()->api.read(org,q(1,20)));
        for(String id:List.of("0","-1","1.5","9223372036854775808"))assertThrows(EnterpriseException.class,()->new Query("2026-10-21","2026-10-22",id,null,null,null,null,1,20));
        assertThrows(EnterpriseException.class,()->new Query("2026-10-21","2026-10-22",null,null,null,null,"a".repeat(64),1,20));
    }
    @Test void deploymentSummaryCoversAllFilteredPagesAndKeepsHistoricalIdExactAmountsAndShanghaiDays(){
        var all=new ArrayList<Map<String,Object>>();
        for(int i=0;i<22;i++){
            var r=row("deploy-"+i,"org",Instant.parse("2026-10-21T16:00:20Z").minusSeconds(i).toString());
            r.put("model_id",i%2==0?"deployment-a":"deployment-b");r.put("request_tags",List.of("ancestor"));
            r.put("spend",new java.math.BigDecimal("0.000000001"));all.add(r);
        }
        all.getFirst().put("prompt_tokens",9007199254740993L);all.getFirst().put("status","failure");all.get(1).remove("status");
        var foreign=row("foreign","foreign","2026-10-21T16:00:21Z");foreign.put("model_id","foreign-deployment");all.addFirst(foreign);
        var other=row("other-department","org","2026-10-21T15:59:58Z");other.put("model_id","other-deployment");all.add(other);
        respond(all);var view=api.read(new NativeLogApiAdapter.Scope("org",null,"ancestor",Set.of("route-current"),null),q(2,1));
        assertEquals(22,view.total());assertEquals(1,view.rows().size());assertEquals(2,paths.size());
        var ref=view.deployments();assertEquals("OBSERVED",ref.state());assertEquals("0",ref.unassignedRows());assertEquals(2,ref.groups().size());
        var a=ref.groups().getFirst();assertEquals("deployment-a",a.deploymentId());assertEquals("11",a.totals().logRows());
        assertEquals("9007199254741003",a.totals().inputTokens());assertEquals("0.000000011",a.totals().rawAmount());assertEquals("1",a.totals().failedRows());
        var b=ref.groups().getLast();assertEquals("1",b.totals().unrecognizedRows());assertEquals(List.of("2026-10-21","2026-10-22"),b.days().stream().map(LogDay::shanghaiDate).toList());
        assertEquals("1",b.days().getFirst().metrics().logRows());assertEquals("10",b.days().getLast().metrics().logRows());
        assertFalse(JSON.write(view).contains("foreign-deployment"));assertFalse(JSON.write(view).contains("other-deployment"));
    }
    @Test void organizationDaysUseAllScopedPagesAndTheRequestStartAcrossShanghaiMidnight(){
        var rows=new ArrayList<Map<String,Object>>();
        rows.add(row("upper","org","2026-10-22T16:00:00Z"));
        rows.add(row("other","foreign","2026-10-21T16:00:01Z"));
        rows.add(row("midnight","org","2026-10-21T16:00:00Z"));
        for(int i=0;i<21;i++)rows.add(row("earlier-"+i,"org","2026-10-21T15:59:59.999Z"));
        rows.getLast().put("status","failure");rows.getLast().put("spend",0);rows.getLast().remove("prompt_tokens");
        respond(rows);var view=api.read(org,q(2,20));
        assertEquals(2,paths.size());assertEquals(2,view.rows().size());assertEquals("UNCONFIRMED",view.completeness());
        assertEquals(List.of(
            new LogDay("2026-10-21",new LogMetrics("21","20","1","0",null,"42","63","10")),
            new LogDay("2026-10-22",new LogMetrics("1","1","0","0","1","2","3","0.5"))),view.organizationDays());
        var filtered=new Query("2026-10-21","2026-10-22",null,null,null,"failure",null,1,20);
        assertNull(api.read(org,filtered).organizationDays());
    }
    @Test void absentOrUnsafeDeploymentIdsStayUnassignedAndMissingMetricsPoisonOnlyTheirSum(){
        var all=new ArrayList<Map<String,Object>>();int index=0;
        for(String id:List.of("","sk-private-canary","a".repeat(64),"id-"+"a".repeat(64),"bearer-private-canary","https://private-canary")){
            var r=row("missing-"+index++,"org","2026-10-21T16:00:00Z");r.put("model_id",id);all.add(r);
        }
        all.add(row("absent","org","2026-10-21T16:00:00Z"));
        var missing=row("partial","org","2026-10-21T16:00:00Z");missing.put("model_id","deployment-a");missing.remove("prompt_tokens");missing.put("spend","0");all.add(missing);
        var known=row("known","org","2026-10-21T15:59:59Z");known.put("model_id","deployment-a");all.add(known);
        respond(all);var view=api.read(org,q(1,20));assertEquals("7",view.deployments().unassignedRows());
        var totals=view.deployments().groups().getFirst().totals();assertEquals("2",totals.logRows());assertNull(totals.inputTokens());assertNull(totals.rawAmount());assertEquals("4",totals.outputTokens());
        assertTrue(view.rows().stream().filter(r->r.deploymentId()==null).count()==7);assertFalse(JSON.write(view).contains("private-canary"));
    }
    @Test void deploymentCapacityHidesOnlySummaryAndNeverReturnsTruncatedGroups(){
        var all=new ArrayList<Map<String,Object>>();for(int i=0;i<2001;i++){
            var r=row("request-"+i,"org","2026-10-21T16:00:00Z");r.put("model_id","deployment-"+i);all.add(r);
        }
        respond(all);var v=api.read(org,q(1,20));assertEquals(2001,v.total());assertEquals(20,v.rows().size());
        assertEquals("UNAVAILABLE",v.deployments().state());assertEquals("NATIVE_LOG_DEPLOYMENT_CAPACITY",v.deployments().reasonCode());assertTrue(v.deployments().groups().isEmpty());assertNull(v.deployments().unassignedRows());
        all.removeLast();respond(all);assertEquals(2000,api.read(org,q(1,20)).deployments().groups().size());
    }
    @Test void nativeDecimalTailSurvivesLogAndDeploymentSumWithoutIntermediateDouble(){
        var a=row("amount-a","org","2026-10-21T16:00:00Z");var b=row("amount-b","org","2026-10-21T15:59:59Z");
        a.put("spend",new java.math.BigDecimal("6.0599999999999996e-05"));b.put("spend",new java.math.BigDecimal("5e-324"));
        a.put("model_id","deployment-a");b.put("model_id","deployment-a");respond(List.of(a,b));var value=api.read(org,q(1,20));
        assertEquals("0.000060599999999999996",value.rows().getFirst().rawAmount());
        assertEquals(new java.math.BigDecimal("6.0599999999999996e-05").add(new java.math.BigDecimal("5e-324")).toPlainString(),value.deployments().groups().getFirst().totals().rawAmount());
        a.put("spend",new java.math.BigDecimal("1e309"));respond(List.of(a,b));var partial=api.read(org,q(1,20));
        assertNull(partial.rows().getFirst().rawAmount());assertNull(partial.deployments().groups().getFirst().totals().rawAmount());assertEquals(2,partial.total());
    }
    private void respond(List<Map<String,Object>> rows){paths.clear();when(wire.exchange(eq("GET"),anyString(),isNull(),any(Duration.class))).thenAnswer(c->{String path=c.getArgument(1);paths.add(path);
        int p=Integer.parseInt(path.split("&page=")[1].split("&")[0]);return response(page(rows.subList(Math.min(rows.size(),(p-1)*20),Math.min(rows.size(),p*20)),p,rows.size()));});}
    private static Map<String,Object> page(List<Map<String,Object>> rows,int p,int total){var v=new LinkedHashMap<String,Object>();v.put("data",rows);v.put("total",total);v.put("page",p);v.put("page_size",20);v.put("total_pages",(total+19)/20);v.put("total_is_capped",false);return v;}
    private static LiteLlmAdminAdapter.Response response(Object value){return new LiteLlmAdminAdapter.Response(200,JSON.write(value).getBytes(StandardCharsets.UTF_8));}
    private static Query q(int p,int size){return new Query("2026-10-21","2026-10-22",null,null,null,null,null,p,size);}
    private static Map<String,Object> row(String id,String org,String time){var row=new LinkedHashMap<String,Object>();
        row.put("request_id",id);row.put("organization_id",org);row.put("startTime",time);row.put("endTime","2026-10-22T16:00:01Z");
        row.put("status","success");row.put("model_group","route-current");row.put("request_tags",List.of());row.put("prompt_tokens",1);row.put("completion_tokens",2);row.put("total_tokens",3);row.put("spend",0.5);row.put("request_duration_ms",10);
        row.put("api_key","private-canary");row.put("metadata",Map.of("sensitive","private-canary"));row.put("response","private-canary");return row;}
}
