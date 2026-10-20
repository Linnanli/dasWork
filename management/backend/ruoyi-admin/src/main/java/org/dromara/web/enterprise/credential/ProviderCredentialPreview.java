package org.dromara.web.enterprise.credential;

import java.util.*;
import static org.dromara.web.enterprise.integration.AiContracts.*;

/** Business preview metadata only; neither secrets nor a storage implementation belong here. */
public final class ProviderCredentialPreview {
    private ProviderCredentialPreview() { }

    public static PreviewRequest create(String id,String version,Long credential,List<FieldChange> fields) {
        return new PreviewRequest(ImpactAction.CREDENTIAL_REPLACE,id,version,new Proposed(null,null,credential==null?null:String.valueOf(credential),fields,
            null,null,null,null,null,null,null,null,null,null,null,null,null,null,null));
    }

}
