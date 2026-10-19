package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseActor;

/** T05's local authorization projection. Catalog readiness never grants permission by itself. */
public interface AiModelAuthorization {
    AiCatalogContracts.Authorization authorization(EnterpriseActor actor,long modelId,String subjectType,String subjectId);
    boolean isDefault(long modelId);
}
