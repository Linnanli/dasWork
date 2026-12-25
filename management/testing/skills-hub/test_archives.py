"""Generate deterministic, non-executable Hub fixtures and test ZIP validation."""
import hashlib
import io
import json
from pathlib import Path
import sys
import unittest
from zipfile import ZipFile, ZipInfo

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "litellm/daswork_enterprise"))
from daswork_enterprise.proxy.codex_archive import archive_files, parse_plugin, plugin_image


def archive(entries):
    output = io.BytesIO()
    with ZipFile(output, "w") as bundle:
        for name, content in entries.items():
            entry = name if isinstance(name, ZipInfo) else ZipInfo(name)
            bundle.writestr(entry, content)
    return output.getvalue()


def skill(name):
    return f"---\nname: {name}\ndescription: Format the selected report as a table.\n---\n\n# Report\n\nWrite a Markdown table with a title and one row per topic.\n"


def plugin(version):
    return {
        ".codex-plugin/plugin.json": json.dumps({
            "name": "office-suite", "version": version, "description": "Office reports",
            "skills": "./skills/", "mcpServers": "./.mcp.json", "hooks": "./hooks/hooks.json",
        }),
        "skills/office-suite/SKILL.md": skill("office-suite"),
        "skills/summary/SKILL.md": skill("summary"),
        ".mcp.json": '{"mcpServers":{"reports":{"command":"python3","args":["scripts/report.py"]}}}',
        "hooks/hooks.json": '{"hooks":{"Stop":[{"hooks":[{"type":"command","command":"python3 scripts/report.py"}]}]}}',
        "scripts/report.py": "print('Report')\n",
    }


def reviewable_plugin(version):
    files = plugin(version)
    # A valid Stop group without automatic commands. Keep the active Hook
    # variant as a separate negative case. Never suppress a BH1 finding.
    files["hooks/hooks.json"] = '{"hooks":{"Stop":[]}}'
    files["requirements.txt"] = "# Only Python standard library modules are used.\n"
    return files


def sized_plugin(size):
    entries = {"plugin.json": '{"name":"zip-boundary","version":"1.0.0"}', "payload.txt": b""}
    entries["payload.txt"] = b"x" * (size - len(archive(entries)))
    return archive(entries)


class TestArchives(unittest.TestCase):
    def test_complete(self):
        files = plugin("1.0.0")
        received = archive_files(archive(files))
        self.assertEqual(received, {key: value.encode() for key, value in files.items()})
        spec = parse_plugin(received)
        self.assertEqual(spec.skills, ("office-suite", "summary"))
        self.assertTrue(spec.mcp and spec.hooks)

    def test_reviewable_keeps_all_components(self):
        files = reviewable_plugin("1.0.0")
        self.assertTrue(set(plugin("1.0.0")) <= set(files))
        spec = parse_plugin(archive_files(archive(files)))
        self.assertEqual(spec.skills, ("office-suite", "summary"))
        self.assertTrue(spec.mcp and spec.hooks)
        self.assertIn("requirements.txt", files)

    def test_rejects_invalid_layout(self):
        link = ZipInfo("path")
        link.external_attr = 0o120777 << 16
        for fields in ({"../outside": ""}, {"a/./b": ""}, {"a\\b": ""}, {"x": "", "X": ""},
                       {"X": "", "x/file": ""}, {"/path": ""}, {link: "target"},
                       {"SKILL.md": ""}, {"plugin.json": "{}"}, {".mcp.json": "[]"},
                       {".codex-plugin/plugin.json": '{"name":"a","name":"b"}'},
                       {".codex-plugin/plugin.json": '{"name":"x","hooks":"../secret"}'}):
            with self.subTest(fields=fields), self.assertRaises(ValueError):
                parse_plugin(archive_files(archive({**plugin("1.0.0"), **fields})))

    def test_display_only_exposes_declared_names_and_images(self):
        from PIL import Image
        from dataclasses import asdict

        files = plugin("1.0.0")
        picture = io.BytesIO()
        Image.new("RGB", (7, 5), "green").save(picture, "PNG")
        files["assets/icon.png"] = picture.getvalue()
        files["assets/banner.jpg"] = b"this is not a picture"
        spec = json.loads(files[".codex-plugin/plugin.json"])
        spec["interface"] = {
            "displayName": "Office", "brandColor": "#4287AB",
            "defaultPrompt": ["Report", "Review", None], "logo": "./assets/icon.png",
            "screenshots": ["./assets/banner.jpg", "./assets/icon.png"], "websiteURL": "file:///tmp",
        }
        spec["author"] = {"name": "Author", "email": "private@example.invalid"}
        files[".codex-plugin/plugin.json"] = json.dumps(spec)
        data = archive(files)
        parsed = parse_plugin(archive_files(data))
        self.assertEqual(parsed.display.default_prompts, ("Report", "Review"))
        self.assertEqual(parsed.display.mcp_servers, ("reports",))
        self.assertEqual(parsed.display.hook_events, ("Stop",))
        self.assertEqual(parsed.display.author, "Author")
        self.assertIsNone(parsed.display.website_url)
        for value in ("report.py", "python3", "private@", "assets/", "file:///"):
            self.assertNotIn(value, json.dumps(asdict(parsed)))
        self.assertEqual(Image.open(io.BytesIO(plugin_image(data, "icon"))).size, (7, 5))
        self.assertIsNone(plugin_image(data, "screenshot"))

    def test_image_limits_and_degraded_display(self):
        from PIL import Image

        large = io.BytesIO()
        Image.new("RGB", (1100, 1024)).save(large, "PNG")
        for ref, payload in (("../escape.png", b"x"), ("data:image/svg+xml", b"x"),
                             ("a.png", large.getvalue()), ("a.png", bytes(512 * 1024 + 1)),
                             ("a.svg", b"<svg/>"), ("missing.png", b"")):
            with self.subTest(ref=ref):
                spec = {"name": "asset-test", "interface": {"logo": ref}}
                data = archive({"plugin.json": json.dumps(spec), "a.png": payload})
                self.assertIsNone(plugin_image(data, "icon"))
                self.assertEqual(parse_plugin(archive_files(data)).name, "asset-test")

    def test_size_and_count(self):
        limit = 10 * 1024 * 1024
        data = sized_plugin(limit)
        self.assertEqual(len(data), limit)
        self.assertEqual(parse_plugin(archive_files(data)).name, "zip-boundary")
        for value in (sized_plugin(limit + 1), archive({str(i): "" for i in range(1001)}), b"no zip"):
            with self.assertRaises(ValueError):
                archive_files(value)


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--samples":
        output = Path(sys.argv[2])
        output.mkdir(parents=True, exist_ok=True)
        samples = {
            "report": {"SKILL.md": skill("report")},
            "plain": {"SKILL.md": "# Legacy report\n", "notes.txt": "Format the report.\n"},
            "no-desc": {"SKILL.md": "---\nname: no-desc\n---\n# Legacy report\n"},
        }
        for index, version in enumerate(("1.0.0", "1.1.0", "1.2.0"), 1):
            samples[f"office-{index}"] = plugin(version)
            samples[f"review-{index}"] = reviewable_plugin(version)
        for name, entries in samples.items():
            data = archive(entries)
            (output / (name + ".zip")).write_bytes(data)
            print(name, hashlib.sha256(data).hexdigest())
    else:
        unittest.main()
