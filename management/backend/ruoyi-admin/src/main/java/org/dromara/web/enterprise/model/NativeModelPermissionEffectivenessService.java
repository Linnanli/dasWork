package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.gateway.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.*;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.ReentrantLock;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.KeyBinding;

/** Change-time authentication confirmation. Network reads never hold a Key publication transaction. */
@Service @ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public class NativeModelPermissionEffectivenessService {
    private static final String AUTHENTICATION_READY="""
            select w.id from enterprise_ai_native_permission_team_write w
            left join lateral(select a.created_at,a.state from enterprise_ai_native_permission_authentication a
                where a.team_write_id=w.id order by a.sequence desc limit 1) last on true
            where enterprise_ai_native_permission_batch_current(w.batch_id) and w.read_state='MATCHED' and w.reader_process_id is not null
                and (w.send_state='OBSERVED_ONLY' or w.send_state='SEND_CLAIMED' and w.write_ack_at is not null)
                and not exists(select 1 from enterprise_ai_native_permission_team_write x where x.team_id=w.team_id and x.send_state='SEND_CLAIMED' and x.write_ack_at is null)
                and (last.created_at is null or last.created_at<clock_timestamp()-case when last.state='PENDING' then interval '15 seconds' else interval '2 seconds' end)
            order by last.created_at nulls first,w.subject_id limit 1
            """;
    private static final String CHANGE_READY="""
            select w.id from enterprise_ai_native_permission_team_write w
            left join lateral(select a.* from enterprise_ai_native_permission_authentication a
                where a.team_write_id=w.id order by a.sequence desc limit 1) last on true
            where w.channel_digest=? and enterprise_ai_native_permission_batch_current(w.batch_id)
                and w.read_state='MATCHED' and w.reader_process_id is not null
                and (w.send_state='OBSERVED_ONLY' or w.send_state='SEND_CLAIMED' and w.write_ack_at is not null)
                and not exists(select 1 from enterprise_ai_native_permission_team_write x where x.team_id=w.team_id
                    and x.send_state='SEND_CLAIMED' and x.write_ack_at is null)
                and (last.id is null or last.state='PENDING' and last.created_at<clock_timestamp()-interval '15 seconds'
                    or last.state='UNKNOWN' and last.created_at<clock_timestamp()-interval '2 seconds'
                    or last.state='MATCHED' and (last.contract_version<>'NATIVE_PERMISSION_CHANGE_V2'
                        or last.source->>'channelDigest' is distinct from w.channel_digest::text
                        or last.observation->>'processId' is distinct from enterprise_ai_native_confirmation_runtime(w.channel_digest,w.reader_process_id)::text
                        or last.completed_at<w.checked_at))
            order by last.created_at nulls first,w.subject_id limit 1
            """;
    public static final String CHANGE_VERSION="NATIVE_PERMISSION_CHANGE_V2";
    private record Attempt(String id,NativeModelPermissionSyncRepository.Plan plan) { }
    private final EnterpriseStore store;private final AiJson json;
    private final NativeV1AdminAdapter nativeAdmin;
    private final NativeWorkerChannelService channels;private final NativeDirectIngressService ingress;
    private final NativeModelPermissionSyncRepository journal;
    // Network observations remain concurrent. Queue their root-locked database work before acquiring a pool connection.
    private final ReentrantLock selection=new ReentrantLock();
    private boolean idle;private long idleSince;
    @Autowired
    public NativeModelPermissionEffectivenessService(EnterpriseStore store,AiJson json,
        ObjectProvider<NativeV1AdminAdapter> nativeAdmin){
        this(store,json,nativeAdmin.getIfUnique());
    }
    public NativeModelPermissionEffectivenessService(EnterpriseStore store,AiJson json,NativeV1AdminAdapter nativeAdmin){
        this.store=store;this.json=json;this.nativeAdmin=nativeAdmin;this.channels=null;this.ingress=null;
        this.journal=new NativeModelPermissionSyncRepository(store,json);
    }
    /** Explicit legacy diagnostic profile, never selected by dependency injection or used as a fallback. */
    public NativeModelPermissionEffectivenessService(EnterpriseStore store,AiJson json,
        NativeWorkerChannelService channels,NativeDirectIngressService ingress){
        this.store=store;this.json=json;this.channels=channels;this.ingress=ingress;this.nativeAdmin=null;
        this.journal=new NativeModelPermissionSyncRepository(store,json);
    }

    /** Fair bounded refresh. A pending read never extends existing evidence; a newer completed failure supersedes it. */
    public void tick(){
        if(TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Permission authentication observation must run outside PG");
        if(channels==null){if(nativeAdmin!=null)tickChanged();return;}
        if(ingress==null || !ingress.configured())return;
        var next=next();if(next.isEmpty())return;var attempt=next.get();
        class Progress {String phase="AUTH_OBJECT_READ";Instant nativeObservedAt;}
        var progress=new Progress();
        try{
            var bound=channels.observeDeclaredTeamWithin(attempt.plan().scope(),Duration.ofSeconds(8),observed->{
                progress.phase="AUTH_OBJECT_MATCH";
                if(observed.teams().size()==1)progress.nativeObservedAt=observed.teams().getFirst().observation().observedAt();
                if(observed.teams().size()!=1 || !NativeModelPermissionSyncRepository.matches(attempt.plan().scope(),observed.teams().getFirst().observation()))throw unavailable();
                progress.phase="INGRESS_SOURCE_READ";return ingress.observe(observed);
            });
            var observed=bound.observed();var source=bound.binding();
            progress.phase="SOURCE_COMMIT";
            observationTransaction(()->{
                store.lockInstance();ingress.requireCurrentCommit(source);
                store.jdbc().update("""
                    update enterprise_ai_native_permission_authentication set state='MATCHED',observation=?::jsonb,source=?::jsonb,
                        completed_at=clock_timestamp(),usable_until=clock_timestamp()
                    where id=?::uuid and state='PENDING'
                    """,json.write(observed.teams().getFirst()),json.write(source),attempt.id());
                return null;
            });
        }catch(RuntimeException failure){
            String failedPhase=progress.phase;Instant failedObservation=progress.nativeObservedAt;
            observationTransaction(()->{store.lockInstance();
                int changed=store.jdbc().update("update enterprise_ai_native_permission_authentication set state='UNKNOWN',completed_at=clock_timestamp() where id=?::uuid and state='PENDING'",attempt.id());
                if(changed==1)store.jdbc().update("""
                    insert into enterprise_ai_native_permission_authentication_failure(attempt_id,phase,native_observed_at)
                    values(?::uuid,?,?)
                    """,attempt.id(),failedPhase,failedObservation==null?null:java.sql.Timestamp.from(failedObservation));
                return null;
            });
        }
    }
    /** One read per confirmed batch/channel; failure retries only the read, never the Team write. */
    private void tickChanged(){
        String channel=nativeAdmin.channelDigest();
        var attempt=observationTransaction(()->{
            if(store.jdbc().queryForList(CHANGE_READY,channel).isEmpty())return Optional.<Attempt>empty();
            store.lockInstance();store.jdbc().queryForMap("select instance_id from enterprise_ai_control_state where instance_id=1 for update");
            var rows=store.jdbc().queryForList(CHANGE_READY,channel);if(rows.isEmpty())return Optional.<Attempt>empty();
            var plan=journal.get(rows.getFirst().get("id").toString());String id=UUID.randomUUID().toString();
            store.jdbc().update("insert into enterprise_ai_native_permission_authentication(id,team_write_id,contract_version) values(?::uuid,?::uuid,?)",id,plan.id(),CHANGE_VERSION);
            return Optional.of(new Attempt(id,plan));
        });
        if(attempt.isEmpty())return;var work=attempt.get();
        Instant observedAt=null;
        try{
            var scope=work.plan().scope();
            String runtime=store.jdbc().queryForObject("select enterprise_ai_native_confirmation_runtime(?,?::uuid)::text",String.class,channel,work.plan().readerProcessId());
            var observed=nativeAdmin.observeProcessTeamAuthentication(runtime,scope.teamId(),scope.organizationId(),Duration.ofSeconds(8));
            observedAt=observed.observation().observedAt();
            if(!NativeModelPermissionSyncRepository.matches(scope,observed.observation()))throw unavailable();
            observationTransaction(()->{
                store.lockInstance();
                if(!channel.equals(nativeAdmin.channelDigest()))throw unavailable();
                store.jdbc().update("""
                    update enterprise_ai_native_permission_authentication set state='MATCHED',observation=?::jsonb,
                        source=?::jsonb,completed_at=clock_timestamp() where id=?::uuid and state='PENDING'
                    """,json.write(observed),json.write(Map.of("profile",CHANGE_VERSION,"channelDigest",channel)),work.id());
                return null;
            });
        }catch(RuntimeException failure){
            Instant failedAt=observedAt;
            observationTransaction(()->{
                store.lockInstance();
                int changed=store.jdbc().update("update enterprise_ai_native_permission_authentication set state='UNKNOWN',completed_at=clock_timestamp() where id=?::uuid and state='PENDING'",work.id());
                if(changed==1)store.jdbc().update("insert into enterprise_ai_native_permission_authentication_failure(attempt_id,phase,native_observed_at) values(?::uuid,'AUTH_OBJECT_READ',?)",work.id(),failedAt==null?null:java.sql.Timestamp.from(failedAt));
                return null;
            });
        }
    }
    /** Selection and result publication share one local database slot; PG still owns cross-process ordering and current-source checks. */
    private <T> T observationTransaction(java.util.function.Supplier<T> work){
        selection.lock();
        try{return store.tx(work);}
        finally{selection.unlock();}
    }
    /** Serialize only local selection, never network I/O; idle jobs share the former two-second database polling interval. */
    private Optional<Attempt> next(){
        selection.lock();
        try{
            if(Thread.currentThread().isInterrupted() || idle&&System.nanoTime()-idleSince<TimeUnit.SECONDS.toNanos(2))return Optional.empty();
            var next=begin();idle=next.isEmpty();if(idle)idleSince=System.nanoTime();return next;
        }catch(RuntimeException unavailable){idle=true;idleSince=System.nanoTime();throw unavailable;}
        finally{selection.unlock();}
    }
    private Optional<Attempt> begin(){
        // Empty polls never reserve work. Positive hints must still be reselected while holding the original locks.
        if(store.jdbc().queryForList(AUTHENTICATION_READY).isEmpty())return Optional.empty();
        return store.tx(()->{
        store.lockInstance();store.jdbc().queryForMap("select instance_id from enterprise_ai_control_state where instance_id=1 for update");
        var rows=store.jdbc().queryForList(AUTHENTICATION_READY);
        if(rows.isEmpty())return Optional.empty();var plan=journal.get(rows.getFirst().get("id").toString());String id=UUID.randomUUID().toString();
        store.jdbc().update("insert into enterprise_ai_native_permission_authentication(id,team_write_id) values(?::uuid,?::uuid)",id,plan.id());
        return Optional.of(new Attempt(id,plan));
    });}

    /** No network or D01 recalculation. Missing, expired, failed or superseded evidence refuses new Key use. */
    public void requireCurrentCommit(long user,String route,KeyBinding binding){
        if(!TransactionSynchronizationManager.isActualTransactionActive() || !TransactionSynchronizationManager.isSynchronizationActive())
            throw new IllegalStateException("Permission evidence requires the Key owner's transaction");
        checkCommit(user,route,binding);
        requireCurrentBeforeCommit(user,route,binding);
    }
    /** DB-only adoption: verify at the owner's final commit, before any Key use or upstream send can escape. */
    public void requireCurrentBeforeCommit(long user,String route,KeyBinding binding){
        if(!TransactionSynchronizationManager.isActualTransactionActive() || !TransactionSynchronizationManager.isSynchronizationActive())
            throw new IllegalStateException("Permission evidence requires the Key owner's transaction");
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization(){
            @Override public void beforeCommit(boolean readOnly){checkCommit(user,route,binding);}
        });
    }
    private void checkCommit(long user,String route,KeyBinding binding){
        if(user<1 || route==null || binding==null || channels!=null && (ingress==null || !ingress.configured()) || channels==null && nativeAdmin==null)throw unavailable();
        store.lockInstance();store.jdbc().queryForMap("select instance_id from enterprise_ai_control_state where instance_id=1 for update");
        String confirmation=channels==null
            ? "a.contract_version='NATIVE_PERMISSION_CHANGE_V2' and w.channel_digest=? and a.source->>'channelDigest'=w.channel_digest::text and a.observation->>'processId'=enterprise_ai_native_confirmation_runtime(w.channel_digest,w.reader_process_id)::text and a.completed_at>=w.checked_at and not exists(select 1 from enterprise_ai_native_process_quiesce q where q.channel_digest=w.channel_digest and q.process_id=(a.observation->>'processId')::uuid)"
            : "a.usable_until>clock_timestamp()";
        var parameters=new ArrayList<Object>(List.of(user,binding.teamId(),binding.organizationId(),json.write(binding),route,route));
        if(channels==null)parameters.add(nativeAdmin.channelDigest());
        var rows=store.jdbc().queryForList("""
            select a.source from sys_user u join enterprise_ai_native_permission_scope s on s.subject_type='USER' and s.subject_id=u.user_id
            join enterprise_ai_native_permission_team_write w on w.batch_id=s.batch_id and w.subject_id=u.dept_id
            join enterprise_ai_native_subject mapped on mapped.id=w.subject_ref and mapped.state='VERIFIED'
                and mapped.team_id=w.team_id and mapped.organization_id=w.organization_id
            cross join lateral(select x.* from enterprise_ai_native_permission_authentication x
                where x.team_write_id=w.id and x.state<>'PENDING' order by x.sequence desc limit 1) a
            where u.user_id=? and not s.removed and enterprise_ai_native_permission_batch_current(s.batch_id)
                and w.team_id=? and w.organization_id=? and enterprise_ai_native_permission_current_binding(u.user_id)=?::jsonb
                and exists(select 1 from jsonb_array_elements(s.models) r where 'dw-model-'||(r->>'modelId')||'-r'||(r->>'modelRevision')||'-p'||(r->>'priceRevision')=?)
                and w.routes @> to_jsonb(array[?]::text[]) and w.read_state='MATCHED' and w.reader_process_id is not null
                and (w.send_state='OBSERVED_ONLY' or w.send_state='SEND_CLAIMED' and w.write_ack_at is not null)
                and a.state='MATCHED' and %s
                and not exists(select 1 from enterprise_ai_native_permission_team_write x where x.team_id=w.team_id and x.send_state='SEND_CLAIMED' and x.write_ack_at is null)
                and not exists(select 1 from enterprise_ai_native_permission_key_revocation r join enterprise_ai_native_credential c on c.id=r.credential_id
                    where c.native_user_id=u.user_id and c.cleanup_state<>'CONFIRMED')
            """.formatted(confirmation),parameters.toArray());
        if(rows.size()!=1)throw unavailable();
        if(channels!=null)ingress.requireCurrentCommit(json.read(rows.getFirst().get("source").toString(),NativeDirectIngressService.Source.class));
    }
    private static EnterpriseException unavailable(){return new EnterpriseException("NATIVE_PERMISSION_NOT_EFFECTIVE",409,"当前模型权限版本、原生认证缓存或旧 Key 清理尚未核清");}
}
