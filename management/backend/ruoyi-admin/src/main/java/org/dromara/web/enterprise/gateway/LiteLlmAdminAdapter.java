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
import java.time.temporal.ChronoUnit;
import java.util.*;

/** Pinned private TLS transport for the LiteLLM native management adapters. */
public final class LiteLlmAdminAdapter implements AutoCloseable {
    public enum Protocol { RESPONSES, CHAT }
    public record NativeKey(String fingerprint,String alias,Instant expiresAt) {
        /** Store and compare the identity at PostgreSQL precision without extending the native deadline. */
        NativeKey persistedIdentity() {
            return new NativeKey(fingerprint, alias, expiresAt.truncatedTo(ChronoUnit.MICROS));
        }
    }
    @FunctionalInterface public interface KeyConsumer {void accept(NativeKey metadata,char[] key);}
    private final URI origin;private final SSLContext tls;private final String certificatePin;private final AiJson json;private final char[] master;private volatile boolean closed;
    private static final int MAX_BODY=262144,MAX_HEADERS=16384,TIMEOUT_MS=10000;
    private enum Reply {
        JSON("application/json",MAX_BODY,4096,MAX_HEADERS),
        CATALOG("application/json",8*1024*1024,16384,262144),
        IMAGE("image/png",2*1024*1024,4096,MAX_HEADERS),
        ARCHIVE("application/zip",10*1024*1024,16384,262144),
        CSV("text/csv",4*1024*1024,16384,262144);
        final String mediaType;final int maxBody,maxChunks,maxFraming;
        Reply(String mediaType,int maxBody,int maxChunks,int maxFraming){this.mediaType=mediaType;this.maxBody=maxBody;this.maxChunks=maxChunks;this.maxFraming=maxFraming;}
    }
    public LiteLlmAdminAdapter(URI origin,SSLContext tls,String certificatePin,char[] master,AiJson json) {
        if(origin==null || !"https".equals(origin.getScheme()) || origin.getHost()==null || origin.getRawUserInfo()!=null || origin.getRawQuery()!=null
            || origin.getRawFragment()!=null || !Set.of("","/").contains(origin.getRawPath()) || origin.getPort()==0 || origin.getPort()<-1
            || tls==null || certificatePin==null || !certificatePin.matches("[0-9a-f]{64}") || master==null || master.length<16 || master.length>256)throw AiJson.invalid();
        for(char c:master)if(c<33 || c>126)throw AiJson.invalid();
        this.origin=origin;this.tls=tls;this.certificatePin=certificatePin;this.master=master.clone();this.json=json;
    }
    record Response(int status,byte[] body,Map<String,String> headers) {
        Response(int status,byte[] body){this(status,body,Map.of());}
        Response {headers=Map.copyOf(headers);}
    }
    /** Non-secret identity of the configured pinned endpoint. It is not a fleet or process identity. */
    String channelDigest() {
        return org.dromara.web.enterprise.integration.AiContentHash.sha256(("DASWORK_NATIVE_MANAGEMENT_CHANNEL_V1\n"+origin.getHost().toLowerCase(Locale.ROOT)+"\n"
            +(origin.getPort()<0?443:origin.getPort())+"\n"+certificatePin).getBytes(StandardCharsets.UTF_8));
    }
    Response exchange(String method,String path,String body) {
        return exchange(method,path,body,java.time.Duration.ofMillis(TIMEOUT_MS));
    }
    Response exchangeForWrite(String method, String path, String body, String checkpoint) {
        try {
            return exchange(method, path, body);
        } catch (EnterpriseException failure) {
            if (!"NATIVE_CREDENTIAL_RESULT_UNKNOWN".equals(failure.code())) throw failure;
            throw new EnterpriseException("NATIVE_RESULT_UNKNOWN", 503, "网关写入结果待核对", Map.of("checkpoint", checkpoint));
        }
    }
    /** Bound this individual native request by the caller's remaining observation budget. */
    Response exchange(String method,String path,String body,java.time.Duration timeout) {
        return exchange(method,path,body,timeout,Reply.JSON);
    }
    /** The fixed catalog and deployment inventory can exceed the ordinary API response budget. */
    Response catalog(String path) {
        if (!Set.of("/public/providers/fields", "/public/litellm_model_cost_map?catalog_only=true", "/credentials",
            "/config/list?config_type=general_settings", "/health/license", "/health/latest", "/team/list", "/get/ui_settings",
            "/models?include_model_access_groups=True&only_model_access_groups=True", "/v2/guardrails/list", "/guardrails/list", "/tag/list",
            "/vector_store/list").contains(path)
            && !path.matches("/v2/model/info\\?size=100&page=[1-9][0-9]{0,2}")
            && !path.matches("/v1/models\\?return_wildcard_routes=false(&team_id=[A-Za-z0-9_%.~*-]+)?")
            && !path.matches("/health\\?model_id=[A-Za-z0-9_%.~*-]+")) throw AiJson.invalid();
        return exchange("GET", path, null, Duration.ofMillis(TIMEOUT_MS), Reply.CATALOG);
    }
    /** Only the closed Organization CSV adapter may opt in to the larger binary reply budget. */
    Response exportCsv(String path) {
        if(path==null || !path.startsWith("/organization/daily/activity/export?") || path.contains("\r") || path.contains("\n"))throw AiJson.invalid();
        return exchange("GET",path,null,Duration.ofMillis(TIMEOUT_MS),Reply.CSV);
    }
    Response employeeMcp(String method, String path, String body, char[] key) {
        if (key == null || key.length==0 || !(
            ("GET".equals(method) && path.equals("/v1/mcp/user-credentials")) ||
            ("POST".equals(method) && path.matches("/v1/mcp/server/oauth/[a-f0-9-]{36}/token")) ||
            ("DELETE".equals(method) && path.matches("/v1/mcp/server/[a-f0-9-]{36}/oauth-user-credential"))))
            throw AiJson.invalid();
        return exchange(method,path,body,Duration.ofMillis(TIMEOUT_MS),Reply.JSON,key,
            body==null ? "application/json" : "application/x-www-form-urlencoded");
    }

    private Response exchange(String method,String path,String body,Duration timeout,Reply reply) {
        return exchange(method,path,body,timeout,reply,master,"application/json");
    }

    private Response exchange(String method,String path,String body,Duration timeout,Reply reply,char[] bearer,String contentType) {
        return send(method,path,body==null?new byte[0]:body.getBytes(StandardCharsets.UTF_8),timeout,reply,bearer,contentType);
    }

    Response hub(String method, String path, byte[] payload, String contentType, char[] key, boolean archive) {
        if (path.startsWith("/skill-hub/daswork/")) {
            boolean catalog=method.equals("GET") && path.startsWith("/skill-hub/daswork/catalog?");
            boolean update=method.equals("POST") && path.matches(
                "/skill-hub/daswork/(policies/check|items/[A-Za-z0-9_-]{1,128}/(revoke|visibility))");
            if (key != null || archive || !contentType.equals("application/json") || !(catalog || update))
                throw AiJson.invalid();
        }
        if (!(path.startsWith("/skill-hub/") || path.startsWith("/claude-code/plugins/"))
            || !path.matches("[A-Za-z0-9_./?%&=+~-]+") || path.contains("..")
            || !Set.of("GET","POST","PUT").contains(method) || payload.length > 11*1024*1024
            || !("application/json".equals(contentType) || contentType.matches("multipart/form-data; boundary=[a-f0-9-]{36}"))
            || (archive && !"GET".equals(method))) throw AiJson.invalid();
        return send(method, path, payload, Duration.ofMillis(TIMEOUT_MS), archive?Reply.ARCHIVE:Reply.CATALOG,
            key == null ? master : key, contentType);
    }

    Response hubImage(String path) {
        if (!path.matches("/skill-hub/daswork/items/[A-Za-z0-9_-]{1,128}/media/(icon|screenshot)[?]sha256=[a-f0-9]{64}"))
            throw AiJson.invalid();
        return send("GET",path,new byte[0],Duration.ofMillis(TIMEOUT_MS),Reply.IMAGE,master,"application/json");
    }

    private Response send(String method,String path,byte[] payload,Duration timeout,Reply reply,char[] bearer,String contentType) {
        external();if(closed)throw notSent();
        if(timeout==null || timeout.isZero() || timeout.isNegative()
            || timeout.compareTo(java.time.Duration.ofMillis(TIMEOUT_MS))>0)throw AiJson.invalid();

        int port=origin.getPort()<0?443:origin.getPort();
        // A fresh raw TLS socket sends exactly one HTTP request. JDK HTTP reconnect/retry behavior cannot repeat POST.
        boolean possiblySent = false;
        try(var socket=(SSLSocket)tls.getSocketFactory().createSocket()) {
            long deadline=System.nanoTime()+timeout.toNanos();
            try {
                socket.setSoTimeout(remaining(deadline));var parameters=socket.getSSLParameters();parameters.setEndpointIdentificationAlgorithm("HTTPS");parameters.setApplicationProtocols(new String[]{"http/1.1"});socket.setSSLParameters(parameters);
                socket.connect(new InetSocketAddress(origin.getHost(),port),remaining(deadline));socket.setSoTimeout(remaining(deadline));socket.startHandshake();
                var peer=(X509Certificate)socket.getSession().getPeerCertificates()[0];if(!certificatePin.equals(GatewayServiceIdentity.fingerprint(peer)))throw unknown();
                var output=socket.getOutputStream();String authority=origin.getHost()+":"+port;
                possiblySent = true;
                output.write((method+" "+path+" HTTP/1.1\r\nHost: "+authority+"\r\nAuthorization: Bearer "+new String(bearer)+"\r\nConnection: close\r\nAccept: "+reply.mediaType+"\r\nContent-Type: "+contentType+"\r\nContent-Length: "+payload.length+"\r\n\r\n").getBytes(StandardCharsets.US_ASCII));output.write(payload);output.flush();
                var input=new BufferedInputStream(new FilterInputStream(socket.getInputStream()){
                    @Override public int read() throws IOException {socket.setSoTimeout(remaining(deadline));return super.read();}
                    @Override public int read(byte[] bytes,int offset,int length) throws IOException {socket.setSoTimeout(remaining(deadline));return in.read(bytes,offset,length);}
                });int[] headerBytes={0};String status=line(input,headerBytes,MAX_HEADERS);
                if(!status.matches("HTTP/1\\.[01] [1-5][0-9]{2}( .*)?"))throw unknown();int code=Integer.parseInt(status.substring(9,12));
                var headers=new HashMap<String,String>();String header;
                while(!(header=line(input,headerBytes,MAX_HEADERS)).isEmpty()){int colon=header.indexOf(':');if(colon<1 || Character.isWhitespace(header.charAt(0)))throw unknown();String name=header.substring(0,colon).toLowerCase(Locale.ROOT);if(headers.putIfAbsent(name,header.substring(colon+1).strip())!=null)throw unknown();}
                if(headers.containsKey("content-encoding") && !"identity".equals(headers.get("content-encoding")))throw unknown();
                String media=headers.getOrDefault("content-type","").split(";",2)[0].strip().toLowerCase(Locale.ROOT);
                if(code!=204 && !media.equals(code>=200 && code<300?reply.mediaType:"application/json"))throw unknown();
                Reply budget=code>=200 && code<300?reply:Reply.JSON;int bodyLimit=budget.maxBody;
                byte[] bytes;
                if(headers.containsKey("transfer-encoding")) {
                    if(headers.containsKey("content-length") || !"chunked".equalsIgnoreCase(headers.get("transfer-encoding")))throw unknown();
                    var captured=new ByteArrayOutputStream();int[] framing={0};
                    for(int chunks=0;;chunks++){if(chunks>reply.maxChunks)throw unknown();String size=line(input,framing,reply.maxFraming);if(!size.matches("[0-9a-fA-F]{1,8}"))throw unknown();long length=Long.parseLong(size,16);
                        if(length==0){if(!line(input,framing,reply.maxFraming).isEmpty())throw unknown();break;}
                        if(length>bodyLimit-captured.size())throw bodyLimit(budget);captured.write(exact(input,(int)length));if(!line(input,framing,reply.maxFraming).isEmpty())throw unknown();}
                    bytes=captured.toByteArray();
                }else if(headers.containsKey("content-length")) {
                    String length=headers.get("content-length");if(!length.matches("0|[1-9][0-9]{0,9}"))throw unknown();if(Long.parseLong(length)>bodyLimit)throw bodyLimit(budget);bytes=exact(input,Integer.parseInt(length));
                }else{bytes=input.readNBytes(bodyLimit+1);if(bytes.length>bodyLimit)throw bodyLimit(budget);}
                return new Response(code,bytes,headers);
            } finally {
                // JSSE may drain the peer's input again during close. The HTTP response has already been read or failed.
                if (!socket.isClosed()) socket.setSoTimeout(1);
            }
        } catch (EnterpriseException failure) {
            throw possiblySent ? failure : notSent();
        } catch (Exception failure) {
            throw possiblySent ? unknown() : notSent();
        } finally {
            Arrays.fill(payload, (byte) 0);
        }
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
    private static void external(){if(TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Native key management must run outside PG transactions");}
    private static EnterpriseException notSent() {
        return new EnterpriseException("NATIVE_REQUEST_NOT_SENT", 503, "网关请求尚未发出");
    }
    private static EnterpriseException unknown(){return new EnterpriseException("NATIVE_CREDENTIAL_RESULT_UNKNOWN",503,"网关凭据结果待核对");}
    private static EnterpriseException bodyLimit(Reply reply){return reply==Reply.CSV?new EnterpriseException("NATIVE_USAGE_EXPORT_LIMIT",413,"原生 CSV 超过 4 MiB，请缩小日期范围"):unknown();}
}
