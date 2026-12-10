package org.dromara.web.enterprise.model;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.util.Set;

/** Read-only, current NORMAL Desktop session. No caller-selected user or execution permission. */
@SaIgnore
@RestController
@RequestMapping("/desktop/ai/models")
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class DesktopModelCatalogController {
    private final DesktopModelCatalogService catalog;
    public DesktopModelCatalogController(DesktopModelCatalogService catalog){this.catalog=catalog;}
    @GetMapping public R<DesktopModelCatalogService.SessionCatalog> current(){AiJson.query(Set.of());return R.ok(catalog.current());}
}
