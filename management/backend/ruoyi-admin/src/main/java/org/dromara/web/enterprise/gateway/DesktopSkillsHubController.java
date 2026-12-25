package org.dromara.web.enterprise.gateway;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@SaIgnore
@RestController
@ConditionalOnProperty(name={"enterprise.enabled","enterprise.ai.native-management.enabled"},havingValue="true")
@RequestMapping("/desktop/ai/skills-hub/market")
public final class DesktopSkillsHubController {
    private final EnterpriseSessions sessions;
    private final DesktopMarket market;

    public DesktopSkillsHubController(EnterpriseSessions sessions, DesktopMarket market) {
        this.sessions=sessions;
        this.market=market;
    }

    @GetMapping
    public ResponseEntity<R<SkillsHubService.Page>> list(@RequestParam SkillsHubService.Kind type,
        @RequestParam(defaultValue="") String query, @RequestParam(defaultValue="") String tag,
        @RequestParam(defaultValue="updated_at") String sort, @RequestParam(defaultValue="desc") String order,
        @RequestParam(defaultValue="1") int page, @RequestParam(defaultValue="20") int size) {
        sessions.requireDesktop();
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
            .body(R.ok(market.list(type,query.strip(),tag.strip(),sort,order,page,size)));
    }

    @GetMapping("/{name}")
    public ResponseEntity<R<Map<String,Object>>> detail(@PathVariable String name, @RequestParam String itemId) {
        sessions.requireDesktop();
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(R.ok(market.detail(name,itemId)));
    }

    @GetMapping("/{name}/media/{slot}")
    public ResponseEntity<byte[]> media(@PathVariable String name, @PathVariable String slot,
        @RequestParam String itemId, @RequestParam String releaseRef) {
        sessions.requireDesktop();
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).header(HttpHeaders.CONTENT_TYPE,"image/png")
            .header("X-Content-Type-Options","nosniff").body(market.image(name,itemId,slot,releaseRef));
    }

    @GetMapping("/{name}/download")
    public ResponseEntity<byte[]> download(@PathVariable String name, @RequestParam String itemId,
        @RequestParam String version, @RequestParam String releaseRef) {
        sessions.requireDesktop();
        var result=market.download(name,itemId,version,releaseRef);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).header(HttpHeaders.CONTENT_TYPE,"application/zip")
            .header(HttpHeaders.CONTENT_DISPOSITION,"attachment; filename="+name+".zip")
            .header("X-DasWork-Release",result.releaseRef()).header("X-DasWork-Sha256",result.digest())
            .body(result.bytes());
    }
}
