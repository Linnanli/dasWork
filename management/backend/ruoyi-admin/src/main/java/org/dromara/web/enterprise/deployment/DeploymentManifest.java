package org.dromara.web.enterprise.deployment;

import org.dromara.web.enterprise.integration.AiJson;
import java.net.URI;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.deployment.DeploymentLeaseService.identifier;

/** Versioned, typed package input. It contains fixed secret references and no arbitrary YAML, commands or credential values. */
public record DeploymentManifest(int schemaVersion,String releaseId,String environmentId,DeploymentLeaseService.Purpose purpose,
    String catalogVersion,String createdAt,String litellmVersion,String templateVersion,String adapterVersion,String profileVersion,List<Route> routes) {
    public DeploymentManifest {routes=routes==null?null:List.copyOf(routes);}
    public record Route(String routeId,String modelId,String revision,String providerId,String providerConfigVersion,String credentialVersion,
                        String secretRef,String inferenceConfigDigest,String protocolProfileId,String upstreamModel,String endpoint,
                        long contextTokens,long maxOutputTokens,String upstreamVersionOrAlias,List<String> inputTypes,List<String> requiredCapabilities) {
        public Route {inputTypes=inputTypes==null?null:List.copyOf(inputTypes);requiredCapabilities=requiredCapabilities==null?null:List.copyOf(requiredCapabilities);}
    }

    /** Origins are deployment-owned inputs, never fields obtained from a browser or the manifest itself. */
    public void validate(Set<String> endpointOrigins) {
        if(schemaVersion!=1 || !"1.104.2".equals(litellmVersion) || purpose==null || routes==null || routes.isEmpty() || routes.size()>4096) throw AiJson.invalid();
        if(!AiJson.uuid(releaseId).toString().equals(releaseId)) throw AiJson.invalid();
        identifier(environmentId,"[a-z][a-z0-9-]{0,63}"); AiJson.version(catalogVersion,false);
        identifier(templateVersion,"[A-Za-z0-9._-]{1,64}"); identifier(adapterVersion,"[A-Za-z0-9._-]{1,64}"); identifier(profileVersion,"[A-Za-z0-9._-]{1,64}");
        try {if(!Instant.parse(createdAt).toString().equals(createdAt)) throw AiJson.invalid();}catch(RuntimeException ignored){throw AiJson.invalid();}
        Set<String> unique=new HashSet<>();
        for(Route route:routes) {
            if(route==null) throw AiJson.invalid();
            identifier(route.routeId(),"[A-Za-z0-9._:-]{1,128}"); if(!unique.add(route.routeId())) throw AiJson.invalid();
            AiJson.version(route.modelId(),false); AiJson.version(route.revision(),false); AiJson.version(route.providerId(),false);
            AiJson.version(route.providerConfigVersion(),false); AiJson.version(route.credentialVersion(),false);
            identifier(route.secretRef(),"sv1\\.1\\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}");
            identifier(route.inferenceConfigDigest(),"[0-9a-f]{64}");
            if(route.protocolProfileId()==null || !Set.of("OPENAI_CHAT_COMPLETIONS_V1","OPENAI_RESPONSES_V1").contains(route.protocolProfileId())
                || route.upstreamModel()==null || !route.upstreamModel().matches("[A-Za-z0-9][A-Za-z0-9._:/-]{0,255}")
                || route.contextTokens()<1 || route.contextTokens()>1_048_576 || route.maxOutputTokens()<1 || route.maxOutputTokens()>route.contextTokens()) throw AiJson.invalid();
            identifier(route.upstreamVersionOrAlias(),"[A-Za-z0-9][A-Za-z0-9._:/-]{0,255}");
            if(route.inputTypes()==null || !route.inputTypes().equals(List.of("TEXT")) || route.requiredCapabilities()==null
                || new HashSet<>(route.requiredCapabilities()).size()!=route.requiredCapabilities().size()
                || !Set.of("STREAMING","TOOLS","MULTI_TURN").containsAll(route.requiredCapabilities())) throw AiJson.invalid();
            try {
                URI endpoint=URI.create(route.endpoint());
                String origin=endpoint.getScheme()+"://"+endpoint.getRawAuthority();
                if(endpoint.getHost()==null || endpoint.getUserInfo()!=null || endpoint.getFragment()!=null || endpoint.getQuery()!=null
                    || !Set.of("https","http").contains(endpoint.getScheme()) || !endpointOrigins.contains(origin)) throw AiJson.invalid();
            }catch(RuntimeException ignored){throw AiJson.invalid();}
        }
    }
}
