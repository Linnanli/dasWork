package org.dromara.web.enterprise;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.dromara.common.json.utils.JsonUtils;
import org.dromara.web.enterprise.release.DesktopReleaseController;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.MultipartException;
import org.springframework.web.multipart.MultipartHttpServletRequest;
import org.springframework.web.multipart.support.StandardServletMultipartResolver;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

/** Fail-closed business-mode gate, including endpoints annotated @SaIgnore upstream. */
public class EnterpriseGateFilter extends OncePerRequestFilter {
    private static final Set<String> PUBLIC = Set.of("/enterprise/setup/status", "/enterprise/setup", "/enterprise/auth/login", "/enterprise/auth/reset-login");
    private static final Set<String> PASSWORD_PATHS = Set.of("/enterprise/auth/me", "/enterprise/auth/change-password", "/enterprise/auth/logout");
    private static final Map<String, String> DESKTOP_AUTH = Map.of(
        "/desktop/auth/login", "POST", "/desktop/auth/reset-login", "POST", "/desktop/auth/me", "GET",
        "/desktop/auth/change-password", "POST", "/desktop/auth/own-password", "POST", "/desktop/auth/logout", "POST");
    // Retain old reads and exact-target cleanup; no authenticated caller may start or deliver old task work.
    private static final String LEGACY_ID = "[0-9a-fA-F-]{36}";
    private static final Pattern PATH_PARAMETERS = Pattern.compile(";[^/]*");
    private static final Pattern RELEASE_FILE = Pattern.compile(DesktopReleaseController.PUBLIC_PATH + "/files/[^/]+");
    private static final Pattern RETIRED_DESKTOP_WRITE = Pattern.compile("/desktop/ai/(?:tasks(?:/challenges)?"
        + "|tasks/" + LEGACY_ID + "/(?:credential-challenges|credentials:(?:issue|claim)|generations(?:/challenges)?"
        + "|generations/[1-9][0-9]*/(?:credential-replacement(?:/challenges)?|replacement-key(?:/challenges|:issue|:claim)))"
        + "|native-request-holds/" + LEGACY_ID + ":confirm|native-request-registrations/" + LEGACY_ID + ":prove)");
    private static final Pattern RETIRED_GATEWAY_WRITE = Pattern.compile("/enterprise/internal/ai/(?:native-request-holds(?:/"
        + LEGACY_ID + ":(?:claim|authentication-failed)|/credential-authentication-failed)?"
        + "|native-request-registrations(?:/" + LEGACY_ID + ":admit)?)");
    private static final Pattern RETIRED_DIAGNOSTIC_DESKTOP_WRITE = Pattern.compile("/desktop/ai/(?:native-diagnostic-readiness"
        + "|native-diagnostic-keys/" + LEGACY_ID + ":claim|native-diagnostic-holds/" + LEGACY_ID + ":confirm)");
    private static final Pattern RETIRED_DIAGNOSTIC_GATEWAY_WRITE = Pattern.compile("/enterprise/internal/ai/native-diagnostic-holds(?:/"
        + LEGACY_ID + ":claim)?");
    private static final Pattern RETIRED_DIAGNOSTIC_COMMAND = Pattern.compile("/enterprise/ai/models/[1-9][0-9]*/checks");
    private static final Pattern RETIRED_MODEL_ACTIVATION = Pattern.compile("/enterprise/ai/models/[1-9][0-9]*/(?:activate|rollback)");
    private final EnterpriseAuthService auth;
    private final EnterpriseSessions sessions;
    private final byte[] desktopPublisher;
    private final StandardServletMultipartResolver hubUploads = new StandardServletMultipartResolver();

    public EnterpriseGateFilter(EnterpriseAuthService auth, EnterpriseSessions sessions) {
        this(auth, sessions, "");
    }

    public EnterpriseGateFilter(EnterpriseAuthService auth, EnterpriseSessions sessions, String desktopReleaseToken) {
        this.auth = auth;
        this.sessions = sessions;
        this.desktopPublisher = desktopReleaseToken.isBlank() ? new byte[0]
            : ("Bearer " + desktopReleaseToken).getBytes(StandardCharsets.UTF_8);
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain) throws ServletException, IOException {
        String correlation = UUID.randomUUID().toString();
        response.setHeader("X-Correlation-Id", correlation);
        response.setHeader("Cache-Control", "no-store");
        String path = request.getServletPath();
        String mvcPath = PATH_PARAMETERS.matcher(path).replaceAll("");
        MultipartHttpServletRequest upload = null;
        try {
            if ("/actuator/health".equals(path) || "/error".equals(path)) { chain.doFilter(request, response); return; }
            if (DesktopReleaseController.PUBLIC_PATH.equals(mvcPath) || RELEASE_FILE.matcher(mvcPath).matches()) {
                if (!("GET".equals(request.getMethod()) || "HEAD".equals(request.getMethod()))) {
                    throw new EnterpriseException("METHOD_NOT_ALLOWED", 405, "此入口仅支持公开下载");
                }
                chain.doFilter(request, response);
                return;
            }
            if (DesktopReleaseController.PUBLISH_PATH.equals(mvcPath) || mvcPath.startsWith(DesktopReleaseController.PUBLISH_PATH + "/")) {
                if (desktopPublisher.length == 0) throw new EnterpriseException("RELEASE_DISABLED", 404, "本站尚未启用客户端发布");
                String header = request.getHeader("Authorization");
                if (header == null || !MessageDigest.isEqual(desktopPublisher, header.getBytes(StandardCharsets.UTF_8))) {
                    throw new EnterpriseException("RELEASE_AUTH_REQUIRED", 401, "客户端发布需要专用凭据");
                }
                chain.doFilter(request, response);
                return;
            }
            if (mvcPath.equals("/internal/ai/deployment") || mvcPath.startsWith("/internal/ai/deployment/")
                || mvcPath.equals("/enterprise/internal/ai") || mvcPath.startsWith("/enterprise/internal/ai/")) {
                if ((mvcPath.equals("/enterprise/internal/ai") || mvcPath.startsWith("/enterprise/internal/ai/"))
                    && org.dromara.web.enterprise.gateway.GatewayServiceIdentity.authenticated(request)) {
                    // MVC ignores segment parameters; they must not reopen a retired write on this broad service namespace.
                    if ("POST".equals(request.getMethod()) && RETIRED_GATEWAY_WRITE.matcher(mvcPath).matches()) throw legacyWriteRetired();
                    if ("POST".equals(request.getMethod()) && RETIRED_DIAGNOSTIC_GATEWAY_WRITE.matcher(mvcPath).matches()) throw diagnosticExecutionRetired();
                    chain.doFilter(request,response);return;
                }
                // Retired deployment routes stay closed; current gateway routes require their own service identity.
                throw new EnterpriseException("SERVICE_AUTHENTICATION_UNAVAILABLE", 503, "内部服务入口尚未接入");
            }
            if (path.equals("/desktop") || path.startsWith("/desktop/")) {
                auth.requireReady();
                if ("GET".equals(request.getMethod()) && (path.equals("/desktop/ai/mcp/callback")
                    || path.matches("/desktop/ai/mcp/start/[A-Za-z0-9_-]{43}"))) {
                    chain.doFilter(request,response);
                    return;
                }
                boolean desktopMarket = "GET".equals(request.getMethod())
                    && path.matches("/desktop/ai/skills-hub/market(?:/[a-z0-9][a-z0-9-]{0,63}(?:/download|/media/(?:icon|screenshot))?)?");
                boolean managedMcp = ("GET".equals(request.getMethod()) && path.equals("/desktop/ai/mcp"))
                    || ("POST".equals(request.getMethod()) && path.matches("/desktop/ai/mcp/(connect|result|disconnect)"));
                boolean instanceProof = ("POST".equals(request.getMethod()) && Set.of("/desktop/ai/instances/challenges", "/desktop/ai/instances/registrations").contains(path))
                    || ("GET".equals(request.getMethod()) && path.matches("/desktop/ai/instances/[0-9a-fA-F-]{36}"));
                boolean taskMetadata = ("POST".equals(request.getMethod()) && Set.of("/desktop/ai/tasks/challenges","/desktop/ai/tasks").contains(path))
                    || ("GET".equals(request.getMethod()) && (path.matches("/desktop/ai/(tasks|operations)/[0-9a-fA-F-]{36}") || path.matches("/desktop/ai/tasks/[0-9a-fA-F-]{36}/execution-deadline")));
                boolean nativeBootstrap = "GET".equals(request.getMethod()) && "/desktop/ai/native-bootstrap-config".equals(path);
                boolean diagnosticBootstrap = "GET".equals(request.getMethod()) && "/desktop/ai/native-diagnostic-bootstrap".equals(path);
                boolean diagnosticKey = ("GET".equals(request.getMethod()) && path.matches("/desktop/ai/native-diagnostic-keys/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"))
                    || ("POST".equals(request.getMethod()) && path.matches("/desktop/ai/native-diagnostic-keys/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:claim"));
                boolean modelCatalog = "GET".equals(request.getMethod()) && "/desktop/ai/models".equals(path);
                boolean sessionKey = ("GET".equals(request.getMethod()) && "/desktop/ai/session-key".equals(path))
                    || ("POST".equals(request.getMethod()) && "/desktop/ai/session-key:deliver".equals(path));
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
                if (!desktopMarket && !managedMcp && !instanceProof && !taskMetadata && !nativeBootstrap && !diagnosticBootstrap && !diagnosticKey && !modelCatalog && !sessionKey && !generationControl && !replacementControl && !credentialControl && !nativeHoldControl && !nativeRegistrationControl && !diagnosticHoldRead && !diagnosticCaseConfirmation && !diagnosticResult && !diagnosticReadiness && !request.getMethod().equals(DESKTOP_AUTH.get(path))) throw desktopRouteDenied();
                if (path.equals("/desktop/auth/login") || path.equals("/desktop/auth/reset-login")) { chain.doFilter(request, response); return; }
                EnterpriseActor actor = sessions.resolve(request);
                if (!EnterpriseActor.DESKTOP.equals(actor.audience())) throw new EnterpriseException("DESKTOP_SESSION_REQUIRED", 403, "此入口需要桌面会话");
                if (desktopMarket || managedMcp || instanceProof || taskMetadata || nativeBootstrap || diagnosticBootstrap || diagnosticKey || modelCatalog || sessionKey || generationControl || replacementControl || credentialControl || nativeHoldControl || nativeRegistrationControl || diagnosticHoldRead || diagnosticCaseConfirmation || diagnosticResult || diagnosticReadiness) actor.requireDesktop();
                if ("POST".equals(request.getMethod()) && RETIRED_DESKTOP_WRITE.matcher(path).matches()) throw legacyWriteRetired();
                if (diagnosticBootstrap || "POST".equals(request.getMethod()) && RETIRED_DIAGNOSTIC_DESKTOP_WRITE.matcher(path).matches())
                    throw diagnosticExecutionRetired();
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
            // Sa-Token can read parameters before MVC. Let Spring classify size errors
            // and pass the same parsed request through authentication and dispatch.
            if ("/enterprise/skills-hub/upload".equals(mvcPath) && "POST".equals(request.getMethod())
                && hubUploads.isMultipart(request) && !(request instanceof MultipartHttpServletRequest)) {
                try {
                    upload = hubUploads.resolveMultipart(request);
                    request = upload;
                } catch (MaxUploadSizeExceededException tooLarge) {
                    throw new EnterpriseException("FILE_TOO_LARGE", 413, "上传文件超出大小限制");
                } catch (MultipartException malformed) {
                    throw new EnterpriseException("VALIDATION_ERROR", 400, "请求格式或参数无效");
                }
            }
            EnterpriseActor actor = sessions.resolve(request);
            if (EnterpriseActor.DESKTOP.equals(actor.audience())) throw desktopRouteDenied();
            if (mvcPath.equals("/enterprise/ai") || mvcPath.startsWith("/enterprise/ai/")) {
                boolean budgetRead = "GET".equals(request.getMethod()) && "/enterprise/ai/budgets/effective".equals(path)
                    && "LITELLM_NATIVE_V1".equals(request.getHeader("X-Daswork-AI-Contract"));
                boolean departmentUsagePath=path.matches("/enterprise/ai/usage/departments/[0-9]{1,19}");
                boolean departmentUsageRead="GET".equals(request.getMethod()) && departmentUsagePath
                    && "LITELLM_NATIVE_DEPARTMENT_USAGE_V1".equals(request.getHeader("X-Daswork-AI-Contract"));
                boolean nativeLogsRead="GET".equals(request.getMethod()) && "/enterprise/ai/native-logs".equals(path)
                    && "LITELLM_NATIVE_LOGS_V1".equals(request.getHeader("X-Daswork-AI-Contract"));
                if (budgetRead || departmentUsageRead || nativeLogsRead) actor.requireAiBudgetRead(); else actor.requireAiAdmin();
                if ("POST".equals(request.getMethod()) && RETIRED_DIAGNOSTIC_COMMAND.matcher(mvcPath).matches())
                    throw diagnosticExecutionRetired();
                if ("POST".equals(request.getMethod()) && RETIRED_MODEL_ACTIVATION.matcher(mvcPath).matches())
                    throw new EnterpriseException("LEGACY_MODEL_ACTIVATION_RETIRED", 410, "历史报告激活与回退已停止，请在网关目录管理部署");
                if ("GET".equals(request.getMethod()) && "/enterprise/ai/budgets/effective".equals(path) && !budgetRead)
                    throw new EnterpriseException("AI_CONTRACT_REQUIRED", 400, "\u8bf7\u63d0\u4f9b\u56fa\u5b9a\u7684\u539f\u751f\u5408\u540c\u7248\u672c");
                if("GET".equals(request.getMethod()) && departmentUsagePath && !departmentUsageRead)
                    throw new EnterpriseException("AI_CONTRACT_REQUIRED",400,"请提供固定的部门统计合同版本");
            }
            boolean commandQuery = "GET".equals(request.getMethod()) && path.matches("/enterprise/commands/[A-Za-z0-9._:-]{8,128}");
            if (EnterpriseActor.CHANGE_PASSWORD.equals(actor.purpose()) && !PASSWORD_PATHS.contains(path) && !commandQuery) {
                throw new EnterpriseException("PASSWORD_CHANGE_REQUIRED", 403, "请先完成个人密码设置");
            }
            if (EnterpriseActor.NORMAL.equals(actor.purpose()) && path.startsWith("/enterprise/auth/")) {
                chain.doFilter(request, response); return;
            }
            boolean hub = EnterpriseActor.WEB.equals(actor.audience()) && path.startsWith("/enterprise/skills-hub/")
                && mvcPath.startsWith("/enterprise/skills-hub/");
            if (EnterpriseActor.NORMAL.equals(actor.purpose()) && !commandQuery && !hub) actor.requireManagement();
            chain.doFilter(request, response);
        } catch (EnterpriseException failure) { writeError(response, failure, correlation); }
        catch (org.springframework.dao.DataAccessException unavailable) {
            writeError(response, new EnterpriseException("SERVICE_UNAVAILABLE", 503, "业务状态暂时无法核验，请稍后重试"), correlation);
        } catch (org.redisson.client.RedisException unavailable) {
            writeError(response, new EnterpriseException("SERVICE_UNAVAILABLE", 503, "业务状态暂时无法核验，请稍后重试"), correlation);
        } catch (RuntimeException unexpected) {
            writeError(response, new EnterpriseException("INTERNAL_ERROR", 500, "请求未完成，请使用关联编号联系部署负责人"), correlation);
        } finally {
            if (upload != null) hubUploads.cleanupMultipart(upload);
        }
    }

    private static EnterpriseException desktopRouteDenied() {
        return new EnterpriseException("DESKTOP_ROUTE_DENIED", 403, "桌面会话不能调用此入口");
    }

    private static EnterpriseException legacyWriteRetired() {
        return new EnterpriseException("LEGACY_EXECUTION_WRITE_RETIRED", 410, "旧任务凭据与请求准入已停止写入，请更新客户端使用当前会话链路");
    }

    private static EnterpriseException diagnosticExecutionRetired() {
        return new EnterpriseException("NATIVE_DIAGNOSTIC_EXECUTION_RETIRED", 410, "独立诊断本期延期，原结果查询与必要清理仍可使用");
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
