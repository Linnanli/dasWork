package org.dromara.web.enterprise;

import org.dromara.DromaraApplication;
import org.dromara.web.enterprise.credential.EncryptedVolumeSecretStore;
import org.dromara.web.enterprise.credential.SecretVersionStore.Maintenance;
import org.dromara.web.enterprise.credential.SecretVolumeAuthority;
import org.dromara.web.enterprise.credential.SecretOrphanReconciler;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.WebApplicationType;

import java.io.Console;
import java.nio.file.Path;
import java.util.*;

/** Local maintenance only: verified root/sudo identity, no HTTP listener, no worker and no saved material output. */
public final class EnterpriseSecretCli {
    private EnterpriseSecretCli() { }
    record Invocation(String action,Map<String,String> options) {
        Maintenance permit(){return new Maintenance(options.get("--maintenance"),options.get("--volume"));}
    }
    public static void main(String[] args) {
        int code;
        try { code=execute(args); }
        catch(EnterpriseException failure){System.err.println(failure.code()+": "+failure.getMessage());code=1;}
        catch(Exception failure){System.err.println("SECRET_MAINTENANCE_FAILED: 凭据卷维护未完成；请保留维护编号核对停写状态，没有输出凭据");code=1;}
        System.exit(code);
    }
    static Invocation parse(String[] args) {
        if(args.length<1 || args.length%2!=1) throw arguments();
        Set<String> expected=switch(args[0]){
            case "secrets-status" -> Set.of();
            case "secrets-pause" -> Set.of("--maintenance");
            case "secrets-reconcile" -> Set.of("--reconciliation");
            case "secrets-resume","secrets-inventory" -> Set.of("--maintenance","--volume");
            case "secrets-backup","secrets-backup-info" -> Set.of("--maintenance","--volume","--file");
            case "secrets-restore" -> Set.of("--maintenance","--volume","--file","--backup");
            default -> throw arguments();
        };
        var options=new HashMap<String,String>();
        for(int i=1;i<args.length;i+=2) {
            String key=args[i],value=args[i+1];
            boolean optional=Set.of("secrets-inventory","secrets-reconcile").contains(args[0]) && Set.of("--cursor","--limit").contains(key);
            if((!expected.contains(key) && !optional) || options.putIfAbsent(key,value)!=null) throw arguments();
            if(Set.of("--maintenance","--volume","--backup","--reconciliation").contains(key)) options.put(key,AiJson.uuid(value).toString());
            if("--file".equals(key)) {
                Path path=Path.of(value);if(!path.isAbsolute() || !path.normalize().equals(path)) throw arguments();
            }
            if("--cursor".equals(key) && !value.matches("sv1\\.[1-9][0-9]{0,18}\\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")) throw arguments();
            if("--limit".equals(key) && (!value.matches("[0-9]{1,3}") || Integer.parseInt(value)<1 || Integer.parseInt(value)>100)) throw arguments();
        }
        if(!options.keySet().containsAll(expected)) throw arguments();return new Invocation(args[0],Map.copyOf(options));
    }
    static int execute(String[] args) throws Exception {
        Invocation invocation=parse(args);
        var operator=EnterpriseRecoveryCli.operatingSystemOperator();
        Console console=System.console();
        if(console==null) throw new EnterpriseException("CONTROLLED_TERMINAL_REQUIRED",403,"凭据卷维护需要受控交互终端");
        boolean mutation=!Set.of("secrets-status","secrets-inventory","secrets-backup-info").contains(invocation.action());
        SpringApplication application=new SpringApplication(DromaraApplication.class);
        application.setWebApplicationType(WebApplicationType.NONE);application.setAdditionalProfiles("secret-maintenance");
        application.setDefaultProperties(Map.of("enterprise.enabled","true","spring.main.banner-mode","off"));
        try(var context=application.run()) {
            String reason="凭据卷状态核对";
            if(mutation) {
                String confirmation=invocation.options().getOrDefault("--maintenance",invocation.options().get("--reconciliation"));
                console.printf("操作: %s%n操作系统身份: %s (uid %d)%n固定操作编号: %s%n",invocation.action(),operator.name(),operator.uid(),confirmation);
                reason=EnterpriseStore.requireReason(console.readLine("操作原因: "));
                if(!confirmation.equals(console.readLine("输入维护编号确认: ")))
                    throw new EnterpriseException("CONFIRMATION_REQUIRED",409,"维护编号不匹配，未执行操作");
            }
            var vault=context.getBean(EncryptedVolumeSecretStore.class);var authority=context.getBean(SecretVolumeAuthority.class);
            var actor=new EnterpriseActor(-1,operator.auditLogin(),EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,0);
            var options=invocation.options();
            switch(invocation.action()) {
                case "secrets-status" -> status(console,authority);
                case "secrets-reconcile" -> {
                    var result=context.getBean(SecretOrphanReconciler.class).reconcile(options.get("--reconciliation"),options.get("--cursor"),
                        Integer.parseInt(options.getOrDefault("--limit","100")),actor,reason);
                    console.printf("scanned=%d protected=%d destroyed=%d nextCursor=%s%n",result.scanned(),result.protectedCount(),result.destroyedCount(),Objects.toString(result.nextCursor(),""));
                }
                case "secrets-pause" -> {Maintenance permit=vault.pause(options.get("--maintenance"),actor,reason);console.printf("maintenanceId=%s volumeId=%s state=FROZEN%n",permit.id(),permit.volumeId());}
                case "secrets-resume" -> {vault.resume(invocation.permit(),actor,reason);console.printf("maintenanceId=%s state=COMPLETED%n",options.get("--maintenance"));status(console,authority);}
                case "secrets-inventory" -> {
                    var inventory=vault.inventory(options.get("--cursor"),Integer.parseInt(options.getOrDefault("--limit","100")),invocation.permit());
                    for(var item:inventory.records()) console.printf("reference=%s provider=%d version=%d state=%s fields=%s%n",item.secretRef(),item.providerId(),item.credentialVersion(),item.state(),String.join(",",item.fieldNames()));
                    console.printf("nextCursor=%s%n",Objects.toString(inventory.nextCursor(),""));
                }
                case "secrets-backup-info" -> console.printf("backupId=%s%n",vault.backupId(Path.of(options.get("--file")),invocation.permit()));
                case "secrets-backup" -> {
                    String id=vault.backup(Path.of(options.get("--file")),invocation.permit());
                    authority.evidence(invocation.permit(),actor,SecretVolumeAuthority.Evidence.BACKUP,id,reason);
                    console.printf("maintenanceId=%s backupId=%s state=FROZEN%n",options.get("--maintenance"),id);
                }
                case "secrets-restore" -> {
                    vault.restore(Path.of(options.get("--file")),options.get("--backup"),invocation.permit());
                    authority.evidence(invocation.permit(),actor,SecretVolumeAuthority.Evidence.RESTORE,options.get("--backup"),reason);
                    console.printf("maintenanceId=%s restore=MERGED state=FROZEN%n",options.get("--maintenance"));
                }
                default -> throw arguments();
            }
            console.flush();return 0;
        }
    }
    private static void status(Console console,SecretVolumeAuthority authority) {
        var state=authority.current();
        if(state==null) console.printf("state=UNREGISTERED%n");
        else console.printf("volumeId=%s state=%s version=%d maintenanceId=%s%n",state.volumeId(),state.state(),state.version(),Objects.toString(state.maintenanceId(),""));
    }
    private static EnterpriseException arguments(){return new EnterpriseException("INVALID_ARGUMENTS",400,"用法: daswork-admin secrets-{status|pause|resume|inventory|backup|backup-info|restore|reconcile}；维护命令提供 --maintenance/--volume；备份/恢复提供绝对 --file，恢复另需 --backup；开放卷孤儿核对提供 --reconciliation，可用 --cursor/--limit 分页");}
}
