package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.integration.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.time.Instant;

/** Administrator-only, enterprise-wide retained failures; refreshing never probes or retries the gateway. */
@Service @ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeModelPermissionFailureReadService {
    public static final String SCHEMA="NATIVE_PERMISSION_AUTHENTICATION_FAILURES_V1";
    public record Failure(String attemptId,String sequence,String batchId,String departmentId,String departmentName,
                          String phase,Instant startedAt,Instant completedAt,Instant nativeObservedAt,Instant recordedAt,
                          boolean latestAttempt,boolean currentBatch) { }
    public record View(String contractVersion,String schemaVersion,String scope,AiContracts.Page<Failure> failures) { }
    private final EnterpriseStore store;
    public NativeModelPermissionFailureReadService(EnterpriseStore store){this.store=store;}

    /** A failure remains history after recovery. Latest/current flags do not imply current qualification or effectiveness. */
    public View read(EnterpriseActor actor,int page,int pageSize){
        AiJson.page(page,pageSize);
        return store.tx(()->{
            store.lockInstance();actor.requireAiAdmin();store.requireCurrentActor(actor);
            long total=store.jdbc().queryForObject("select count(*) from enterprise_ai_native_permission_authentication_failure",Long.class);
            var items=store.jdbc().query("""
                select a.id,a.sequence,w.batch_id,w.subject_id,d.dept_name,f.phase,a.created_at,a.completed_at,
                    f.native_observed_at,f.recorded_at,
                    not exists(select 1 from enterprise_ai_native_permission_authentication n where n.team_write_id=w.id and n.sequence>a.sequence) latest_attempt,
                    enterprise_ai_native_permission_batch_current(w.batch_id) current_batch
                from enterprise_ai_native_permission_authentication_failure f
                join enterprise_ai_native_permission_authentication a on a.id=f.attempt_id
                join enterprise_ai_native_permission_team_write w on w.id=a.team_write_id
                left join sys_dept d on d.dept_id=w.subject_id and d.del_flag='0'
                order by a.sequence desc limit ? offset ?
                """,(rs,row)->new Failure(rs.getString("id"),rs.getString("sequence"),rs.getString("batch_id"),rs.getString("subject_id"),
                    rs.getString("dept_name"),rs.getString("phase"),rs.getTimestamp("created_at").toInstant(),rs.getTimestamp("completed_at").toInstant(),
                    rs.getTimestamp("native_observed_at")==null?null:rs.getTimestamp("native_observed_at").toInstant(),rs.getTimestamp("recorded_at").toInstant(),
                    rs.getBoolean("latest_attempt"),rs.getBoolean("current_batch")),pageSize,(long)(page-1)*pageSize);
            return new View(NativeV1Contracts.VERSION,SCHEMA,"ENTERPRISE_HISTORY",new AiContracts.Page<>(items,total,page,pageSize,Instant.now().toString()));
        });
    }
}
