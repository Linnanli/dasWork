package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import java.time.*;
import java.util.*;

/** Current deployment's native endpoint check. It grants no employee authorization, budget or activation. */
public final class NativeModelHealthApiAdapter {
    public record Observation(NativeModelApiAdapter.ManagedIdentity identity,String commandId,String state,String errorCode,Instant observedAt) {
        public String scope(){return "MANAGEMENT_CHANNEL_ENDPOINT_CHECK";}
    }
    public record DraftObservation(String state, String errorCode, Integer nativeStatus, Instant observedAt) { }
    private final LiteLlmAdminAdapter transport;private final Clock clock;
    public NativeModelHealthApiAdapter(LiteLlmAdminAdapter transport,Clock clock){
        this.transport=Objects.requireNonNull(transport);this.clock=Objects.requireNonNull(clock);
    }
    /** May invoke a provider through native /health. Caller must own the administrator's once-send command. */
    public Observation check(NativeModelApiAdapter.ManagedSpecification spec){
        Objects.requireNonNull(spec);
        LiteLlmAdminAdapter.Response response;
        try{response=transport.exchange("GET","/health?model_id="+spec.identity().deploymentId(),null);}
        catch(EnterpriseException failure){throw unavailable();}
        String error = endpointFailure(transport, response, spec.identity().deploymentId());
        return new Observation(spec.identity(), spec.commandId(), error == null ? "PASSED" : "FAILED",
            error == null ? null : "NATIVE_MODEL_ENDPOINT_UNHEALTHY", clock.instant());
    }

    /** A targeted LiteLLM check can return HTTP 503 with a valid, unhealthy endpoint. */
    static String endpointFailure(LiteLlmAdminAdapter transport, LiteLlmAdminAdapter.Response response, String id) {
        try {
            var body = transport.decode(response.body());
            if (!(body.get("healthy_endpoints") instanceof List<?> healthy)
                || !(body.get("unhealthy_endpoints") instanceof List<?> unhealthy)
                || !count(body.get("healthy_count"), healthy.size()) || !count(body.get("unhealthy_count"), unhealthy.size())
                || healthy.size() + unhealthy.size() != 1) throw unavailable();
            Object endpoint = healthy.isEmpty() ? unhealthy.getFirst() : healthy.getFirst();
            if (!(endpoint instanceof Map<?, ?> row) || !id.equals(row.get("model_id"))) throw unavailable();
            if (response.status() == 200 && !healthy.isEmpty() && !row.containsKey("error")) return null;
            if ((response.status() == 200 || response.status() == 503) && !unhealthy.isEmpty()) return classify(row.get("error"));
            throw unavailable();
        } catch (EnterpriseException failure) {
            throw unavailable();
        } finally {
            Arrays.fill(response.body(), (byte) 0);
        }
    }

    public DraftObservation testDraft(String upstream, String endpoint, String credential, char[] key, String deploymentId) {
        var params = new LinkedHashMap<String, Object>();
        params.put("model", upstream);
        if (endpoint != null) params.put("api_base", endpoint);
        if (credential != null) params.put("litellm_credential_name", credential);
        if (key != null) {
            NativeCredentialApiAdapter.validateInputSecret(key);
            params.put("api_key", new String(key));
        }
        var body = new LinkedHashMap<String, Object>();
        body.put("litellm_params", params);
        if (deploymentId != null) body.put("model_info", Map.of("id", deploymentId));
        var response = transport.exchange("POST", "/health/test_connection", NativeProtocolJson.write(body));
        try {
            var result = transport.decode(response.body());
            if (response.status() == 200 && "success".equals(result.get("status")))
                return new DraftObservation("PASSED", null, response.status(), clock.instant());
            if (response.status() == 200 && "error".equals(result.get("status")) && result.get("result") instanceof Map<?, ?> details)
                return new DraftObservation("FAILED", classify(details.get("error")), response.status(), clock.instant());
            if (response.status() >= 400 && response.status() < 600)
                return new DraftObservation("FAILED", classify(result.get("error")), response.status(), clock.instant());
            throw unavailable();
        } finally {
            Arrays.fill(response.body(), (byte) 0);
        }
    }

    private static String classify(Object error) {
        if (error instanceof Map<?, ?> detail) error = detail.get("message");
        String message = Objects.toString(error, "");
        if (message.contains("AuthenticationError") || message.contains("PermissionDeniedError")) return "NATIVE_HEALTH_UPSTREAM_AUTH";
        if (message.contains("RateLimitError")) return "NATIVE_HEALTH_UPSTREAM_RATE_LIMIT";
        if (message.contains("NotFoundError")) return "NATIVE_HEALTH_UPSTREAM_MODEL_NOT_FOUND";
        if (message.contains("BadRequestError")) return "NATIVE_HEALTH_UPSTREAM_BAD_REQUEST";
        if (message.contains("Timeout") || message.contains("APIConnectionError")) return "NATIVE_HEALTH_UPSTREAM_CONNECTION";
        return "NATIVE_MODEL_ENDPOINT_UNHEALTHY";
    }
    private static boolean count(Object value,int expected){return (value instanceof Integer || value instanceof Long) && ((Number)value).longValue()==expected;}
    private static EnterpriseException unavailable(){return new EnterpriseException("NATIVE_MODEL_HEALTH_UNVERIFIED",503,"当前原生模型端点检查结果无法确认");}
}
