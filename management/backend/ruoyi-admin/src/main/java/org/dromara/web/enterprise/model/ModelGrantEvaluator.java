package org.dromara.web.enterprise.model;

import java.util.*;
import static org.dromara.web.enterprise.model.AiGrantContracts.*;

/** D01: qualified enabled universe intersected with every explicit layer, minus any denial. */
public final class ModelGrantEvaluator {
    private ModelGrantEvaluator() { }
    public record Layer(Subject subject,AllowMode mode,List<String> allow,List<String> deny,String version) { }
    public record Result(List<String> effective,List<Denied> denied) { }
    public static Result evaluate(Map<String,List<DenialReason>> universe,List<Layer> chain,List<DenialReason> subjectReasons) {
        List<String> effective=new ArrayList<>();List<Denied> denied=new ArrayList<>();
        universe.keySet().stream().sorted(Comparator.comparingLong(Long::parseLong)).forEach(id->{
            List<DenialReason> reasons=new ArrayList<>(universe.get(id));reasons.addAll(subjectReasons);
            for(Layer layer:chain) {
                if(layer.mode()==AllowMode.EXPLICIT&&!layer.allow().contains(id))reasons.add(new DenialReason("NOT_IN_ALLOW_SET",layer.subject().type().name(),layer.subject().id()));
                if(layer.deny().contains(id))reasons.add(new DenialReason("DENIED_BY_SUBJECT",layer.subject().type().name(),layer.subject().id()));
            }
            if(reasons.isEmpty())effective.add(id);else denied.add(new Denied(id,List.copyOf(reasons)));
        });
        return new Result(List.copyOf(effective),List.copyOf(denied));
    }
}
