package org.dromara.web.enterprise;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.dromara.common.json.utils.JsonUtils;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/** Fail-closed business-mode gate, including endpoints annotated @SaIgnore upstream. */
public class EnterpriseGateFilter extends OncePerRequestFilter {
    private static final Set<String> PUBLIC = Set.of("/enterprise/setup/status", "/enterprise/setup", "/enterprise/auth/login", "/enterprise/auth/reset-login");
    private static final Set<String> PASSWORD_PATHS = Set.of("/enterprise/auth/me", "/enterprise/auth/change-password", "/enterprise/auth/logout");
    private final EnterpriseAuthService auth;
    private final EnterpriseSessions sessions;

    public EnterpriseGateFilter(EnterpriseAuthService auth, EnterpriseSessions sessions) { this.auth = auth; this.sessions = sessions; }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain) throws ServletException, IOException {
        String correlation = UUID.randomUUID().toString();
        response.setHeader("X-Correlation-Id", correlation);
        response.setHeader("Cache-Control", "no-store");
        String path = request.getServletPath();
        try {
            if ("/actuator/health".equals(path) || "/error".equals(path)) { chain.doFilter(request, response); return; }
            if (!path.startsWith("/enterprise/")) {
                auth.requireReady();
                EnterpriseActor actor = sessions.resolve(request);
                if (!EnterpriseActor.NORMAL.equals(actor.purpose())) throw new EnterpriseException("PASSWORD_CHANGE_REQUIRED", 403, "请先完成个人密码设置");
                EnterpriseTemplateAccess.authorize(actor, request.getMethod(), path);
                chain.doFilter(request, response); return;
            }
            if (PUBLIC.contains(path)) {
                if (!path.startsWith("/enterprise/setup")) auth.requireReady();
                chain.doFilter(request, response); return;
            }
            auth.requireReady();
            EnterpriseActor actor = sessions.resolve(request);
            boolean commandQuery = "GET".equals(request.getMethod()) && path.matches("/enterprise/commands/[A-Za-z0-9._:-]{8,128}");
            if (EnterpriseActor.CHANGE_PASSWORD.equals(actor.purpose()) && !PASSWORD_PATHS.contains(path) && !commandQuery) {
                throw new EnterpriseException("PASSWORD_CHANGE_REQUIRED", 403, "请先完成个人密码设置");
            }
            if (EnterpriseActor.NORMAL.equals(actor.purpose()) && path.startsWith("/enterprise/auth/")) {
                chain.doFilter(request, response); return;
            }
            if (EnterpriseActor.NORMAL.equals(actor.purpose()) && !commandQuery) actor.requireManagement();
            chain.doFilter(request, response);
        } catch (EnterpriseException failure) { writeError(response, failure, correlation); }
        catch (org.springframework.dao.DataAccessException unavailable) {
            writeError(response, new EnterpriseException("SERVICE_UNAVAILABLE", 503, "业务状态暂时无法核验，请稍后重试"), correlation);
        } catch (org.redisson.client.RedisException unavailable) {
            writeError(response, new EnterpriseException("SERVICE_UNAVAILABLE", 503, "业务状态暂时无法核验，请稍后重试"), correlation);
        } catch (RuntimeException unexpected) {
            writeError(response, new EnterpriseException("INTERNAL_ERROR", 500, "请求未完成，请使用关联编号联系部署负责人"), correlation);
        }
    }

    public static void writeError(HttpServletResponse response, EnterpriseException failure, String correlation) throws IOException {
        response.setStatus(failure.status());
        response.setContentType("application/json;charset=UTF-8");
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("code", failure.status()); result.put("msg", failure.getMessage());
        result.put("errorCode", failure.code()); result.put("correlationId", correlation);
        result.putAll(failure.details());
        if (failure.details().containsKey("retryAfterSeconds")) response.setHeader("Retry-After", failure.details().get("retryAfterSeconds").toString());
        response.getWriter().write(JsonUtils.toJsonString(result));
    }
}
