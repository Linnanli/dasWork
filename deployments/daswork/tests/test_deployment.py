"""Launcher safety and real Compose assembly checks; no service is started."""
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

SOURCE = Path(__file__).resolve().parents[1] / 'scripts/deploy.py'
spec = importlib.util.spec_from_file_location('deployment', SOURCE)
deployment = importlib.util.module_from_spec(spec)
spec.loader.exec_module(deployment)


class ConfigurationTest(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.root = Path(self.directory.name)
        self.env = self.root / 'deployment.env'
        self.selection = patch.object(deployment, 'ENV_FILE', self.env)
        self.selection.start()
        self.addCleanup(self.selection.stop)
        self.addCleanup(self.directory.cleanup)

    def write(self, text, mode=0o600):
        self.env.write_text(text)
        self.env.chmod(mode)

    def test_old_projects_cannot_be_adopted(self):
        for project in ['dascowork-management', 'dascowork-enterprise', 'daswork-management', 'daswork-enterprise']:
            with self.subTest(project=project):
                self.write('DASWORK_PROJECT=' + project + '\n')
                with self.assertRaisesRegex(RuntimeError, '旧业务项目'):
                    deployment.load_config()

    def test_public_config_and_symlinks_are_refused(self):
        self.write('DASWORK_PROJECT=daswork\n', 0o644)
        with self.assertRaisesRegex(RuntimeError, '0600'):
            deployment.load_config()
        self.env.rename(self.root / 'target')
        self.env.symlink_to(self.root / 'target')
        with self.assertRaisesRegex(RuntimeError, '普通文件'):
            deployment.load_config()
        result = subprocess.run([sys.executable, str(SOURCE), 'init'],
            env={**os.environ, 'DASWORK_ENV_FILE': str(self.env)}, text=True, capture_output=True)
        self.assertEqual(result.returncode, 1)
        self.assertIn('普通文件', result.stderr)

    def test_duplicate_fields_and_invalid_restart_are_refused(self):
        for text in ['DASWORK_PROJECT=a\nDASWORK_PROJECT=b\n', 'DASWORK_RESTART_POLICY=always\n']:
            self.write(text)
            with self.assertRaises(RuntimeError):
                deployment.load_config()

    def test_host_settings_do_not_replace_deployment_secrets(self):
        with patch.dict(os.environ, {'COMPOSE_FILE': '/wrong', 'ENTERPRISE_JWT_SECRET': 'wrong', 'DASWORK_PROJECT': 'wrong'}):
            env = deployment.environment({'DASWORK_PROJECT': 'owned', 'ENTERPRISE_JWT_SECRET': 'selected'})
        self.assertNotIn('COMPOSE_FILE', env)
        self.assertEqual(env['DASWORK_PROJECT'], 'owned')
        self.assertEqual(env['ENTERPRISE_JWT_SECRET'], 'selected')

    def test_init_is_idempotent_and_separates_tls_roles(self):
        deployment.initialize()
        original = self.env.read_bytes()
        deployment.initialize()
        self.assertEqual(self.env.read_bytes(), original)
        self.assertEqual(self.env.stat().st_mode & 0o777, 0o600)
        backend = self.root / 'tls/backend'
        native = self.root / 'tls/native'
        self.assertEqual({p.name for p in backend.iterdir()}, {'admin-trust.p12', 'control-server.p12', 'control-trust.p12'})
        self.assertNotIn('ca.key', {p.name for p in native.iterdir()})
        self.assertNotIn('worker.key', {p.name for p in backend.iterdir()})
        values = deployment.load_config()
        self.assertFalse(values['LITELLM_LICENSE'])
        self.assertNotIn('MOCK', self.env.read_text())
        self.assertEqual(values['ENTERPRISE_NATIVE_ADMIN_ORIGIN'], 'https://litellm:4000')
        subprocess.run(['openssl', 'verify', '-CAfile', str(native / 'ca.crt'),
            '-verify_hostname', 'litellm', str(native / 'native.crt')], check=True, capture_output=True)

    def test_safe_commands_refuse_volume_deletion_and_secret_dump(self):
        self.write('DASWORK_PROJECT=owned\n')
        for args in [['down', '--volumes'], ['compose', 'config'], ['up', '--build'], ['recover-admin', '--account', 'test.admin']]:
            with self.subTest(args=args), patch('sys.argv', ['daswork', *args]), patch.object(deployment, 'compose') as compose:
                with self.assertRaises(RuntimeError):
                    deployment.main()
                compose.assert_not_called()

    def test_recovery_removes_temporary_ports_even_when_cli_fails(self):
        recovery_spec = importlib.util.spec_from_file_location('recovery', SOURCE.parent / 'recovery.py')
        recovery = importlib.util.module_from_spec(recovery_spec)
        recovery_spec.loader.exec_module(recovery)
        calls = []
        def invoke(args, **kwargs):
            calls.append(args)
            if 'recover-admin' in args:
                raise subprocess.CalledProcessError(1, args)
            return subprocess.CompletedProcess(args, 0, stdout='127.0.0.1:12345\n')
        values = {'DASWORK_PROJECT': 'owned', 'ENTERPRISE_JWT_SECRET': 'fixture'}
        with patch.dict(sys.modules, {'deploy': deployment}), patch.object(recovery.subprocess, 'run', side_effect=invoke):
            with self.assertRaises(subprocess.CalledProcessError):
                recovery.recover(values, ['--account', 'test.admin'])
        self.assertIn('ports.json', ' '.join(calls[0]))
        self.assertNotIn('ports.json', ' '.join(calls[-1]))
        self.assertEqual(calls[-1][-3:], ['postgres', 'redis', 'delivery-redis'])
        self.assertFalse(list(self.root.glob('recovery-*')))


@unittest.skipUnless(os.environ.get('DASWORK_COMPOSE_TEST') == '1', 'Explicit Docker Compose config check')
class ComposeTest(unittest.TestCase):
    def setUp(self):
        # Deliberately use throwaway values, never read an actual deployment secret file.
        self.values = {'DASWORK_SOURCE_ROOT': str(deployment.REPOSITORY), 'DASWORK_PROJECT': 'daswork-config-test',
            **{key: 'fixture-only' for key in ['ENTERPRISE_POSTGRES_PASSWORD', 'ENTERPRISE_REDIS_PASSWORD',
                'ENTERPRISE_DELIVERY_REDIS_PASSWORD', 'ENTERPRISE_JWT_SECRET', 'ENTERPRISE_DELIVERY_KEY']}}
        self.env = deployment.environment(self.values)

    def config(self, *overlays):
        root = deployment.REPOSITORY
        project_dir = root / 'management/testing' if overlays else deployment.DEPLOYMENT
        files = [deployment.DEPLOYMENT / 'compose.yaml', *overlays]
        result = subprocess.run(['docker', 'compose', '--env-file', '/dev/null', '--project-directory', str(project_dir),
            '--project-name', self.values['DASWORK_PROJECT'], *[arg for f in files for arg in ['-f', str(f)]],
            'config', '--format', 'json'], check=True, env=self.env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        return json.loads(result.stdout)

    def test_default_is_seven_services_with_private_stores(self):
        config = self.config()
        self.assertEqual(set(config['services']), {'postgres', 'redis', 'delivery-redis', 'litellm-postgres', 'backend', 'frontend', 'litellm'})
        for name, service in config['services'].items():
            self.assertNotIn('build', service)
            self.assertEqual(service['restart'], 'no')
            self.assertFalse(any(k.startswith(('TEST_', 'DASWORK_NATIVE_CONTRACT_MOCK')) for k in service.get('environment', {})))
            if name not in ['frontend', 'litellm']:
                self.assertFalse(service.get('ports'))
        self.assertTrue(all(v['name'].startswith('daswork-config-test_') for v in config['volumes'].values()))
        self.assertEqual(config['services']['litellm']['command'].count('1'), 1)
        self.assertIn('@litellm-postgres:5432/', config['services']['litellm']['environment']['DATABASE_URL'])
        self.assertIn('litellm', config['services']['backend']['depends_on'])
        native = config['services']['litellm']
        self.assertIn('redis', native['depends_on'])
        self.assertEqual(native['environment']['DASWORK_NATIVE_REDIS_PASSWORD'], self.values['ENTERPRISE_REDIS_PASSWORD'])
        database_mount = config['services']['litellm-postgres']['volumes'][0]
        self.assertEqual(database_mount['source'], 'native-postgres-data')
        self.assertEqual(config['volumes']['native-postgres-data']['name'], 'daswork-config-test_native-postgres-data')
        self.assertIn('native-management', config['services']['litellm']['networks']['default']['aliases'])

    def test_litellm_fixture_uses_renamed_services(self):
        self.env.update(MANAGEMENT_TEST_RUN_ID='abcdef12', TEST_SERVICE_PASSWORD='fixture', TEST_JWT_SECRET='fixture',
            TEST_DELIVERY_KEY='fixture', TEST_COMMAND_KEY_ID='fixture', TEST_COMMAND_KEYS='fixture',
            TEST_NATIVE_TLS_ROOT='/tmp/daswork-config-test', TEST_NATIVE_MASTER_KEY='fixture',
            TEST_NATIVE_SALT_KEY='fixture', TEST_NATIVE_MANAGEMENT_JSON='{}', TEST_NATIVE_CERTIFICATE_SHA256='a' * 64)
        root = deployment.REPOSITORY / 'management/testing'
        config = self.config(root / 'compose.yml', root / 'compose.native-management.yml',
            root / 'compose.native-health.yml', root / 'compose.native-session.yml')
        self.assertEqual(set(config['services']), {'postgres', 'redis', 'delivery-redis', 'litellm-postgres', 'backend', 'frontend', 'litellm'})
        self.assertIn('@litellm-postgres:5432/', config['services']['litellm']['environment']['DATABASE_URL'])

    def test_management_fixture_uses_product_base_and_owned_paths(self):
        self.env.update(MANAGEMENT_TEST_RUN_ID='abcdef12', TEST_SERVICE_PASSWORD='fixture', TEST_JWT_SECRET='fixture',
            TEST_DELIVERY_KEY='fixture', TEST_COMMAND_KEY_ID='fixture', TEST_COMMAND_KEYS='fixture')
        config = self.config(deployment.REPOSITORY / 'management/testing/compose.yml')
        self.assertEqual(set(config['services']), {'postgres', 'redis', 'delivery-redis', 'backend', 'frontend'})
        backend = config['services']['backend']
        self.assertFalse(backend.get('volumes'))
        self.assertEqual(backend['build']['context'], str(deployment.REPOSITORY / 'management'))
        self.assertTrue(all(port['host_ip'] == '127.0.0.1' and not port.get('published') for port in backend['ports']))
        for mount in config['services']['postgres']['volumes']:
            if mount['type'] == 'bind':
                self.assertTrue(Path(mount['source']).exists())


if __name__ == '__main__':
    unittest.main()
