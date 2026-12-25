package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.gateway.DesktopControlStore.Notice;
import org.dromara.web.enterprise.integration.AiJson;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.*;
import java.util.stream.Collectors;

@Service
@ConditionalOnProperty(name={"enterprise.enabled","enterprise.ai.native-management.enabled","spring.grpc.server.enabled"},havingValue="true")
final class SkillsHubRevocations {
    record Request(String operationId,String itemId,String name,String expectedUpdatedAt,String reason) {}
    record Commit(String operationId,String revocationRevision,boolean receiptsAvailable) {}
    record Row(String session,String employee,String status,Instant updatedAt,String reasonCode) {}
    record Results(String operationId,String itemId,String revocationRevision,Instant startedAt,int total,
                   Map<String,Long> counts,List<Row> items,boolean more) {}

    private final DesktopControlStore channels;
    private final HubPolicyService policies;
    private final EnterpriseStore store;

    SkillsHubRevocations(DesktopControlStore channels, HubPolicyService policies, EnterpriseStore store) {
        this.channels=channels;
        this.policies=policies;
        this.store=store;
    }

    private String enterprise() {
        return Objects.requireNonNull(store.jdbc().queryForObject("""
            select i.public_id::text from enterprise_ai_desktop_identity i
            join enterprise_instance e on e.id=i.instance_id where e.id=1 and e.state='READY'
            """,String.class));
    }

    void invalidate(String itemId) {
        try {
            channels.publish(new Notice(enterprise(),itemId,"",""));
        } catch (RuntimeException unavailable) {
            LoggerFactory.getLogger(getClass()).warn("Market notification unavailable after publication");
        }
    }

    void annotate(List<Map<String,Object>> rows) {
        var replies=policies.check(rows.stream().map(row->(String)row.get("id")).toList());
        for (var row:rows) {
            var policy=replies.get(row.get("id"));
            if (policy==null) continue;
            row.put("forceDisabled",!policy.usable());
            if (!policy.operationId().isEmpty()) row.put("lastRevocationId",policy.operationId());
        }
    }

    Commit revoke(EnterpriseActor actor, Request request) {
        actor.requireAiAdmin();
        String op=AiJson.uuid(request.operationId()).toString();
        String item=SkillsHubService.identifier(request.itemId());
        String name=SkillsHubService.name(request.name());
        String reason=Objects.toString(request.reason(),"").strip();
        if (reason.length()>300 || reason.chars().anyMatch(Character::isISOControl)) throw AiJson.invalid();
        try { Instant.parse(request.expectedUpdatedAt()); }
        catch (RuntimeException invalid) { throw AiJson.invalid(); }
        String scope=enterprise();
        String target=HubPolicyService.reference(item,name,request.expectedUpdatedAt());
        store.requireCurrentActor(actor);
        // A replay after Redis expiry must never capture today's devices for an old decision.
        // This preflight protects the historical roster. The gateway still checks the version
        // atomically when writing, in case publication changes between the two requests.
        var prior=policies.check(List.of(item)).get(item);
        if (prior==null) throw SkillsHubService.conflict();
        if (prior.operationId().equals(op)) {
            if (prior.usable()) throw SkillsHubService.conflict();
            // If the first node failed between the gateway commit and Redis
            // activation, recover only an existing roster for this operation.
            var event=new Notice(scope,item,op,prior.revision());
            return new Commit(op,prior.revision(),notifyClients(event,true));
        }
        if (!prior.usable() || !channels.capture(scope,op,item,target)) throw SkillsHubService.conflict();
        var policy=policies.revoke(item,name,request.expectedUpdatedAt(),op);
        var event=new Notice(scope,item,op,policy.revision());
        boolean recorded=notifyClients(event,false);
        store.tx(()->{
            store.audit(actor,"HUB_FORCE_UNLIST","SKILLS_HUB",item,Map.of(),
                Map.of("operationId",op,"revision",policy.revision(),"reason",reason),"插件中心强制下架");
            return null;
        });
        return new Commit(op,policy.revision(),recorded);
    }

    private boolean notifyClients(Notice event, boolean replay) {
        boolean recorded=false;
        try {
            if (replay) {
                var existing=channels.snapshot(event.enterprise(),event.operation());
                if (existing!=null)
                    return event.item().equals(existing.item()) && event.revision().equals(existing.revision());
            }
            recorded=channels.activate(event);
            if (recorded || !replay) channels.publish(event);
        } catch (RuntimeException unavailable) {
            LoggerFactory.getLogger(getClass()).warn("Revocation {} persisted, notification or receipts unavailable",event.operation());
        }
        return recorded;
    }

    Results results(EnterpriseActor actor, String operation, int page, int size) {
        actor.requireAiAdmin();
        AiJson.page(page,size);
        String op=AiJson.uuid(operation).toString();
        var snapshot=channels.snapshot(enterprise(),op);
        if (snapshot==null) throw new EnterpriseException("HUB_RESULTS_EXPIRED",410,"本次停用结果已过期或不可查");
        var rows=snapshot.receipts();
        var counts=rows.stream().collect(Collectors.groupingBy(DesktopControlStore.Receipt::state,Collectors.counting()));
        var slice=rows.stream().skip((page-1L)*size).limit(size).toList();
        var users=new HashMap<Long,String>();
        if (!slice.isEmpty())
            new NamedParameterJdbcTemplate(store.jdbc()).query(
                "select user_id,user_name,nick_name from sys_user where user_id in (:ids)",
                Map.of("ids",slice.stream().map(DesktopControlStore.Receipt::user).distinct().toList()),
                rs->{ users.put(rs.getLong("user_id"),rs.getString("nick_name")+" ("+rs.getString("user_name")+")"); });
        var items=slice.stream().map(row->new Row(HubPolicyService.reference(op,row.session()).substring(0,12),
            users.getOrDefault(row.user(),"已移除用户"),row.state(),Instant.ofEpochMilli(row.timestamp()),row.reason())).toList();
        return new Results(op,snapshot.item(),snapshot.revision(),Instant.ofEpochMilli(snapshot.created()),
            rows.size(),counts,items,rows.size()>(long)page*size);
    }
}
