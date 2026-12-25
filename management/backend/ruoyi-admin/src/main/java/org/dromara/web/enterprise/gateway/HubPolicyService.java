package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiContentHash;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.*;

import static java.nio.charset.StandardCharsets.UTF_8;
import static org.dromara.web.enterprise.gateway.NativeHubClient.MARKET;
import static org.dromara.web.enterprise.gateway.SkillsHubService.*;

@Service
@ConditionalOnProperty(name={"enterprise.enabled","enterprise.ai.native-management.enabled"},havingValue="true")
final class HubPolicyService {
    private final NativeHubClient client;

    private final boolean installationPaused;

    HubPolicyService(NativeHubClient client,
                     @Value("${enterprise.desktop.market.installation.paused:false}") boolean installationPaused) {
        this.client=client;
        this.installationPaused=installationPaused;
    }

    // A rollout pause must never interrupt revocation or renewal of existing leases.
    boolean installationPaused() { return installationPaused; }

    record Policy(String itemId, String revision, String operationId, boolean usable,
                  String version, Instant updated, String sourceSha256) {
        String releaseRef() {
            if (sourceSha256==null) return "";
            return reference(itemId,version,updated.toString(),sourceSha256,revision);
        }

        boolean allowsUse(String installedRevision) {
            return usable && revision.equals(installedRevision);
        }

        boolean allowsInstall(String installedRevision, String selected) {
            return allowsUse(installedRevision) && !selected.isEmpty() && selected.equals(releaseRef());
        }
    }

    static String reference(String... fields) {
        return AiContentHash.sha256(String.join("\n",fields).getBytes(UTF_8));
    }

    private static EnterpriseException unavailable() {
        return new EnterpriseException("HUB_POLICY_UNAVAILABLE",503,"暂时无法核验企业插件使用权限");
    }

    static Instant timestamp(Object value) {
        if (!(value instanceof String text)) throw unavailable();
        try {
            return Instant.parse(text);
        } catch (DateTimeParseException failure) {
            throw unavailable();
        }
    }

    private static Policy parse(Map<String,Object> row) {
        if (!(row.get("item_id") instanceof String id) || !(row.get("revocation_revision") instanceof String revision)
            || !revision.matches("0|[1-9][0-9]{0,18}") || !(row.get("can_use") instanceof Boolean usable)
            || !(row.get("can_install") instanceof Boolean install)) throw unavailable();
        String operation=row.get("operation_id") instanceof String op?op:"";
        if (!operation.isEmpty() && !operation.matches("[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}")) throw unavailable();
        if (!install) return new Policy(id,revision,operation,usable,null,null,null);
        if (!usable || !(row.get("version") instanceof String version) || version.isBlank()
            || !(row.get("source_sha256") instanceof String digest) || !digest.matches("[a-f0-9]{64}")) throw unavailable();
        return new Policy(id,revision,operation,true,version,timestamp(row.get("updated_at")),digest);
    }

    Map<String,Policy> check(Collection<String> ids) {
        if (ids.isEmpty()) return Map.of();
        if (ids.size()>256) throw AiJson.invalid();
        var requested=new LinkedHashSet<String>();
        ids.forEach(id->requested.add(identifier(id)));
        var result=client.request("POST",MARKET+"/policies/check",Map.of("item_ids",List.copyOf(requested)),null);
        var decisions=new HashMap<String,Policy>();
        for (var row:NativeHubClient.rows(result.get("items"))) {
            var policy=parse(row);
            if (!requested.contains(policy.itemId()) || decisions.putIfAbsent(policy.itemId(),policy)!=null) throw unavailable();
        }
        return Map.copyOf(decisions);
    }

    Policy revoke(String id, String name, String updated, String operation) {
        var body=Map.of("name",name(name),"expected_updated_at",updated,"operation_id",operation);
        Policy result;
        try {
            result=parse(client.request("POST",MARKET+"/items/"+identifier(id)+"/revoke",body,null));
        } catch (EnterpriseException failure) {
            if (failure.status()<500 && failure.status()!=408) throw failure;
            result=check(List.of(id)).get(id);
        }
        if (result==null || !id.equals(result.itemId()) || result.usable() || !operation.equals(result.operationId())
            || result.revision().equals("0"))
            throw new EnterpriseException("HUB_RESULT_UNKNOWN",503,"尚不能确认强制下架结果，请刷新核对");
        return result;
    }
}
