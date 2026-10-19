package org.dromara.web.enterprise.deployment;

import jakarta.servlet.*;
import jakarta.servlet.http.*;
import org.dromara.web.enterprise.*;
import org.springframework.web.filter.OncePerRequestFilter;
import java.io.IOException;
import java.util.UUID;

/** Dedicated service port accepts only deployment routes; ordinary ports never acquire a service principal. */
public final class DeploymentServiceFilter extends OncePerRequestFilter {
    private final DeploymentTlsTransport transport;
    private final DeploymentServiceIdentity identities;
    public DeploymentServiceFilter(DeploymentTlsTransport transport,DeploymentServiceIdentity identities) {this.transport=transport;this.identities=identities;}
    @Override protected boolean shouldNotFilterAsyncDispatch(){return false;}
    @Override protected boolean shouldNotFilterErrorDispatch(){return false;}
    @Override protected void doFilterInternal(HttpServletRequest request,HttpServletResponse response,FilterChain chain) throws ServletException,IOException {
        String path=request.getServletPath();boolean servicePath=path.equals("/internal/ai/deployment") || path.startsWith("/internal/ai/deployment/");
        if(!servicePath && !transport.owns(request)) {chain.doFilter(request,response);return;}
        String correlation=UUID.randomUUID().toString();response.setHeader("X-Correlation-Id",correlation);response.setHeader("Cache-Control","no-store");
        try {
            if(!servicePath) throw new EnterpriseException("SERVICE_ROUTE_DENIED",403,"此连接仅允许受控部署协调接口");
            identities.attach(request,identities.authenticate(transport.certificate(request)));chain.doFilter(request,response);
        }catch(EnterpriseException failure){EnterpriseGateFilter.writeError(response,failure,correlation);}
        catch(org.springframework.dao.DataAccessException failure){EnterpriseGateFilter.writeError(response,new EnterpriseException("SERVICE_UNAVAILABLE",503,"服务身份暂时无法核验"),correlation);}
    }
}
