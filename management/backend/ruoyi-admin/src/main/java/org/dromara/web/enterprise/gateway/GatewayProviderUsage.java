package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import java.nio.ByteBuffer;
import java.nio.charset.*;
import java.util.*;
import static org.dromara.web.enterprise.gateway.GatewayPricedAccountingService.WireProfile;

/** Bounded decoding of an already durable response; this parser does not authenticate an upstream connection. */
final class GatewayProviderUsage {
    private record Frame(String event,String data) { }
    private static final Set<String> CHAT_END=Set.of("stop","length","tool_calls","content_filter","insufficient_system_resource","aborted");
    private static final Set<String> RESPONSE_END=Set.of("completed","incomplete","failed");
    private static final Set<String> RESPONSE_EVENTS=Set.of("response.created","response.in_progress","response.output_item.added","response.output_item.done",
        "response.content_part.added","response.content_part.done","response.reasoning_text.delta","response.reasoning_text.done","response.output_text.delta",
        "response.output_text.done","response.function_call_arguments.delta","response.function_call_arguments.done","response.custom_tool_call_input.delta",
        "response.custom_tool_call_input.done","response.completed","response.incomplete","response.failed");
    private GatewayProviderUsage(){ }
    static GatewayPricing.Usage read(AiJson json,WireProfile profile,byte[] bytes,String requestId,String model) {
        if(bytes==null || bytes.length==0 || bytes.length>16*1024*1024 || profile==null)throw unavailable();
        String raw;
        try{raw=StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(bytes)).toString();}
        catch(CharacterCodingException failure){throw unavailable();}
        try{return switch(profile){
            case CHAT_JSON -> chat(json,object(json,raw),requestId,model,false);
            case RESPONSES_JSON -> response(json,object(json,raw),requestId,model,null);
            case CHAT_SSE -> chatStream(json,frames(raw),requestId,model);
            case RESPONSES_SSE -> responseStream(json,frames(raw),requestId,model);
        };}catch(EnterpriseException failure){if("VALIDATION_ERROR".equals(failure.code()))throw unavailable();throw failure;}
    }
    private static GatewayPricing.Usage chat(AiJson json,Map<String,Object> value,String id,String model,boolean chunk) {
        identity(value,id,model,chunk?"chat.completion.chunk":"chat.completion");
        if(!finished(value))throw unavailable();return usage(json,value,GatewayPricing.CHAT);
    }
    private static GatewayPricing.Usage response(AiJson json,Map<String,Object> value,String id,String model,String event) {
        identity(value,id,model,"response");Object status=value.get("status");
        if(!(status instanceof String) || !RESPONSE_END.contains(status) || (event!=null && !event.equals("response."+status)))throw unavailable();
        return usage(json,value,GatewayPricing.RESPONSES);
    }
    private static GatewayPricing.Usage chatStream(AiJson json,List<Frame> frames,String id,String model) {
        GatewayPricing.Usage result=null;boolean done=false;
        for(var frame:frames){
            if(done || frame.event()!=null)throw unavailable();
            if("[DONE]".equals(frame.data())){if(result==null)throw unavailable();done=true;continue;}
            if(result!=null)throw unavailable();var value=object(json,frame.data());identity(value,id,model,"chat.completion.chunk");
            if(value.get("usage")!=null)result=chat(json,value,id,model,true);
            else if(finished(value))throw new EnterpriseException("USAGE_INCOMPLETE",409,"终态响应缺少完整用量");
        }
        if(!done)throw unavailable();return result;
    }
    private static GatewayPricing.Usage responseStream(AiJson json,List<Frame> frames,String id,String model) {
        GatewayPricing.Usage result=null;long previous=-1;boolean created=false;
        for(var frame:frames){
            if(result!=null)throw unavailable();var value=object(json,frame.data());Object type=value.get("type"),sequence=value.get("sequence_number");
            if(!(type instanceof String event) || !RESPONSE_EVENTS.contains(event) || !event.equals(frame.event())
                || !(sequence instanceof Integer || sequence instanceof Long) || ((Number)sequence).longValue()<=previous)throw unavailable();
            previous=((Number)sequence).longValue();
            if(!created){if(!"response.created".equals(event) || previous!=0)throw unavailable();created=true;}
            else if("response.created".equals(event))throw unavailable();
            if(value.get("response")!=null)identity(map(value.get("response")),id,model,"response");
            if(RESPONSE_END.contains(event.substring("response.".length())))result=response(json,map(value.get("response")),id,model,event);
            else if(("response.created".equals(event) || "response.in_progress".equals(event))
                && !"in_progress".equals(map(value.get("response")).get("status")))throw unavailable();
        }
        if(result==null)throw unavailable();return result;
    }
    private static List<Frame> frames(String raw) {
        if(raw.startsWith("\ufeff"))raw=raw.substring(1);var result=new ArrayList<Frame>();var data=new StringBuilder();String event=null;boolean hasData=false;
        String[] lines=raw.split("\r\n|\r|\n",-1);int count=raw.endsWith("\n") || raw.endsWith("\r")?lines.length-1:lines.length;
        for(int i=0;i<count;i++){String line=lines[i];
            if(line.isEmpty()){
                if(hasData){result.add(new Frame(event,data.substring(0,data.length()-1)));if(result.size()>65536)throw unavailable();}
                data.setLength(0);event=null;hasData=false;continue;
            }
            if(line.startsWith(":"))continue;int colon=line.indexOf(':');String field=colon<0?line:line.substring(0,colon),value=colon<0?"":line.substring(colon+1);
            if(value.startsWith(" "))value=value.substring(1);
            if("data".equals(field)){hasData=true;data.append(value).append('\n');}
            else if("event".equals(field)){if(event!=null)throw unavailable();event=value;}
        }
        if(hasData || event!=null || result.isEmpty())throw unavailable();return result;
    }
    private static boolean finished(Map<String,Object> value){
        if(!(value.get("choices") instanceof List<?> choices) || choices.size()!=1)throw unavailable();var choice=map(choices.getFirst());
        if(!Integer.valueOf(0).equals(choice.get("index")))throw unavailable();Object end=choice.get("finish_reason");
        if(end==null)return false;if(!(end instanceof String) || !CHAT_END.contains(end))throw unavailable();return true;
    }
    private static GatewayPricing.Usage usage(AiJson json,Map<String,Object> value,String profile){if(!(value.get("usage") instanceof Map<?,?>))throw new EnterpriseException("USAGE_INCOMPLETE",409,"终态响应缺少完整用量");return GatewayPricing.usage(json,profile,json.write(value.get("usage")));}
    private static void identity(Map<String,Object> value,String id,String model,String kind){if(!Objects.equals(id,value.get("id")) || !Objects.equals(model,value.get("model")) || !kind.equals(value.get("object")))throw new EnterpriseException("PROVIDER_RESPONSE_MISMATCH",409,"终态响应无法对应原上游请求");}
    private static Map<String,Object> object(AiJson json,String raw){return map(json.read(raw,Map.class));}
    @SuppressWarnings("unchecked") private static Map<String,Object> map(Object value){if(!(value instanceof Map<?,?>))throw unavailable();return (Map<String,Object>)value;}
    private static EnterpriseException unavailable(){return new EnterpriseException("PROVIDER_TERMINAL_UNAVAILABLE",409,"上游终态响应不完整或不可核对");}
}
