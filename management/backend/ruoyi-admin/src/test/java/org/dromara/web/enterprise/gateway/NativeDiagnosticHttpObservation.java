package org.dromara.web.enterprise.gateway;

import jakarta.servlet.*;
import jakarta.servlet.http.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.web.util.ContentCachingResponseWrapper;

import java.io.IOException;
import java.util.*;
import java.util.concurrent.CopyOnWriteArrayList;

/** Test-only status/error-code observation. Never retain request bodies, headers or arbitrary error messages. */
final class NativeDiagnosticHttpObservation implements Filter {
    private final AiJson json;
    private final List<Map<String,Object>> records=new CopyOnWriteArrayList<>();
    NativeDiagnosticHttpObservation(AiJson json){this.json=json;}
    List<Map<String,Object>> records(){return records;}
    @Override public void doFilter(ServletRequest raw,ServletResponse output,FilterChain chain) throws IOException,ServletException {
        var request=(HttpServletRequest)raw;var response=(HttpServletResponse)output;
        // Only public hold metadata endpoints are buffered; credential delivery never enters this branch.
        if(!request.getRequestURI().contains("holds")&&!request.getRequestURI().startsWith("/enterprise/internal/ai/native-request-registrations")){chain.doFilter(raw,output);return;}
        var wrapped=new ContentCachingResponseWrapper(response);long started=System.nanoTime();var startedAt=java.time.Instant.now();
        try{chain.doFilter(raw,wrapped);}
        finally{
            var record=new LinkedHashMap<String,Object>();record.put("method",request.getMethod());record.put("path",request.getRequestURI());
            record.put("startedAt",startedAt.toString());record.put("finishedAt",java.time.Instant.now().toString());record.put("status",wrapped.getStatus());record.put("durationMillis",java.util.concurrent.TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-started));
            if(wrapped.getStatus()>=400)try {
                var body=json.read(new String(wrapped.getContentAsByteArray(),java.nio.charset.StandardCharsets.UTF_8),Map.class);
                Object code=body.get("errorCode");if(code instanceof String value&&value.matches("[A-Z][A-Z0-9_]{0,95}"))record.put("errorCode",value);
            }catch(RuntimeException ignored){record.put("errorCodeUnavailable",true);}
            if(wrapped.getStatus()==200&&request.getRequestURI().endsWith("/execution-deadline"))try {
                var body=json.read(new String(wrapped.getContentAsByteArray(),java.nio.charset.StandardCharsets.UTF_8),Map.class);
                var value=(Map<?,?>)body.get("data");var receipt=new LinkedHashMap<String,Object>();
                for(String name:List.of("leaseSequence","expiresAt","authorityExpiresAt","maySend"))receipt.put(name,value.get(name));
                record.put("executionDeadline",receipt);
            }catch(RuntimeException unavailable){record.put("executionDeadlineObservationUnavailable",true);}
            records.add(record);wrapped.copyBodyToResponse();
        }
    }
}
