package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;
import java.nio.charset.StandardCharsets;
import java.util.*;
import static org.dromara.web.enterprise.gateway.GatewayPricedAccountingService.WireProfile.*;
import static org.junit.jupiter.api.Assertions.*;

class GatewayProviderUsageTest {
    private final AiJson json=new AiJson(JsonMapper.builder().build());
    private static final String CHAT_USAGE="{\"prompt_tokens\":10,\"prompt_cache_hit_tokens\":3,\"prompt_cache_miss_tokens\":7,\"completion_tokens\":2,\"total_tokens\":12}";
    private static final String RESPONSE_USAGE="{\"input_tokens\":10,\"input_tokens_details\":{\"cached_tokens\":3},\"output_tokens\":2,\"total_tokens\":12}";
    @Test void terminalJsonUsesStrictProviderIdentityAndCountsForBothWireProfiles(){
        var chat=read(CHAT_JSON,chat(false,CHAT_USAGE,"stop"));assertEquals(10,chat.inputTokens());assertEquals(3,chat.cacheReadTokens());
        assertEquals(2,read(RESPONSES_JSON,response("completed",RESPONSE_USAGE)).outputTokens());
        code("PROVIDER_RESPONSE_MISMATCH",()->read(CHAT_JSON,chat(false,CHAT_USAGE,"stop").replace("req-1","other")));
        code("PROVIDER_RESPONSE_MISMATCH",()->read(RESPONSES_JSON,response("completed",RESPONSE_USAGE).replace("deepseek-flash","other")));
    }
    @Test void nonSuccessTerminalStillNeedsActualBillableUsageAndMissingUsageNeverMeansZero(){
        assertEquals(2,read(RESPONSES_JSON,response("failed",RESPONSE_USAGE)).outputTokens());
        code("USAGE_INCOMPLETE",()->read(RESPONSES_JSON,response("failed","null")));
        code("USAGE_INCOMPLETE",()->read(CHAT_JSON,chat(false,"{}","aborted")));
        code("PROVIDER_TERMINAL_UNAVAILABLE",()->read(RESPONSES_JSON,response("in_progress",RESPONSE_USAGE)));
        code("PROVIDER_TERMINAL_UNAVAILABLE",()->read(CHAT_JSON,chat(false,CHAT_USAGE,null)));
    }
    @Test void chatSseRequiresUniqueFinalUsageThenDoneAndSupportsMultilineDataCrLfAndComments(){
        String chunk=chat(true,CHAT_USAGE,"stop").replace(",\"usage\"",",\n\"usage\"");
        String raw=": heartbeat\r\n\r\ndata: "+chat(true,"null",null)+"\r\n\r\ndata: "+chunk.replace("\n","\r\ndata: ")+"\r\n\r\ndata: [DONE]\r\n\r\n";
        assertEquals(3,read(CHAT_SSE,raw).cacheReadTokens());
        code("PROVIDER_TERMINAL_UNAVAILABLE",()->read(CHAT_SSE,raw.replace("data: [DONE]\r\n\r\n","")));
        code("PROVIDER_TERMINAL_UNAVAILABLE",()->read(CHAT_SSE,raw+"data: [DONE]\n\n"));
        code("PROVIDER_TERMINAL_UNAVAILABLE",()->read(CHAT_SSE,"data: "+chat(true,CHAT_USAGE,"stop")+"\n\ndata: "+chat(true,CHAT_USAGE,"stop")+"\n\ndata: [DONE]\n\n"));
    }
    @Test void chatForeignChunkOrUnfinishedAndIncompleteUsageCannotSupplyAuthoritativeTotals(){
        code("PROVIDER_RESPONSE_MISMATCH",()->read(CHAT_SSE,"data: "+chat(true,"null",null).replace("req-1","other")+"\n\ndata: "+chat(true,CHAT_USAGE,"stop")+"\n\ndata: [DONE]\n\n"));
        code("USAGE_INCOMPLETE",()->read(CHAT_SSE,"data: "+chat(true,"null","stop")+"\n\ndata: [DONE]\n\n"));
        code("PROVIDER_TERMINAL_UNAVAILABLE",()->read(CHAT_SSE,"data: "+chat(true,CHAT_USAGE,null)+"\n\ndata: [DONE]\n\n"));
    }
    @Test void responseSseAcceptsMonotonicGapsAndExactlyOneTypedTerminalResponse(){
        String raw=event("response.created",0,response("in_progress","null"))+event("response.completed",20,response("completed",RESPONSE_USAGE));
        assertEquals(10,read(RESPONSES_SSE,raw).inputTokens());
        code("PROVIDER_TERMINAL_UNAVAILABLE",()->read(RESPONSES_SSE,raw+event("response.completed",21,response("completed",RESPONSE_USAGE))));
        code("PROVIDER_TERMINAL_UNAVAILABLE",()->read(RESPONSES_SSE,raw.replace("\"sequence_number\":20","\"sequence_number\":0")));
        code("PROVIDER_TERMINAL_UNAVAILABLE",()->read(RESPONSES_SSE,raw.replace("event: response.completed","event: response.failed")));
    }
    @Test void responseSseMissingCreatedWrongStatusForeignIdAndMissingFinalDelimiterAreRejected(){
        String first=event("response.created",0,response("in_progress","null")),last=event("response.incomplete",1,response("incomplete",RESPONSE_USAGE));
        code("PROVIDER_TERMINAL_UNAVAILABLE",()->read(RESPONSES_SSE,last));
        code("PROVIDER_RESPONSE_MISMATCH",()->read(RESPONSES_SSE,first.replace("req-1","other")+last));
        code("PROVIDER_TERMINAL_UNAVAILABLE",()->read(RESPONSES_SSE,first+last.replace("\"status\":\"incomplete\"","\"status\":\"completed\"")));
        code("PROVIDER_TERMINAL_UNAVAILABLE",()->read(RESPONSES_SSE,(first+last).stripTrailing()));
        code("PROVIDER_TERMINAL_UNAVAILABLE",()->read(RESPONSES_SSE,(first+last).stripTrailing()+"\n"));
    }
    @Test void duplicateJsonKeysMalformedUtf8AndNumericCoercionsCannotBecomeZero(){
        code("PROVIDER_TERMINAL_UNAVAILABLE",()->read(CHAT_JSON,chat(false,CHAT_USAGE,"stop").replace("\"id\":\"req-1\"","\"id\":\"req-1\",\"id\":\"req-1\"")));
        code("PROVIDER_TERMINAL_UNAVAILABLE",()->GatewayProviderUsage.read(json,CHAT_JSON,new byte[]{(byte)0xff},"req-1","deepseek-flash"));
        code("USAGE_INCOMPLETE",()->read(CHAT_JSON,chat(false,CHAT_USAGE.replace("\"prompt_tokens\":10","\"prompt_tokens\":\"10\""),"stop")));
    }
    private GatewayPricing.Usage read(GatewayPricedAccountingService.WireProfile profile,String raw){return GatewayProviderUsage.read(json,profile,raw.getBytes(StandardCharsets.UTF_8),"req-1","deepseek-flash");}
    static String chat(boolean stream,String usage,String reason){return "{\"id\":\"req-1\",\"model\":\"deepseek-flash\",\"object\":\""+(stream?"chat.completion.chunk":"chat.completion")+"\",\"choices\":[{\"index\":0,\"finish_reason\":"+(reason==null?"null":"\""+reason+"\"")+"}],\"usage\":"+usage+"}";}
    static String response(String status,String usage){return "{\"id\":\"req-1\",\"model\":\"deepseek-flash\",\"object\":\"response\",\"status\":\""+status+"\",\"usage\":"+usage+"}";}
    static String event(String type,int sequence,String response){return "event: "+type+"\ndata: {\"type\":\""+type+"\",\"sequence_number\":"+sequence+",\"response\":"+response+"}\n\n";}
    private static void code(String expected,Runnable action){assertEquals(expected,assertThrows(EnterpriseException.class,action::run).code());}
}
