package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import javax.net.ssl.*;
import java.io.*;
import java.net.*;
import java.nio.ByteBuffer;
import java.nio.charset.*;
import java.security.cert.X509Certificate;
import java.time.*;
import java.util.*;

/** Pinned private TLS transport and explicit legacy Key contract. Native V1 uses NativeV1AdminAdapter. */
public final class LiteLlmAdminAdapter implements AutoCloseable {
    public enum Protocol { RESPONSES, CHAT }
    public record Specification(String credentialId,String bindingId,String route,Protocol protocol) {
        public Specification {AiJson.uuid(credentialId);AiJson.uuid(bindingId);if(route==null || !route.matches("m-[1-9][0-9]*-r-[1-9][0-9]*") || protocol==null)throw AiJson.invalid();}
        String alias(){return "dw-credential-"+credentialId;}
        List<String> endpoints(){return protocol==Protocol.RESPONSES?List.of("/responses","/v1/responses"):List.of("/chat/completions","/v1/chat/completions");}
        Map<String,String> metadata(){return Map.of("dw_credential_id",credentialId,"dw_binding_id",bindingId,"dw_contract","CREDENTIAL_V1");}
    }
    public record NativeKey(String fingerprint,String alias,Instant expiresAt) { }
    @FunctionalInterface public interface KeyConsumer {void accept(NativeKey metadata,char[] key);}
    private final URI origin;private final SSLContext tls;private final String certificatePin;private final AiJson json;private final char[] master;private volatile boolean closed;
    private static final int MAX_BODY=262144,MAX_HEADERS=16384,TIMEOUT_MS=10000;
    public LiteLlmAdminAdapter(URI origin,SSLContext tls,String certificatePin,char[] master,AiJson json) {
        if(origin==null || !"https".equals(origin.getScheme()) || origin.getHost()==null || origin.getRawUserInfo()!=null || origin.getRawQuery()!=null
            || origin.getRawFragment()!=null || !Set.of("","/").contains(origin.getRawPath()) || origin.getPort()==0 || origin.getPort()<-1
            || tls==null || certificatePin==null || !certificatePin.matches("[0-9a-f]{64}") || master==null || master.length<16 || master.length>256)throw AiJson.invalid();
        for(char c:master)if(c<33 || c>126)throw AiJson.invalid();
        this.origin=origin;this.tls=tls;this.certificatePin=certificatePin;this.master=master.clone();this.json=json;
    }
    /** Caller persists ISSUE_UNKNOWN before this single side effect. Only this bounded callback receives a temporary plaintext copy. */
    public void generate(Specification specification,KeyConsumer consumer) {
        external();if(specification==null || consumer==null)throw AiJson.invalid();
        var result=exchange("POST","/key/generate",json.write(Map.of("duration","300s","key_alias",specification.alias(),"models",List.of(specification.route()),
            "allowed_routes",specification.endpoints(),"metadata",specification.metadata(),"auto_rotate",false,"send_invite_email",false)));
        if(result.status()!=200)throw unknown();
        var body=decode(result.body());Object keyValue=body.get("key");if(!(keyValue instanceof String key) || !key.matches("sk-[A-Za-z0-9_-]{16,256}"))throw unknown();
        char[] material=key.toCharArray();
        try {String fingerprint=org.dromara.web.enterprise.integration.AiContentHash.sha256(key.getBytes(StandardCharsets.UTF_8));var observed=lookup(specification).orElseThrow(LiteLlmAdminAdapter::unknown);
            if(!fingerprint.equals(observed.fingerprint()))throw unknown();consumer.accept(observed,material);
        }finally{Arrays.fill(material,'\0');Arrays.fill(result.body(),(byte)0);}
    }
    /** Exact alias lookup returns metadata only. A missing key never authorizes repeating its original create request. */
    public Optional<NativeKey> lookup(Specification specification) {
        external();if(specification==null)throw AiJson.invalid();
        var response=exchange("GET","/key/list?key_alias="+specification.alias()+"&substring_matching=false&return_full_object=true&page=1&size=2",null);
        if(response.status()!=200)throw unknown();var body=decode(response.body());long count=number(body.get("total_count"));
        if(!(body.get("keys") instanceof List<?> keys) || keys.size()!=count || count>1 || number(body.get("current_page"))!=1)throw unknown();
        if(count==0)return Optional.empty();if(!(keys.getFirst() instanceof Map<?,?> row))throw unknown();
        String fingerprint=text(row.get("token"));if(!fingerprint.matches("[0-9a-f]{64}") || !specification.alias().equals(row.get("key_alias"))
            || !List.of(specification.route()).equals(row.get("models")) || !(row.get("allowed_routes") instanceof List<?> routes)
            || routes.size()!=specification.endpoints().size() || !new HashSet<>(routes).equals(new HashSet<>(specification.endpoints()))
            || !specification.metadata().equals(row.get("metadata")) || Boolean.TRUE.equals(row.get("auto_rotate")) || Boolean.TRUE.equals(row.get("blocked"))
            || row.get("user_id")!=null || row.get("team_id")!=null || row.get("organization_id")!=null || row.get("project_id")!=null
            || !empty(row.get("aliases")) || !empty(row.get("config")) || !empty(row.get("permissions")) || !empty(row.get("router_settings")))throw unknown();
        return Optional.of(new NativeKey(fingerprint,specification.alias(),timestamp(row.get("expires"))));
    }
    /** Delete only the exact previously verified hash, and query again. A timeout leaves cleanup pending. */
    public boolean delete(Specification specification,String fingerprint) {
        external();if(fingerprint==null || !fingerprint.matches("[0-9a-f]{64}"))throw AiJson.invalid();
        var previous=lookup(specification);if(previous.isEmpty())return true;if(!fingerprint.equals(previous.get().fingerprint()))throw unknown();
        var response=exchange("POST","/key/delete",json.write(Map.of("keys",List.of(fingerprint))));
        if(response.status()!=200)throw unknown();if(!List.of(fingerprint).equals(decode(response.body()).get("deleted_keys")))throw unknown();
        return lookup(specification).isEmpty();
    }
    record Response(int status,byte[] body) { }
    /** Non-secret identity of the configured pinned endpoint. It is not a fleet or process identity. */
    String channelDigest() {
        return org.dromara.web.enterprise.integration.AiContentHash.sha256(("DASWORK_NATIVE_MANAGEMENT_CHANNEL_V1\n"+origin.getHost().toLowerCase(Locale.ROOT)+"\n"
            +(origin.getPort()<0?443:origin.getPort())+"\n"+certificatePin).getBytes(StandardCharsets.UTF_8));
    }
    Response exchange(String method,String path,String body) {
        return exchange(method,path,body,java.time.Duration.ofMillis(TIMEOUT_MS));
    }
    /** Bound this individual native request by the caller's remaining observation budget. */
    Response exchange(String method,String path,String body,java.time.Duration timeout) {
        external();if(closed)throw unknown();
        if(timeout==null || timeout.isZero() || timeout.isNegative()
            || timeout.compareTo(java.time.Duration.ofMillis(TIMEOUT_MS))>0)throw AiJson.invalid();
        byte[] payload=body==null?new byte[0]:body.getBytes(StandardCharsets.UTF_8);
        int port=origin.getPort()<0?443:origin.getPort();
        // A fresh raw TLS socket sends exactly one HTTP request. JDK HTTP reconnect/retry behavior cannot repeat POST.
        try(var socket=(SSLSocket)tls.getSocketFactory().createSocket()) {
            long deadline=System.nanoTime()+timeout.toNanos();
            socket.setSoTimeout(remaining(deadline));var parameters=socket.getSSLParameters();parameters.setEndpointIdentificationAlgorithm("HTTPS");parameters.setApplicationProtocols(new String[]{"http/1.1"});socket.setSSLParameters(parameters);
            socket.connect(new InetSocketAddress(origin.getHost(),port),remaining(deadline));socket.setSoTimeout(remaining(deadline));socket.startHandshake();
            var peer=(X509Certificate)socket.getSession().getPeerCertificates()[0];if(!certificatePin.equals(GatewayServiceIdentity.fingerprint(peer)))throw unknown();
            var output=socket.getOutputStream();String authority=origin.getHost()+":"+port;
            output.write((method+" "+path+" HTTP/1.1\r\nHost: "+authority+"\r\nAuthorization: Bearer "+new String(master)+"\r\nConnection: close\r\nAccept: application/json\r\nContent-Type: application/json\r\nContent-Length: "+payload.length+"\r\n\r\n").getBytes(StandardCharsets.US_ASCII));output.write(payload);output.flush();
            var input=new BufferedInputStream(new FilterInputStream(socket.getInputStream()){
                @Override public int read() throws IOException {socket.setSoTimeout(remaining(deadline));return super.read();}
                @Override public int read(byte[] bytes,int offset,int length) throws IOException {socket.setSoTimeout(remaining(deadline));return in.read(bytes,offset,length);}
            });int[] headerBytes={0};String status=line(input,headerBytes,MAX_HEADERS);
            if(!status.matches("HTTP/1\\.[01] [1-5][0-9]{2}( .*)?"))throw unknown();int code=Integer.parseInt(status.substring(9,12));
            var headers=new HashMap<String,String>();String header;
            while(!(header=line(input,headerBytes,MAX_HEADERS)).isEmpty()){int colon=header.indexOf(':');if(colon<1 || Character.isWhitespace(header.charAt(0)))throw unknown();String name=header.substring(0,colon).toLowerCase(Locale.ROOT);if(headers.putIfAbsent(name,header.substring(colon+1).strip())!=null)throw unknown();}
            if(headers.containsKey("content-encoding") && !"identity".equals(headers.get("content-encoding")))throw unknown();
            if(!headers.getOrDefault("content-type","").toLowerCase(Locale.ROOT).startsWith("application/json"))throw unknown();
            byte[] bytes;
            if(headers.containsKey("transfer-encoding")) {
                if(headers.containsKey("content-length") || !"chunked".equalsIgnoreCase(headers.get("transfer-encoding")))throw unknown();
                var captured=new ByteArrayOutputStream();int[] framing={0};
                for(int chunks=0;;chunks++){if(chunks>4096)throw unknown();String size=line(input,framing,MAX_HEADERS);if(!size.matches("[0-9a-fA-F]{1,8}"))throw unknown();long length=Long.parseLong(size,16);
                    if(length==0){if(!line(input,framing,MAX_HEADERS).isEmpty())throw unknown();break;}
                    if(length>MAX_BODY-captured.size())throw unknown();captured.write(exact(input,(int)length));if(!line(input,framing,MAX_HEADERS).isEmpty())throw unknown();}
                bytes=captured.toByteArray();
            }else if(headers.containsKey("content-length")) {
                String length=headers.get("content-length");if(!length.matches("0|[1-9][0-9]{0,6}") || Long.parseLong(length)>MAX_BODY)throw unknown();bytes=exact(input,Integer.parseInt(length));
            }else{bytes=input.readNBytes(MAX_BODY+1);if(bytes.length>MAX_BODY)throw unknown();}
            return new Response(code,bytes);
        }catch(EnterpriseException failure){throw failure;}catch(Exception ignored){throw unknown();}finally{Arrays.fill(payload,(byte)0);}
    }
    private static int remaining(long deadline) throws SocketTimeoutException {
        long nanos=deadline-System.nanoTime();if(nanos<=0)throw new SocketTimeoutException("Native management deadline elapsed");
        return (int)Math.max(1,java.util.concurrent.TimeUnit.NANOSECONDS.toMillis(nanos));
    }
    private static byte[] exact(InputStream input,int size) throws IOException {byte[] data=input.readNBytes(size);if(data.length!=size)throw unknown();return data;}
    private static String line(InputStream input,int[] total,int limit) throws IOException {
        var buffer=new ByteArrayOutputStream();int previous=-1;
        while(true){int value=input.read();if(value<0 || ++total[0]>limit)throw unknown();if(previous==13){if(value!=10)throw unknown();return buffer.toString(StandardCharsets.US_ASCII);}if(value==10 || value>127)throw unknown();if(value!=13)buffer.write(value);previous=value;}
    }
    @SuppressWarnings("unchecked") Map<String,Object> decode(byte[] body) {
        Object value=decodeValue(body);if(value instanceof Map<?,?> row)return (Map<String,Object>)row;throw unknown();
    }
    Object decodeValue(byte[] body) {
        try {String value=StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(body)).toString();return json.read(value,Object.class);}
        catch(Exception ignored){throw unknown();}
    }
    @Override public void close(){closed=true;Arrays.fill(master,'\0');}
    private static boolean empty(Object value){return value==null || value instanceof Map<?,?> map && map.isEmpty();}
    private static String text(Object value){if(value instanceof String text)return text;throw unknown();}
    private static long number(Object value){if(value instanceof Integer || value instanceof Long){long n=((Number)value).longValue();if(n>=0)return n;}throw unknown();}
    private static Instant timestamp(Object value){try{return OffsetDateTime.parse(text(value)).toInstant();}catch(Exception ignored){throw unknown();}}
    private static void external(){if(TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Native key management must run outside PG transactions");}
    private static EnterpriseException unknown(){return new EnterpriseException("NATIVE_CREDENTIAL_RESULT_UNKNOWN",503,"网关凭据结果待核对");}
}
