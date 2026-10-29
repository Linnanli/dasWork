package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.model.NativeModelPermissionReadContracts.*;

/** Reads one consistent business snapshot; never recalculates D01, drives a worker or calls the gateway. */
@Service @ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeModelPermissionReadService {
    private final EnterpriseStore store;
    public NativeModelPermissionReadService(EnterpriseStore store){this.store=store;}

    /** Current administrator Web identity only. Enterprise totals retain earlier unresolved revocations. */
    public View read(EnterpriseActor actor,String type,String id){
        var subject=ModelGrantPolicy.subject(type,id);
        return store.tx(()->{
            store.lockInstance();actor.requireAiAdmin();store.requireCurrentActor(actor);
            boolean exists=switch(subject.type()){
                case ENTERPRISE -> true;
                case DEPARTMENT -> Boolean.TRUE.equals(store.jdbc().queryForObject("select exists(select 1 from sys_dept where dept_id=? and del_flag='0')",Boolean.class,Long.parseLong(id)));
                case USER -> Boolean.TRUE.equals(store.jdbc().queryForObject("select exists(select 1 from sys_user where user_id=? and del_flag='0')",Boolean.class,Long.parseLong(id)));
            };
            if(!exists)throw new EnterpriseException("NOT_FOUND",404,"授权主体不存在");
            var sources=store.jdbc().queryForList("""
                select c.version,c.policy_epoch,c.organization_version from enterprise_ai_control_state c
                join enterprise_instance i on i.id=c.instance_id where c.instance_id=1 and c.organization_version=i.organization_version
                """);
            if(sources.size()!=1)throw new EnterpriseException("NATIVE_PERMISSION_SOURCE_UNAVAILABLE",409,"权限来源版本尚未核对");
            var source=versions(sources.getFirst());
            var rows=store.jdbc().queryForList("""
                select b.*,s.removed,jsonb_array_length(s.models) model_count from enterprise_ai_native_permission_head h
                join enterprise_ai_native_permission_batch b on b.id=h.batch_id
                left join enterprise_ai_native_permission_scope s on s.batch_id=b.id and s.subject_type=? and s.subject_id=?
                where h.instance_id=1
                """,type,Long.parseLong(id));
            var blocked=new ArrayList<String>();Projection projection;
            if(rows.isEmpty()){
                projection=new Projection("MISSING",null,null,null,null,null,null);blocked.add("PERMISSION_PROJECTION_MISSING");
            } else {
                var row=rows.getFirst();var computed=new Versions(row.get("control_version").toString(),row.get("policy_epoch").toString(),row.get("organization_version").toString());
                String state=!source.equals(computed)?"STALE":row.get("model_count")==null?"SCOPE_MISSING":"CURRENT";
                projection=new Projection(state,row.get("id").toString(),computed,row.get("digest").toString(),EnterpriseStore.instant(row.get("calculated_at")),
                    row.get("model_count")==null?null:((Number)row.get("model_count")).intValue(),EnterpriseStore.number(row.get("scope_count")));
                if(!state.equals("CURRENT"))blocked.add("PERMISSION_PROJECTION_"+state);
            }
            var teams=teams(projection.batchId());var keys=keys();
            if(teams.unplanned()>0)blocked.add("PERMISSION_TEAM_NOT_PLANNED");
            if(teams.notStarted()>0)blocked.add("PERMISSION_TEAM_WRITE_PENDING");
            if(teams.writeUnknown()>0||teams.previousUnresolvedWrites()>0)blocked.add("PERMISSION_TEAM_WRITE_UNKNOWN");
            if(teams.readMismatch()>0)blocked.add("PERMISSION_TEAM_READ_MISMATCH");
            if(teams.readUnknown()>0)blocked.add("PERMISSION_TEAM_READ_UNKNOWN");
            if(keys.pending()>0)blocked.add("PERMISSION_KEY_CLEANUP_PENDING");
            if(keys.other()>0)blocked.add("PERMISSION_KEY_CLEANUP_UNVERIFIED");
            blocked.add("PERMISSION_FLEET_UNVERIFIED");
            return new View(NativeV1Contracts.VERSION,SCHEMA,subject.type(),id,source,projection,teams,keys,"UNVERIFIED",
                null,null,"UNVERIFIED",List.copyOf(blocked),Instant.now());
        });
    }
    private Teams teams(String batch){
        if(batch==null)return new Teams(0,0,0,0,0,0,0,0,0,0,0,0,null);
        var row=store.jdbc().queryForMap("""
            select count(*) total,count(*) filter(where w.id is null) unplanned,
                count(*) filter(where w.send_state='NOT_STARTED') not_started,
                count(*) filter(where w.send_state='NOT_STARTED' and exists(select 1 from enterprise_ai_native_permission_team_write old
                    where old.team_id=w.team_id and old.id<>w.id and old.send_state='SEND_CLAIMED' and old.write_ack_at is null)) waiting,
                count(*) filter(where w.send_state='SEND_CLAIMED' and w.write_ack_at is null) unknown,
                count(*) filter(where w.write_ack_at is not null) acknowledged,
                count(*) filter(where w.send_state='OBSERVED_ONLY') observed_only,
                count(*) filter(where w.read_state='MATCHED') matched,count(*) filter(where w.read_state='MISMATCH') mismatch,
                count(*) filter(where w.read_state='UNKNOWN') read_unknown,count(*) filter(where w.read_state='UNOBSERVED') unobserved,
                max(w.checked_at) checked_at
            from enterprise_ai_native_permission_scope s left join enterprise_ai_native_permission_team_write w
                on w.batch_id=s.batch_id and w.subject_type=s.subject_type and w.subject_id=s.subject_id
            where s.batch_id=?::uuid and s.subject_type='DEPARTMENT'
            """,batch);
        long previous=store.jdbc().queryForObject("""
            select count(*) from enterprise_ai_native_permission_team_write w where w.batch_id<>?::uuid
                and w.send_state='SEND_CLAIMED' and w.write_ack_at is null
            """,Long.class,batch);
        return new Teams(n(row,"total"),n(row,"unplanned"),n(row,"not_started"),n(row,"waiting"),n(row,"unknown"),n(row,"acknowledged"),
            n(row,"observed_only"),n(row,"matched"),n(row,"mismatch"),n(row,"read_unknown"),n(row,"unobserved"),previous,
            row.get("checked_at")==null?null:EnterpriseStore.instant(row.get("checked_at")));
    }
    private Keys keys(){
        var row=store.jdbc().queryForMap("""
            select count(*) total,count(*) filter(where c.cleanup_state='PENDING') pending,
                count(*) filter(where c.cleanup_state='CONFIRMED' and c.send_started_at is null) unsent,
                count(*) filter(where c.cleanup_state='CONFIRMED' and c.send_started_at is not null) deleted
            from enterprise_ai_native_permission_key_revocation r join enterprise_ai_native_credential c on c.id=r.credential_id
            """);
        long total=n(row,"total"),pending=n(row,"pending"),unsent=n(row,"unsent"),deleted=n(row,"deleted");
        return new Keys(total,pending,unsent,deleted,total-pending-unsent-deleted);
    }
    private static long n(Map<String,Object> row,String name){return EnterpriseStore.number(row.get(name));}
    private static Versions versions(Map<String,Object> row){return new Versions(row.get("version").toString(),row.get("policy_epoch").toString(),row.get("organization_version").toString());}
}
