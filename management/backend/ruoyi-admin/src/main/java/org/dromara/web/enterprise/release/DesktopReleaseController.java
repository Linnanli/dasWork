package org.dromara.web.enterprise.release;

import cn.dev33.satoken.annotation.SaIgnore;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.dromara.web.enterprise.EnterpriseException;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.core.io.Resource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.io.IOException;
import java.util.UUID;

/** The enterprise filter admits public reads and separately authenticates CI before it sends files. */
@SaIgnore
@RestController
@RequiredArgsConstructor
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public class DesktopReleaseController {
    public static final String PUBLIC_PATH = "/enterprise/public/client-releases";
    public static final String PUBLISH_PATH = "/enterprise/desktop-releases";
    private final DesktopReleaseService releases;

    @GetMapping(PUBLIC_PATH)
    public ResponseEntity<DesktopReleaseService.Manifest> latest(@RequestParam(required = false) Integer major) {
        var current = releases.latest(major);
        return current == null ? ResponseEntity.noContent().build() : ResponseEntity.ok(current);
    }

    @GetMapping(PUBLIC_PATH + "/files/{id}")
    public ResponseEntity<Resource> download(@PathVariable String id) throws IOException {
        UUID uuid;
        try {
            uuid = UUID.fromString(id);
        } catch (IllegalArgumentException error) {
            throw new EnterpriseException("RELEASE_FILE_NOT_FOUND", 404, "安装包不存在");
        }
        var file = releases.download(uuid);
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_OCTET_STREAM)
            .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(file.fileName()).build().toString())
            .body(file.resource());
    }

    @PutMapping(path = PUBLISH_PATH + "/assets/{sha256}", consumes = MediaType.APPLICATION_OCTET_STREAM_VALUE)
    public ResponseEntity<Void> upload(@PathVariable String sha256, HttpServletRequest request) throws IOException {
        releases.upload(sha256, request.getContentLengthLong(), request.getInputStream());
        return ResponseEntity.noContent().build();
    }

    @PostMapping(path = PUBLISH_PATH, consumes = MediaType.APPLICATION_JSON_VALUE)
    public DesktopReleaseService.Manifest publish(@RequestBody DesktopReleaseService.PublishRequest manifest) throws IOException {
        return releases.publish(manifest);
    }
}
