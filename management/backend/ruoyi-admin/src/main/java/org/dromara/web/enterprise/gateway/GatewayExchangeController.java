package org.dromara.web.enterprise.gateway;

import cn.dev33.satoken.annotation.SaIgnore;
import jakarta.servlet.http.HttpServletRequest;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.*;
import java.util.*;
import static org.dromara.web.enterprise.gateway.GatewayAccountingService.*;

/** SaIgnore is reached only after physical gateway TLS and PG identity gates. These endpoints never grant dispatch. */
@RestController @SaIgnore @RequestMapping("/enterprise/internal/ai")
@ConditionalOnProperty(name={"enterprise.enabled","enterprise.ai.gateway.enabled"},havingValue="true")
public final class GatewayExchangeController {
    private static final int MAX_JSON_BYTES=6*1024*1024;
    public record BodyWrite(int schemaVersion,Long byteOffset,String bytes,String hash,Boolean terminal){
        @Override public String toString(){return "BodyWrite[schemaVersion="+schemaVersion+"]";}
    }
    public record UsageWrite(int schemaVersion,String eventId,String providerRequestId,GatewayPricedAccountingService.SourceReference source){ }
    private final GatewayExchangeService exchanges;private final AiJson json;
    public GatewayExchangeController(GatewayExchangeService exchanges,AiJson json){this.exchanges=exchanges;this.json=json;}
    @PutMapping(value="/attempts/{id}/body/{direction}/{sequence}",consumes="application/json")
    public R<BodyReceipt> body(@PathVariable String id,@PathVariable String direction,@PathVariable String sequence,HttpServletRequest request) throws IOException {
        AiJson.query(Set.of());BodyWrite value=json.read(read(request,MAX_JSON_BYTES),BodyWrite.class);
        if(value.schemaVersion()!=1 || value.byteOffset()==null || value.byteOffset()<0 || value.bytes()==null || value.hash()==null || value.terminal()==null)throw AiJson.invalid();
        byte[] bytes;Direction flow;
        try{bytes=Base64.getDecoder().decode(value.bytes());flow=Direction.valueOf(direction);}catch(IllegalArgumentException failure){throw AiJson.invalid();}
        if(!Base64.getEncoder().encodeToString(bytes).equals(value.bytes()))throw AiJson.invalid();
        return R.ok(exchanges.append(GatewayServiceIdentity.principal(request),id,flow,AiJson.version(sequence,true),value.byteOffset(),bytes,value.hash(),value.terminal()));
    }
    @PostMapping(value="/attempts/{id}/usage-events",consumes="application/json")
    public R<GatewayPricedAccountingService.UsageReceipt> usage(@PathVariable String id,HttpServletRequest request) throws IOException {
        AiJson.query(Set.of());UsageWrite value=json.read(read(request,8192),UsageWrite.class);if(value.schemaVersion()!=1)throw AiJson.invalid();
        return R.ok(exchanges.usage(GatewayServiceIdentity.principal(request),id,value.eventId(),value.providerRequestId(),value.source()));
    }
    @GetMapping("/attempts/{id}/recovery")
    public R<GatewayExchangeService.Recovery> recovery(@PathVariable String id,HttpServletRequest request){AiJson.query(Set.of());return R.ok(exchanges.recovery(GatewayServiceIdentity.principal(request),id));}
    private static String read(HttpServletRequest request,int limit) throws IOException {
        if(request.getContentLengthLong()>limit)throw oversized();byte[] bytes=request.getInputStream().readNBytes(limit+1);if(bytes.length>limit)throw oversized();
        try{return StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(bytes)).toString();}
        catch(CharacterCodingException failure){throw AiJson.invalid();}
    }
    private static EnterpriseException oversized(){return new EnterpriseException("GATEWAY_BODY_ENVELOPE_TOO_LARGE",413,"正文片段信封超出大小限制");}
}
