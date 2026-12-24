"""Generate deterministic, non-executable Hub fixtures and test ZIP validation."""
import hashlib
import io
import json
from pathlib import Path
import sys
import unittest
from zipfile import ZipFile, ZipInfo

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "litellm/daswork_enterprise"))
from daswork_enterprise.proxy.codex_archive import archive_files, parse_plugin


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
    manifest = json.loads(files[".codex-plugin/plugin.json"])
    del manifest["hooks"]
    del files["hooks/hooks.json"]
    files[".codex-plugin/plugin.json"] = json.dumps(manifest)
    return files


class TestArchives(unittest.TestCase):
    def test_complete(self):
        files = plugin("1.0.0")
        received = archive_files(archive(files))
        self.assertEqual(received, {key: value.encode() for key, value in files.items()})
        spec = parse_plugin(received)
        self.assertEqual(spec.skills, ("office-suite", "summary"))
        self.assertTrue(spec.mcp and spec.hooks)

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

    def test_size_and_count(self):
        for value in (b"a" * (10 * 1024 * 1024 + 1), archive({str(i): "" for i in range(1001)}), b"no zip"):
            with self.assertRaises(ValueError):
                archive_files(value)


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--samples":
        output = Path(sys.argv[2])
        output.mkdir(parents=True, exist_ok=True)
        samples = {"report": {"SKILL.md": skill("report")}}
        for index, version in enumerate(("1.0.0", "1.1.0", "1.2.0"), 1):
            samples[f"office-{index}"] = plugin(version)
            samples[f"review-{index}"] = reviewable_plugin(version)
        for name, entries in samples.items():
            data = archive(entries)
            (output / (name + ".zip")).write_bytes(data)
            print(name, hashlib.sha256(data).hexdigest())
    else:
        unittest.main()
