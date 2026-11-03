package org.dromara.web.enterprise.credential;

import org.dromara.web.enterprise.gateway.NativeV1Contracts.ExecutionBackend;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.integration.AiJson;
import java.util.*;
import tools.jackson.core.JsonParser;
import tools.jackson.core.JsonToken;
import tools.jackson.databind.DeserializationContext;
import tools.jackson.databind.ValueDeserializer;
import tools.jackson.databind.annotation.JsonDeserialize;
import static org.dromara.web.enterprise.integration.AiContracts.*;

/** Explicit native input contract. No saved or masked value is a permissible replacement input. */
public final class NativeProviderCredentialContracts {
    private NativeProviderCredentialContracts() { }
    /** Jackson's general char[] decoder also accepts arrays; the native secret schema accepts a JSON string only. */
    public static final class SecretChars extends ValueDeserializer<char[]> {
        @Override public char[] deserialize(JsonParser parser,DeserializationContext context){
            if(!parser.hasToken(JsonToken.VALUE_STRING))throw AiJson.invalid();String value=parser.getString();
            if(value.length()>8192)throw AiJson.invalid();return value.toCharArray();
        }
    }
    public record Save(String contractVersion,ExecutionBackend executionBackend,String reason,
                       @JsonDeserialize(using=SecretChars.class) char[] apiKey) implements AutoCloseable {
        @Override public void close(){if(apiKey!=null)Arrays.fill(apiKey,'\0');}
        @Override public String toString(){return "NativeCredentialSave[secret=<redacted>]";}
    }
    /** Only the response to this particular native write can produce a SAVED receipt. */
    public record Saved(String contractVersion,ExecutionBackend executionBackend,String providerId,String nativeCredentialName,
                        String state,String acknowledgedAt) { }
    public record Current(String contractVersion,ExecutionBackend executionBackend,String providerId,String nativeCredentialName,
                          String presence,List<String> fieldNames,String scope,String observedAt,boolean submittedValueConfirmed) { }
    public record Field(String name,FieldAction action,@JsonDeserialize(using=SecretChars.class) char[] value) {
        @Override public String toString(){return "NativeCredentialField[name="+name+",action="+action+",value=<redacted>]";}
    }
    public record Replace(String contractVersion,ExecutionBackend executionBackend,String commandId,String reason,String expectedVersion,
                          String baseCredentialVersion,String previewId,List<Field> fields) implements AutoCloseable {
        public Replace { fields=fields==null?null:List.copyOf(fields); }
        @Override public void close(){clear(fields);}
        @Override public String toString(){return "NativeCredentialReplace[secret=<redacted>]";}
    }
    public record Resubmit(String contractVersion,ExecutionBackend executionBackend,String commandId,String originCommandId,
                           String expectedVersion,String reason,List<Field> fields) implements AutoCloseable {
        public Resubmit { fields=fields==null?null:List.copyOf(fields); }
        @Override public void close(){clear(fields);}
        @Override public String toString(){return "NativeCredentialResubmit[secret=<redacted>]";}
    }
    /** P05 reports persisted facts only; masked presence never establishes write success or serving adoption. */
    public enum VersionState { NOT_SENT, CANCELLED_NOT_SENT, WRITE_UNCONFIRMED, VERIFICATION_PENDING, ADOPTION_UNVERIFIED, CLEANUP_REQUIRED }
    public record Observation(String presence,String observedAt,String scope) { }
    public record ReferenceSummary(long businessOperations,Long nativeModelMappings,Long runtimeUses,
                                   boolean complete,String incompleteReason) { }
    public record VersionView(String contractVersion,ExecutionBackend executionBackend,String credentialVersion,String providerConfigVersion,List<String> fieldNames,
                              VersionState state,String operationId,State operationState,Phase operationPhase,boolean cancelRequested,
                              String sendState,boolean writeAcknowledged,String writeAcknowledgedAt,Observation nativeObservation,
                              String adoptionState,ReferenceSummary references,String createdAt,String updatedAt) { }
    static void version(String contractVersion,ExecutionBackend backend){
        if(!NativeV1Contracts.VERSION.equals(contractVersion) || backend!=ExecutionBackend.LITELLM_DB_API)throw AiJson.invalid();
    }
    static NativeSecretContentHmac.Input secrets(List<Field> fields){
        if(fields==null || fields.isEmpty() || fields.stream().anyMatch(Objects::isNull))throw AiJson.invalid();
        if(fields.size()!=1 || !"apiKey".equals(fields.getFirst().name()) || fields.getFirst().action()!=FieldAction.REPLACE)
            throw new EnterpriseException("REQUIREMENT_GAP",409,"当前原生协议要求完整重新输入 apiKey，尚不支持保留或部分替换");
        return new NativeSecretContentHmac.Input(Collections.singletonMap("apiKey",fields.getFirst().value()));
    }
    private static void clear(List<Field> fields){if(fields!=null)fields.forEach(field->{if(field!=null && field.value()!=null)Arrays.fill(field.value(),'\0');});}
}
