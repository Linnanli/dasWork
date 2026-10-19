package org.dromara.web.enterprise.execution;

import cn.dev33.satoken.annotation.SaIgnore;
import jakarta.servlet.http.HttpServletResponse;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.io.IOException;
import java.io.OutputStream;
import org.dromara.web.enterprise.gateway.LiteLlmAdminAdapter;
import java.nio.charset.StandardCharsets;
import java.util.*;
import static org.dromara.web.enterprise.execution.DesktopCredentialProof.*;

/** Main-only signed control. Key material is confined to one bounded output callback, never an ordinary command result. */
@SaIgnore
@RestController
@RequestMapping("/desktop/ai")
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class DesktopCredentialController {
    private final DesktopCredentialService credentials;private final AiJson json;
    public DesktopCredentialController(DesktopCredentialService credentials,AiJson json){this.credentials=credentials;this.json=json;}
    @PostMapping("/tasks/{taskId}/credential-challenges") public R<Map<String,Object>> challenge(@PathVariable String taskId,@RequestBody String body){var input=read(body,Intent.class);sameTask(taskId,input.taskId());return R.ok(credentials.challenge(input));}
    @PostMapping("/tasks/{taskId}/credentials:issue") public R<Map<String,Object>> issue(@PathVariable String taskId,@RequestBody String body){var value=read(body,Create.class);var input=intent(value);sameTask(taskId,input.taskId());return R.ok(credentials.issue(input,value.challengeId(),value.signature()));}
    @PostMapping("/tasks/{taskId}/credentials:claim") public void claim(@PathVariable String taskId,@RequestBody String body,HttpServletResponse response){
        var value=read(body,Create.class);var input=intent(value);sameTask(taskId,input.taskId());
        response.setHeader("Cache-Control","no-store");response.setHeader("Pragma","no-cache");response.setHeader("X-Content-Type-Options","nosniff");
        credentials.claim(input,value.challengeId(),value.signature(),(metadata,key)->{
            try{
                response.setContentType("application/json");writeClaim(json,response.getOutputStream(),input.operationId(),metadata,key);
            }catch(IOException failure){throw new IllegalStateException("One-use credential output unavailable");}
        });
    }
    /** Called only by the successful one-use delivery callback. Ordinary metadata never passes through this writer. */
    static void writeClaim(AiJson json,OutputStream output,String operationId,LiteLlmAdminAdapter.NativeKey metadata,char[] key) throws IOException {
        if(key==null||key.length<19||key.length>259||key[0]!='s'||key[1]!='k'||key[2]!='-')throw AiJson.invalid();
        byte[] material=new byte[key.length];
        try{
            for(int i=0;i<key.length;i++){char c=key[i];if(!(c>='a'&&c<='z'||c>='A'&&c<='Z'||c>='0'&&c<='9'||c=='-'||c=='_'))throw AiJson.invalid();material[i]=(byte)c;}
            String safe=json.write(Map.of("schemaVersion",1,"operationId",operationId,"fingerprint",metadata.fingerprint(),"expiresAt",metadata.expiresAt().toString(),"executionAuthorized",false));
            output.write(("{\"code\":200,\"msg\":\"OK\",\"data\":"+safe.substring(0,safe.length()-1)).getBytes(StandardCharsets.UTF_8));output.write(",\"key\":\"".getBytes(StandardCharsets.US_ASCII));output.write(material);output.write("\"}}".getBytes(StandardCharsets.US_ASCII));output.flush();
        }finally{Arrays.fill(material,(byte)0);}
    }
    @GetMapping("/credential-operations/{id}") public R<Map<String,Object>> operation(@PathVariable String id){AiJson.query(Set.of());return R.ok(credentials.operation(id));}
    private <T>T read(String body,Class<T> type){AiJson.query(Set.of());if(body.getBytes(StandardCharsets.UTF_8).length>8192)throw AiJson.invalid();return json.read(body,type);}
    private static void sameTask(String path,String body){if(!AiJson.uuid(path).equals(AiJson.uuid(body)))throw AiJson.invalid();}
    private static Intent intent(Create input){return normalize(new Intent(input.schemaVersion(),input.operationId(),input.taskId(),input.expectedVersion(),input.executionInstanceId(),input.preparationOperationId(),input.action()));}
    public record Create(int schemaVersion,String operationId,String taskId,String expectedVersion,String executionInstanceId,String preparationOperationId,String action,String challengeId,String signature) { }
}
