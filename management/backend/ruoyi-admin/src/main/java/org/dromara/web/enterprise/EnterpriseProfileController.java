package org.dromara.web.enterprise;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.system.controller.system.SysOssController.SysOssUploadVo;
import org.dromara.system.service.ISysOssService;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import javax.imageio.ImageIO;
import java.io.IOException;

/** Reuses template OSS storage while limiting personal uploads to small raster avatars. */
@SaIgnore
@RestController
@RequestMapping("/enterprise/profile")
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public class EnterpriseProfileController {
    private final EnterpriseSessions sessions;
    private final ISysOssService oss;
    public EnterpriseProfileController(EnterpriseSessions sessions, ISysOssService oss) { this.sessions = sessions; this.oss = oss; }

    @PostMapping("/avatar")
    public R<SysOssUploadVo> avatar(@RequestPart("file") MultipartFile file) throws IOException {
        EnterpriseActor actor = sessions.requireActor();
        if (!EnterpriseActor.NORMAL.equals(actor.purpose())) throw new EnterpriseException("FORBIDDEN", 403, "请先完成改密");
        if (file.isEmpty() || file.getSize() > 5 * 1024 * 1024) throw new EnterpriseException("VALIDATION_ERROR", "头像不得超过5 MiB");
        try (var input = ImageIO.createImageInputStream(file.getInputStream())) {
            var readers = ImageIO.getImageReaders(input);
            if (!readers.hasNext()) throw new EnterpriseException("VALIDATION_ERROR", "头像必须为PNG或JPEG图片");
            var reader = readers.next();
            try {
                if (!java.util.Set.of("png", "jpeg", "jpg").contains(reader.getFormatName().toLowerCase(java.util.Locale.ROOT))) throw new EnterpriseException("VALIDATION_ERROR", "头像必须为PNG或JPEG图片");
                reader.setInput(input);
                if (reader.getWidth(0) > 4096 || reader.getHeight(0) > 4096) throw new EnterpriseException("VALIDATION_ERROR", "头像尺寸不得超过4096像素");
            } finally { reader.dispose(); }
        }
        var result = oss.upload(file, null);
        return R.ok(new SysOssUploadVo(result.getUrl(), result.getOriginalName(), result.getOssId().toString()));
    }
}
