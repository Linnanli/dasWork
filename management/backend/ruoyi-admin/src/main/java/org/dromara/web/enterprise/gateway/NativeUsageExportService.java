package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.*;
import java.util.*;
import static org.dromara.web.enterprise.gateway.NativeUsageContracts.*;

/** Signs one readonly response, then persists only an explicitly requested short-lived CSV. No native I/O or fee authority. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeUsageExportService {
    public record Create(String contractVersion,View snapshot) { }
    public record ExportView(String contractVersion,String id,String snapshotId,String state,int rowCount,String filename,
                             String sourceAsOf,String expiresAt,String sha256) { }
    public record Download(ExportView view,byte[] bytes) { }
    private final EnterpriseStore store;private final EnterpriseSessions sessions;private final AiJson json;
    private final CommandDigest digests;private final ObjectProvider<NativeDiagnosticSubjectPin> pins;private final Clock clock;
    @Autowired public NativeUsageExportService(EnterpriseStore store,EnterpriseSessions sessions,AiJson json,CommandDigest digests,
                                               ObjectProvider<NativeDiagnosticSubjectPin> pins){this(store,sessions,json,digests,pins,Clock.systemUTC());}
    NativeUsageExportService(EnterpriseStore store,EnterpriseSessions sessions,AiJson json,CommandDigest digests,
                             ObjectProvider<NativeDiagnosticSubjectPin> pins,Clock clock){
        this.store=store;this.sessions=sessions;this.json=json;this.digests=digests;this.pins=pins;this.clock=clock;
    }
    /** Called inside the final scope-checked read transaction. Signing failure never disables the overview. */
    public View seal(EnterpriseActor actor,View view){
        var authority=authority(actor);
        if(!Objects.equals(authority.get("organizationVersion"),view.scope().organizationVersion()))throw scopeChanged();
        Instant asOf=Instant.parse(view.asOf()),expires=asOf.plus(Duration.ofHours(24));
        // Unknown native day boundaries cannot extend the 90-day statistics window. Use the earliest civil-day bound.
        Instant retention=view.range().startDate()==null?Instant.MIN:LocalDate.parse(view.range().startDate()).atStartOfDay(ZoneOffset.UTC)
            .toInstant().minus(Duration.ofHours(14)).plus(Duration.ofDays(90));
        if(retention.isBefore(expires))expires=retention;
        if(!expires.isAfter(clock.instant()))return view.withExport(new ExportSnapshot("UNAVAILABLE",null,null,"STATISTICS_RANGE_EXPIRED"));
        try{return view.withExport(new ExportSnapshot("AVAILABLE",expires.toString(),
            digests.create("AI_USAGE_EXPORT_SNAPSHOT",view.snapshotId(),claims(view,expires.toString(),authority)),null));}
        catch(EnterpriseException unavailable){return view.withExport(new ExportSnapshot("UNAVAILABLE",null,null,"SNAPSHOT_SIGNING_UNAVAILABLE"));}
    }
    public ExportView create(EnterpriseActor actor,Create request){
        if(request==null || !NativeV1Contracts.VERSION.equals(request.contractVersion()) || request.snapshot()==null)throw AiJson.invalid();
        View view=request.snapshot();String id=AiJson.uuid(view.snapshotId()).toString();
        if(json.write(view).length()>262144)throw AiJson.invalid();
        return store.tx(()->{
            var current=authority(actor);var proof=view.exportSnapshot();
            if(proof==null || !"AVAILABLE".equals(proof.state()) || proof.expiresAt()==null || proof.stamp()==null || proof.reasonCode()!=null)throw invalidSnapshot();
            try{digests.verify("AI_USAGE_EXPORT_SNAPSHOT",id,claims(view,proof.expiresAt(),current),proof.stamp());}
            catch(EnterpriseException failure){if(failure.status()==503)throw failure;throw invalidSnapshot();}
            Instant expires=Instant.parse(proof.expiresAt());if(!expires.isAfter(clock.instant()))throw expired();
            String scope=hash(json.write(new TreeMap<>(current)));var previous=store.jdbc().queryForList("select * from enterprise_ai_usage_export where id=?::uuid",id);
            if(!previous.isEmpty())return checked(actor,id,current).view();
            var csv=NativeUsageCsv.render(view,json);String sha=hash(csv.bytes());
            store.jdbc().update("""
                insert into enterprise_ai_usage_export(id,actor_id,actor_auth_version,origin_session_ref,organization_version,
                    scope_digest,source_as_of,expires_at,row_count,csv_sha256,csv_content)
                values(?::uuid,?,?,?,?,?,?::timestamptz,?::timestamptz,?,?,?)
                """,id,actor.userId(),actor.authVersion(),current.get("origin"),AiJson.version(view.scope().organizationVersion(),false),
                scope,view.asOf(),expires.toString(),csv.rows(),sha,csv.bytes());
            store.audit(actor,"AI_USAGE_EXPORT","USAGE_EXPORT",id,Map.of(),Map.of("snapshotId",id,"rowCount",csv.rows(),"sha256",sha),"导出当前统计查询快照");
            return checked(actor,id,current).view();
        });
    }
    public ExportView get(EnterpriseActor actor,String id){return downloadChecked(actor,id,false).view();}
    public Download download(EnterpriseActor actor,String id){return downloadChecked(actor,id,true);}
    private Download downloadChecked(EnterpriseActor actor,String raw,boolean audit){
        String id=AiJson.uuid(raw).toString();return store.tx(()->{
            var current=authority(actor);var result=checked(actor,id,current);
            if(audit)store.audit(actor,"AI_USAGE_EXPORT_DOWNLOAD","USAGE_EXPORT",id,Map.of(),Map.of("snapshotId",id,"rowCount",result.view().rowCount()),"下载当前统计查询快照");
            return result;
        });
    }
    private Download checked(EnterpriseActor actor,String id,Map<String,Object> current){
        var rows=store.jdbc().queryForList("select * from enterprise_ai_usage_export where id=?::uuid and actor_id=? and actor_auth_version=? and origin_session_ref=?",id,actor.userId(),actor.authVersion(),current.get("origin"));
        if(rows.size()!=1)throw new EnterpriseException("NOT_FOUND",404,"导出不存在或不可访问");var row=rows.getFirst();
        if(!hash(json.write(new TreeMap<>(current))).equals(row.get("scope_digest")))throw scopeChanged();
        Instant expires=EnterpriseStore.instant(row.get("expires_at"));if(!expires.isAfter(clock.instant()))throw expired();
        byte[] bytes=(byte[])row.get("csv_content");if(!hash(bytes).equals(row.get("csv_sha256")))throw invalidSnapshot();
        var view=new ExportView(NativeV1Contracts.VERSION,id,id,"READY",((Number)row.get("row_count")).intValue(),
            "usage-"+id+".csv",EnterpriseStore.instant(row.get("source_as_of")).toString(),expires.toString(),row.get("csv_sha256").toString());
        return new Download(view,bytes.clone());
    }
    private Map<String,Object> authority(EnterpriseActor actor){
        actor.requireAiAdmin();var instance=store.lockInstance();store.requireCurrentActor(actor);String origin=sessions.aiOriginReference();
        if(!actor.equals(sessions.requireAiAdmin()) || !actor.equals(sessions.requireAiOrigin(actor.userId(),actor.authVersion(),origin)))
            throw new EnterpriseException("FORBIDDEN",403,"管理员会话已变化");
        var rows=store.jdbc().queryForList("select * from enterprise_ai_native_subject where instance_id=1 and subject_type='ORGANIZATION' and subject_id=1");
        var pin=pins.getIfAvailable();return Map.of("actorId",Long.toString(actor.userId()),"authVersion",Long.toString(actor.authVersion()),"origin",origin,
            "organizationVersion",instance.get("organization_version").toString(),"nativeMapping",rows.size()==1?json.write(NativeSubjectService.mapping(rows.getFirst())):"NONE",
            "diagnosticPin",pin!=null && pin.configured()?json.write(pin.document()):"DISABLED");
    }
    private Map<String,Object> claims(View view,String expires,Map<String,Object> authority){
        return Map.of("snapshot",json.write(view.withExport(null)),"expiresAt",expires,"authority",authority);
    }
    @Scheduled(fixedDelay=60000) public void purgeExpired(){store.jdbc().update("""
        delete from enterprise_ai_usage_export where id in
            (select id from enterprise_ai_usage_export where expires_at<=clock_timestamp() order by expires_at limit 1000)
        """);}
    private static String hash(String text){return hash(text.getBytes(StandardCharsets.UTF_8));}
    private static String hash(byte[] bytes){try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));}catch(java.security.NoSuchAlgorithmException impossible){throw new IllegalStateException(impossible);}}
    private static EnterpriseException invalidSnapshot(){return new EnterpriseException("USAGE_SNAPSHOT_INVALID",409,"查询快照无法核对，请刷新后重新导出");}
    private static EnterpriseException scopeChanged(){return new EnterpriseException("USAGE_SCOPE_CHANGED",409,"统计授权范围已变化，请刷新后重新导出");}
    private static EnterpriseException expired(){return new EnterpriseException("USAGE_EXPORT_EXPIRED",410,"查询快照或导出已到期，请重新查询");}
}
