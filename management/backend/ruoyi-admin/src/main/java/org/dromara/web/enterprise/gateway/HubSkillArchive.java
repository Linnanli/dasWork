package org.dromara.web.enterprise.gateway;

import org.apache.commons.compress.archivers.zip.ZipArchiveEntry;
import org.apache.commons.compress.archivers.zip.ZipArchiveOutputStream;
import org.apache.commons.compress.archivers.zip.ZipFile;
import org.apache.commons.compress.utils.SeekableInMemoryByteChannel;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Set;

/** The native Skill exporter requires frontmatter. Legacy uploads use a verified managed ZIP instead. */
final class HubSkillArchive {
    private static final int MIB = 1024 * 1024;

    private HubSkillArchive() {}

    private static ZipFile open(byte[] data) throws IOException {
        return ZipFile.builder().setSeekableByteChannel(new SeekableInMemoryByteChannel(data)).get();
    }

    static void checkType(byte[] data) {
        // Check only the possible Skill roots. Native upload remains responsible for validating Skill content.
        try (var zip = open(data)) {
            var entries = zip.getEntries();
            int count = 0;
            while (entries.hasMoreElements()) {
                if (++count > 1000) throw AiJson.invalid();
                String path = entries.nextElement().getName();
                if (!path.equals("SKILL.md") && !path.endsWith("/SKILL.md")) continue;
                String root = path.substring(0, path.length() - "SKILL.md".length());
                if (zip.getEntry(root + "plugin.json") != null || zip.getEntry(root + ".codex-plugin/plugin.json") != null)
                    throw AiJson.invalid();
            }
        } catch (IOException | IllegalArgumentException e) {
            throw AiJson.invalid();
        }
    }

    static byte[] unwrap(String name, byte[] data) {
        String prefix = "skills/" + name + "/";
        var bytes = new ByteArrayOutputStream();
        try (var zip = open(data); var out = new ZipArchiveOutputStream(bytes)) {
            int remaining = 50 * MIB;
            int count = 0;
            boolean manifest = false;
            var entries = zip.getEntries();
            while (entries.hasMoreElements()) {
                var entry = entries.nextElement();
                if (entry.getName().equals(".claude-plugin/plugin.json")) continue;
                if (!entry.getName().startsWith(prefix) || entry.isUnixSymlink() || ++count > 1000) throw invalid();
                String path = entry.getName().substring(prefix.length());
                if (path.contains("\\") || path.contains(":") || path.chars().anyMatch(Character::isISOControl)) throw invalid();
                for (String part : path.split("/", -1)) if (Set.of("", ".", "..").contains(part)) throw invalid();
                manifest |= path.equals("SKILL.md");
                var member = new ZipArchiveEntry(path);
                member.setUnixMode((entry.getUnixMode() & 0111) == 0 ? 0644 : 0755);
                out.putArchiveEntry(member);
                try (var input = zip.getInputStream(entry)) {
                    byte[] file = input.readNBytes(Math.min(10 * MIB, remaining) + 1);
                    if (file.length > remaining || file.length > 10 * MIB || file.length != entry.getSize()) throw invalid();
                    remaining -= file.length;
                    out.write(file);
                }
                out.closeArchiveEntry();
            }
            if (!manifest) throw invalid();
        } catch (IOException | IllegalArgumentException e) {
            throw invalid();
        }
        return bytes.toByteArray();
    }

    private static EnterpriseException invalid() {
        return new EnterpriseException("HUB_ARCHIVE_INVALID", 409, "旧版 Skill 的托管归档无效，请重新提交");
    }
}
