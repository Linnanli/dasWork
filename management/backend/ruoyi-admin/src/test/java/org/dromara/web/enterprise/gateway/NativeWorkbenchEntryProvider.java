package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.integration.AiJson;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.*;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;

/** Synthetic supplier responses only. Main, Java admission, LiteLLM and the native tools remain real. */
final class NativeWorkbenchEntryProvider {
    private final String entry;
    private final AiJson json;
    private final Map<String,Integer> ordinals=new HashMap<>();
    private Path release,observation;

    NativeWorkbenchEntryProvider(AiJson json) {
        this.json=json;entry=System.getProperty("daswork.native.desktop-diagnostic-entry","");
        assertTrue(Set.of("","chat","queued-follow-up","steer","tools","auto-compact","goal","goal-existing","skills","plugins","active-restart","concurrent","long-tool","authentication-failure","server-logout").contains(entry),"Unknown managed entry probe");
    }
    boolean enabled(){return !entry.isEmpty();}
    String entry(){return entry;}
    boolean recovery(){return "active-restart".equals(entry);}
    boolean concurrent(){return "concurrent".equals(entry);}
    boolean longTool(){return "long-tool".equals(entry);}
    boolean authenticationFailure(){return "authentication-failure".equals(entry);}
    boolean serverLogout(){return "server-logout".equals(entry);}
    boolean terminalFailure(){return authenticationFailure()||serverLogout();}
    int expectedGenerations(){return recovery()||terminalFailure()?1:concurrent()?2:3;}
    int expectedRequests(){return switch(entry){case "active-restart","authentication-failure","server-logout"->1;case "concurrent"->2;case "steer"->4;case "tools","plugins","goal","goal-existing","long-tool"->5;case "auto-compact"->6;default->3;};}
    void configure(Path release,Path observation){this.release=release;this.observation=observation;}

    String response(Map<?,?> body,long generation) throws Exception {
        assertTrue(generation>=1&&generation<=expectedGenerations(),"Unexpected generation");
        var input=((List<?>)body.get("input")).stream().map(json::map).toList();
        var tools=(body.get("tools") instanceof List<?> list?list:List.of()).stream().map(json::map).toList();
        String prompt=json.write(input),scope=Long.toString(generation);
        if(concurrent()){
            // The supplier sees normalized input, not the gateway's private registration metadata.
            // These distinct original UI prompts select fixture responses; real owner proofs are checked separately.
            boolean one=prompt.contains("Concurrent owned task one"),two=prompt.contains("Concurrent owned task two");
            assertTrue(one^two,"Concurrent request must contain exactly its own original prompt");
            scope=one?"concurrent-one":"concurrent-two";
        }
        int ordinal;
        synchronized(ordinals){
            ordinal=ordinals.merge(scope,1,Integer::sum);
            var pending=observation.resolveSibling(observation.getFileName()+".tmp");
            Files.writeString(pending,json.write(Map.of("upstreamCalls",ordinals.values().stream().mapToInt(Integer::intValue).sum(),"generation",generation)));
            Files.move(pending,observation,java.nio.file.StandardCopyOption.ATOMIC_MOVE,java.nio.file.StandardCopyOption.REPLACE_EXISTING);
        }
        int goalGeneration="goal-existing".equals(entry)?2:1;
        int allowed=switch(entry){
            case "steer"->generation==1?2:1;
            case "tools","plugins","long-tool"->generation==1?3:1;
            case "auto-compact"->generation==1?4:1;
            case "goal","goal-existing"->generation==goalGeneration?3:1;
            default->1;
        };
        assertTrue(ordinal<=allowed,"Unexpected supplier retry or additional request");
        for(int previous=1;previous<generation;previous++)assertTrue(prompt.contains("fixture-answer-round-"+previous),"Original assistant history missing");
        if(generation==1&&ordinal==1&&Set.of("steer","queued-follow-up","active-restart","concurrent","server-logout").contains(entry)){
            assertNotNull(release);long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(concurrent()?60:30);
            while(!Files.exists(release)&&System.nanoTime()<until)Thread.sleep(20);
            assertTrue(Files.exists(release),"Original UI did not release the first response");
        }
        if("steer".equals(entry)&&generation==1&&ordinal==2)assertTrue(prompt.contains("Main native steer addition"));
        Map<String,Object> output=message("fixture-answer-round-"+generation);
        if(Set.of("goal","goal-existing").contains(entry)&&generation==goalGeneration){
            assertTrue(tools.stream().anyMatch(tool->"update_goal".equals(tool.get("name"))),"Goal tool missing");
            if(ordinal==2)output=call("update_goal",Map.of("status","complete"),null);
        }
        if("skills".equals(entry)){
            assertTrue(prompt.contains("WORKBENCH_ACCOUNT_SKILL_CATALOG_93a7"));
            if(generation==1)assertTrue(prompt.contains("WORKBENCH_ACCOUNT_SKILL_BODY_7c18"));
            long catalogs=input.stream().filter(value->"developer".equals(value.get("role"))&&json.write(value).contains("WORKBENCH_ACCOUNT_SKILL_CATALOG_93a7")).count();
            assertEquals(generation==3?2:1,catalogs,"Skill enablement was not refreshed");
        }
        if("plugins".equals(entry)){
            for(String marker:List.of("workbench_plugin","workbench_account"))assertEquals(generation!=2,tools.stream().anyMatch(tool->Objects.toString(tool.get("name"),"").contains(marker)),"MCP enablement was not refreshed");
            assertTrue(prompt.contains("WORKBENCH_PLUGIN_SKILL_CATALOG"));
            if(generation==1){
                var markers=List.of("workbench_plugin","workbench_account");
                if(ordinal<=2){
                    var tool=tools.stream().filter(value->Objects.toString(value.get("name"),"").contains(markers.get(ordinal-1))).findFirst().orElseThrow();
                    boolean namespace="namespace".equals(tool.get("type"));
                    var callable=namespace?((List<?>)tool.get("tools")).stream().map(json::map).filter(value->"probe".equals(value.get("name"))).findFirst().orElseThrow():tool;
                    output=call(callable.get("name").toString(),Map.of(),namespace?tool.get("name").toString():null);
                }
                for(String marker:markers.subList(0,Math.min(ordinal-1,2)))assertTrue(prompt.contains("MCP_RESULT_"+marker),"Original MCP result missing");
            }
        }
        if(longTool()&&generation==1){
            if(ordinal==1){
                assertTrue(tools.stream().anyMatch(tool->"exec_command".equals(tool.get("name"))),"Native command tool missing");
                output=call("exec_command",Map.of("cmd","./long-tool.mjs","login",false,"yield_time_ms",1000,"max_output_tokens",1000),null);
            }else if(ordinal==2){
                var session=java.util.regex.Pattern.compile("Process running with session ID (\\d+)").matcher(prompt);
                assertTrue(session.find(),"Original native command session ID missing");
                String originalSession=session.group(1);assertFalse(session.find(),"More than one native command session");
                assertTrue(prompt.contains("LONG_TOOL_STARTED"));
                output=call("write_stdin",Map.of("session_id",Long.parseLong(originalSession),"chars","","yield_time_ms",300000,"max_output_tokens",1000),null);
            }else assertTrue(prompt.contains("LONG_TOOL_DONE"),"Original long command did not finish");
        }
        boolean compact="auto-compact".equals(entry);
        if(generation==1&&Set.of("tools","auto-compact").contains(entry)){
            if(compact&&ordinal==2){assertTrue(tools.isEmpty(),"Automatic compaction must have no tools");output=message("The approved fixture command completed. Continue updating notes.txt.");}
            else {
                int step=ordinal-(compact&&ordinal>2?1:0);
                if(step<=2){
                    var tool=tools.stream().filter(value->Set.of("shell_command","shell","exec_command").contains(value.get("name"))).findFirst().orElseThrow();
                    if(step==2&&!compact)assertTrue(prompt.contains("WORKBENCH_COMMAND_APPROVED"),"Original command result missing");
                    String command=step==1?"printf 'WORKBENCH_COMMAND_APPROVED\\n' > command-marker.txt; cat command-marker.txt; pwd":"apply_patch <<'PATCH'\n*** Begin Patch\n*** Update File: notes.txt\n@@\n-before\n+after from workbench\n*** End Patch\nPATCH";
                    var arguments=new LinkedHashMap<String,Object>();
                    if("exec_command".equals(tool.get("name"))){arguments.put("cmd",command);arguments.put("login",false);arguments.put("max_output_tokens",1000);}
                    else {var properties=json.map(json.map(tool.get("parameters")).get("properties"));arguments.put("command","array".equals(json.map(properties.get("command")).get("type"))?List.of("/bin/sh","-c",command):command);}
                    if(step==1){arguments.put("sandbox_permissions","require_escalated");arguments.put("justification","Verify one approved command in the disposable workbench project.");}
                    output=call(tool.get("name").toString(),arguments,null);
                }
            }
        }
        return NativeDiagnosticWorkbenchIT.responseEvents(body,output,compact&&generation==1&&ordinal==1?2_000_000:20);
    }
    private Map<String,Object> call(String name,Map<String,Object> arguments,String namespace){
        var output=new LinkedHashMap<String,Object>();output.put("type","function_call");output.put("id","fc-"+UUID.randomUUID());output.put("status","completed");
        output.put("call_id","call-"+UUID.randomUUID());output.put("name",name);output.put("arguments",json.write(arguments));if(namespace!=null)output.put("namespace",namespace);return output;
    }
    private static Map<String,Object> message(String text){return Map.of("type","message","id","message-"+UUID.randomUUID(),"status","completed","role","assistant","content",List.of(Map.of("type","output_text","text",text,"annotations",List.of())));}
}
