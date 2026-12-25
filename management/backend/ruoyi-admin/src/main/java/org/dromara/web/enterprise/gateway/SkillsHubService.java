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
    enum Action { RESTORE, UNLIST, RELIST }
    record Change(String updated, String versionId, String submissionId, Integer revision, String scanId, String digest) {}
    static final String PLUGIN_TAG="daswork-codex-plugin";
    static final String SKILL_TAG="daswork-skill";
    private static final int MAX_TAGS_LENGTH=512;
    private final NativeHubClient client;
    private final EnterpriseStore store;
    private final NativeSubjectService subjects;
    // A rescan does not alter the native proposal revision. Serialize only the two
    // conflicting commands for one submission, never the background scan itself.
    private final Set<String> reviewing = ConcurrentHashMap.newKeySet();
    private final Set<String> publishing = ConcurrentHashMap.newKeySet();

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

    static String identifier(String value) {
        if(value==null || !value.matches("[A-Za-z0-9_-]{1,128}")) throw AiJson.invalid();
        return value;
    }

    private static String encoded(String text,int maxLength) {
        if(text==null || text.length()>maxLength) throw AiJson.invalid();
        return URLEncoder.encode(text,UTF_8).replace("+","%20").replace("*","%2A").replace(".","%2E");
    }

    static EnterpriseException conflict() {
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
        return reviewed(item,"public");
    }

    private static boolean reviewed(Map<String,Object> item, String visibility) {
        return visibility.equals(item.get("visibility")) && Boolean.TRUE.equals(item.get("security_scan_passed"));
    }

    static Map<String,Object> summary(Map<String,Object> item) {
        var result=select(item,"id","name","version","description","updated_at","created_at","download_count",
            "created_by","approved_by","category","security_scan_passed","has_icon");
        if (item.get("author") instanceof Map<?,?> author && author.get("name") instanceof String name)
            result.put("author",name);
        result.put("type",kind(item).name());
        result.put("tags",tags(item).stream().filter(tag->!Set.of(PLUGIN_TAG,SKILL_TAG).contains(tag)).toList());
        return result;
    }

    Page market(Kind type,String query,String tag,String sort,String order,int page,int size) {
        return catalog(type,query,tag,sort,order,page,size,"public");
    }

    Page unlisted(EnterpriseActor actor, int page, int size) {
        actor.requireAiAdmin();
        return catalog(null,"","","updated_at","desc",page,size,"private");
    }

    private Page catalog(Kind type,String query,String tag,String sort,String order,int page,int size,String visibility) {
        AiJson.page(page,size);
        if(!Set.of("name","updated_at","created_at","download_count").contains(sort)
            || !Set.of("asc","desc").contains(order)) throw AiJson.invalid();
        String filter=type==null?"":"&type="+type;
        int offset=(page-1)*size;
        var result=client.get(MARKET+"/catalog?visibility="+visibility+filter
            +"&query="+encoded(query,256)+"&tag="+encoded(tag,MAX_TAGS_LENGTH)
            +"&sort_by="+sort+"&sort_order="+order+"&limit="+size+"&offset="+offset);
        if (!(result.get("count") instanceof Number count) || count.longValue()<0 || count.longValue()>Integer.MAX_VALUE)
            throw conflict();
        int total=count.intValue();
        var items=rows(result.get("skills"));
        if (items.size()!=Math.min(size,Math.max(0,total-offset))) throw conflict();
        for (var row:items) {
            if (!reviewed(row,visibility) || type!=null && kind(row)!=type) throw conflict();
        }
        return new Page(items.stream().map(SkillsHubService::summary).toList(),total,total>(long)offset+size);
    }

    Map<String,Object> current(String name) {
        return checkedEntry(name, "public");
    }

    private Map<String,Object> checkedEntry(String name, String visibility) {
        var row=client.get(SKILLS+"/"+name(name));
        if(!reviewed(row,visibility) || !name.equals(row.get("name")))
            throw new EnterpriseException("HUB_NOT_FOUND",404,"当前版本未上架或未通过扫描");
        return row;
    }

    private static String digest(Object value) {
        if(!(value instanceof String s) || !s.matches("[0-9a-f]{64}")) throw conflict();
        return s;
    }

    private static String sourceDigest(Map<String,Object> row) {
        return digest(object(row.get("source")).get("sha256"));
    }

    // The native history endpoint checks today's visibility, not each retained version's review.
    private static boolean verifiedVersion(Map<String,Object> item, Map<String,Object> version) {
        if (!"stored_archive".equals(version.get("content_kind")) || !(version.get("manifest") instanceof Map<?,?>)) return false;
        var manifest = object(version.get("manifest"));
        return item.get("name").equals(manifest.get("name")) && kind(item)==kind(manifest)
            && (kind(item)==Kind.PLUGIN)==(manifest.get("daswork_codex") instanceof Map<?,?>)
            && version.get("version") instanceof String number && number.equals(manifest.get("version"))
            && manifest.get("_litellm_review") instanceof Map<?,?> review && Boolean.TRUE.equals(review.get("security_scan_passed"))
            && manifest.get("source") instanceof Map<?,?> source && "archive".equals(source.get("source"))
            && source.get("sha256") instanceof String sha && sha.matches("[0-9a-f]{64}");
    }

    private String publishedDigest(Map<String,Object> item) {
        // Portable Skills omit the managed digest from the public source.
        if (object(item.get("source")).get("sha256") != null) return sourceDigest(item);
        var versions = rows(client.get(SKILLS+"/"+item.get("name")+"/versions?limit=1").get("versions"));
        if (versions.isEmpty() || !item.get("version").equals(versions.getFirst().get("version"))
            || !verifiedVersion(item,versions.getFirst())) throw conflict();
        return sourceDigest(object(versions.getFirst().get("manifest")));
    }

    Map<String,Object> detail(String name, int offset) {
        if (offset < 0) throw AiJson.invalid();
        var row=current(name);
        var result=summary(row);
        if(kind(row)==Kind.PLUGIN) {
            var manifest=client.get(PLUGINS+"/"+name+"/manifest");
            if(!sourceDigest(row).equals(manifest.get("sha256"))) throw conflict();
            result.put("plugin",select(manifest,"skills","hooks","mcp","sha256"));
        }
        var versions=client.get(SKILLS+"/"+name+"/versions?limit=50&offset="+offset);
        result.put("versions",rows(versions.get("versions")).stream()
            .filter(v->verifiedVersion(row,v))
            .map(v->select(v,"id","version","description","published_at","content_kind")).toList());
        if (versions.get("next_offset") instanceof Number next) {
            if (next.intValue()<=offset) throw conflict();
            result.put("nextOffset",next.intValue());
        }
        if(!Objects.equals(row.get("updated_at"),current(name).get("updated_at"))) throw conflict();
        return result;
    }

    byte[] download(String name,String version) {
        var row=current(name);
        if(!version.equals(row.get("version"))) throw conflict();
        return deliver(row);
    }

    byte[] deliver(Map<String,Object> row) {
        String name=name((String)row.get("name"));
        String version=(String)row.get("version");
        byte[] data;
        if(kind(row)==Kind.PLUGIN || object(row.get("source")).get("sha256")!=null) {
            String hash=sourceDigest(row);
            data=client.download("/claude-code/plugins/"+name+"/archive/"+hash+".zip");
            if(!hash.equals(AiContentHash.sha256(data))) throw conflict();
            if(kind(row)==Kind.SKILL) data=HubSkillArchive.unwrap(name,data);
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
        if(file.length==0 || file.length>10*1024*1024 || spec.type()==null || spec.tags().length()>MAX_TAGS_LENGTH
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
        if (spec.type()==Kind.SKILL) HubSkillArchive.checkType(file);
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
        if(!"completed".equals(scan.get("status")) || !(scan.get("id") instanceof String id) || !id.matches("[A-Za-z0-9_-]{1,128}")
            || !(scan.get("archive_sha256") instanceof String sha)
            || !sha.matches("[0-9a-f]{64}") || !(scan.get("report") instanceof Map<?,?>)) return false;
        var report=object(scan.get("report"));
        return Boolean.TRUE.equals(report.get("complete")) && report.get("risk_score") instanceof Number score
            && score.doubleValue()==0 && List.of().equals(report.get("findings"))
            && List.of().equals(report.get("limitations")) && report.get("scan_mode") instanceof String mode
            && Set.of("static-only","static+llm").contains(mode);
    }

    private static String scanFailure(Object error) {
        String value = Objects.toString(error,"");
        if (value.startsWith("Scanner returned HTTP 401.") || value.startsWith("Scanner returned HTTP 403."))
            return "扫描服务鉴权失败，请核对网关和扫描服务的共享密钥后重试";
        if (value.startsWith("Scan timed out") || value.startsWith("Scanner returned HTTP 504.")
            || value.startsWith("Scanner returned HTTP 408.")) return "扫描超时或中断，请检查服务负载后重试";
        if (value.startsWith("Scanner returned HTTP 429.")) return "扫描请求过多，请稍后重试";
        if (value.startsWith("Scanner report exceeded")) return "扫描报告超过 1 MiB，请检查扫描服务的报告大小";
        if (value.startsWith("The scanner was unreachable")) return "无法连接扫描服务或报告格式无效，请检查服务和报告后重试";
        if (value.startsWith("Scanner returned HTTP ")) return "扫描服务返回错误，请检查服务状态后重试";
        return "扫描未完成，请检查扫描服务后重试";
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
            if("failed".equals(scan.get("status"))) item.put("error",scanFailure(scan.get("error")));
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

    Optional<String> review(EnterpriseActor actor,String id,Decision decision,boolean approve) {
        actor.requireAiAdmin();
        if (decision.revision() == null || decision.revision() < 0) throw AiJson.invalid();
        if (!reviewing.add(identifier(id))) throw conflict();
        try {
            return applyReview(actor, id, decision, approve);
        } finally {
            reviewing.remove(id);
        }
    }

    private Optional<String> applyReview(EnterpriseActor actor,String id,Decision decision,boolean approve) {
        var row=pending(id,decision.revision());
        var body=new LinkedHashMap<String,Object>();
        body.put("expected_revision",decision.revision());
        String path=SUBMISSIONS+"/"+id;
        if(!approve) {
            if(decision.reason()==null || decision.reason().isBlank() || decision.reason().length()>2000) throw AiJson.invalid();
            body.put("reason",decision.reason());
            client.request("PUT",path+"/reject",body,null);
            audit(actor,"REJECT",id);
            return Optional.empty();
        }
        String target=name((String)row.get("skill_name"));
        String hash=digest(decision.digest());
        if(kind(object(row.get("proposal")))==Kind.PLUGIN) {
            var manifest=client.get(PLUGINS+"/"+target+"/manifest?submission_id="+id);
            if(!hash.equals(manifest.get("sha256"))) throw conflict();
        }
        if (!publishing.add(target)) throw conflict();
        try {
            checkScan(id,decision.scanId(),hash);
            store.requireCurrentActor(actor);
            boolean received = write("PUT",path+"/approve",body);
            String publishedId;
            try {
                if (!received) {
                    var actual=object(client.get(path).get("submission"));
                    if (!"approved".equals(actual.get("status")) || !target.equals(actual.get("skill_name"))
                        || !id.equals(actual.get("id")) || !Objects.equals(row.get("revision"),actual.get("revision"))) throw uncertain();
                    checkScan(id,decision.scanId(),hash);
                }
                var published=current(target);
                publishedId=identifier((String)published.get("id"));
                var proposal=object(row.get("proposal"));
                if(kind(published)!=kind(proposal)
                    || proposal.get("version")!=null && !proposal.get("version").equals(published.get("version"))
                    || !hash.equals(publishedDigest(published))) throw conflict();
            } catch (EnterpriseException failure) {
                if (!received && failure.status()>=500) throw uncertain();
                throw failure;
            }
            audit(actor,"PUBLISH",id);
            return Optional.of(publishedId);
        } finally {
            publishing.remove(target);
        }
    }

    private static EnterpriseException uncertain() {
        return new EnterpriseException("HUB_RESULT_UNKNOWN",503,"尚不能确认操作结果，请刷新提交和市场核对，勿重复提交");
    }

    // A proxy may return a timeout after committing. The caller must read back the effect, never resend.
    private boolean write(String method, String path, Object body) {
        try {
            client.request(method,path,body,null);
            return true;
        } catch (EnterpriseException failure) {
            if ("NATIVE_CREDENTIAL_RESULT_UNKNOWN".equals(failure.code())
                || failure.code().matches("SKILLS_HUB_(408|5[0-9]{2})")) return false;
            throw failure;
        }
    }

    private void checkScan(String id,String scanId,String hash) {
        var latest = client.get(SUBMISSIONS+"/"+identifier(id)+"/scan");
        if (!passed(latest)) throw conflict();
        var scan = object(latest.get("scan"));
        if (!hash.equals(scan.get("archive_sha256")) || !identifier(scanId).equals(scan.get("id"))) throw conflict();
    }

    private String retainedDigest(Map<String,Object> item, String versionId) {
        if (versionId == null) return publishedDigest(item);
        var snapshot=client.get(SKILLS+"/"+item.get("name")+"/versions/"+identifier(versionId));
        if (!versionId.equals(snapshot.get("id")) || !verifiedVersion(item,snapshot)
            || snapshot.get("version").equals(item.get("version"))) throw conflict();
        return sourceDigest(object(snapshot.get("manifest")));
    }

    private static boolean sameItem(Map<String,Object> item, Map<String,Object> submission) {
        return "approved".equals(submission.get("status")) && item.get("name").equals(submission.get("skill_name"))
            && kind(item)==kind(object(submission.get("proposal")));
    }

    // Approved submissions are immutable. Discovery runs only when opening a confirmation,
    // since the native version metadata has no submission ID or complete report.
    Map<String,Object> evidence(EnterpriseActor actor, String name, String versionId) {
        actor.requireAiAdmin();
        var item=checkedEntry(name,versionId==null?"private":"public");
        String hash=retainedDigest(item,versionId);
        int offset=0;
        while (true) {
            var page=client.get(SUBMISSIONS+"?status=approved&limit=100&offset="+offset);
            var submissions=rows(page.get("submissions"));
            for (var row : submissions) {
                if (!sameItem(item,row)) continue;
                String id=identifier((String)row.get("id"));
                var state=client.get(SUBMISSIONS+"/"+id+"/scan");
                if (!(state.get("scan") instanceof Map<?,?> scan) || !hash.equals(scan.get("archive_sha256"))) continue;
                if (!passed(state)) throw conflict();
                var report=object(scan.get("report"));
                return Map.of("submissionId",id,"revision",row.get("revision"),"scanId",scan.get("id"),"digest",hash,
                    "mode",report.get("scan_mode"),"completed",Objects.toString(scan.get("completed_at"),""));
            }
            if (!Boolean.TRUE.equals(page.get("has_more")) || submissions.isEmpty()) break;
            offset+=submissions.size();
        }
        throw new EnterpriseException("HUB_SCAN_MISSING",409,"未找到与该归档匹配的完整扫描记录，无法发布");
    }

    String change(EnterpriseActor actor, String name, Action action, Change change) {
        actor.requireAiAdmin();
        if (change.updated()==null || (action==Action.RESTORE)!=(change.versionId()!=null)) throw AiJson.invalid();
        if (!publishing.add(name(name))) throw conflict();
        try {
            Map<String,Object> original=null;
            if (action!=Action.UNLIST) {
                String id=identifier(change.submissionId());
                original=object(client.get(SUBMISSIONS+"/"+id).get("submission"));
                if (!id.equals(original.get("id")) || !(original.get("revision") instanceof Number n)
                    || !Objects.equals(change.revision(),n.intValue())) throw conflict();
                checkScan(id,change.scanId(),digest(change.digest()));
            }
            var item=checkedEntry(name,action==Action.RELIST?"private":"public");
            if (!change.updated().equals(item.get("updated_at"))) throw conflict();
            if (original!=null && (!sameItem(item,original)
                || !retainedDigest(item,change.versionId()).equals(change.digest()))) throw conflict();
            String itemId=identifier((String)item.get("id"));
            String path;
            Map<String,String> body;
            if (action==Action.RESTORE) {
                path=SKILLS+"/"+name+"/versions/"+identifier(change.versionId())+"/restore";
                body=Map.of("expected_skill_id",itemId,"expected_updated_at",change.updated());
            } else {
                path=MARKET+"/items/"+itemId+"/visibility";
                body=Map.of("name",name,"expected_updated_at",change.updated(),
                    "visibility",action==Action.UNLIST?"private":"public");
            }
            store.requireCurrentActor(actor);
            boolean received=write("POST",path,body);
            var result=client.get(SKILLS+"/"+name);
            boolean sameVersion=Objects.equals(item.get("version"),result.get("version"));
            if (!name.equals(result.get("name")) || !Objects.equals(item.get("id"),result.get("id")) || kind(result)!=kind(item)
                || (action==Action.RESTORE ? sameVersion : !sameVersion)
                || !(action==Action.UNLIST ? "private".equals(result.get("visibility"))
                    : visible(result) && change.digest().equals(publishedDigest(result)))) {
                throw received ? conflict() : uncertain();
            }
            audit(actor,action.name(),name);
            return itemId;
        } finally {
            publishing.remove(name);
        }
    }
}
