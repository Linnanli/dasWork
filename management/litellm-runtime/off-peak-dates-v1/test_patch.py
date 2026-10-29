"""Fixed-source patch and installed-module identity checks; no model calls."""
import hashlib
import importlib.util
import json
from pathlib import Path
import subprocess
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

BUNDLE = Path(__file__).resolve().parent
REPO = BUNDLE.parents[2]
MANIFEST = json.loads((BUNDLE / 'manifest.json').read_text())
spec = importlib.util.spec_from_file_location('runtime_verify', BUNDLE.parent / 'verify-runtime.py')
verify = importlib.util.module_from_spec(spec)
spec.loader.exec_module(verify)


class PatchTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.snapshot = Path(self.temp.name).resolve()
        for item in MANIFEST['files']:
            target = self.snapshot / item['path']
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(subprocess.check_output(['git', '-C', str(REPO / 'reference-projects/litellm'),
                'show', MANIFEST['sourceCommit'] + ':' + item['path']]))

    def apply(self):
        return subprocess.run(['python3', str(BUNDLE / 'apply-patches.py'), str(self.snapshot)],
                              text=True, capture_output=True)

    def hashes(self):
        return {i['path']: hashlib.sha256((self.snapshot / i['path']).read_bytes()).hexdigest()
                for i in MANIFEST['files']}

    def test_apply_exact_snapshot_then_idempotently_confirm(self):
        result = self.apply()
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertEqual('APPLIED', json.loads(result.stdout)['status'])
        self.assertEqual({i['path']: i['patchedSha256'] for i in MANIFEST['files']}, self.hashes())
        result = self.apply()
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertEqual('ALREADY_APPLIED', json.loads(result.stdout)['status'])

    def test_source_drift_does_not_partially_apply(self):
        target = self.snapshot / MANIFEST['files'][1]['path']
        target.write_text(target.read_text() + '\n# unexpected source drift\n')
        before = self.hashes()
        self.assertNotEqual(0, self.apply().returncode)
        self.assertEqual(before, self.hashes())

    def test_git_checkout_is_never_modified(self):
        (self.snapshot / '.git').mkdir()
        before = self.hashes()
        self.assertNotEqual(0, self.apply().returncode)
        self.assertEqual(before, self.hashes())

    def test_partial_patch_is_rejected(self):
        original = (self.snapshot / MANIFEST['files'][0]['path']).read_bytes()
        self.assertEqual(0, self.apply().returncode)
        (self.snapshot / MANIFEST['files'][0]['path']).write_bytes(original)
        before = self.hashes()
        self.assertNotEqual(0, self.apply().returncode)
        self.assertEqual(before, self.hashes())

    def test_runtime_checks_every_installed_patch_module(self):
        self.assertEqual(0, self.apply().returncode)
        def module(name):
            return SimpleNamespace(__file__=str(self.snapshot / (name.replace('.', '/') + '.py')))
        with patch.object(verify.importlib, 'import_module', side_effect=module):
            self.assertEqual(self.hashes(), verify.verify_patch_modules(MANIFEST, MANIFEST['patchId'], self.snapshot))
            target = self.snapshot / MANIFEST['files'][1]['path']
            target.write_text(target.read_text() + '\n# runtime drift\n')
            with self.assertRaisesRegex(RuntimeError, 'Installed integration source mismatch'):
                verify.verify_patch_modules(MANIFEST, MANIFEST['patchId'], self.snapshot)

    def test_external_module_and_duplicate_manifest_entry_are_rejected(self):
        with patch.object(verify.importlib, 'import_module', return_value=SimpleNamespace(__file__='/tmp/outside.py')):
            with self.assertRaisesRegex(RuntimeError, 'outside the installed runtime'):
                verify.verify_patch_modules(MANIFEST, MANIFEST['patchId'], self.snapshot)
        duplicate = MANIFEST | {'files': MANIFEST['files'] + [MANIFEST['files'][0]]}
        with self.assertRaisesRegex(RuntimeError, 'Unsupported integration source manifest'):
            verify.verify_patch_modules(duplicate, MANIFEST['patchId'], self.snapshot)


if __name__ == '__main__':
    unittest.main()
