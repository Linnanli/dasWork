package org.dromara.web.enterprise.credential;

import org.dromara.web.enterprise.integration.AiJson;
import java.util.*;
import static org.dromara.web.enterprise.integration.AiContracts.*;

/** Business preview metadata only; neither secrets nor a storage implementation belong here. */
public final class ProviderCredentialPreview {
    private ProviderCredentialPreview() { }

    public static PreviewRequest create(ImpactAction action,String id,String version,Long credential,List<FieldChange> fields,List<String> names,String scope) {
        return new PreviewRequest(action,id,version,new Proposed(null,null,credential==null?null:String.valueOf(credential),fields,names,scope,
            null,null,null,null,null,null,null,null,null,null,null,null,null,null,null));
    }

    public static List<String> fieldNames(List<String> input) {
        if(input==null || input.isEmpty() || input.size()>32 || input.stream().anyMatch(Objects::isNull)
            || new HashSet<>(input).size()!=input.size())throw AiJson.invalid();return input.stream().sorted().toList();
    }
}
