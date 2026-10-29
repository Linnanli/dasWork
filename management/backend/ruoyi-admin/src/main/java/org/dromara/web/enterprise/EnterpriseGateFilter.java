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
    private static final Map<String, String> DESKTOP_AUTH = Map.of(
        "/desktop/auth/login", "POST", "/desktop/auth/reset-login", "POST", "/desktop/auth/me", "GET",
        "/desktop/auth/change-password", "POST", "/desktop/auth/own-password", "POST", "/desktop/auth/logout", "POST");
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
            if (path.equals("/internal/ai/deployment") || path.startsWith("/internal/ai/deployment/")
                || path.equals("/enterprise/internal/ai") || path.startsWith("/enterprise/internal/ai/")) {
                if ((path.equals("/enterprise/internal/ai") || path.startsWith("/enterprise/internal/ai/"))
                    && org.dromara.web.enterprise.gateway.GatewayServiceIdentity.authenticated(request)) {chain.doFilter(request,response);return;}
                // Retired deployment routes stay closed; current gateway routes require their own service identity.
                throw new EnterpriseException("SERVICE_AUTHENTICATION_UNAVAILABLE", 503, "内部服务入口尚未接入");
            }
            if (path.equals("/desktop") || path.startsWith("/desktop/")) {
                auth.requireReady();
                boolean instanceProof = ("POST".equals(request.getMethod()) && Set.of("/desktop/ai/instances/challenges", "/desktop/ai/instances/registrations").contains(path))
                    || ("GET".equals(request.getMethod()) && path.matches("/desktop/ai/instances/[0-9a-fA-F-]{36}"));
                boolean taskMetadata = ("POST".equals(request.getMethod()) && Set.of("/desktop/ai/tasks/challenges","/desktop/ai/tasks").contains(path))
                    || ("GET".equals(request.getMethod()) && (path.matches("/desktop/ai/(tasks|operations)/[0-9a-fA-F-]{36}") || path.matches("/desktop/ai/tasks/[0-9a-fA-F-]{36}/execution-deadline")));
                boolean nativeBootstrap = "GET".equals(request.getMethod()) && "/desktop/ai/native-bootstrap-config".equals(path);
                boolean diagnosticBootstrap = "GET".equals(request.getMethod()) && "/desktop/ai/native-diagnostic-bootstrap".equals(path);
                boolean diagnosticKey = ("GET".equals(request.getMethod()) && path.matches("/desktop/ai/native-diagnostic-keys/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"))
                    || ("POST".equals(request.getMethod()) && path.matches("/desktop/ai/native-diagnostic-keys/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:claim"));
                boolean modelCatalog = "GET".equals(request.getMethod()) && "/desktop/ai/models".equals(path);
                boolean generationControl = "POST".equals(request.getMethod()) && path.matches("/desktop/ai/tasks/[0-9a-fA-F-]{36}/generations(?:/challenges)?");
                boolean replacementControl = ("POST".equals(request.getMethod()) && path.matches("/desktop/ai/tasks/[0-9a-fA-F-]{36}/generations/[1-9][0-9]*/credential-replacement(?:/challenges)?"))
                    || ("POST".equals(request.getMethod()) && path.matches("/desktop/ai/tasks/[0-9a-fA-F-]{36}/generations/[1-9][0-9]*/replacement-key(?:/challenges|:issue|:claim)"))
                    || ("GET".equals(request.getMethod()) && path.matches("/desktop/ai/(?:credential-replacements|replacement-key-operations)/[0-9a-fA-F-]{36}"));
                boolean credentialControl = ("POST".equals(request.getMethod()) && path.matches("/desktop/ai/tasks/[0-9a-fA-F-]{36}/(?:credential-challenges|credential-cleanup-challenges|credentials:(?:issue|claim|revoke))"))
                    || ("GET".equals(request.getMethod()) && path.matches("/desktop/ai/(?:credential-operations|credential-cleanups)/[0-9a-fA-F-]{36}"));
                boolean nativeHoldControl = ("GET".equals(request.getMethod()) && (path.equals("/desktop/ai/native-request-holds") || path.matches("/desktop/ai/native-request-holds/[0-9a-fA-F-]{36}")))
                    || ("POST".equals(request.getMethod()) && path.matches("/desktop/ai/native-request-holds/[0-9a-fA-F-]{36}:confirm"));
                boolean nativeRegistrationControl = ("GET".equals(request.getMethod()) && (path.equals("/desktop/ai/native-request-registrations") || path.matches("/desktop/ai/native-request-registrations/[0-9a-fA-F-]{36}")))
                    || ("POST".equals(request.getMethod()) && path.matches("/desktop/ai/native-request-registrations/[0-9a-fA-F-]{36}:prove"));
                boolean diagnosticHoldRead = "GET".equals(request.getMethod()) && "/desktop/ai/native-diagnostic-holds".equals(path);
                boolean diagnosticCaseConfirmation = ("POST".equals(request.getMethod()) && path.matches("/desktop/ai/native-diagnostic-holds/[0-9a-fA-F-]{36}:confirm"))
                    || ("GET".equals(request.getMethod()) && path.matches("/desktop/ai/native-diagnostic-holds/[0-9a-fA-F-]{36}/confirmation"));
                boolean diagnosticResult = Set.of("GET", "POST").contains(request.getMethod())
                    && path.matches("/desktop/ai/native-diagnostic-results/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}");
                boolean diagnosticReadiness = "POST".equals(request.getMethod()) && "/desktop/ai/native-diagnostic-readiness".equals(path);
                if (!instanceProof && !taskMetadata && !nativeBootstrap && !diagnosticBootstrap && !diagnosticKey && !modelCatalog && !generationControl && !replacementControl && !credentialControl && !nativeHoldControl && !nativeRegistrationControl && !diagnosticHoldRead && !diagnosticCaseConfirmation && !diagnosticResult && !diagnosticReadiness && !request.getMethod().equals(DESKTOP_AUTH.get(path))) throw desktopRouteDenied();
                if (path.equals("/desktop/auth/login") || path.equals("/desktop/auth/reset-login")) { chain.doFilter(request, response); return; }
                EnterpriseActor actor = sessions.resolve(request);
                if (!EnterpriseActor.DESKTOP.equals(actor.audience())) throw new EnterpriseException("DESKTOP_SESSION_REQUIRED", 403, "此入口需要桌面会话");
                if (instanceProof || taskMetadata || nativeBootstrap || diagnosticBootstrap || diagnosticKey || modelCatalog || generationControl || replacementControl || credentialControl || nativeHoldControl || nativeRegistrationControl || diagnosticHoldRead || diagnosticCaseConfirmation || diagnosticResult || diagnosticReadiness) actor.requireDesktop();
                if (EnterpriseActor.CHANGE_PASSWORD.equals(actor.purpose()) && path.equals("/desktop/auth/own-password"))
                    throw new EnterpriseException("PASSWORD_CHANGE_REQUIRED", 403, "请先完成个人密码设置");
                chain.doFilter(request, response); return;
            }
            if (!path.startsWith("/enterprise/")) {
                auth.requireReady();
                EnterpriseActor actor = sessions.resolve(request);
                if (EnterpriseActor.DESKTOP.equals(actor.audience())) throw desktopRouteDenied();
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
            if (EnterpriseActor.DESKTOP.equals(actor.audience())) throw desktopRouteDenied();
            if (path.equals("/enterprise/ai") || path.startsWith("/enterprise/ai/")) {
                boolean budgetRead = "GET".equals(request.getMethod()) && "/enterprise/ai/budgets/effective".equals(path)
                    && "LITELLM_NATIVE_V1".equals(request.getHeader("X-Daswork-AI-Contract"));
                if (budgetRead) actor.requireAiBudgetRead(); else actor.requireAiAdmin();
                if ("GET".equals(request.getMethod()) && "/enterprise/ai/budgets/effective".equals(path) && !budgetRead)
                    throw new EnterpriseException("AI_CONTRACT_REQUIRED", 400, "\u8bf7\u63d0\u4f9b\u56fa\u5b9a\u7684\u539f\u751f\u5408\u540c\u7248\u672c");
            }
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

    private static EnterpriseException desktopRouteDenied() {
        return new EnterpriseException("DESKTOP_ROUTE_DENIED", 403, "桌面会话不能调用此入口");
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
