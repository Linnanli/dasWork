"""Tag budget source export and final runtime identity checks."""
import importlib.util
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest


BUNDLE = Path(__file__).resolve().parent
REFERENCE = BUNDLE.parents[2] / 'reference-projects/litellm'
MANIFEST = json.loads((BUNDLE / 'manifest.json').read_text())
SPEC = importlib.util.spec_from_file_location('runtime_verify', BUNDLE.parent / 'verify-runtime.py')
verify = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(verify)


class TagBudgetPatchTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.source = self.root / 'source'
        self.bundle = self.root / 'runtime'
        self.bundle.mkdir()
        self.schema = self.bundle / MANIFEST['schemaFile']
        shutil.copyfile(BUNDLE / self.schema.name, self.schema)
        shutil.copyfile(BUNDLE / 'manifest.json', self.bundle / 'tag-budget-manifest.json')
        for item in MANIFEST['files']:
            if item['sourceSha256'] is not None:
                target = self.source / item['path']
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(subprocess.check_output(['git', '-C', str(REFERENCE), 'show',
                    MANIFEST['sourceCommit'] + ':' + item['path']]))

    def apply(self):
        return subprocess.run([sys.executable, str(BUNDLE / 'apply-patch.py'), str(self.source)],
                              capture_output=True, text=True)

    def verify(self):
        return verify.verify_tag_budget(self.bundle, self.source, MANIFEST['sourceCommit'])

    def test_wheel_module_and_schema_drift_are_rejected(self):
        result = self.apply()
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertEqual(self.verify()['tagBudgetSources'],
                         {item['path']: item['patchedSha256'] for item in MANIFEST['files']})
        source = self.source / MANIFEST['files'][0]['path']
        original = source.read_bytes()
        source.write_bytes(original + b'\n# injected drift\n')
        with self.assertRaisesRegex(RuntimeError, 'Tag budget source mismatch'):
            self.verify()
        source.write_bytes(original)
        self.schema.write_text('CREATE TABLE wrong_version (id int);\n')
        with self.assertRaisesRegex(RuntimeError, 'Tag budget schema content mismatch'):
            self.verify()

    def test_drift_prevents_any_source_write(self):
        target = self.source / next(item['path'] for item in MANIFEST['files'] if item['sourceSha256'])
        target.write_bytes(target.read_bytes() + b'\n# injected drift\n')
        previous = {path: path.read_bytes() for path in self.source.rglob('*.py')}
        result = self.apply()
        self.assertNotEqual(0, result.returncode)
        self.assertIn('Tag budget source mismatch', result.stderr)
        self.assertEqual(previous, {path: path.read_bytes() for path in self.source.rglob('*.py')})

    def test_default_runtime_has_no_tag_budget_bundle(self):
        (self.bundle / 'tag-budget-manifest.json').unlink()
        with self.assertRaisesRegex(RuntimeError, 'Tag budget schema has no runtime manifest'):
            self.verify()
        self.schema.unlink()
        self.assertEqual({}, self.verify())
