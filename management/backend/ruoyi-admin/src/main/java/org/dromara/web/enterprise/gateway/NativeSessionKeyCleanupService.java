package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/** Security revocation keeps retrying exact-target cleanup; authorization synchronization never does. */
public final class NativeSessionKeyCleanupService {
    private static final Logger LOG=LoggerFactory.getLogger(NativeSessionKeyCleanupService.class);
    private final NativeSessionKeyCleanupRepository cleanup;private final NativeSessionKeyRepository keys;
    private final NativeSessionAccessRepository access;private final NativeV1AdminAdapter api;
    private final GatewayCredentialDeliveryStore copies;private final String profile;
    public NativeSessionKeyCleanupService(NativeSessionKeyCleanupRepository cleanup,NativeSessionKeyRepository keys,
        NativeSessionAccessRepository access,NativeV1AdminAdapter api,GatewayCredentialDeliveryStore copies,String profile){
        this.cleanup=cleanup;this.keys=keys;this.access=access;this.api=api;this.copies=copies;this.profile=profile;
    }
    /** One original association per existing cleanup-worker tick. All external I/O stays outside PG. */
    public void tick(){
        if(!NativeSessionAdmissionService.CONTRACT.equals(profile))return;
        if(TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Session Key cleanup I/O must stay outside PG");
        var claimed=cleanup.claim();if(claimed.isEmpty())return;var work=claimed.get();String checkpoint="INVALIDATE_COPY";
        String copyFailure=null;
        try{copies.revokeSession(work.sessionRef(),work.deliveryExpiresAt());}
        catch(RuntimeException failure){copyFailure=code(failure);log(work,checkpoint,copyFailure);}
        try{
            if(work.nativeExpired()){cleanup.finish(work,copyFailure==null?"EXPIRED":"PENDING",copyFailure);return;}
            var association=work.association();
            if(association.nativeKey()==null){
                checkpoint="LOOKUP_ORIGINAL_KEY";var found=api.lookupSession(association.specification());
                if(found.isEmpty()){cleanup.finish(work,"PENDING","SESSION_KEY_CREATE_RESULT_UNKNOWN");return;}
                association=keys.observe(work.sessionRef(),found.get());
            }
            checkpoint="OBSERVE_AUTHORIZATION_WRITER";var pending=cleanup.pendingAccess(work);
            if(pending.isPresent()){
                var original=pending.get();if(!original.channel().equals(api.channelDigest())){
                    cleanup.finish(work,"PENDING","SESSION_ACCESS_CHANNEL_CHANGED");return;
                }
                var observed=access.receipt(original,api.observeTrackedSessionAccessUpdate(original.process(),original.id(),original.token(),original.update()));
                if("SEND_CLAIMED".equals(observed.state())){cleanup.finish(work,"PENDING","SESSION_ACCESS_ORIGINAL_PENDING");return;}
            }
            checkpoint="COMMIT_NATIVE_DELETE";
            if(!cleanup.canDelete(work)){cleanup.finish(work,"PENDING","SESSION_KEY_CLEANUP_CLAIM_CHANGED");return;}
            checkpoint="DELETE_ORIGINAL_KEY";
            boolean absent=api.deleteSession(association.specification(),association.nativeKey());
            cleanup.finish(work,absent&&copyFailure==null?"CONFIRMED":"PENDING",copyFailure!=null?copyFailure:absent?null:"SESSION_KEY_DELETE_UNCONFIRMED");
        }catch(RuntimeException failure){String reason=code(failure);log(work,checkpoint,reason);cleanup.finish(work,"PENDING",reason);}
    }
    private static String code(RuntimeException failure){
        String value=failure instanceof EnterpriseException known?known.code():"SESSION_KEY_CLEANUP_INTERNAL_ERROR";
        return value!=null&&value.matches("[A-Z][A-Z0-9_]{0,95}")?value:"SESSION_KEY_CLEANUP_INTERNAL_ERROR";
    }
    private static void log(NativeSessionKeyCleanupRepository.Work work,String checkpoint,String code){LOG.warn("Session Key cleanup checkpoint={} session={} code={}",checkpoint,work.sessionRef(),code);}
}
