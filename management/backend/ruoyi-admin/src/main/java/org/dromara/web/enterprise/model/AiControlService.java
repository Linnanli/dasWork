package org.dromara.web.enterprise.model;

import java.util.UUID;
import org.dromara.web.enterprise.EnterpriseOrganizationChangeListener;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/** Local epochs and durable revocation intentions commit with their originating business change. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public class AiControlService implements EnterpriseOrganizationChangeListener {
    private final JdbcTemplate jdbc;
    public AiControlService(JdbcTemplate jdbc) { this.jdbc=jdbc; }
    public void lockControl() {
        requireTransaction();
        if(jdbc.queryForList("select instance_id from enterprise_ai_control_state where instance_id=1 for update").size()!=1)
            throw new IllegalStateException("AI control state missing");
    }
    public void changed(long organizationVersion) {
        requireTransaction();
        jdbc.update("update enterprise_ai_control_state set organization_version=? where instance_id=1",organizationVersion);
        change("ORGANIZATION_CHANGED","INSTANCE",1,organizationVersion,true,false);
    }
    public void change(String event,String targetType,long targetId,long aggregateVersion,boolean policy,boolean catalog) {
        requireTransaction();
        int updated=jdbc.update("update enterprise_ai_control_state set version=version+1,policy_epoch=policy_epoch+?,catalog_version=catalog_version+?,updated_at=now() where instance_id=1",policy?1:0,catalog?1:0);
        if(updated!=1)throw new IllegalStateException("AI control state missing");
        jdbc.update("""
            insert into enterprise_ai_control_outbox(id,event_type,target_type,target_id,aggregate_version,control_version,policy_epoch,organization_version)
            select ?::uuid,?,?,?,?,version,policy_epoch,organization_version from enterprise_ai_control_state where instance_id=1
            """,UUID.randomUUID().toString(),event,targetType,targetId,aggregateVersion);
    }
    public String epoch() { return jdbc.queryForObject("select policy_epoch::text from enterprise_ai_control_state where instance_id=1",String.class); }
    public void catalogChanged() {
        requireTransaction();
        long version=jdbc.queryForObject("select catalog_version+1 from enterprise_ai_control_state where instance_id=1",Long.class);
        change("CATALOG_CHANGED","INSTANCE",1,version,false,true);
    }
    private static void requireTransaction() {
        if(!TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("AI control change requires the business transaction");
    }
}
