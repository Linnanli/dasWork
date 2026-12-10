package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.gateway.NativeModelAccessContract;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.integration.AiContentHash;
import java.nio.charset.StandardCharsets;
import java.util.*;
import static org.dromara.web.enterprise.model.AiGrantContracts.*;

/** Change-time projection of one D01 snapshot. This calculated result is not a native adoption acknowledgement. */
public final class NativeModelPermissionProjection {
    private NativeModelPermissionProjection() { }

    public record Source(String controlVersion,String policyEpoch,String organizationVersion) {
        public Source {AiJson.version(controlVersion,false);AiJson.version(policyEpoch,false);AiJson.version(organizationVersion,false);}
    }
    @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
    public record Route(String modelId,String modelRevision,String priceRevision,String configurationCommandId,String route,Boolean nativeGroup) {
        /** Historical projections retain their exact three-field identity and wire representation. */
        public Route(String modelId,String modelRevision,String priceRevision){this(modelId,modelRevision,priceRevision,null,null,null);}
        public Route(String modelId,String modelRevision,String priceRevision,String configurationCommandId,String route){
            this(modelId,modelRevision,priceRevision,configurationCommandId,route,null);
        }
        public Route {
            AiJson.version(modelId,false);AiJson.version(modelRevision,false);
            if (nativeGroup != null && !nativeGroup) throw AiJson.invalid();
            if(priceRevision!=null){
                AiJson.version(priceRevision,false);
                if(configurationCommandId!=null || route!=null || nativeGroup!=null)throw AiJson.invalid();
            }else{
                if (configurationCommandId == null || !AiJson.uuid(configurationCommandId).toString().equals(configurationCommandId))
                    throw AiJson.invalid();
                NativeModelAccessContract.route(route);
                if (nativeGroup == null && (route.indexOf(':') >= 0 || route.startsWith("dw-model-")
                    && !route.matches("dw-model-" + modelId + "(-r[1-9][0-9]*-p[1-9][0-9]*)?"))) throw AiJson.invalid();
            }
        }
        /** Selected only from the saved current business configuration, never from caller-supplied native identity. */
        public static Route current(String modelId,String mappingRevision,String configurationCommandId,String route){
            return new Route(modelId,mappingRevision,null,configurationCommandId,route);
        }
        public static Route group(String id,String revision,String reference,String route){
            return new Route(id,revision,null,reference,route,true);
        }
        public String nativeRoute(){return route==null?"dw-model-"+modelId+"-r"+modelRevision+"-p"+priceRevision:route;}
    }
    public record Scope(Subject subject,Source source,List<Route> models,List<String> reasonCodes,String evaluationDigest) {
        /** Legacy projections remain readable but cannot supply the current directory or incremental evaluation. */
        public Scope(Subject subject,Source source,List<Route> models){this(subject,source,models,null,null);}
        public Scope {
            if(subject==null || subject.type()==null || source==null || models==null)throw AiJson.invalid();
            ModelGrantPolicy.subject(subject.type().name(),subject.id());models=List.copyOf(models);
            if(reasonCodes!=null){
                if(reasonCodes.stream().anyMatch(code->code==null||!code.matches("[A-Z][A-Z0-9_]{0,127}")))throw AiJson.invalid();
                reasonCodes=reasonCodes.stream().distinct().sorted().toList();
            }
            if(evaluationDigest!=null&&!evaluationDigest.matches("[a-f0-9]{64}"))throw AiJson.invalid();
            var ids=models.stream().map(Route::modelId).toList();if(ids.size()!=new HashSet<>(ids).size())throw AiJson.invalid();
            models=models.stream().sorted(Comparator.comparingLong(route->Long.parseLong(route.modelId()))).toList();
        }
        public List<String> modelIds(){return models.stream().map(Route::modelId).toList();}
        public List<String> routes(){return models.stream().map(Route::nativeRoute).toList();}
        public NativeModelAccessContract.TeamScope team(String teamId,String organizationId){
            if(subject.type()!=SubjectType.DEPARTMENT)throw AiJson.invalid();
            return new NativeModelAccessContract.TeamScope(teamId,organizationId,routes());
        }
        /** Compare the full selected binding, including the current configuration command when present. */
        public boolean permits(Route selected){return selected!=null && models.contains(selected);}
    }
    public record Batch(Source source,List<Scope> scopes) {
        public Batch {
            if(source==null || scopes==null)throw AiJson.invalid();scopes=List.copyOf(scopes);
            var subjects=new HashSet<Subject>();
            for(var scope:scopes)if(!source.equals(scope.source()) || !subjects.add(scope.subject()))throw AiJson.invalid();
        }
    }

    /** Caller owns a consistent change-time snapshot and matching active bindings. No inference-path reads or native writes. */
    public static Batch calculate(ModelGrantPolicy.Snapshot snapshot,Collection<Route> activeRoutes){
        return calculate(snapshot,activeRoutes,Map.of(),new AiJson(tools.jackson.databind.json.JsonMapper.builder().build()));
    }
    /** Only unchanged dependency fingerprints reuse D01 results; every scope is rebound to the new source. */
    public static Batch calculate(ModelGrantPolicy.Snapshot snapshot,Collection<Route> activeRoutes,Map<Subject,Scope> previous,AiJson json){
        if(snapshot==null || activeRoutes==null || previous==null)throw AiJson.invalid();
        var source=new Source(snapshot.controlVersion(),snapshot.epoch(),snapshot.organizationVersion());
        Map<String,Route> bindings=new HashMap<>();
        for(var route:activeRoutes){if(route==null || bindings.putIfAbsent(route.modelId(),route)!=null)throw AiJson.invalid();}
        List<Subject> subjects=new ArrayList<>();subjects.add(new Subject(SubjectType.ENTERPRISE,"1"));
        snapshot.departments().keySet().stream().sorted().forEach(id->subjects.add(new Subject(SubjectType.DEPARTMENT,id.toString())));
        snapshot.people().keySet().stream().sorted().forEach(id->subjects.add(new Subject(SubjectType.USER,id.toString())));
        List<Scope> scopes=new ArrayList<>();
        String catalogDigest=catalogDigest(snapshot.universe(),json);
        var orderedRoutes=bindings.values().stream().sorted(Comparator.comparingLong(route->Long.parseLong(route.modelId()))).toList();
        for(var subject:subjects){
            var chain=snapshot.chain(subject);
            String fingerprint=hash(json.write(List.of(chain.stream().map(snapshot::grant).toList(),snapshot.subjectReasons(chain),catalogDigest,orderedRoutes)));
            var old=previous.get(subject);
            if(old!=null&&old.reasonCodes()!=null&&fingerprint.equals(old.evaluationDigest())){
                scopes.add(new Scope(subject,source,old.models(),old.reasonCodes(),fingerprint));continue;
            }
            var result=snapshot.effective(subject);
            List<Route> allowed=new ArrayList<>();
            for(String id:result.effective()){
                var route=bindings.get(id);
                if(route==null)throw new EnterpriseException("NATIVE_PERMISSION_BINDING_UNAVAILABLE",503,"有效模型的原生路由尚未核对");
                allowed.add(route);
            }
            var reasons=result.denied().stream().flatMap(item->item.reasons().stream()).map(DenialReason::code).distinct().sorted().toList();
            scopes.add(new Scope(subject,source,allowed,reasons,fingerprint));
        }
        return new Batch(source,scopes);
    }
    public static String catalogDigest(Map<String,List<DenialReason>> universe,AiJson json){return hash(json.write(new TreeMap<>(universe)));}
    private static String hash(String value){return AiContentHash.sha256(value.getBytes(StandardCharsets.UTF_8));}
}
