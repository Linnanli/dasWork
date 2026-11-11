package org.dromara.web.enterprise.gateway;

import jakarta.servlet.*;
import jakarta.servlet.http.*;
import org.dromara.web.enterprise.*;
import org.springframework.web.filter.OncePerRequestFilter;
import java.io.IOException;
import java.util.UUID;

/** The gateway connector accepts only gateway routes; ordinary Web and deployment connectors cannot substitute for it. */
public final class GatewayServiceFilter extends OncePerRequestFilter {
    private static final String HOOK_ATTRIBUTE = GatewayServiceFilter.class.getName() + ".sessionHook";
    private static final Object HOOK_CHANNEL = new Object();
    private final GatewayTlsTransport transport;private final GatewayServiceIdentity identities;
    private final SessionHookTlsTransport hook;
    public GatewayServiceFilter(GatewayTlsTransport transport,GatewayServiceIdentity identities){this(transport,identities,null);}
    GatewayServiceFilter(GatewayTlsTransport transport, GatewayServiceIdentity identities, SessionHookTlsTransport hook) {
        this.transport=transport;this.identities=identities;this.hook=hook;
    }
    public static boolean sessionHookAllowed(HttpServletRequest request) {
        return request.getAttribute(HOOK_ATTRIBUTE) == HOOK_CHANNEL
            && request.getDispatcherType() == DispatcherType.REQUEST
            && "POST".equals(request.getMethod())
            && NativeSessionAdmissionController.PATH.equals(request.getServletPath())
            && (request.getContextPath() + NativeSessionAdmissionController.PATH).equals(request.getRequestURI());
    }
    @Override protected boolean shouldNotFilterAsyncDispatch(){return false;}
    @Override protected boolean shouldNotFilterErrorDispatch(){return false;}
    @Override protected void doFilterInternal(HttpServletRequest request,HttpServletResponse response,FilterChain chain) throws ServletException,IOException {
        String path=request.getServletPath();boolean gatewayPath=path.equals("/enterprise/internal/ai") || path.startsWith("/enterprise/internal/ai/");
        boolean onHook = hook != null && hook.owns(request);
        if(!gatewayPath && !onHook && !transport.owns(request)){chain.doFilter(request,response);return;}
        String correlation=UUID.randomUUID().toString();response.setHeader("X-Correlation-Id",correlation);response.setHeader("Cache-Control","no-store");
        try {
            if(onHook) {
                request.setAttribute(HOOK_ATTRIBUTE, HOOK_CHANNEL);
                if(!sessionHookAllowed(request)) throw new EnterpriseException("SERVICE_ROUTE_DENIED",403,"此连接仅允许会话校验");
                chain.doFilter(request,response);return;
            }
            if(NativeSessionAdmissionController.PATH.equals(path)) throw new EnterpriseException("SERVICE_CHANNEL_REQUIRED",403,"会话校验仅接受专用 HTTPS 连接");
            if(!gatewayPath)throw new EnterpriseException("SERVICE_ROUTE_DENIED",403,"此连接仅允许受控网关接口");
            identities.attach(request,identities.authenticate(transport.certificate(request)));chain.doFilter(request,response);
        }catch(EnterpriseException failure){EnterpriseGateFilter.writeError(response,failure,correlation);}
        catch(org.springframework.dao.DataAccessException failure){EnterpriseGateFilter.writeError(response,new EnterpriseException("SERVICE_UNAVAILABLE",503,"网关身份暂时无法核验"),correlation);}
    }
}
