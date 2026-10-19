package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.integration.AiJson;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.charset.CodingErrorAction;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.math.BigDecimal;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.Set;

/** Deployment-owned diagnostic principal. The browser and check request cannot select its identity or budget cap. */
public final class NativeDiagnosticSubjectPin {
    public record Document(int schemaVersion,String kind,long departmentId,String organizationId,
                           String userId,String teamId,BigDecimal maxCheckBudgetCny) { }

    private final Document document;
    private final String sha256;

    private NativeDiagnosticSubjectPin(Document document,String sha256) {
        this.document=document;
        this.sha256=sha256;
    }

    /** Both properties absent means disabled; a partial, malformed or changed pin fails startup. */
    public static NativeDiagnosticSubjectPin load(String file,String expectedSha256,AiJson json) {
        if(file.isEmpty() && expectedSha256.isEmpty())return new NativeDiagnosticSubjectPin(null,null);
        try {
            if(!expectedSha256.matches("[0-9a-f]{64}"))throw new IllegalArgumentException();
            Path path=Path.of(file);
            if(!path.isAbsolute() || !Files.isRegularFile(path,LinkOption.NOFOLLOW_LINKS))throw new IllegalArgumentException();
            byte[] raw;
            try(var channel=Files.newByteChannel(path,Set.of(StandardOpenOption.READ,LinkOption.NOFOLLOW_LINKS));
                var out=new ByteArrayOutputStream()) {
                var buffer=ByteBuffer.allocate(4096);
                while(channel.read(buffer)>=0) {
                    if(out.size()+buffer.position()>4096)throw new IllegalArgumentException();
                    out.write(buffer.array(),0,buffer.position());buffer.clear();
                }
                raw=out.toByteArray();
            }
            String actual=HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(raw));
            if(!expectedSha256.equals(actual))throw new IllegalArgumentException();
            String content=StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(raw)).toString();
            Document value=json.read(content,Document.class);
            if(value.schemaVersion()!=1 || !"DASWORK_LITELLM_DIAGNOSTIC_SUBJECT_V1".equals(value.kind())
                || value.departmentId()<1 || value.organizationId()==null || value.userId()==null || value.teamId()==null
                || !value.userId().matches("dw-diagnostic-user-[A-Za-z0-9_.-]{1,64}")
                || !value.teamId().matches("dw-diagnostic-team-[A-Za-z0-9_.-]{1,64}")
                || value.maxCheckBudgetCny()==null || value.maxCheckBudgetCny().signum()<=0
                || value.maxCheckBudgetCny().scale()<0 || value.maxCheckBudgetCny().scale()>2
                || value.maxCheckBudgetCny().precision()-value.maxCheckBudgetCny().scale()>6)
                throw new IllegalArgumentException();
            NativeV1Contracts.nativeId(value.organizationId());
            NativeV1Contracts.nativeId(value.userId());
            NativeV1Contracts.nativeId(value.teamId());
            return new NativeDiagnosticSubjectPin(value,actual);
        }catch(Exception failure) {
            throw new IllegalStateException("Native diagnostic subject deployment configuration unavailable");
        }
    }

    public boolean configured(){return document!=null;}
    Document document(){return document;}
    public String sha256(){return sha256;}
}
