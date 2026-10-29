package org.dromara.web.enterprise.gateway;

import jakarta.servlet.http.HttpServletRequest;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.*;
import java.util.*;

/** Versioned V2 wire views. Existing hold storage does not imply a V1 confirmation on this protocol. */
final class NativeRequestProtocol {
    private NativeRequestProtocol(){ }
    static Map<String,Object> registration(NativeRequestRegistrationStore.Registration original){
        var out=base(NativeRequestRegistrationStore.PROFILE);
        out.put("id",original.id());out.put("serviceId",original.serviceId());out.put("gatewayId",original.gatewayId());out.put("owner",original.owner());
        out.put("nativeTurnId",original.nativeTurnId());out.put("route",original.route());out.put("requestDigest",original.requestDigest());out.put("ownerHash",original.ownerHash());
        out.put("nonce",original.nonce());out.put("issuedAt",original.issuedAt().toString());out.put("expiresAt",original.expiresAt().toString());
        out.put("state",original.state());out.put("version",Long.toString(original.version()));out.put("confirmationHash",original.confirmationHash());return out;
    }
    static Map<String,Object> snapshot(NativeRequestRegistrationStore.Snapshot original){
        var out=base("NATIVE_REQUEST_SNAPSHOT_V2");out.put("registration",registration(original.registration()));out.put("execution",execution(original.execution()));return out;
    }
    static Map<String,Object> admission(NativeRequestAdmissionStore.Result result){
        var out=base(NativeRequestAdmissionStore.PROFILE);out.put("registrationId",result.registrationId());out.put("execution",execution(result.original()));out.put("maySend",result.maySend());return out;
    }
    static Map<String,Object> discovery(List<NativeRequestRegistrationStore.Registration> found){
        var out=base("NATIVE_REQUEST_REGISTRATION_DISCOVERY_V2");out.put("registrations",found.stream().map(NativeRequestProtocol::registration).toList());return out;
    }
    private static Map<String,Object> execution(GatewayRequestHoldStore.Hold original){
        if(original==null)return null;var out=base("NATIVE_REQUEST_EXECUTION_V2");out.put("registrationId",original.id());
        out.put("serviceId",original.serviceId());out.put("gatewayId",original.gatewayId());out.put("ownerHash",original.ownerHash());
        out.put("nativeTurnId",original.nativeTurnId());out.put("requestDigest",original.requestDigest());out.put("confirmationHash",original.confirmationHash());
        out.put("state",original.state());out.put("version",Long.toString(original.version()));out.put("sendClaimedAt",original.sendClaimedAt().toString());return out;
    }
    private static LinkedHashMap<String,Object> base(String profile){var out=new LinkedHashMap<String,Object>();out.put("schemaVersion",2);out.put("profile",profile);return out;}
    static void require(int schemaVersion,String actual,String expected){if(schemaVersion!=2||!expected.equals(actual))throw AiJson.invalid();}
    static <T> T read(HttpServletRequest request,AiJson json,Class<T> type) throws IOException {
        if(request.getContentLengthLong()>2048)throw oversized();byte[] bytes=request.getInputStream().readNBytes(2049);if(bytes.length>2048)throw oversized();
        String text;try{text=StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(bytes)).toString();}
        catch(CharacterCodingException failure){throw AiJson.invalid();}return json.read(text,type);
    }
    private static EnterpriseException oversized(){return new EnterpriseException("VALIDATION_ERROR",413,"V2 请求控制信封超出大小限制");}
}
