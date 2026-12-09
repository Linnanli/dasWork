package org.dromara.web.enterprise.release;

import org.dromara.common.json.utils.JsonUtils;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.core.io.FileSystemResource;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.DigestInputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;

/** Stores checked installer bytes privately and makes a whole version visible in one commit. */
@Service
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public class DesktopReleaseService {
    private static final long MAX_INSTALLER_BYTES = 1024L * 1024 * 1024;
    private static final Pattern VERSION = Pattern.compile("(0|[1-9][0-9]{0,8})(\\.(0|[1-9][0-9]{0,8})){2}");
    private static final Pattern SHA256 = Pattern.compile("[a-f0-9]{64}");
    private static final Pattern SOURCE_SHA = Pattern.compile("[a-f0-9]{40}");
    private static final Pattern REPOSITORY = Pattern.compile("[\\w.-]{1,100}/[\\w.-]{1,100}");
    private static final Pattern BRANCH = Pattern.compile("main|release/[^/\\s]{1,100}");
    private static final Pattern CONNECTION = Pattern.compile("--dw1~[A-Za-z0-9_.-]+~[A-Za-z0-9_-]{86}");
    private static final String SELECT_RELEASE = """
        select version, description, source_repository, source_branch, source_sha, build_run_id,
            published_at, assets from enterprise_desktop_release
        """;
    private static final String LATEST = "order by string_to_array(version, '.')::int[] desc limit 1";
    private static final List<Target> TARGETS = List.of(
        new Target("macos", "x64", "pkg", "-x64.pkg"),
        new Target("macos", "arm64", "pkg", "-arm64.pkg"),
        new Target("windows", "x64", "exe", "-x64-setup.exe"),
        new Target("linux", "x64", "appimage", "-x86_64.AppImage"),
        new Target("linux", "x64", "deb", "-amd64.deb"),
        new Target("linux", "x64", "snap", "-amd64.snap"));

    private final EnterpriseStore store;
    private final Path directory;

    public DesktopReleaseService(EnterpriseStore store,
                                 @Value("${enterprise.desktop-release.directory:./desktop-releases}") String directory) {
        this.store = store;
        this.directory = Path.of(directory).toAbsolutePath().normalize();
    }

    public Manifest latest(Integer major) {
        List<StoredRelease> releases = major == null
            ? releases(SELECT_RELEASE + LATEST)
            : releases(SELECT_RELEASE + "where split_part(version, '.', 1) = ? " + LATEST, major.toString());
        return releases.isEmpty() ? null : releases.getFirst().manifest();
    }

    public Download download(UUID id) throws IOException {
        var rows = store.jdbc().queryForList("""
            select asset.value::text from enterprise_desktop_release,
                lateral jsonb_array_elements(assets) as asset(value)
            where asset.value ->> 'id' = ?
            """, String.class, id.toString());
        if (rows.isEmpty()) throw new EnterpriseException("RELEASE_FILE_NOT_FOUND", 404, "安装包不存在");
        Asset asset = JsonUtils.parseObject(rows.getFirst(), Asset.class);
        return new Download(asset.fileName(), new FileSystemResource(checkFile(asset)));
    }

    public void upload(String hash, long length, InputStream input) throws IOException {
        if (!matches(SHA256, hash) || length <= 0 || length > MAX_INSTALLER_BYTES) {
            throw new EnterpriseException("RELEASE_FILE_INVALID", 400, "请提供安装包摘要及有效的 Content-Length");
        }
        Files.createDirectories(directory);
        Path temporary = Files.createTempFile(directory, ".upload-", ".tmp");
        try {
            MessageDigest digest = sha256();
            try (var source = new DigestInputStream(input, digest); var output = Files.newOutputStream(temporary)) {
                if (source.transferTo(output) != length || !hash.equals(HexFormat.of().formatHex(digest.digest()))) {
                    throw new EnterpriseException("RELEASE_CHECKSUM_MISMATCH", 422, "安装包大小或 SHA-256 不匹配");
                }
            }
            // A matching digest makes concurrent uploads of this path equivalent.
            Files.move(temporary, directory.resolve(hash), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        } finally {
            Files.deleteIfExists(temporary);
        }
    }

    public Manifest publish(PublishRequest request) throws IOException {
        if (!matches(VERSION, request.version()) || !matches(REPOSITORY, request.sourceRepository())
            || !matches(BRANCH, request.sourceBranch()) || !matches(SOURCE_SHA, request.sourceSha())
            || request.description() == null || request.description().length() > 4000
            || request.buildRunId() <= 0 || request.publishRunId() <= 0
            || request.connection() == null || request.connection().length() > 240
            || !matches(CONNECTION, request.connection()) || request.assets() == null
            || request.assets().size() != TARGETS.size()) {
            throw invalidManifest();
        }
        Map<String, AssetInput> byName = new HashMap<>();
        for (AssetInput input : request.assets()) {
            if (input == null || !matches(SHA256, input.sha256()) || input.sizeBytes() <= 0
                || input.sizeBytes() > MAX_INSTALLER_BYTES || byName.put(input.fileName(), input) != null) {
                throw invalidManifest();
            }
        }
        List<Asset> assets = TARGETS.stream().map(target -> asset(request, target, byName)).toList();
        for (Asset asset : assets) checkFile(asset);

        return store.tx(() -> {
            store.jdbc().queryForList("select pg_advisory_xact_lock(hashtext('enterprise_desktop_release'))");
            var existing = releases(SELECT_RELEASE + "where version = ?", request.version());
            if (!existing.isEmpty()) {
                StoredRelease saved = existing.getFirst();
                if (saved.buildRunId() == request.buildRunId()
                    && saved.sourceSha().equals(request.sourceSha())
                    && saved.sourceRepository().equals(request.sourceRepository())
                    && saved.sourceBranch().equals(request.sourceBranch())
                    && saved.manifest().description().equals(request.description())
                    && saved.manifest().assets().equals(assets)) return saved.manifest();
                throw new EnterpriseException("RELEASE_VERSION_EXISTS", 409, "该版本已关联其他发布内容");
            }
            Manifest current = latest(null);
            if (current != null && Arrays.compare(versionParts(request.version()), versionParts(current.version())) <= 0) {
                throw new EnterpriseException("RELEASE_VERSION_TOO_OLD", 409, "新的发布版本必须高于当前版本");
            }
            return store.jdbc().queryForObject("""
                insert into enterprise_desktop_release
                    (version, description, source_repository, source_branch, source_sha, build_run_id, publish_run_id, assets)
                values (?, ?, ?, ?, ?, ?, ?, cast(? as jsonb))
                returning published_at
                """, (result, row) -> new Manifest(request.version(), result.getTimestamp(1).toInstant().toString(),
                    request.description(), assets), request.version(), request.description(), request.sourceRepository(),
                request.sourceBranch(), request.sourceSha(), request.buildRunId(), request.publishRunId(),
                JsonUtils.toJsonString(assets));
        });
    }

    private static Asset asset(PublishRequest request, Target target, Map<String, AssetInput> byName) {
        AssetInput input = byName.get("daswork-" + request.version() + target.suffix());
        if (input == null) throw invalidManifest();
        int extension = input.fileName().lastIndexOf('.');
        String downloadName = input.fileName().substring(0, extension) + request.connection() + input.fileName().substring(extension);
        if (downloadName.length() > 240) throw invalidManifest();
        UUID id = UUID.nameUUIDFromBytes((downloadName + "\n" + input.sha256()).getBytes(StandardCharsets.UTF_8));
        return new Asset(id, target.platform(), target.arch(), target.format(), downloadName, input.sizeBytes(), input.sha256());
    }

    private Path checkFile(Asset asset) throws IOException {
        Path file = directory.resolve(asset.sha256());
        if (!Files.isRegularFile(file) || Files.size(file) != asset.sizeBytes()) {
            throw new EnterpriseException("RELEASE_ASSET_UNAVAILABLE", 409, "安装包未上传或大小不匹配");
        }
        return file;
    }

    private List<StoredRelease> releases(String sql, Object... args) {
        return store.jdbc().query(sql, (result, row) -> new StoredRelease(result.getString("source_repository"),
            result.getString("source_branch"), result.getString("source_sha"), result.getLong("build_run_id"),
            new Manifest(result.getString("version"), result.getTimestamp("published_at").toInstant().toString(),
                result.getString("description"), JsonUtils.parseArray(result.getString("assets"), Asset.class))), args);
    }

    private static int[] versionParts(String version) {
        return Arrays.stream(version.split("\\.")).mapToInt(Integer::parseInt).toArray();
    }

    private static boolean matches(Pattern pattern, String value) {
        return value != null && pattern.matcher(value).matches();
    }

    private static MessageDigest sha256() {
        try {
            return MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException error) {
            throw new IllegalStateException(error);
        }
    }

    private static EnterpriseException invalidManifest() {
        return new EnterpriseException("RELEASE_MANIFEST_INVALID", 400, "发布清单必须对应同一个版本的六个正式安装包");
    }

    private record Target(String platform, String arch, String format, String suffix) {}
    private record StoredRelease(String sourceRepository, String sourceBranch, String sourceSha, long buildRunId,
                                 Manifest manifest) {}

    public record AssetInput(String fileName, String sha256, long sizeBytes) {}
    public record PublishRequest(String version, String description, String sourceRepository, String sourceBranch,
                                 String sourceSha, long buildRunId, long publishRunId, String connection,
                                 List<AssetInput> assets) {}
    public record Asset(UUID id, String platform, String arch, String format, String fileName, long sizeBytes,
                        String sha256) {}
    public record Manifest(String version, String publishedAt, String description, List<Asset> assets) {}
    public record Download(String fileName, FileSystemResource resource) {}
}
