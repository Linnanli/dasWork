package org.dromara.web.enterprise.gateway;

import cn.dev33.satoken.annotation.SaIgnore;
import jakarta.servlet.http.HttpServletRequest;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.io.IOException;
import java.util.*;

/** Test-only historical HTTP protocol; excluded from production packaging. */
@org.springframework.boot.test.context.TestComponent
@SaIgnore @RestController @RequestMapping("/enterprise/internal/ai/native-request-registrations")
@ConditionalOnProperty(name={"enterprise.enabled","enterprise.ai.gateway.enabled"},havingValue="true")
public final class HistoricalGatewayRequestRegistrationControllerFixture {
    public record Registration(int schemaVersion,String profile,String authenticatedKeyFingerprint,String logicalRequestId,
        String nativeThreadId,String nativeTurnId,String route,String requestDigest){
        @Override public String toString(){return "Registration[schemaVersion="+schemaVersion+"]";}
    }
    public record Control(int schemaVersion,String profile){ }
    public record Completion(int schemaVersion,String profile,Boolean transportFinished){ }
    private final HistoricalNativeRequestRegistrationFixture registrations;private final HistoricalNativeRequestAdmissionFixture admissions;private final AiJson json;
    public HistoricalGatewayRequestRegistrationControllerFixture(HistoricalNativeRequestRegistrationFixture registrations,HistoricalNativeRequestAdmissionFixture admissions,AiJson json){
        this.registrations=registrations;this.admissions=admissions;this.json=json;
    }
    @PostMapping(consumes="application/json") public R<Map<String,Object>> register(HttpServletRequest request) throws IOException {
        AiJson.query(Set.of());var principal=GatewayServiceIdentity.principal(request);var input=NativeRequestProtocol.read(request,json,Registration.class);
        NativeRequestProtocol.require(input.schemaVersion(),input.profile(),NativeRequestRegistrationStore.PROFILE);
        return R.ok(NativeRequestProtocol.registration(registrations.register(principal,input.authenticatedKeyFingerprint(),input.logicalRequestId(),input.nativeThreadId(),input.nativeTurnId(),input.route(),input.requestDigest())));
    }
    @GetMapping("/{id}") public R<Map<String,Object>> get(@PathVariable String id,HttpServletRequest request){
        AiJson.query(Set.of());return R.ok(NativeRequestProtocol.snapshot(registrations.snapshot(GatewayServiceIdentity.principal(request),AiJson.uuid(id).toString())));
    }
    @GetMapping("/{id}/execution-deadline") public R<NativeRequestAdmissionStore.ExecutionDeadline> executionDeadline(@PathVariable String id,HttpServletRequest request){
        AiJson.query(Set.of());return R.ok(admissions.executionDeadline(GatewayServiceIdentity.principal(request),AiJson.uuid(id).toString()));
    }
    @PostMapping(value="/{id}:admit",consumes="application/json") public R<Map<String,Object>> admit(@PathVariable String id,HttpServletRequest request) throws IOException {
        AiJson.query(Set.of());var principal=GatewayServiceIdentity.principal(request);control(request);
        return R.ok(NativeRequestProtocol.admission(admissions.admit(principal,AiJson.uuid(id).toString())));
    }
    @PostMapping(value="/{id}:cancel",consumes="application/json") public R<Map<String,Object>> cancel(@PathVariable String id,HttpServletRequest request) throws IOException {
        AiJson.query(Set.of());var principal=GatewayServiceIdentity.principal(request);control(request);
        return R.ok(NativeRequestProtocol.admission(admissions.cancel(principal,AiJson.uuid(id).toString())));
    }
    @PostMapping(value="/{id}:finish",consumes="application/json") public R<Map<String,Object>> finish(@PathVariable String id,HttpServletRequest request) throws IOException {
        AiJson.query(Set.of());var principal=GatewayServiceIdentity.principal(request);var input=NativeRequestProtocol.read(request,json,Completion.class);
        NativeRequestProtocol.require(input.schemaVersion(),input.profile(),NativeRequestAdmissionStore.PROFILE);if(input.transportFinished()==null)throw AiJson.invalid();
        return R.ok(NativeRequestProtocol.admission(admissions.finish(principal,AiJson.uuid(id).toString(),input.transportFinished())));
    }
    private void control(HttpServletRequest request) throws IOException {
        var input=NativeRequestProtocol.read(request,json,Control.class);NativeRequestProtocol.require(input.schemaVersion(),input.profile(),NativeRequestAdmissionStore.PROFILE);
    }
}
