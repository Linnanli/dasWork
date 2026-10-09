package org.dromara.web.enterprise;

import com.sun.security.auth.module.UnixSystem;
import org.dromara.DromaraApplication;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.WebApplicationType;
import org.springframework.context.ConfigurableApplicationContext;

import java.io.Console;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

/** Local-only recovery entrypoint. Never starts an HTTP listener or creates an account. */
public final class EnterpriseRecoveryCli {
    private EnterpriseRecoveryCli() { }

    public static void main(String[] args) {
        int code;
        try { code = recover(args); }
        catch (EnterpriseException failure) { System.err.println(failure.code() + ": " + failure.getMessage()); code = 1; }
        catch (Exception failure) { System.err.println("RECOVERY_FAILED: 恢复未完成，请检查服务与可靠审计；没有输出凭据"); code = 1; }
        System.exit(code);
    }

    static int recover(String[] args) throws Exception {
        if (args.length != 2 || !"--account".equals(args[0])) {
            throw new EnterpriseException("INVALID_ARGUMENTS", "用法: dascowork-admin recover-admin --account <登录账号>");
        }
        String account = EnterpriseAuthService.login(args[1]);
        Operator operator = operatingSystemOperator();
        Console console = System.console();
        if (console == null) throw new EnterpriseException("CONTROLLED_TERMINAL_REQUIRED", "需要不录制凭据的受控交互终端，禁止将临时密码重定向到文件或日志");
        SpringApplication application = new SpringApplication(DromaraApplication.class);
        application.setWebApplicationType(WebApplicationType.NONE);
        application.setDefaultProperties(Map.of("enterprise.enabled", "true", "spring.main.banner-mode", "off"));
        ConfigurableApplicationContext started;
        try { started = application.run(); }
        catch (RuntimeException startupFailure) {
            throw new EnterpriseException("RECOVERY_AUDIT_UNAVAILABLE", 503, "恢复未完成，数据库审计不可用；请先恢复可靠审计再执行");
        }
        try (ConfigurableApplicationContext context = started) {
            EnterpriseAuthService auth = context.getBean(EnterpriseAuthService.class);
            EnterpriseStore store = context.getBean(EnterpriseStore.class);
            CredentialDeliveryService deliveries = context.getBean(CredentialDeliveryService.class);
            console.printf("目标账号: %s%n操作系统身份: %s (uid %d)%n", account, operator.name(), operator.uid());
            String enteredReason = console.readLine("操作原因: ");
            String confirmation = console.readLine("输入目标登录账号确认: ");
            String event = UUID.randomUUID().toString();
            EnterpriseActor actor = new EnterpriseActor(-1, operator.auditLogin(), EnterpriseActor.ADMIN, EnterpriseActor.NORMAL, 0);
            String objectId = "login:" + account;
            Map<String, Object> beforeFailure = Map.of();
            String stage = "VALIDATION";
            try {
                String reason = EnterpriseStore.requireReason(enteredReason);
                if (!account.equals(confirmation)) throw new EnterpriseException("CONFIRMATION_REQUIRED", "确认账号不匹配，未执行恢复");
                auth.requireReady();
                List<Long> ids = store.jdbc().queryForList("select user_id from sys_user where lower(user_name)=? and del_flag='0'", Long.class, account);
                if (ids.size() != 1) throw new EnterpriseException("RECOVERY_NOT_ALLOWED", "目标必须是已有且未禁用的企业管理员");
                long userId = ids.getFirst();
                objectId = Long.toString(userId);
                beforeFailure = store.personSnapshot(userId);
                stage = "MUTATION";
                Map<String, Object> delivery = store.tx(() -> {
                    store.lockInstance();
                    Map<String, Object> current = store.user(userId);
                    Map<String, Object> before = store.personSnapshot(userId);
                    if (!EnterpriseActor.ADMIN.equals(current.get("role_key")) || "DISABLED".equals(current.get("account_status"))) {
                        throw new EnterpriseException("RECOVERY_NOT_ALLOWED", "目标必须是已有且未禁用的企业管理员");
                    }
                    Map<String, Object> result = deliveries.issueRecovery(actor, userId);
                    store.bumpOrgVersion();
                    Map<String, Object> after = store.personSnapshot(userId);
                    after.putAll(Map.of("credentialKind", "RECOVERY", "eventId", event, "operatorUid", operator.uid(), "operatorName", operator.name()));
                    store.audit(actor, "RECOVER_ADMIN", "PERSON", userId, before, after, reason);
                    return result;
                });
                stage = "DELIVERY";
                // Only after authoritative mutation and success audit have committed do we consume and show the secret.
                Map<String, Object> claimed = deliveries.claimRecovery(actor, delivery.get("deliveryId").toString());
                @SuppressWarnings("unchecked") List<Map<String, Object>> items = (List<Map<String, Object>>) claimed.get("items");
                console.printf("恢复事件: %s%n临时密码仅展示一次，有效至 %s。请交付后立即设置个人密码。%n", event, delivery.get("expiresAt"));
                console.printf("%s%n", items.getFirst().get("credential"));
                console.flush();
                return 0;
            } catch (RuntimeException failure) {
                String errorCode = failure instanceof EnterpriseException business ? business.code() : "RECOVERY_FAILED";
                Map<String, Object> evidence = Map.of("eventId", event, "operatorUid", operator.uid(), "operatorName", operator.name(),
                    "targetLogin", account, "stage", stage, "errorCode", errorCode);
                try { store.auditRecoveryFailure(actor, objectId, beforeFailure, evidence, failureReason(enteredReason)); }
                catch (RuntimeException unavailable) {
                    throw new EnterpriseException("RECOVERY_AUDIT_UNAVAILABLE", 503, "恢复未完成，失败审计不可用；没有输出凭据，请检查数据库与可靠审计");
                }
                console.printf("失败恢复事件已记录: %s%n", event);
                if (failure instanceof EnterpriseException business) throw business;
                throw new EnterpriseException("RECOVERY_FAILED", 503, "恢复未完成，失败已记录；没有输出凭据");
            }
        }
    }

    private static String failureReason(String entered) {
        if (entered == null || entered.isBlank()) return "未提供有效操作原因，恢复被拒绝";
        String value = entered.strip();
        int count = value.codePointCount(0, value.length());
        return count <= 500 ? value : value.substring(0, value.offsetByCodePoints(0, 500));
    }

    static Operator operatingSystemOperator() throws Exception {
        UnixSystem system = new UnixSystem();
        if (system.getUid() != 0) throw new EnterpriseException("OS_AUTHORIZATION_REQUIRED", 403, "本机恢复须通过获准的受限 sudo 执行");
        String sudoUid = System.getenv("SUDO_UID");
        String sudoName = System.getenv("SUDO_USER");
        if (sudoUid == null && sudoName == null) return new Operator(system.getUid(), system.getUsername());
        if (sudoUid == null || sudoName == null || !sudoUid.matches("[0-9]{1,10}") || !sudoName.matches("[A-Za-z_][A-Za-z0-9_.-]{0,62}\\$?")) {
            throw new EnterpriseException("OS_IDENTITY_INVALID", "无法核对操作系统原始身份");
        }
        Process lookup = new ProcessBuilder("/usr/bin/id", "-u", sudoName).redirectErrorStream(true).start();
        if (!lookup.waitFor(2, TimeUnit.SECONDS)) { lookup.destroyForcibly(); throw new EnterpriseException("OS_IDENTITY_INVALID", "无法核对操作系统原始身份"); }
        String actual = new String(lookup.getInputStream().readNBytes(128), StandardCharsets.UTF_8).strip();
        if (lookup.exitValue() != 0 || !sudoUid.equals(actual)) throw new EnterpriseException("OS_IDENTITY_INVALID", "无法核对操作系统原始身份");
        return new Operator(Long.parseLong(sudoUid), sudoName);
    }

    record Operator(long uid, String name) {
        String auditLogin() { String value = "os:" + uid + ":" + name; return value.substring(0, Math.min(64, value.length())); }
    }
}
