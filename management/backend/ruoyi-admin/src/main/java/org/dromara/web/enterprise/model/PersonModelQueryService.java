package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import static org.dromara.web.enterprise.model.AiGrantContracts.*;

/** Current D01 result under the same organization lock as scoped personnel and authorization changes. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class PersonModelQueryService {
    private final EnterpriseStore store;private final EnterpriseScopeService scopes;private final ModelGrantPolicy policy;
    public PersonModelQueryService(EnterpriseStore store,EnterpriseScopeService scopes,ModelGrantPolicy policy) {
        this.store=store;this.scopes=scopes;this.policy=policy;
    }
    public PersonModelContracts.View read(EnterpriseActor actor,String personId) {
        long id=AiJson.version(personId,false);
        return store.tx(()->{
            store.lockInstance();actor.requireManagement();
            if(!EnterpriseActor.WEB.equals(actor.audience()))throw new EnterpriseException("WEB_SESSION_REQUIRED",403,"此操作仅允许管理员 Web 会话");
            store.requireCurrentActor(actor);scopes.requirePersonRead(actor,id);
            var snapshot=policy.snapshot();var subject=new Subject(SubjectType.USER,personId);
            var visible=scopes.visibleDepartmentIds(actor);
            Map<String,String> departmentNames=new HashMap<>();
            store.jdbc().queryForList("select dept_id,dept_name from sys_dept where del_flag='0'")
                .forEach(row->departmentNames.put(row.get("dept_id").toString(),row.get("dept_name").toString()));
            var path=snapshot.chain(subject).stream().map(item->{
                boolean allowed=actor.isEnterpriseAdmin()||item.type()==SubjectType.USER||
                    item.type()==SubjectType.DEPARTMENT&&visible.contains(Long.parseLong(item.id()));
                if(!allowed)return new PersonModelContracts.Layer(item.type(),null,"上级授权限制","RESTRICTED",null,null);
                String name=switch(item.type()) {
                    case ENTERPRISE -> "企业";
                    case DEPARTMENT -> departmentNames.get(item.id());
                    case USER -> snapshot.people().get(id).name();
                };
                var grant=snapshot.grant(item);
                return new PersonModelContracts.Layer(item.type(),item.id(),name,"VISIBLE",grant.mode(),grant.version());
            }).toList();
            var models=snapshot.effective(subject).effective().stream()
                .map(model->new PersonModelContracts.Model(model,snapshot.names().get(model))).toList();
            return new PersonModelContracts.View(NativeV1Contracts.VERSION,personId,models,path,
                snapshot.epoch(),snapshot.organizationVersion(),Instant.now());
        });
    }
}
