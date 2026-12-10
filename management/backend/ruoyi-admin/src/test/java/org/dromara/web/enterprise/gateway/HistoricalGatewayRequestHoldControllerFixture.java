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

/** Explicit historical HTTP fixture, excluded from default Boot test scanning and production packaging. */
@org.springframework.boot.test.context.TestComponent
@SaIgnore @RestController @RequestMapping("/enterprise/internal/ai/native-request-holds")
@ConditionalOnProperty(name={"enterprise.enabled","enterprise.ai.gateway.enabled"},havingValue="true")
public final class HistoricalGatewayRequestHoldControllerFixture {
    public record Observation(int schemaVersion,String authenticatedKeyFingerprint,String logicalRequestId,String nativeThreadId,String nativeTurnId,String requestDigest){
        @Override public String toString(){return "Observation[schemaVersion="+schemaVersion+"]";}
    }
    public record CredentialFailure(int schemaVersion,String presentedKeyFingerprint){
        @Override public String toString(){return "CredentialFailure[schemaVersion="+schemaVersion+"]";}
    }
    public record Control(int schemaVersion){ }
    public record Completion(int schemaVersion,Boolean transportFinished){ }
    private final HistoricalGatewayRequestHoldFixture holds;private final AiJson json;
    public HistoricalGatewayRequestHoldControllerFixture(HistoricalGatewayRequestHoldFixture holds,AiJson json){this.holds=holds;this.json=json;}
    @PostMapping(consumes="application/json") public R<Map<String,Object>> observe(HttpServletRequest request) throws IOException {
        AiJson.query(Set.of());var principal=GatewayServiceIdentity.principal(request);Observation input=read(request,Observation.class);
        if(input.schemaVersion()!=1)throw AiJson.invalid();
        return R.ok(DesktopRequestHoldService.view(holds.observeAuthenticated(principal,input.authenticatedKeyFingerprint(),input.logicalRequestId(),input.nativeThreadId(),input.nativeTurnId(),input.requestDigest())));
    }
    @GetMapping("/{id}") public R<Map<String,Object>> get(@PathVariable String id,HttpServletRequest request){
        AiJson.query(Set.of());return R.ok(DesktopRequestHoldService.view(holds.get(GatewayServiceIdentity.principal(request),AiJson.uuid(id).toString())));
    }
    @GetMapping("/{id}/execution-deadline") public R<GatewayRequestHoldStore.ExecutionDeadline> executionDeadline(@PathVariable String id,HttpServletRequest request){
        AiJson.query(Set.of());return R.ok(holds.executionDeadline(GatewayServiceIdentity.principal(request),AiJson.uuid(id).toString()));
    }
    @PostMapping(value="/{id}:claim",consumes="application/json") public R<Map<String,Object>> claim(@PathVariable String id,HttpServletRequest request) throws IOException {
        AiJson.query(Set.of());var principal=GatewayServiceIdentity.principal(request);control(request);id=AiJson.uuid(id).toString();
        var claimed=holds.claim(principal,id);var response=new LinkedHashMap<String,Object>();
        response.put("original",DesktopRequestHoldService.view(claimed.original()));response.put("maySend",claimed.maySend());return R.ok(response);
    }
    @PostMapping(value="/{id}:cancel",consumes="application/json") public R<Map<String,Object>> cancel(@PathVariable String id,HttpServletRequest request) throws IOException {
        AiJson.query(Set.of());var principal=GatewayServiceIdentity.principal(request);control(request);
        return R.ok(DesktopRequestHoldService.view(holds.cancel(principal,AiJson.uuid(id).toString())));
    }
    @PostMapping(value="/{id}:finish",consumes="application/json") public R<Map<String,Object>> finish(@PathVariable String id,HttpServletRequest request) throws IOException {
        AiJson.query(Set.of());var principal=GatewayServiceIdentity.principal(request);Completion input=read(request,Completion.class);
        if(input.schemaVersion()!=1||input.transportFinished()==null)throw AiJson.invalid();
        return R.ok(DesktopRequestHoldService.view(holds.finish(principal,AiJson.uuid(id).toString(),input.transportFinished())));
    }
    @PostMapping(value="/{id}:authentication-failed",consumes="application/json") public R<Map<String,Object>> authenticationFailed(@PathVariable String id,HttpServletRequest request) throws IOException {
        AiJson.query(Set.of());var principal=GatewayServiceIdentity.principal(request);control(request);
        var failed=holds.failAuthentication(principal,AiJson.uuid(id).toString());
        return R.ok(Map.of("taskId",failed.taskId(),"generation",failed.generation(),"holdId",failed.holdId(),"nativeThreadId",failed.nativeThreadId(),"nativeTurnId",failed.nativeTurnId(),"detectedAt",failed.detectedAt().toString(),"errorCode","NATIVE_AUTHENTICATION_TERMINATED"));
    }
    /** No caller-supplied task/generation/turn is accepted, and this result never authorizes dispatch. */
    @PostMapping(value="/credential-authentication-failed",consumes="application/json") public R<Map<String,Object>> credentialAuthenticationFailed(HttpServletRequest request) throws IOException {
        AiJson.query(Set.of());var principal=GatewayServiceIdentity.principal(request);CredentialFailure input=read(request,CredentialFailure.class);
        if(input.schemaVersion()!=1)throw AiJson.invalid();var failed=holds.failCredentialAuthentication(principal,input.presentedKeyFingerprint());
        return R.ok(Map.of("taskId",failed.taskId(),"generation",failed.generation(),"detectedAt",failed.detectedAt().toString(),"errorCode","NATIVE_AUTHENTICATION_TERMINATED"));
    }
    private void control(HttpServletRequest request) throws IOException {if(read(request,Control.class).schemaVersion()!=1)throw AiJson.invalid();}
    private <T> T read(HttpServletRequest request,Class<T> type) throws IOException {
        if(request.getContentLengthLong()>2048)throw oversized();byte[] bytes=request.getInputStream().readNBytes(2049);if(bytes.length>2048)throw oversized();
        String text;try{text=StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(bytes)).toString();}
        catch(CharacterCodingException failure){throw AiJson.invalid();}
        return json.read(text,type);
    }
    private static EnterpriseException oversized(){return new EnterpriseException("VALIDATION_ERROR",413,"暂扣请求控制信封超出大小限制");}
}
