package org.dromara.web.enterprise.model;

import java.time.Instant;
import java.util.List;
import static org.dromara.web.enterprise.model.AiGrantContracts.*;

/** Scoped A03 projection; provider configuration and other subjects' grant sets stay private. */
public final class PersonModelContracts {
    private PersonModelContracts() { }
    public record Model(String id,String name) { }
    public record Layer(SubjectType subjectType,String subjectId,String name,String visibility,AllowMode allowMode,String version) { }
    public record View(String contractVersion,String personId,List<Model> items,List<Layer> authorizationPath,
        String policyEpoch,String organizationVersion,Instant asOf) { }
}
