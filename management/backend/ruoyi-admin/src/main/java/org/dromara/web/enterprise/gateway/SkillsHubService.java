package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.integration.AiContentHash;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

import java.net.URLEncoder;
import java.util.concurrent.ConcurrentHashMap;
import java.util.*;

import static java.nio.charset.StandardCharsets.UTF_8;
import static org.dromara.web.enterprise.gateway.NativeHubClient.*;

@Service
@ConditionalOnProperty(name={"enterprise.enabled","enterprise.ai.native-management.enabled"},havingValue="true")
final class SkillsHubService {
    enum Kind { SKILL, PLUGIN }
    record Page(List<Map<String,Object>> items,int total,boolean more) {}
    record Upload(Kind type,String name,String version,String description,String tags,String updated,
                  String submission,Integer revision) {}
    record Decision(Integer revision,String scanId,String digest,String reason) {}
    static final String PLUGIN_TAG="daswork-codex-plugin";
    static final String SKILL_TAG="daswork-skill";
    private final NativeHubClient client;
    private final EnterpriseStore store;
    private final NativeSubjectService subjects;
    // A rescan does not alter the native proposal revision. Serialize only the two
    // conflicting commands for one submission, never the background scan itself.
    private final Set<String> reviewing = ConcurrentHashMap.newKeySet();

    SkillsHubService(NativeHubClient client, EnterpriseStore store, NativeSubjectService subjects) {
        this.client=client;
        this.store=store;
        this.subjects=subjects;
    }

    private String member(EnterpriseActor actor) {
        return subjects.verified(NativeV1Contracts.Subject.USER,actor.userId()).nativeId();
    }

    private void audit(EnterpriseActor actor,String action,String id) {
        store.tx(()->{
            store.audit(actor,"HUB_"+action,"SKILLS_HUB",id,Map.of(),Map.of("action",action),"插件中心 "+action);
            return null;
        });
    }

    static String name(String value) {
        if(value==null || !value.matches("[a-z0-9][a-z0-9-]{0,63}")) throw AiJson.invalid();
        return value;
    }

    private static String identifier(String value) {
        if(value==null || !value.matches("[A-Za-z0-9_-]{1,128}")) throw AiJson.invalid();
        return value;
    }

    private static String encoded(String text) {
        if(text==null || text.length()>256) throw AiJson.invalid();
        return URLEncoder.encode(text,UTF_8).replace("+","%20").replace("*","%2A").replace(".","%2E");
    }

    private static EnterpriseException conflict() {
        return new EnterpriseException("HUB_CONFLICT",409,"提交、版本或扫描状态已变化，请刷新后核对");
    }

    static Map<String,Object> select(Map<String,Object> row,String... fields) {
        var clean=new LinkedHashMap<String,Object>();
        for(String key:fields) if(row.get(key)!=null) clean.put(key,row.get(key));
        return clean;
    }

    private static List<String> tags(Map<String,Object> item) {
        return item.get("keywords") instanceof List<?> values ? values.stream().filter(String.class::isInstance)
            .map(String.class::cast).toList() : List.of();
    }

    static Kind kind(Map<String,Object> item) {
        return tags(item).contains(PLUGIN_TAG)?Kind.PLUGIN:Kind.SKILL;
    }

    static boolean visible(Map<String,Object> item) {
        return "public".equals(item.get("visibility")) && Boolean.TRUE.equals(item.get("security_scan_passed"));
    }

    private static Map<String,Object> summary(Map<String,Object> item) {
        var result=select(item,"id","name","version","description","updated_at","created_at","download_count",
            "created_by","approved_by","category","security_scan_passed");
        result.put("type",kind(item).name());
        result.put("tags",tags(item).stream().filter(tag->!Set.of(PLUGIN_TAG,SKILL_TAG).contains(tag)).toList());
        return result;
    }

    Page market(Kind type,String query,String tag,String sort,String order,int page,int size) {
        AiJson.page(page,size);
        if(!Set.of("name","updated_at","created_at","download_count").contains(sort)
            || !Set.of("asc","desc").contains(order)) throw AiJson.invalid();
        String base=SKILLS+"?enabled_only=true&security_scan_passed=true&limit=100&query="+encoded(query)
            +"&tag="+encoded(type==Kind.PLUGIN && tag.isBlank()?PLUGIN_TAG:tag)+"&sort_by="+sort+"&sort_order="+order;
        // Older native skills have no type tag. Filter across native pages before slicing the requested page.
        int offset=0,total=0,skip=(page-1)*size;
        var items=new ArrayList<Map<String,Object>>();
        do {
            var result=client.get(base+"&offset="+offset);
            for(var row:rows(result.get("skills"))) {
                if(!visible(row) || kind(row)!=type || !tag.isBlank() && tags(row).stream().noneMatch(tag::equalsIgnoreCase)) continue;
                if(total>=skip && items.size()<size) items.add(summary(row));
                total++;
            }
            if(!(result.get("next_offset") instanceof Number next)) break;
            if(next.intValue()<=offset) throw conflict();
            offset=next.intValue();
        } while(true);
        return new Page(items,total,total>(long)skip+size);
    }

    private Map<String,Object> current(String name) {
        var row=client.get(SKILLS+"/"+name(name));
        if(!visible(row) || !name.equals(row.get("name")))
            throw new EnterpriseException("HUB_NOT_FOUND",404,"当前版本未上架或未通过扫描");
        return row;
    }

    private static String digest(Object value) {
        if(!(value instanceof String s) || !s.matches("[0-9a-f]{64}")) throw conflict();
        return s;
    }

    private static String pluginDigest(Map<String,Object> row) {
        return digest(object(row.get("source")).get("sha256"));
    }

    Map<String,Object> detail(String name) {
        var row=current(name);
        var result=summary(row);
        if(kind(row)==Kind.PLUGIN) {
            var manifest=client.get(PLUGINS+"/"+name+"/manifest");
            if(!pluginDigest(row).equals(manifest.get("sha256"))) throw conflict();
            result.put("plugin",select(manifest,"skills","hooks","mcp","sha256"));
        }
        var versions=client.get(SKILLS+"/"+name+"/versions?limit=100");
        result.put("versions",rows(versions.get("versions")).stream()
            .map(v->select(v,"id","version","description","published_at","content_kind")).toList());
        if(!Objects.equals(row.get("updated_at"),current(name).get("updated_at"))) throw conflict();
        return result;
    }

    byte[] download(String name,String version) {
        var row=current(name);
        if(!version.equals(row.get("version"))) throw conflict();
        byte[] data;
        if(kind(row)==Kind.PLUGIN) {
            String hash=pluginDigest(row);
            data=client.download("/claude-code/plugins/"+name+"/archive/"+hash+".zip");
            if(!hash.equals(AiContentHash.sha256(data))) throw conflict();
        } else data=client.download(SKILLS+"/"+name+"/archive");
        var after=current(name);
        if(!Objects.equals(row.get("id"),after.get("id")) || !Objects.equals(row.get("updated_at"),after.get("updated_at"))
            || !version.equals(after.get("version"))) throw conflict();
        return data;
    }

    private static Map<String,Object> proposal(Map<String,Object> row,String user) {
        var result=select(row,"id","skill_name","operation","status","created_at","submitted_by","revision","rejection_reason");
        result.put("can_edit","pending_review".equals(row.get("status")) && user.equals(row.get("submitted_by")));
        result.put("proposal",summary(object(row.get("proposal"))));
        return result;
    }

    Page submissions(EnterpriseActor actor,int page,int size) {
        AiJson.page(page,size);
        String user=member(actor);
        var data=client.request("GET",SUBMISSIONS+"?offset="+(page-1)*size+"&limit="+size,null,actor.isEnterpriseAdmin()?null:user);
        var result=rows(data.get("submissions")).stream().filter(s->actor.isEnterpriseAdmin() || user.equals(s.get("submitted_by")))
            .map(s->proposal(s,user)).toList();
        boolean more=Boolean.TRUE.equals(data.get("has_more"));
        return new Page(result,(page-1)*size+result.size()+(more?1:0),more);
    }

    private Map<String,Object> pending(String id,int revision) {
        var row=object(client.get(SUBMISSIONS+"/"+identifier(id)).get("submission"));
        if(!"pending_review".equals(row.get("status")) || !(row.get("revision") instanceof Number n)
            || n.intValue()!=revision || !Boolean.TRUE.equals(row.get("has_archive"))) throw conflict();
        return row;
    }

    Map<String,Object> submission(EnterpriseActor actor,String id) {
        var result=client.get(SUBMISSIONS+"/"+identifier(id));
        var row=object(result.get("submission"));
        String user=member(actor);
        if(!actor.isEnterpriseAdmin() && !user.equals(row.get("submitted_by"))) throw conflict();
        var view=proposal(row,user);
        if(result.get("current_skill")!=null) {
            var item=object(result.get("current_skill"));
            if(visible(item)) view.put("current",summary(item));
        }
        if(kind(object(row.get("proposal")))==Kind.PLUGIN && Boolean.TRUE.equals(row.get("has_archive"))) {
            String target=name((String)row.get("skill_name"));
            view.put("plugin",select(client.get(PLUGINS+"/"+target+"/manifest?submission_id="+id),"skills","mcp","hooks","sha256"));
        }
        return view;
    }

    Map<String,Object> upload(EnterpriseActor actor,Upload spec,byte[] file) {
        String target=name(spec.name()), user=member(actor);
        if(file.length==0 || file.length>10*1024*1024 || spec.type()==null || spec.tags().length()>512
            || spec.description().length()>2048 || spec.version().length()>100) throw AiJson.invalid();
        var tags=Arrays.stream(spec.tags().split(",")).map(String::strip).filter(t->!t.isEmpty()).distinct().toList();
        if(tags.stream().anyMatch(t->Set.of(PLUGIN_TAG,SKILL_TAG).contains(t.toLowerCase(Locale.ROOT)))) throw AiJson.invalid();
        var fields=new LinkedHashMap<String,String>();
        if(!spec.version().isBlank()) fields.put("version",spec.version());
        String method="POST",path=SKILLS+"/upload";
        if(spec.submission()!=null) {
            if(spec.revision()==null || spec.updated()!=null) throw AiJson.invalid();
            var previous=pending(spec.submission(),spec.revision());
            if(!user.equals(previous.get("submitted_by")) || !target.equals(previous.get("skill_name"))
                || kind(object(previous.get("proposal")))!=spec.type()) throw conflict();
            fields.put("expected_revision",spec.revision().toString());
            method="PUT";
            path=SUBMISSIONS+"/"+spec.submission()+"/upload";
        } else if(spec.updated()!=null) {
            var existing=current(target);
            if(!spec.updated().equals(existing.get("updated_at")) || kind(existing)!=spec.type()) throw conflict();
            fields.put("expected_updated_at",spec.updated());
            method="PUT";
            path=SKILLS+"/"+target+"/upload";
        }
        if(spec.type()==Kind.PLUGIN) {
            method="POST";
            path=PLUGINS+"/upload";
            fields.put("name",target);
            fields.put("description",spec.description());
            fields.put("tags",String.join(",",tags));
            if(spec.submission()!=null) fields.put("submission_id",spec.submission());
        } else if("POST".equals(method)) {
            var metadata=new LinkedHashMap<String,Object>();
            metadata.put("name",target);
            metadata.put("keywords",tags);
            if(!spec.description().isBlank()) metadata.put("description",spec.description());
            fields.put("metadata",NativeProtocolJson.write(metadata));
        }
        var row=client.upload(method,path,fields,file,user);
        if(!"pending_review".equals(row.get("status"))) throw conflict();
        if (!(row.getOrDefault("submission_id",row.get("id")) instanceof String value)) throw conflict();
        var id=identifier(value);
        audit(actor,"SUBMIT",id);
        return Map.of("id",id,"status","pending_review");
    }

    void revise(EnterpriseActor actor,String id,int revision,String description,boolean withdraw) {
        var previous=pending(id,revision);
        String user=member(actor);
        if(!user.equals(previous.get("submitted_by"))) throw conflict();
        var body=new LinkedHashMap<String,Object>();
        body.put("expected_revision",revision);
        if(!withdraw) {
            if(description==null || description.length()>2048) throw AiJson.invalid();
            body.put("description",description);
            body.put("version",object(previous.get("proposal")).get("version"));
        }
        client.request("PUT",SUBMISSIONS+"/"+id+(withdraw?"/withdraw":""),body,user);
        audit(actor,withdraw?"WITHDRAW":"EDIT",id);
    }

    static boolean passed(Map<String,Object> data) {
        if(!Boolean.TRUE.equals(data.get("configured")) || !(data.get("scan") instanceof Map<?,?>)) return false;
        var scan=object(data.get("scan"));
        if(!"completed".equals(scan.get("status")) || !(scan.get("archive_sha256") instanceof String sha)
            || !sha.matches("[0-9a-f]{64}") || !(scan.get("report") instanceof Map<?,?>)) return false;
        var report=object(scan.get("report"));
        return Boolean.TRUE.equals(report.get("complete")) && report.get("risk_score") instanceof Number score
            && score.doubleValue()==0 && List.of().equals(report.get("findings"))
            && List.of().equals(report.get("limitations")) && report.get("scan_mode") instanceof String mode
            && Set.of("static-only","static+llm").contains(mode);
    }

    Map<String,Object> scan(EnterpriseActor actor,String id,Integer revision) {
        actor.requireAiAdmin();
        String path=SUBMISSIONS+"/"+identifier(id)+"/scan";
        Map<String,Object> response;
        if (revision == null) {
            response = client.get(path);
        } else {
            if (!reviewing.add(id)) throw conflict();
            try {
                pending(id,revision);
                response = client.request("POST",path,null,null);
                audit(actor,"SCAN",id);
            } finally {
                reviewing.remove(id);
            }
        }
        var view=select(response,"configured");
        view.put("passed",passed(response));
        if(response.get("scan")!=null) {
            var scan=object(response.get("scan"));
            var item=select(scan,"id","status","started_at","completed_at","archive_sha256");
            if("failed".equals(scan.get("status"))) item.put("error","扫描未完成，请检查扫描服务或重试");
            if(scan.get("report")!=null) {
                var report=object(scan.get("report"));
                var safe=select(report,"risk_score","complete","scan_mode","scanner_version","limitations");
                safe.put("findings",rows(report.get("findings")).stream()
                    .map(f->select(f,"file","start_line","severity","message","rule_id","remediation")).toList());
                item.put("report",safe);
            }
            view.put("scan",item);
        }
        return view;
    }

    void review(EnterpriseActor actor,String id,Decision decision,boolean approve) {
        actor.requireAiAdmin();
        if (decision.revision() == null || decision.revision() < 0) throw AiJson.invalid();
        if (!reviewing.add(identifier(id))) throw conflict();
        try {
            applyReview(actor, id, decision, approve);
        } finally {
            reviewing.remove(id);
        }
    }

    private void applyReview(EnterpriseActor actor,String id,Decision decision,boolean approve) {
        var row=pending(id,decision.revision());
        var body=new LinkedHashMap<String,Object>();
        body.put("expected_revision",decision.revision());
        String path=SUBMISSIONS+"/"+id;
        if(!approve) {
            if(decision.reason()==null || decision.reason().isBlank() || decision.reason().length()>2000) throw AiJson.invalid();
            body.put("reason",decision.reason());
            client.request("PUT",path+"/reject",body,null);
            audit(actor,"REJECT",id);
            return;
        }
        String target=name((String)row.get("skill_name"));
        String hash=digest(decision.digest());
        if(kind(object(row.get("proposal")))==Kind.PLUGIN) {
            var manifest=client.get(PLUGINS+"/"+target+"/manifest?submission_id="+id);
            if(!hash.equals(manifest.get("sha256"))) throw conflict();
        }
        var latest=client.get(path+"/scan");
        if(!passed(latest)) throw conflict();
        var scan=object(latest.get("scan"));
        if(!hash.equals(scan.get("archive_sha256")) || !identifier(decision.scanId()).equals(scan.get("id"))) throw conflict();
        store.requireCurrentActor(actor);
        try {
            client.request("PUT",path+"/approve",body,null);
        } catch(EnterpriseException failure) {
            if(!"NATIVE_CREDENTIAL_RESULT_UNKNOWN".equals(failure.code())) throw failure;
            var actual=object(client.get(path).get("submission"));
            if(!"approved".equals(actual.get("status")) || !Objects.equals(row.get("revision"),actual.get("revision"))) throw conflict();
        }
        var published=current(target);
        var proposal=object(row.get("proposal"));
        if(kind(published)!=kind(proposal)
            || proposal.get("version")!=null && !proposal.get("version").equals(published.get("version"))
            || kind(published)==Kind.PLUGIN && !hash.equals(pluginDigest(published))) throw conflict();
        audit(actor,"PUBLISH",id);
    }
}
