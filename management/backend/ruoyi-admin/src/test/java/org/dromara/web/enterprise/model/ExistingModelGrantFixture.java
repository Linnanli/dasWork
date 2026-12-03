package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseStore;

import java.util.List;

import static org.dromara.web.enterprise.model.AiGrantContracts.AllowMode;
import static org.dromara.web.enterprise.model.AiGrantContracts.Subject;

/** Simulates an existing grant record and its event without the retired management API. */
public final class ExistingModelGrantFixture {
    private ExistingModelGrantFixture() { }

    public static void seed(EnterpriseStore store, AiControlService control, Subject subject,
        AllowMode mode, List<String> allows, List<String> denies) {
        store.tx(() -> {
            store.lockInstance();
            var jdbc = store.jdbc();
            String type = subject.type().name();
            long id = Long.parseLong(subject.id());
            jdbc.update("delete from enterprise_ai_model_grant_item where subject_type=? and subject_id=?", type, id);
            long version = jdbc.queryForObject("""
                insert into enterprise_ai_model_grant(subject_type,subject_id,allow_mode,version) values(?,?,?,1)
                on conflict(subject_type,subject_id) do update set allow_mode=excluded.allow_mode,
                    version=enterprise_ai_model_grant.version+1,updated_at=now()
                returning version
                """, Long.class, type, id, mode.name());
            for (String model : allows) item(store, type, id, model, "ALLOW");
            for (String model : denies) item(store, type, id, model, "DENY");
            control.change("GRANT_CHANGED", type, id, version, true, false);
            return null;
        });
    }

    private static void item(EnterpriseStore store, String type, long subject, String model, String permission) {
        store.jdbc().update("""
            insert into enterprise_ai_model_grant_item(subject_type,subject_id,model_id,permission) values(?,?,?,?)
            """, type, subject, Long.parseLong(model), permission);
    }
}
