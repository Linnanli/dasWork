package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiContentHash;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

import java.util.*;

import static org.dromara.web.enterprise.gateway.HubPolicyService.*;
import static org.dromara.web.enterprise.gateway.SkillsHubService.*;

@Service
@ConditionalOnProperty(name={"enterprise.enabled","enterprise.ai.native-management.enabled"},havingValue="true")
final class DesktopMarket {
    private final SkillsHubService hub;
    private final NativeHubClient client;
    private final HubPolicyService policies;

    DesktopMarket(SkillsHubService hub, NativeHubClient client, HubPolicyService policies) {
        this.hub=hub;
        this.client=client;
        this.policies=policies;
    }

    record Archive(byte[] bytes, String digest, String releaseRef) {}
    private record Release(Map<String,Object> row, Policy policy) {}

    private static String mediaRef(Map<String,Object> row) {
        return reference(identifier((String)row.get("id")),timestamp(row.get("updated_at")).toString());
    }

    private static Map<String,Object> card(Map<String,Object> row) {
        var result=select(row,"name","version","description","type","author","category","tags","updated_at","download_count");
        result.put("itemId",row.get("id"));
        if (Boolean.TRUE.equals(row.get("has_icon"))) result.put("iconRef", mediaRef(row));
        return result;
    }

    Page list(Kind type, String query, String tag, String sort, String order, int page, int size) {
        var data=hub.market(type,query,tag,sort,order,page,size);
        return new Page(data.items().stream().map(DesktopMarket::card).toList(),data.total(),data.more());
    }

    private Release release(String name, String itemId) {
        identifier(itemId);
        var row=hub.current(name);
        if (!itemId.equals(row.get("id"))) throw conflict();
        var policy=policies.check(List.of(itemId)).get(itemId);
        if (policy==null || policy.sourceSha256()==null)
            throw new EnterpriseException("HUB_NOT_FOUND",404,"当前版本未上架或未通过扫描");
        var source=NativeHubClient.object(row.get("source"));
        if (!policy.version().equals(row.get("version")) || !policy.updated().equals(timestamp(row.get("updated_at")))
            || source.get("sha256")!=null && !policy.sourceSha256().equals(source.get("sha256"))) throw conflict();
        return new Release(row,policy);
    }

    private void confirm(String name, Release release) {
        var current=hub.current(name);
        if (!release.policy().itemId().equals(current.get("id"))
            || !release.policy().updated().equals(timestamp(current.get("updated_at")))) throw conflict();
    }

    Map<String,Object> detail(String name, String itemId) {
        var release=release(name,itemId);
        var policy=release.policy();
        var result=card(summary(release.row()));
        result.put("releaseRef",policy.releaseRef());
        if (policies.installationPaused()) result.put("installationPaused",true);
        result.put("sourceSha256",policy.sourceSha256());
        result.put("revocationRevision",policy.revision());
        if (kind(release.row())==Kind.PLUGIN) {
            var manifest=client.get(NativeHubClient.PLUGINS+"/"+name+"/manifest");
            if (!policy.sourceSha256().equals(manifest.get("sha256"))) throw conflict();
            if (manifest.get("version") instanceof String version) result.put("packageVersion",version);
            if (manifest.get("skills") instanceof List<?> skills)
                result.put("skills",skills.stream().filter(String.class::isInstance).limit(100).toList());
            if (manifest.get("display") instanceof Map<?,?>) {
                var display=NativeHubClient.object(manifest.get("display"));
                result.put("display",select(display,"display_name","author","category","short_description","long_description",
                    "brand_color","default_prompts","website_url","privacy_policy_url","terms_of_service_url","mcp_servers","hook_events"));
                if (Boolean.TRUE.equals(display.get("icon"))) result.put("iconRef",policy.releaseRef());
                if (Boolean.TRUE.equals(display.get("screenshot"))) result.put("screenshotRef",policy.releaseRef());
            }
            confirm(name,release);
        }
        return result;
    }

    byte[] image(String name, String itemId, String slot, String ref) {
        if (!Set.of("icon","screenshot").contains(slot)) throw AiJson.invalid();
        var release=release(name,itemId);
        if (kind(release.row())!=Kind.PLUGIN || !(release.policy().releaseRef().equals(ref)
            || "icon".equals(slot) && mediaRef(release.row()).equals(ref)))
            throw conflict();
        var bytes=client.image(itemId,slot,release.policy().sourceSha256());
        confirm(name,release);
        return bytes;
    }

    Archive download(String name, String itemId, String version, String ref) {
        var release=release(name,itemId);
        if (!release.policy().version().equals(version) || !release.policy().releaseRef().equals(ref)) throw conflict();
        if (policies.installationPaused())
            throw new EnterpriseException("HUB_INSTALLATION_PAUSED",403,"企业已暂停安装和更新");
        var bytes=hub.deliver(release.row());
        return new Archive(bytes,AiContentHash.sha256(bytes),ref);
    }
}
