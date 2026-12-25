"""Launcher safety and real Compose assembly checks; no service is started."""
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

SOURCE = Path(__file__).resolve().parents[1] / 'scripts/deploy.py'
spec = importlib.util.spec_from_file_location('deployment', SOURCE)
deployment = importlib.util.module_from_spec(spec)
spec.loader.exec_module(deployment)
IMAGE_ID = 'sha256:' + '1' * 64
REFERENCE = deployment.NativeImage(IMAGE_ID, 'licensed-v109')
CANDIDATE = deployment.NativeImage(IMAGE_ID, 'community-v114')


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

    def test_development_script_only_accepts_no_build(self):
        script = self.root / 'scripts/start-backend.sh'
        script.parent.mkdir()
        script.write_bytes((deployment.REPOSITORY / 'scripts/start-backend.sh').read_bytes())
        launcher = self.root / 'deployments/daswork/daswork'
        launcher.parent.mkdir(parents=True)
        launcher.write_text('#!/bin/sh\necho "$@"\n')
        launcher.chmod(0o700)
        for args, expected in [([], 'up --dev'), (['--no-build'], 'up'), (['--unknown'], ''),
                               (['--no-build', '--dev'], '')]:
            with self.subTest(args=args):
                result = subprocess.run(['bash', script, *args], capture_output=True, text=True)
                self.assertEqual(result.returncode, 0 if expected else 2)
                self.assertEqual(result.stdout.strip(), expected)

    def test_old_projects_cannot_be_adopted(self):
        for project in ['dascowork-management', 'dascowork-enterprise', 'daswork-management', 'daswork-enterprise']:
            with self.subTest(project=project):
                self.write('DASWORK_PROJECT=' + project + '\n')
                with self.assertRaisesRegex(RuntimeError, '旧业务项目'):
                    deployment.load_config()

    def test_mcp_uses_desktop_inference_origin_and_one_web_callback_origin(self):
        self.write("ENTERPRISE_NATIVE_INFERENCE_BASE_URL=https://gateway.test:4443/v1\n"
                   "ENTERPRISE_MCP_PUBLIC_BASE=https://work.test/api\n")
        self.assertEqual(deployment.load_config()["ENTERPRISE_MCP_GATEWAY_ORIGIN"], "https://gateway.test:4443")
        for invalid in ("http://work.test", "https://work.test,another.test", "https://*.test", "https://host.test/?x=1"):
            with self.subTest(origin=invalid):
                self.write("ENTERPRISE_NATIVE_INFERENCE_BASE_URL=https://gateway.test/v1\n"
                           "ENTERPRISE_MCP_PUBLIC_BASE=" + invalid + "\n")
                with self.assertRaisesRegex(RuntimeError, "ENTERPRISE_MCP_PUBLIC_BASE"):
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

    def test_publish_runtime_uses_the_selected_host_directory_and_only_runtime_settings(self):
        key_path = self.root / 'signing.pem'
        self.write('DASWORK_PROJECT=owned\n'
                   'ENTERPRISE_POSTGRES_PASSWORD=example-db-password\n'
                   'DASWORK_RUNTIME_FEED_ORIGIN=https://runtime.example.test\n'
                   'DASWORK_RUNTIME_FEED_KEY_ID=release-key\n'
                   f'DASWORK_RUNTIME_FEED_SIGNING_KEY_PATH={key_path}\n')
        with (patch('sys.argv', ['daswork', 'publish-runtime', '--source-run-id', '123']),
              patch.object(deployment.shutil, 'which', return_value='/example/bin/node'),
              patch.object(deployment, 'run') as run):
            deployment.main()
        root = self.root / 'runtime-feed'
        self.assertTrue(root.is_dir())
        run.assert_called_once()
        arguments, = run.call_args.args
        self.assertEqual(arguments, ['/example/bin/node',
                         deployment.REPOSITORY / 'primary-runtime/feed/scripts/publish-runtime.mjs',
                         '--source-run-id', '123'])
        environment = run.call_args.kwargs['env']
        self.assertEqual(environment['DASWORK_RUNTIME_FEED_ROOT'], str(root))
        self.assertEqual(environment['DASWORK_RUNTIME_FEED_SIGNING_KEY_PATH'], str(key_path))
        self.assertNotIn('ENTERPRISE_POSTGRES_PASSWORD', environment)

    def test_host_settings_do_not_replace_deployment_secrets(self):
        with patch.dict(os.environ, {'COMPOSE_FILE': '/wrong', 'ENTERPRISE_JWT_SECRET': 'wrong', 'DASWORK_PROJECT': 'wrong'}):
            env = deployment.environment({'DASWORK_PROJECT': 'owned', 'ENTERPRISE_JWT_SECRET': 'selected'})
        self.assertNotIn('COMPOSE_FILE', env)
        self.assertEqual(env['DASWORK_PROJECT'], 'owned')
        self.assertEqual(env['ENTERPRISE_JWT_SECRET'], 'selected')

    @patch.object(deployment, 'check_initial_volumes')
    def test_init_is_idempotent_and_separates_tls_roles(self, volumes):
        deployment.initialize()
        original = self.env.read_bytes()
        volumes.reset_mock()
        deployment.initialize()
        volumes.assert_not_called()
        self.assertEqual(self.env.read_bytes(), original)
        self.assertEqual(self.env.stat().st_mode & 0o777, 0o600)
        backend = self.root / 'tls/backend'
        native = self.root / 'tls/native'
        self.assertEqual({p.name for p in backend.iterdir()}, {'admin-trust.p12', 'control-server.p12', 'control-trust.p12'})
        self.assertNotIn('ca.key', {p.name for p in native.iterdir()})
        self.assertNotIn('worker.key', {p.name for p in backend.iterdir()})
        values = deployment.load_config()
        self.assertRegex(values["SKILL_SCANNER_API_KEY"], r"^[0-9a-f]{64}$")
        self.assertEqual(values["DASWORK_NATIVE_VARIANT"], "community-v114")
        self.assertEqual(values["DASWORK_NATIVE_IMAGE"], deployment.COMMUNITY_IMAGE)
        self.assertFalse(values['LITELLM_LICENSE'])
        self.assertNotIn('MOCK', self.env.read_text())
        self.assertEqual(values['ENTERPRISE_NATIVE_ADMIN_ORIGIN'], 'https://litellm:4000')
        self.assertEqual(values['ENTERPRISE_NATIVE_LEGACY_GATEWAY_ENABLED'], 'true')
        subprocess.run(['openssl', 'verify', '-CAfile', str(native / 'ca.crt'),
            '-verify_hostname', 'litellm', str(native / 'native.crt')], check=True, capture_output=True)
        subprocess.run(['openssl', 'verify', '-CAfile', values['NATIVE_INGRESS_SMOKE_CA_FILE'],
            '-verify_ip', '127.0.0.1', str(self.root / 'tls/inference/inference.crt')], check=True, capture_output=True)
        with patch.object(deployment, 'require_supported_docker'), patch.object(
            deployment, 'resolved', return_value={'services': {}, 'volumes': {}}
        ) as resolved:
            self.assertEqual(deployment.preflight(values)[:2], ('127.0.0.1', 4000))
            resolved.reset_mock()
            del values['NATIVE_INGRESS_TLS_ROOT']
            with self.assertRaisesRegex(RuntimeError, 'NATIVE_INGRESS_TLS_ROOT.*再运行 up'):
                deployment.preflight(values)
            resolved.assert_not_called()

    @patch.object(deployment, 'check_initial_volumes')
    def test_development_up_accepts_only_empty_tls_subdirectories(self, volumes):
        tls = self.root / 'tls'
        for name in ('backend', 'inference', 'native', 'native-adr/old'):
            (tls / name).mkdir(parents=True)
        with (patch('sys.argv', ['daswork', 'up', '--dev']),
              patch.object(deployment, 'preflight', side_effect=RuntimeError('stop at preflight')) as preflight,
              self.assertRaisesRegex(RuntimeError, 'stop at preflight')):
            deployment.main()
        volumes.assert_called()
        preflight.assert_called_once_with(deployment.load_config(), mode='--dev')
        self.assertEqual(tls.stat().st_mode & 0o777, 0o700)
        for name in ('ca.key', 'backend/control-server.p12', 'native/native.key', 'inference/inference.key'):
            self.assertEqual((tls / name).stat().st_mode & 0o777, 0o600)

    @patch.object(deployment, 'run')
    def test_existing_tls_files_and_links_block_init_before_generation(self, run):
        tls = self.root / 'tls'
        target = self.root / 'target'
        target.mkdir()
        tls.symlink_to(target)
        with self.assertRaisesRegex(RuntimeError, 'TLS.*恢复原部署配置'):
            deployment.initialize()
        self.assertTrue(tls.is_symlink())
        tls.unlink()
        (tls / 'native').mkdir(parents=True)
        path = tls / 'native/old'
        for destination in (target, self.root / 'missing'):
            path.symlink_to(destination)
            with self.assertRaisesRegex(RuntimeError, 'TLS.*恢复原部署配置'):
                deployment.initialize()
            self.assertTrue(path.is_symlink())
            path.unlink()
        path.write_bytes(b'old certificate')
        with self.assertRaisesRegex(RuntimeError, 'TLS.*恢复原部署配置'):
            deployment.initialize()
        self.assertEqual(path.read_bytes(), b'old certificate')
        self.assertFalse(self.env.exists())
        run.assert_not_called()

    @patch.object(deployment, 'run')
    def test_missing_config_with_project_volumes_stops_both_entry_points(self, run):
        for args, output in [(['init'], 'daswork_enterprise-postgres-data\tdaswork\n'),
                             (['up', '--prepare'], 'daswork_native-postgres-data\t\n')]:
            with self.subTest(args=args), patch('sys.argv', ['daswork', *args]):
                run.reset_mock()
                run.return_value = SimpleNamespace(stdout=output)
                with self.assertRaisesRegex(RuntimeError, '已有数据卷 daswork_.*恢复原部署配置'):
                    deployment.main()
                run.assert_called_once()
                self.assertEqual(run.call_args.args[0][:5], ['docker', 'volume', 'ls', '--filter', 'name=^daswork_'])
                self.assertFalse(self.env.exists())
                self.assertFalse((self.root / 'tls').exists())

    @patch.object(deployment, 'run')
    def test_volume_check_ignores_other_compose_projects_and_fails_closed(self, run):
        run.return_value = SimpleNamespace(stdout='daswork_ci_native-postgres-data\tdaswork_ci\n')
        deployment.check_initial_volumes()
        self.assertEqual(run.call_args.kwargs['timeout'], 60)
        for error in (FileNotFoundError(), subprocess.CalledProcessError(1, ['docker']),
                      subprocess.TimeoutExpired(['docker'], 60)):
            run.side_effect = error
            with self.subTest(error=error), self.assertRaisesRegex(RuntimeError, '无法检查 Docker 数据卷'):
                deployment.initialize()
            self.assertFalse(self.env.exists())
            self.assertFalse((self.root / 'tls').exists())

    @patch.object(deployment, 'check_initial_volumes', side_effect=[None, RuntimeError('volume appeared')])
    def test_volume_appearing_during_generation_preserves_empty_directories(self, _volumes):
        empty = self.root / 'tls/backend'
        empty.mkdir(parents=True)
        with self.assertRaisesRegex(RuntimeError, 'volume appeared'):
            deployment.initialize()
        self.assertEqual(list(self.root.iterdir()), [self.root / 'tls'])
        self.assertEqual(list((self.root / 'tls').rglob('*')), [empty])

    @patch.object(deployment, 'check_initial_volumes')
    def test_preflight_requires_only_admin_tls_when_historical_transport_is_disabled(self, _volumes):
        deployment.initialize()
        values = deployment.load_config()
        backend_tls = Path(values['ENTERPRISE_NATIVE_DEPLOYMENT_ROOT'])
        for filename in ('control-server.p12', 'control-trust.p12'):
            (backend_tls / filename).unlink()
        with patch.object(deployment, 'require_supported_docker'), patch.object(
            deployment, 'resolved', return_value={'services': {}, 'volumes': {}}
        ):
            with self.assertRaisesRegex(RuntimeError, 'ENTERPRISE_NATIVE_DEPLOYMENT_ROOT'):
                deployment.preflight(values)
            values['ENTERPRISE_NATIVE_LEGACY_GATEWAY_ENABLED'] = 'false'
            del values['ENTERPRISE_NATIVE_CONTROL_KEY_STORE_PASSWORD']
            del values['ENTERPRISE_NATIVE_CONTROL_TRUST_STORE_PASSWORD']
            self.assertEqual(deployment.preflight(values)[:2], ('127.0.0.1', 4000))

    @patch.object(deployment, 'check_initial_volumes')
    def test_scanner_profile_requires_its_own_secret(self, _volumes):
        deployment.initialize()
        values = deployment.load_config()
        self.assertNotEqual(values['SKILL_SCANNER_API_KEY'], values['ENTERPRISE_NATIVE_ADMIN_MASTER_KEY'])
        del values['SKILL_SCANNER_API_KEY']
        config = {'services': {'skill-scanner': {}}, 'volumes': {}}
        with (patch.object(deployment, 'require_supported_docker'),
              patch.object(deployment, 'resolved', return_value=config),
              self.assertRaisesRegex(RuntimeError, 'SKILL_SCANNER_API_KEY')):
            deployment.preflight(values)

    def test_safe_commands_refuse_volume_deletion_and_secret_dump(self):
        self.write('DASWORK_PROJECT=owned\n')
        for args in [['down', '--volumes'], ['compose', 'config'], ['up', '--build'], ['recover-admin', '--account', 'test.admin']]:
            with self.subTest(args=args), patch('sys.argv', ['daswork', *args]), patch.object(deployment, 'compose') as compose:
                with self.assertRaises(RuntimeError):
                    deployment.main()
                compose.assert_not_called()

    @patch.object(deployment, 'compose')
    def test_database_preflight_is_read_only_for_empty_and_initialized_databases(self, compose):
        for outputs in [('0',), ('100', '1', 't')]:
            with self.subTest(outputs=outputs):
                compose.reset_mock()
                compose.side_effect = [SimpleNamespace(stdout=value) for value in outputs]
                deployment.check_native_database({})
                self.assertEqual(compose.call_count, len(outputs))
                self.assertTrue(all(call.args[1][:3] == ['exec', '-T', 'litellm-postgres']
                                    for call in compose.call_args_list))
        compose.side_effect = [SimpleNamespace(stdout=value) for value in ('100', '0')]
        with self.assertRaisesRegex(RuntimeError, '缺少 Prisma 迁移历史'):
            deployment.check_native_database({})
        compose.side_effect = [SimpleNamespace(stdout=value) for value in ('100', '1', 'f')]
        with self.assertRaisesRegex(RuntimeError, '记录为空或含未解决'):
            deployment.check_native_database({})

    @patch.object(deployment, 'compose')
    def test_compose_stop_only_allows_the_native_service(self, compose):
        self.write('DASWORK_PROJECT=owned\n')
        with patch('sys.argv', ['daswork', 'compose', 'stop', 'litellm']):
            deployment.main()
        compose.assert_called_once_with(deployment.load_config(), ['stop', 'litellm'])
        compose.reset_mock()
        with patch('sys.argv', ['daswork', 'compose', 'stop', 'redis']), self.assertRaises(RuntimeError):
            deployment.main()
        compose.assert_not_called()

    @patch.object(deployment, 'native_image', return_value=CANDIDATE)
    def test_up_checks_database_before_starting_and_uses_the_accepted_image(self, selected):
        self.write(f'DASWORK_PROJECT=owned\nDASWORK_NATIVE_EXPECTED_IMAGE_ID={IMAGE_ID}\n')
        with (patch('sys.argv', ['daswork', 'up']), patch.object(deployment, 'preflight'),
              patch.object(deployment, 'compose') as compose, patch.object(deployment, 'smoke') as smoke,
              patch.object(deployment, 'check_native_database', side_effect=RuntimeError('unversioned')) as check):
            with self.assertRaisesRegex(RuntimeError, 'unversioned'):
                deployment.main()
            selected.assert_called_once_with(deployment.load_config())
            values = {**deployment.load_config(), 'DASWORK_NATIVE_IMAGE': IMAGE_ID}
            check.assert_called_once_with(values)
            self.assertEqual(compose.call_count, 1)
            smoke.assert_not_called()
            feed_manifest = Path(values['DASWORK_RUNTIME_FEED_ROOT']) / 'stable' / 'LATEST.json'
            feed_manifest.parent.mkdir()
            feed_manifest.write_bytes(b'fixture publication')
            check.side_effect = None
            compose.reset_mock()
            with patch.object(deployment, 'publish_runtime') as publish:
                deployment.main()
            publish.assert_not_called()
            self.assertEqual(feed_manifest.read_bytes(), b'fixture publication')
            self.assertEqual(compose.call_count, 2)
            self.assertTrue(all(call.args[0] == values for call in compose.call_args_list))
            smoke.assert_called_once()

    def test_prepared_up_initializes_only_when_config_is_missing(self):
        with (patch('sys.argv', ['daswork', 'up', '--prepare']),
              patch.object(deployment, 'initialize', side_effect=lambda: self.write('DASWORK_PROJECT=owned\n')) as init,
              patch.object(deployment, 'preflight', side_effect=RuntimeError('stop at preflight')) as preflight):
            for _ in range(2):
                with self.assertRaisesRegex(RuntimeError, 'stop at preflight'):
                    deployment.main()
                preflight.assert_called_with(deployment.load_config(), mode='--prepare')
            init.assert_called_once_with()

    def test_docker_wakeup_can_follow_cached_version_during_image_probe(self):
        responses = ['29.2.1', '5.0.2', IMAGE_ID]

        def query(args, *, capture, timeout):
            if args[:3] == ['docker', 'image', 'inspect'] and timeout < 18:
                raise subprocess.TimeoutExpired(args, timeout)
            return SimpleNamespace(stdout=responses.pop(0))

        services = {'redis': {'image': 'redis:local'}}
        with (patch.object(deployment, 'run', side_effect=query) as run,
              patch.object(deployment, 'compose') as compose):
            deployment.require_supported_docker()
            deployment.ensure_images({}, services, mode='--dev')
            compose.assert_not_called()
        self.assertEqual(run.call_count, 3)
        self.assertEqual(run.call_args.kwargs['timeout'], 60)

    def test_docker_timeout_reports_service_and_never_falls_back_to_pull_or_build(self):
        services = {'backend': {'image': 'backend:local'}, 'redis': {'image': 'private-image:local'}}
        timeout = subprocess.TimeoutExpired(['docker', 'private-image:local'], 60, stderr='secret-output')
        with (patch.object(deployment, 'run', side_effect=timeout),
              patch.object(deployment, 'compose') as compose, patch.object(deployment, 'build_images') as build,
              self.assertRaisesRegex(RuntimeError, 'redis.*60 秒.*超时.*docker ps') as caught):
            deployment.ensure_images({}, services, mode='--dev')
        self.assertNotIn('private-image', str(caught.exception))
        self.assertNotIn('secret-output', str(caught.exception))
        compose.assert_not_called()
        build.assert_not_called()

    def test_dev_builds_applications_and_only_pulls_missing_dependencies(self):
        services = {name: {'image': name + ':local'} for name in (*deployment.APPLICATION_SERVICES, 'postgres', 'redis')}
        with (patch.object(deployment, 'local_image_id', side_effect=[IMAGE_ID, None]) as inspect,
              patch.object(deployment, 'compose') as compose, patch.object(deployment, 'build_images') as build):
            deployment.ensure_images({}, services, mode='--dev')
            self.assertEqual([call.args[0] for call in inspect.call_args_list], ['postgres:local', 'redis:local'])
            compose.assert_called_once_with({}, ['pull', '--policy', 'missing', 'redis'], timeout=1800)
            build.assert_called_once_with({}, ['backend', 'frontend', 'litellm'], images=services, development=True)

    def test_dev_never_rebuilds_an_accepted_gateway(self):
        services = {name: {'image': name + ':local'} for name in deployment.APPLICATION_SERVICES}
        values = {'DASWORK_NATIVE_EXPECTED_IMAGE_ID': IMAGE_ID}
        with (patch.object(deployment, 'local_image_id', return_value=IMAGE_ID) as inspect,
              patch.object(deployment, 'build_images') as build):
            deployment.ensure_images(values, services, mode='--dev')
            build.assert_called_once_with(values, ['backend', 'frontend'], images=services, development=True)
            build.reset_mock()
            inspect.return_value = None
            with self.assertRaisesRegex(RuntimeError, '已验收的网关镜像缺失'):
                deployment.ensure_images(values, services, mode='--dev')
            build.assert_not_called()

    def test_plain_and_release_up_never_prepare_images(self):
        services = {name: {'image': name + ':local'} for name in deployment.APPLICATION_SERVICES}
        with (patch.object(deployment, 'local_image_id', return_value=IMAGE_ID),
              patch.object(deployment, 'build_images') as build, patch.object(deployment, 'compose') as compose):
            for mode in (None, '--release'):
                deployment.ensure_images({}, services, mode=mode)
            build.assert_not_called()
            compose.assert_not_called()

    def test_dev_reuses_recorded_gateway_and_does_not_publish_failed_build(self):
        services = {name: {'image': name + ':local'} for name in deployment.APPLICATION_SERVICES}
        original = json.dumps({'images': {'litellm': IMAGE_ID}, 'sourceCommit': 'previous'})
        receipt = self.root / 'build.json'
        receipt.write_text(original)
        with (patch.object(deployment, 'run', side_effect=[SimpleNamespace(stdout='next'), SimpleNamespace(stdout='')]),
              patch.object(deployment, 'build_community_image', return_value=IMAGE_ID) as gateway,
              patch.object(deployment, 'compose', side_effect=subprocess.CalledProcessError(1, ['docker'])) as compose):
            with self.assertRaisesRegex(RuntimeError, '应用镜像构建失败.*退出码 1.*停止启动'):
                deployment.ensure_images({}, services, mode='--dev')
            gateway.assert_called_once_with({}, 'litellm:local', None, reuse_id=IMAGE_ID)
            compose.assert_called_once_with({}, ['build', '--provenance=false', 'backend', 'frontend'],
                                            build=True, artifacts=False, timeout=1800)
        self.assertEqual(receipt.read_text(), original)

    def test_prepare_pulls_and_builds_only_missing_images(self):
        services = {name: {'image': image} for name, image in {
            'postgres': 'postgres:17-alpine', 'litellm-postgres': 'postgres:17-alpine',
            'backend': 'custom/backend:local', 'frontend': 'custom/frontend:local', 'litellm': 'custom/gateway:local',
        }.items()}
        present = {'custom/frontend:local', 'custom/gateway:local'}
        (self.root / 'build.json').write_text(json.dumps({'images': {'litellm': IMAGE_ID}}))

        def inspect(args, **kwargs):
            if args[-1] not in present:
                raise subprocess.CalledProcessError(1, args)
            return SimpleNamespace(stdout=IMAGE_ID)

        with (patch.object(deployment, 'run', side_effect=inspect) as run,
              patch.object(deployment, 'compose') as compose, patch.object(deployment, 'build_images') as build):
            with self.assertRaisesRegex(RuntimeError, '镜像缺失：postgres'):
                deployment.ensure_images({}, services, mode=None)
            compose.assert_not_called()
            build.assert_not_called()

            run.reset_mock()
            deployment.ensure_images({}, services, mode='--prepare')
            self.assertEqual(run.call_count, 4)
            compose.assert_called_once_with({}, ['pull', '--policy', 'missing', 'postgres', 'litellm-postgres'], timeout=1800)
            build.assert_called_once_with({}, ['backend'], images=services, development=False)

            present.update(('postgres:17-alpine', 'custom/backend:local'))
            compose.reset_mock()
            build.reset_mock()
            deployment.ensure_images({}, services, mode='--prepare')
            compose.assert_not_called()
            build.assert_not_called()

    @patch.object(deployment, 'build_images')
    @patch.object(deployment, 'run', return_value=SimpleNamespace(stdout=IMAGE_ID))
    def test_prepare_rebuilds_unrecorded_gateway_but_not_a_pinned_image(self, run, build):
        services = {'litellm': {'image': 'custom/gateway:local'}}
        deployment.ensure_images({}, services, mode='--prepare')
        build.assert_called_once_with({}, ['litellm'], images=services, development=False)
        build.reset_mock()

        values = {'DASWORK_NATIVE_EXPECTED_IMAGE_ID': IMAGE_ID}
        deployment.ensure_images(values, services, mode='--prepare')
        run.side_effect = subprocess.CalledProcessError(1, ['docker', 'image', 'inspect'])
        with self.assertRaisesRegex(RuntimeError, '已验收的网关镜像缺失'):
            deployment.ensure_images(values, services, mode='--prepare')
        build.assert_not_called()

    @patch.object(deployment, 'run')
    def test_licensed_image_requires_the_upstream_build_and_a_license(self, run):
        labels = {'org.daswork.litellm-runtime': 'licensed-v109'}
        values = {'DASWORK_NATIVE_VARIANT': 'licensed-v109', 'LITELLM_LICENSE': 'fixture'}
        image = {'Id': IMAGE_ID, 'Config': {'Labels': labels}}

        run.return_value = SimpleNamespace(stdout=json.dumps(image))
        with self.assertRaisesRegex(RuntimeError, 'build litellm'):
            deployment.native_image(values)

        labels['org.daswork.litellm-source'] = 'upstream'
        run.return_value = SimpleNamespace(stdout=json.dumps(image))
        self.assertEqual(deployment.native_image(values), REFERENCE)
        with self.assertRaisesRegex(RuntimeError, 'LITELLM_LICENSE'):
            deployment.native_image({'DASWORK_NATIVE_VARIANT': 'licensed-v109'})

    @patch.object(deployment, 'run')
    def test_community_image_requires_extension_provenance_and_absent_license(self, run):
        labels = {'org.daswork.litellm-runtime': 'community-v114', 'org.daswork.source-commit': 'a' * 40,
                  'org.daswork.source-tree': 'b' * 40, 'org.daswork.extension-reference': 'c' * 40,
                  'org.daswork.source-input-sha256': 'd' * 64}
        values = {'DASWORK_NATIVE_VARIANT': 'community-v114', 'DASWORK_NATIVE_IMAGE': 'test/community:fixture'}
        config = {'Labels': labels, 'Env': []}

        def inspect():
            run.return_value = SimpleNamespace(stdout=json.dumps({'Id': IMAGE_ID, 'Config': config}))

        inspect()
        self.assertEqual(deployment.native_image(values), CANDIDATE)
        with self.assertRaisesRegex(RuntimeError, 'LITELLM_LICENSE'):
            deployment.native_image({**values, 'LITELLM_LICENSE': 'fixture'})
        config['Env'] = ['LITELLM_LICENSE=']
        inspect()
        with self.assertRaisesRegex(RuntimeError, 'LITELLM_LICENSE'):
            deployment.native_image(values)
        config['Env'] = []
        del labels['org.daswork.extension-reference']
        inspect()
        with self.assertRaisesRegex(RuntimeError, '自研包标识'):
            deployment.native_image(values)
        labels['org.daswork.litellm-runtime'] = 'community-v114-base'
        inspect()
        with self.assertRaisesRegex(RuntimeError, '部署类型不一致'):
            deployment.native_image(values)

    def test_partial_build_preserves_older_gateway_receipt_and_provenance(self):
        record = self.root / 'build.json'
        record.write_text(json.dumps({'images': {'litellm': IMAGE_ID}, 'sourceCommit': 'previous'}))
        backend_id = 'sha256:' + '2' * 64
        with patch.object(deployment, 'resolved', return_value={'services': {'backend': {'image': 'backend:local'}}}), \
             patch.object(deployment, 'compose'), patch.object(deployment, 'run', side_effect=[
                 SimpleNamespace(stdout='next'), SimpleNamespace(stdout=''), SimpleNamespace(stdout=backend_id)]):
            deployment.build_images({}, ['backend'])
        saved = json.loads(record.read_text())
        self.assertEqual(saved['images'], {'backend': backend_id, 'litellm': IMAGE_ID})
        self.assertEqual(saved['services']['litellm']['sourceCommit'], 'previous')
        self.assertEqual(saved['services']['backend']['sourceCommit'], 'next')

    def test_retag_during_build_cannot_replace_gateway_receipt(self):
        original = json.dumps({'images': {'litellm': IMAGE_ID}})
        receipt = self.root / 'build.json'
        receipt.write_text(original)
        values = {'DASWORK_NATIVE_VARIANT': 'community-v114'}
        tag = 'test/community:fixture'
        moved = 'sha256:' + '2' * 64
        for options in (['litellm'], ['--release', 'litellm']):
            with self.subTest(options=options), patch.object(deployment, 'resolved', return_value={'services': {'litellm': {'image': tag}}}), \
                 patch.object(deployment, 'build_community_image', return_value=IMAGE_ID), \
                 patch.object(deployment, 'run', side_effect=[SimpleNamespace(stdout='commit'), SimpleNamespace(stdout=''), SimpleNamespace(stdout=moved)]):
                with self.assertRaisesRegex(RuntimeError, '刚构建的镜像 ID 不一致'):
                    deployment.build_images(values, options)
                self.assertEqual(receipt.read_text(), original)

    def test_release_uses_acceptance_id_and_development_uses_build_receipt(self):
        candidate = CANDIDATE
        with self.assertRaisesRegex(RuntimeError, '本地构建'):
            deployment.verify_deployment_image({}, candidate)
        (self.root / 'build.json').write_text(json.dumps({'images': {'litellm': IMAGE_ID}}))
        deployment.verify_deployment_image({}, candidate)
        with self.assertRaisesRegex(RuntimeError, '验收记录'):
            deployment.verify_deployment_image({}, candidate, release=True)
        with patch.object(deployment, 'run', return_value=SimpleNamespace(stdout=json.dumps({'Id': IMAGE_ID}))), \
             self.assertRaisesRegex(RuntimeError, '与验收记录不一致'):
            deployment.native_image({'DASWORK_NATIVE_EXPECTED_IMAGE_ID': 'sha256:' + '2' * 64})

    @patch.object(deployment, 'run')
    def test_absent_variant_selects_community_and_retired_images_are_refused(self, run):
        deployment.compose({}, ['ps'], build=True)
        args = run.call_args.args[0]
        self.assertEqual([Path(args[i + 1]).name for i, item in enumerate(args) if item == '-f'],
                         ['compose.yaml', 'compose.dev.yaml'])
        for edition in (None, 'clean-room', 'community-v109', 'community-v114-base'):
            run.return_value = SimpleNamespace(stdout=json.dumps({'Id': IMAGE_ID, 'Config': {
                'Labels': {'org.daswork.litellm-runtime': edition}}}))
            with self.subTest(edition=edition), self.assertRaisesRegex(RuntimeError, '部署类型不一致'):
                deployment.native_image({})
        self.assertEqual(run.call_args.args[0][-1], deployment.COMMUNITY_IMAGE)
        with self.assertRaisesRegex(RuntimeError, '网关类型仅支持'):
            deployment.compose({'DASWORK_NATIVE_VARIANT': 'legacy'}, ['ps'])
        with self.assertRaisesRegex(RuntimeError, 'community-v114'):
            deployment.native_variant({'DASWORK_NATIVE_VARIANT': 'community-v109'})

    @patch.dict(os.environ, {'LITELLM_LICENSE': 'ambient', 'DASWORK_NATIVE_IMAGE': 'ambient'}, clear=True)
    def test_license_is_only_taken_from_the_deployment_config(self):
        values = {'DASWORK_NATIVE_IMAGE': IMAGE_ID}
        self.assertEqual(deployment.environment(values), values)
        configured = {**values, 'LITELLM_LICENSE': 'configured'}
        self.assertEqual(deployment.environment(configured), configured)

    def test_recovery_cleans_up_on_cli_and_health_failures(self):
        recovery_spec = importlib.util.spec_from_file_location('recovery', SOURCE.parent / 'recovery.py')
        recovery = importlib.util.module_from_spec(recovery_spec)
        recovery_spec.loader.exec_module(recovery)
        calls = []
        recovery_network = ''
        def invoke(args, **kwargs):
            nonlocal recovery_network
            calls.append(args)
            if not recovery_network and 'up' in args:
                overlay = json.loads(Path(next(arg for arg in args if arg.endswith('ports.json'))).read_text())
                recovery_network = overlay['networks']['admin-recovery']['name']
                self.assertEqual(set(overlay['services']), {'postgres', 'redis', 'delivery-redis'})
                for config in overlay['services'].values():
                    self.assertEqual(config['networks'], {'admin-recovery': {}})
                    self.assertRegex(config['ports'][0], r'^127\.0\.0\.1::(?:5432|6379)$')
            if args[:3] == ['docker', 'network', 'ls']:
                return subprocess.CompletedProcess(args, 0, stdout=recovery_network + '\n')
            if failure == 'cli' and 'recover-admin' in args:
                raise subprocess.CalledProcessError(1, args)
            if failure == 'health' and 'up' in args and not any(arg.endswith('ports.json') for arg in args):
                raise subprocess.CalledProcessError(1, args)
            return subprocess.CompletedProcess(args, 0, stdout='127.0.0.1:12345\n')
        values = {'DASWORK_PROJECT': 'owned', 'ENTERPRISE_JWT_SECRET': 'fixture'}
        for failure in ('cli', 'health'):
            calls.clear()
            recovery_network = ''
            with self.subTest(failure=failure), patch.dict(sys.modules, {'deploy': deployment}), patch.object(
                deployment, 'require_supported_docker'
            ), patch.object(recovery.subprocess, 'run', side_effect=invoke):
                with self.assertRaises(subprocess.CalledProcessError):
                    recovery.recover(values, ['--account', 'test.admin'])
                self.assertIn('ports.json', ' '.join(calls[0]))
                self.assertNotIn('ports.json', ' '.join(calls[-3]))
                self.assertEqual(calls[-3][-3:], ['postgres', 'redis', 'delivery-redis'])
                self.assertEqual(calls[-1], ['docker', 'network', 'rm', recovery_network])
                self.assertFalse(list(self.root.glob('recovery-*')))


class InferenceProbeTest(unittest.TestCase):
    def test_rejects_ports_rewritten_by_desktop_url_parser(self):
        for authority in ('inference.example.test:08443', '[::1]:08443', 'localhost:443'):
            with self.subTest(authority=authority), patch.object(deployment.ssl, 'create_default_context') as create_context:
                values = {'ENTERPRISE_NATIVE_INFERENCE_BASE_URL': f'https://{authority}/v1'}
                with self.assertRaisesRegex(RuntimeError, 'ENTERPRISE_NATIVE_INFERENCE_BASE_URL'):
                    deployment.inference_probe(values)
                create_context.assert_not_called()
        with patch.object(deployment.ssl, 'create_default_context'):
            values = {'ENTERPRISE_NATIVE_INFERENCE_BASE_URL': 'https://localhost/v1'}
            self.assertEqual(deployment.inference_probe(values)[:2], ('localhost', None))

    def test_configured_hostname_port_and_separate_client_ca(self):
        with patch.object(deployment.ssl, 'create_default_context') as create_context:
            values = {'ENTERPRISE_NATIVE_INFERENCE_BASE_URL': 'https://inference.example.test:8443/v1',
                      'NATIVE_TLS_ROOT': '/internal-ca-only',
                      'NATIVE_INGRESS_SMOKE_CA_FILE': '/operator/ingress-ca.pem'}
            host, port, context = deployment.inference_probe(values)
            self.assertEqual((host, port), ('inference.example.test', 8443))
            create_context.assert_called_once_with()
            context.load_verify_locations.assert_called_once_with(cafile='/operator/ingress-ca.pem')
            context.reset_mock()
            values.pop('NATIVE_INGRESS_SMOKE_CA_FILE')
            deployment.inference_probe(values)
            context.load_verify_locations.assert_not_called()

    def test_probe_checks_the_configured_listener_and_rejects_redirects(self):
        with patch.object(deployment.http.client, 'HTTPSConnection') as https:
            connection = https.return_value
            response = connection.getresponse.return_value.__enter__
            response.side_effect = [SimpleNamespace(status=code) for code in (401, 401, 405, 404, 404, 404, 404, 404, 404)]
            context = object()
            deployment.check_inference('inference.example.test', 8443, context)
            self.assertEqual(https.call_count, 9)
            for args in https.call_args_list:
                self.assertEqual(args.args, ('inference.example.test', 8443))
                self.assertEqual(args.kwargs, {'context': context, 'timeout': 10})
            self.assertEqual([args.args for args in connection.request.call_args_list], [
                ('POST', '/v1/responses'), ('POST', '/responses'), ('GET', '/v1/responses'),
                ('GET', '/health/liveliness'), ('GET', '/key/list'), ('POST', '/team/member_add'),
                ('POST', '/daswork/native-process:pricing-extensions'), ('POST', '/v1/chat/completions'),
                ('POST', '/enterprise/internal/ai/session-admission'),
            ])
            response.side_effect = [SimpleNamespace(status=302)]
            connection.reset_mock()
            with self.assertRaisesRegex(RuntimeError, '/v1/responses'):
                deployment.check_inference('inference.example.test', 8443, context)
            self.assertEqual(connection.request.call_count, 1)

    @patch.object(deployment, 'compose', return_value=SimpleNamespace(stdout='True'))
    @patch.object(deployment, 'resolved', return_value={'services': {}})
    @patch.object(deployment, 'check_inference')
    @patch.object(deployment.http.client, 'HTTPConnection')
    def test_management_probe_uses_the_bound_address(self, http, check_inference, _resolved, _compose):
        connection = http.return_value
        response = connection.getresponse.return_value.__enter__
        probe = ('inference.example.test', 443, object())
        for bind, host in [('192.0.2.10', '192.0.2.10'), ('0.0.0.0', '127.0.0.1'), ('[::]', '::1')]:
            with self.subTest(bind=bind):
                http.reset_mock()
                check_inference.reset_mock()
                response.side_effect = [SimpleNamespace(status=code) for code in (200, 200, 404)]
                deployment.smoke({'DASWORK_BIND_ADDRESS': bind, 'ENTERPRISE_WEB_PORT': '8080'}, probe, REFERENCE)
                self.assertEqual(http.call_count, 3)
                for args in http.call_args_list:
                    self.assertEqual(args.args, (host, 8080))
                    self.assertEqual(args.kwargs, {'timeout': 10})
                self.assertEqual([args.args for args in connection.request.call_args_list], [
                    ('GET', '/'), ('GET', '/api/enterprise/setup/status'),
                    ('POST', '/api/enterprise/internal/ai/session-admission'),
                ])
                check_inference.assert_called_once_with(*probe)

        check_inference.reset_mock()
        connection.reset_mock()
        response.side_effect = [SimpleNamespace(status=302)]
        with self.assertRaisesRegex(RuntimeError, '管理入口返回非预期状态'):
            deployment.smoke({}, probe, REFERENCE)
        connection.request.assert_called_once_with('GET', '/')

        response.side_effect = [SimpleNamespace(status=200), SimpleNamespace(status=502)]
        with self.assertRaisesRegex(RuntimeError, '管理入口返回非预期状态：/api/enterprise/setup/status'):
            deployment.smoke({}, probe, REFERENCE)
        check_inference.assert_not_called()

    @patch.object(deployment, 'run')
    @patch.object(deployment, 'compose')
    @patch.object(deployment, 'resolved', return_value={'services': {'litellm': {}}})
    @patch.object(deployment, 'check_inference')
    @patch.object(deployment, 'request_status', side_effect=[200, 200, 404])
    def test_community_smoke_checks_the_running_image_and_installed_extension(self, http, _inference,
                                                                             _config, compose, run):
        container_id = '2' * 64
        service = SimpleNamespace(stdout=json.dumps({'State': 'running', 'Health': 'healthy', 'ID': container_id}))
        run.return_value = SimpleNamespace(stdout='sha256:' + '3' * 64)
        compose.return_value = service
        with self.assertRaisesRegex(RuntimeError, '镜像与部署配置不一致'):
            deployment.smoke({}, ('localhost', 8443, object()), CANDIDATE)
        self.assertEqual(compose.call_count, 1)
        self.assertEqual(run.call_args.args[0], ['docker', 'container', 'inspect', '--format', '{{.Image}}', container_id])

        run.return_value = SimpleNamespace(stdout=IMAGE_ID + '\n')
        compose.reset_mock()
        compose.side_effect = [service, SimpleNamespace(stdout='False\n')]
        with self.assertRaisesRegex(RuntimeError, '社区许可、自研包来源或就绪检查失败'):
            deployment.smoke({}, ('localhost', 8443, object()), CANDIDATE)
        self.assertEqual(compose.call_count, 2)
        probe = compose.call_args.args[1]
        self.assertEqual(probe[:-2], ['exec', '-T', 'litellm', 'python', '-c'])
        self.assertIn('/health/readiness', probe[-2])
        self.assertEqual(probe[-1], 'community-v114')

        http.side_effect = [200, 200, 404]
        compose.reset_mock()
        compose.side_effect = [service, SimpleNamespace(stdout='True\n')]
        deployment.smoke({}, ('localhost', 8443, object()), CANDIDATE)
        self.assertEqual(compose.call_count, 2)


class CommunityBuildTest(unittest.TestCase):
    @staticmethod
    def community_builder():
        directory = deployment.DEPLOYMENT / 'images/litellm-community'
        spec = importlib.util.spec_from_file_location('community_builder', directory / 'build-community-v114-image.py')
        builder = importlib.util.module_from_spec(spec)
        with patch.object(sys, 'path', [str(directory), *sys.path]):
            spec.loader.exec_module(builder)
        return builder

    def test_only_enterprise_image_adds_market_state_and_decoder_without_patching_native_models(self):
        import shutil

        builder = self.community_builder()
        if not shutil.which('uv') or subprocess.run(
            ['git', '-C', str(builder.REPO), 'cat-file', '-e', builder.SOURCE_TREE],
            capture_output=True
        ).returncode:
            self.skipTest('The image build needs uv and the pinned community Git tree')
        with tempfile.TemporaryDirectory() as tmp:
            base, project = Path(tmp) / 'base', Path(tmp) / 'project'
            builder.prepare_context(base, True)
            builder.prepare_context(project, False)
            self.assertFalse(list((base / 'extras-added').rglob('*.sql')))
            self.assertFalse(list((base / 'patched').rglob('*.py')))
            self.assertEqual((base / 'requirements.txt').read_bytes(), (project / 'requirements.txt').read_bytes())
            self.assertFalse((base / 'extension/requirements.txt').exists())
            self.assertIn('pillow==', (project / 'extension/requirements.txt').read_text().lower())
            self.assertEqual((project / 'schema.prisma').read_bytes(), (base / 'schema.prisma').read_bytes())
            self.assertFalse(list((project / 'patched').rglob('*.prisma')))
            self.assertFalse(list((project / 'extras-patched').rglob('*.prisma')))
            migration, = (project / 'extras-added').rglob('migration.sql')
            self.assertEqual(migration.read_bytes(), (builder.REPO / 'litellm/daswork_enterprise/migrations'
                                                      / migration.parent.name / 'migration.sql').read_bytes())
            self.assertIn('CREATE TABLE', migration.read_text())
            self.assertEqual({path.relative_to(project / 'patched').as_posix()
                              for path in (project / 'patched').rglob('*.py')}, {
                                  'litellm/proxy/proxy_server.py',
                                  'litellm/proxy/management_endpoints/key_management_endpoints.py',
                                  'litellm/proxy/management_helpers/audit_logs.py',
                              })

    def test_market_migration_is_new_and_has_valid_wheel_metadata(self):
        import csv
        import runpy
        from zipfile import ZipFile

        patcher = runpy.run_path(str(self.community_builder().RUNTIME / 'prepare-community-v114-wheel.py'))
        schema = 'litellm_proxy_extras/schema.prisma'
        record = 'litellm_proxy_extras-1.dist-info/RECORD'
        migration = 'litellm_proxy_extras/migrations/next/migration.sql'
        with tempfile.TemporaryDirectory() as tmp:
            source, target = Path(tmp) / 'source.whl', Path(tmp) / 'wheels' / 'target.whl'
            with ZipFile(source, 'w') as archive:
                archive.writestr(schema, b'original')
                archive.writestr(record, schema + ',,8\n' + record + ',,\n')
            prepare = patcher['prepare']
            baseline = {schema: b'original'}
            prepare(source, target, baseline, {})
            self.assertEqual(source.read_bytes(), target.read_bytes())
            with self.assertRaises(RuntimeError):
                prepare(source, target, {schema: b'stale'}, {schema: b'updated'})
            with self.assertRaises(RuntimeError):
                prepare(source, target, baseline, {}, {'unexpected.py': b'unverified'})
            prepare(source, target, baseline, {}, {migration: b'sql'})
            with ZipFile(target) as archive:
                self.assertEqual(archive.read(schema), b'original')
                self.assertEqual(archive.read(migration), b'sql')
                metadata = list(csv.reader(archive.read(record).decode().splitlines()))
                self.assertIn([schema, '', '8'], metadata)
                self.assertEqual([row for row in metadata if row[0] == migration],
                                 [list(patcher['record_entry'](migration, b'sql'))])
            with self.assertRaises(RuntimeError):
                prepare(target, source, baseline, {}, {migration: b'replaced'})

    def test_wheelhouse_is_an_explicit_read_only_build_context(self):
        builder = self.community_builder()
        with (tempfile.TemporaryDirectory() as tmp,
              patch.object(builder, 'prepare_context', return_value='a' * 64),
              patch.object(builder, 'build_dashboard'),
              patch.object(builder.subprocess, 'run') as docker,
              patch('sys.argv', ['builder', 'local:test', '--wheelhouse', tmp])):
            builder.main()
        command = docker.call_args.args[0]
        self.assertEqual(command[command.index('--build-context') + 1], 'python-packages=' + str(Path(tmp).resolve()))
        self.assertEqual(command[command.index('--build-arg') + 1], 'USE_WHEELHOUSE=1')

    def test_dev_skips_docker_build_only_for_the_recorded_id_and_current_inputs(self):
        builder = self.community_builder()
        digest = 'a' * 64
        cases = [(IMAGE_ID, digest, True), (IMAGE_ID, 'b' * 64, False),
                 ('sha256:' + '2' * 64, digest, False), (None, None, False)]
        for current, fingerprint, reuse in cases:
            result = SimpleNamespace(returncode=0 if current else 1, stdout=f'{current} {fingerprint}\n')
            with (self.subTest(current=current, fingerprint=fingerprint), tempfile.TemporaryDirectory() as tmp,
                  patch.object(builder, 'prepare_context', return_value=digest),
                  patch.object(builder, 'build_dashboard') as dashboard,
                  patch.object(builder.subprocess, 'run', return_value=result) as docker):
                iid = Path(tmp) / 'id'
                with patch('sys.argv', ['builder', 'local:test', '--iidfile', str(iid), '--reuse-image-id', IMAGE_ID]):
                    builder.main()
                self.assertEqual(docker.call_args_list[0].args[0][:3], ['docker', 'image', 'inspect'])
                if reuse:
                    dashboard.assert_not_called()
                    docker.assert_called_once()
                    self.assertEqual(iid.read_text(), IMAGE_ID)
                else:
                    dashboard.assert_called_once()
                    self.assertEqual(docker.call_args.args[0][:2], ['docker', 'build'])
                    self.assertNotIn('--build-context', docker.call_args.args[0])


@unittest.skipUnless(os.environ.get('DASWORK_COMPOSE_TEST') == '1', 'Explicit Docker Compose config check')
class ComposeTest(unittest.TestCase):
    def setUp(self):
        # Deliberately use throwaway values, never read an actual deployment secret file.
        self.values = {'DASWORK_SOURCE_ROOT': str(deployment.REPOSITORY), 'DASWORK_PROJECT': 'daswork-config-test',
            **{key: 'fixture-only' for key in ['ENTERPRISE_POSTGRES_PASSWORD', 'ENTERPRISE_REDIS_PASSWORD',
                'ENTERPRISE_DELIVERY_REDIS_PASSWORD', 'ENTERPRISE_JWT_SECRET', 'ENTERPRISE_DELIVERY_KEY']}}
        self.env = deployment.environment(self.values)

    def config(self, *overlays, profiles=()):
        root = deployment.REPOSITORY
        project_dir = overlays[0].parent if overlays else deployment.DEPLOYMENT
        files = [deployment.DEPLOYMENT / 'compose.yaml', *overlays]
        result = subprocess.run(['docker', 'compose', '--env-file', '/dev/null', '--project-directory', str(project_dir),
            '--project-name', self.values['DASWORK_PROJECT'], *[arg for profile in profiles for arg in ['--profile', profile]],
            *[arg for f in files for arg in ['-f', str(f)]],
            'config', '--format', 'json'], check=True, env=self.env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        return json.loads(result.stdout)

    def assert_networks(self, config):
        membership = {'frontend': {'default'}, 'backend': {'default', 'enterprise-data'},
                      'postgres': {'enterprise-data'}, 'redis': {'enterprise-data', 'litellm-data'},
                      'delivery-redis': {'enterprise-data'}, 'litellm': {'default', 'litellm-data'},
                      'litellm-postgres': {'litellm-data'}, 'backend-peer': {'default', 'enterprise-data'},
                      'synthetic-provider': {'default'}}
        self.assertEqual(set(config['networks']), {'default', 'enterprise-data', 'litellm-data'})
        for service, spec in config['services'].items():
            self.assertEqual(set(spec['networks']), membership[service], service)
        for name, spec in config['networks'].items():
            self.assertEqual(spec['driver'], 'bridge')
            self.assertEqual(spec['name'], self.values['DASWORK_PROJECT'] + '_' + name)
            self.assertEqual(spec.get('internal', False), name != 'default')

    def assert_test_labels(self, config):
        for name in config['networks']:
            self.assertEqual(config['networks'][name]['labels']['com.daswork.test-run'], 'abcdef12')

    def test_scanner_profile_uses_gateway_loopback_and_private_credentials(self):
        self.env["SKILL_SCANNER_API_KEY"] = "fixture-only-scanner"
        services = self.config(profiles=("skills",))["services"]
        scanner = services["skill-scanner"]
        self.assertEqual(scanner["network_mode"], "service:litellm")
        self.assertTrue(scanner["read_only"])
        self.assertNotIn("ports", scanner)
        self.assertEqual({name for name, spec in services.items()
                          if spec.get("environment", {}).get("SKILL_SCANNER_API_KEY") == "fixture-only-scanner"},
                         {"skill-scanner", "litellm"})
        self.assertNotIn("LITELLM_MASTER_KEY", scanner["environment"])

    def test_default_deployment_connects_litellm_directly_and_keeps_data_private(self):
        config = self.config()
        self.assert_networks(config)
        self.assertEqual(set(config['services']), {'postgres', 'redis', 'delivery-redis', 'litellm-postgres', 'backend', 'frontend', 'litellm'})
        for name, service in config['services'].items():
            self.assertNotIn('build', service)
            self.assertEqual(service['restart'], 'no')
            self.assertFalse(any(k.startswith(('TEST_', 'DASWORK_NATIVE_CONTRACT_MOCK')) for k in service.get('environment', {})))
            if name != 'frontend':
                self.assertFalse(service.get('ports'))
        self.assertTrue(all(v['name'].startswith('daswork-config-test_') for v in config['volumes'].values()))
        self.assertEqual(config['services']['litellm']['command'].count('1'), 1)
        self.assertIn('@litellm-postgres:5432/', config['services']['litellm']['environment']['DATABASE_URL'])
        self.assertIn('litellm', config['services']['backend']['depends_on'])
        self.assertEqual(config['services']['backend']['environment']['ENTERPRISE_NATIVE_LEGACY_GATEWAY_ENABLED'], 'true')
        frontend = config['services']['frontend']
        self.assertEqual({(p['published'], p['target']) for p in frontend['ports']}, {('8002', 80), ('4000', 443)})
        self.assertIn('/etc/nginx/conf.d/inference.conf', {v['target'] for v in frontend['volumes']})
        runtime = next(v for v in frontend['volumes'] if v['target'] == '/srv/daswork-runtime/v1/runtime')
        self.assertEqual(runtime['type'], 'bind')
        self.assertTrue(runtime['read_only'])
        self.assertEqual(runtime['source'], str(deployment.DEPLOYMENT / '.local/runtime-feed'))
        self.assertEqual(frontend['depends_on']['backend']['condition'], 'service_healthy')
        self.assertEqual(frontend['healthcheck']['test'], ['CMD', 'wget', '--quiet', '--spider', 'http://127.0.0.1/'])
        native = config['services']['litellm']
        self.assertIn('redis', native['depends_on'])
        self.assertEqual(native['environment']['DASWORK_NATIVE_REDIS_PASSWORD'], self.values['ENTERPRISE_REDIS_PASSWORD'])
        database_mount = config['services']['litellm-postgres']['volumes'][0]
        self.assertEqual(database_mount['source'], 'native-postgres-data')
        self.assertEqual(config['volumes']['native-postgres-data']['name'], 'daswork-config-test_native-postgres-data')
        self.assertNotIn('native-management', (native['networks']['default'] or {}).get('aliases', []))
        self.assertEqual(set(native['depends_on']), {'litellm-postgres', 'redis'})
        self.assertTrue({'http_proxy', 'https_proxy', 'no_proxy'}.isdisjoint(k.lower() for k in native['environment']))
        self.assertNotIn('DASWORK_NATIVE_CONTROL_ORIGIN', native['environment'])
        self.assertEqual({v['target'] for v in native['volumes'] if v['target'].startswith('/run/daswork-native')},
                         {'/run/daswork-native/ca.crt', '/run/daswork-native/native.crt', '/run/daswork-native/native.key'})
        self.assertFalse(any(key.startswith('DASWORK_NATIVE_CONTROL_CLIENT_') or key == 'DASWORK_NATIVE_CONTROL_CERTIFICATE_SHA256'
                             for key in native['environment']))

    def test_historical_transport_switch_reaches_only_the_backend(self):
        self.env['ENTERPRISE_NATIVE_LEGACY_GATEWAY_ENABLED'] = 'false'
        services = self.config()['services']
        self.assertEqual(services['backend']['environment']['ENTERPRISE_NATIVE_LEGACY_GATEWAY_ENABLED'], 'false')
        self.assertNotIn('ENTERPRISE_NATIVE_LEGACY_GATEWAY_ENABLED', services['litellm']['environment'])

    def test_licensed_overlay_runs_upstream_without_the_legacy_admission_hook(self):
        self.env['LITELLM_LICENSE'] = 'fixture-only'
        runtime = deployment.DEPLOYMENT / 'compose.licensed.yaml'
        build = deployment.DEPLOYMENT / 'compose.licensed-build.yaml'
        config = self.config(runtime)
        self.assert_networks(config)
        gateway = config['services']['litellm']
        self.assertEqual(gateway['environment']['LITELLM_LICENSE'], 'fixture-only')
        self.assertTrue({
            'DASWORK_NATIVE_REQUEST_ADMISSION_PROFILE',
            'DASWORK_NATIVE_CONTROL_ORIGIN',
            'DASWORK_NATIVE_CONTROL_CA_FILE',
        }.isdisjoint(gateway['environment']))
        self.assertNotIn('build', gateway)
        gateway_build = self.config(deployment.DEPLOYMENT / 'compose.dev.yaml', runtime, build)['services']['litellm']['build']
        self.assertEqual(gateway_build['context'], str(deployment.DEPLOYMENT / 'images'))
        self.assertEqual(gateway_build['dockerfile'], 'native-licensed.Dockerfile')

    def test_community_overlay_reuses_v114_cli_without_license_or_legacy_hook(self):
        self.env['LITELLM_LICENSE'] = 'fixture-only'
        licensed = self.config(deployment.DEPLOYMENT / 'compose.licensed.yaml')['services']['litellm']
        config = self.config()
        self.assert_networks(config)
        gateway = config['services']['litellm']
        self.assertEqual(gateway['command'], licensed['command'])
        self.assertEqual(gateway['platform'], licensed['platform'])
        self.assertEqual(set(gateway['environment']), set(licensed['environment']) - {'LITELLM_LICENSE'})
        self.assertNotIn('build', gateway)

    def test_product_build_overlays_preserve_network_boundaries(self):
        source = deployment.DEPLOYMENT / 'compose.dev.yaml'
        artifact = deployment.DEPLOYMENT / 'compose.artifacts.yaml'
        for overlays in ((source,), (source, artifact)):
            with self.subTest(overlays=overlays):
                config = self.config(*overlays)
                self.assert_networks(config)
                self.assertEqual({name for name, spec in config['services'].items() if spec.get('ports')}, {'frontend'})
                self.assertTrue(all(config['services'][service].get('build') for service in ('backend', 'frontend')))
                self.assertNotIn('build', config['services']['litellm'])

    def test_litellm_fixture_uses_renamed_services(self):
        self.env.update(MANAGEMENT_TEST_RUN_ID='abcdef12', TEST_SERVICE_PASSWORD='fixture', TEST_JWT_SECRET='fixture',
            TEST_DELIVERY_KEY='fixture', TEST_COMMAND_KEY_ID='fixture', TEST_COMMAND_KEYS='fixture',
            TEST_NATIVE_TLS_ROOT='/tmp/daswork-config-test', TEST_NATIVE_MASTER_KEY='fixture',
            TEST_NATIVE_SALT_KEY='fixture', TEST_NATIVE_MANAGEMENT_JSON='{}',
            TEST_NATIVE_RESOURCES_ROOT=str(deployment.REPOSITORY / 'management/backend/ruoyi-admin/src/test/resources/enterprise'))
        root = deployment.REPOSITORY / 'management/testing'
        config = self.config(root / 'compose.yml', root / 'compose.native-management.yml',
            root / 'compose.native-health.yml', root / 'compose.native-session.yml')
        self.assert_networks(config)
        self.assert_test_labels(config)
        self.assertEqual(set(config['services']), {'postgres', 'redis', 'delivery-redis', 'litellm-postgres', 'backend', 'frontend', 'litellm'})
        self.assertIn('@litellm-postgres:5432/', config['services']['litellm']['environment']['DATABASE_URL'])
        self.assertEqual(config['services']['litellm']['extra_hosts'], ['api.provider.test=127.0.0.1'])
        config = self.config(root / 'compose.yml', root / 'compose.native-management.yml',
            root / 'compose.native-health.yml', root / 'compose.native-session.yml',
            root / 'compose.native-profile-session.yml', root / 'compose.native-budget-lease.yml',
            profiles=('budget-worker-peer',))
        self.assert_networks(config)
        self.assert_test_labels(config)
        self.assertEqual(set(config['services']['backend-peer']['networks']), {'default', 'enterprise-data'})

    def test_management_fixture_uses_product_base_and_owned_paths(self):
        self.env.update(MANAGEMENT_TEST_RUN_ID='abcdef12', TEST_SERVICE_PASSWORD='fixture', TEST_JWT_SECRET='fixture',
            TEST_DELIVERY_KEY='fixture', TEST_COMMAND_KEY_ID='fixture', TEST_COMMAND_KEYS='fixture')
        config = self.config(deployment.REPOSITORY / 'management/testing/compose.yml')
        self.assert_networks(config)
        self.assert_test_labels(config)
        self.assertEqual(set(config['services']), {'postgres', 'redis', 'delivery-redis', 'backend', 'frontend'})
        backend = config['services']['backend']
        self.assertFalse(backend.get('volumes'))
        self.assertEqual(backend['build']['context'], str(deployment.REPOSITORY / 'management'))
        self.assertTrue(all(port['host_ip'] == '127.0.0.1' and not port.get('published') for port in backend['ports']))
        for mount in config['services']['postgres']['volumes']:
            if mount['type'] == 'bind':
                self.assertTrue(Path(mount['source']).exists())

    def test_community_fixture_uses_candidate_entrypoint_and_no_license_fixture(self):
        root = deployment.REPOSITORY / 'management/testing'
        self.env.update(MANAGEMENT_TEST_RUN_ID='abcdef12', TEST_SERVICE_PASSWORD='fixture', TEST_JWT_SECRET='fixture',
            TEST_DELIVERY_KEY='fixture', TEST_COMMAND_KEY_ID='fixture', TEST_COMMAND_KEYS='fixture',
            TEST_NATIVE_TLS_ROOT='/tmp/daswork-config-test', TEST_NATIVE_MASTER_KEY='fixture',
            TEST_NATIVE_SALT_KEY='fixture', TEST_NATIVE_MANAGEMENT_JSON='{}', TEST_NATIVE_IMAGE=IMAGE_ID,
            TEST_NATIVE_RESOURCES_ROOT=str(deployment.REPOSITORY / 'management/backend/ruoyi-admin/src/test/resources/enterprise'),
            MANAGEMENT_PRODUCTION_BACKEND_IMAGE_ID=IMAGE_ID, MANAGEMENT_PRODUCTION_FRONTEND_IMAGE_ID=IMAGE_ID)
        config = self.config(root / 'compose.yml', root / 'compose.native-management.yml',
            root / 'compose.native-community-provider.yml', root / 'compose.native-production-images.yml')
        self.assert_networks(config)
        self.assert_test_labels(config)
        gateway = config['services']['litellm']
        self.assertEqual(gateway['image'], IMAGE_ID)
        self.assertIsNone(gateway.get('entrypoint'))
        self.assertNotIn('LITELLM_LICENSE', gateway['environment'])
        self.assertNotIn('DASWORK_NATIVE_CONTRACT_MOCK_LICENSE', gateway['environment'])
        self.assertNotIn('DASWORK_NATIVE_SESSION_CHAIN_TEST', gateway['environment'])
        self.assertEqual(gateway['environment']['DASWORK_NATIVE_REDIS_PASSWORD'], self.env['TEST_SERVICE_PASSWORD'])
        self.assertEqual(gateway['command'][:2], ['--config', '/test-native/config.yaml'])
        self.assertNotIn('DASWORK_NATIVE_CONTROL_ORIGIN', gateway['environment'])
        self.assertEqual(gateway['depends_on']['synthetic-provider']['condition'], 'service_healthy')
        provider = config['services']['synthetic-provider']
        self.assertNotIn('ports', provider)
        self.assertEqual(provider['networks']['default']['aliases'], ['api.provider.test'])
        for service in ('backend', 'frontend'):
            self.assertEqual(config['services'][service]['image'], IMAGE_ID)
            self.assertNotIn('build', config['services'][service])


if __name__ == '__main__':
    unittest.main()
