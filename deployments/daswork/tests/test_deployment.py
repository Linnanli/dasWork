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
REFERENCE = deployment.NativeImage(IMAGE_ID, clean_room=False, tag_budget_patch=False)
CANDIDATE = deployment.NativeImage(IMAGE_ID, clean_room=True, tag_budget_patch=False)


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
        self.assertEqual(values["DASWORK_NATIVE_VARIANT"], "community-v109")
        self.assertEqual(values["DASWORK_NATIVE_IMAGE"], deployment.COMMUNITY_IMAGE)
        self.assertFalse(values['LITELLM_LICENSE'])
        self.assertNotIn('MOCK', self.env.read_text())
        self.assertEqual(values['ENTERPRISE_NATIVE_ADMIN_ORIGIN'], 'https://litellm:4000')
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

    def test_safe_commands_refuse_volume_deletion_and_secret_dump(self):
        self.write('DASWORK_PROJECT=owned\n')
        for args in [['down', '--volumes'], ['compose', 'config'], ['up', '--build'], ['recover-admin', '--account', 'test.admin']]:
            with self.subTest(args=args), patch('sys.argv', ['daswork', *args]), patch.object(deployment, 'compose') as compose:
                with self.assertRaises(RuntimeError):
                    deployment.main()
                compose.assert_not_called()

    @patch.object(deployment, 'compose')
    def test_licensed_schema_uses_native_migrations_and_refuses_an_unversioned_database(self, compose):
        runtime = deployment.NativeImage(IMAGE_ID, clean_room=False, tag_budget_patch=False, licensed=True)
        compose.return_value = SimpleNamespace(stdout='0\n')
        self.assertTrue(deployment.initialize_native_database({}, runtime))
        compose.assert_called_once()
        for history in ('0', '1'):
            compose.reset_mock()
            compose.side_effect = [SimpleNamespace(stdout='100\n'), SimpleNamespace(stdout=history),
                                   SimpleNamespace(stdout='t')]
            if history == '0':
                with self.assertRaisesRegex(RuntimeError, '缺少迁移历史'):
                    deployment.initialize_native_database({}, runtime)
            else:
                self.assertFalse(deployment.initialize_native_database({}, runtime))
            self.assertTrue(all(call.args[1][:3] == ['exec', '-T', 'litellm-postgres']
                                for call in compose.call_args_list))
        compose.side_effect = [SimpleNamespace(stdout=s) for s in ('100', '1', 'f')]
        with self.assertRaisesRegex(RuntimeError, '记录为空或含未解决'):
            deployment.initialize_native_database({}, runtime)

    @patch.object(deployment, 'compose')
    def test_tag_budget_maintenance_runs_offline_and_keeps_proof_off_command_line(self, compose):
        compose.return_value = SimpleNamespace(stdout='running\n')
        with self.assertRaisesRegex(RuntimeError, '停止 LiteLLM'):
            deployment.tag_budget_maintenance({}, 'upgrade', '{"fixture":"ledger"}')
        compose.assert_called_once()
        compose.reset_mock()
        compose.return_value = SimpleNamespace(stdout='exited\n')
        deployment.tag_budget_maintenance({}, 'rollback', '{"fixture":"ledger"}')
        call = compose.call_args
        self.assertEqual(call.args[1][-3:], ['-m', 'daswork_native_policy.tag_budget', 'rollback'])
        self.assertIn('--no-deps', call.args[1])
        self.assertEqual(call.kwargs, {'input_text': '{"fixture":"ledger"}'})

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

    @patch.object(deployment, 'tag_budget_maintenance')
    @patch.object(deployment, 'native_image', return_value=deployment.NativeImage(IMAGE_ID, False, True))
    def test_fresh_schema_prepares_only_selected_tag_budget_image(self, selected, maintenance):
        self.write('DASWORK_PROJECT=owned\n')
        with (patch('sys.argv', ['daswork', 'up']), patch.object(deployment, 'preflight'),
              patch.object(deployment, 'compose'), patch.object(deployment, 'smoke'),
              patch.object(deployment, 'initialize_native_database') as initialize):
            initialize.return_value = False
            deployment.main()
            selected.assert_called_once_with(deployment.load_config())
            maintenance.assert_not_called()
            initialize.return_value = True
            deployment.main()
            maintenance.assert_called_once_with({**deployment.load_config(), 'DASWORK_NATIVE_IMAGE': IMAGE_ID,
                                                 'DASWORK_LEGACY_OFF_PEAK_DATES': 'false'}, 'upgrade', '{}')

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
        self.assertEqual(deployment.native_image(values), deployment.NativeImage(IMAGE_ID, False, False, True))
        with self.assertRaisesRegex(RuntimeError, 'LITELLM_LICENSE'):
            deployment.native_image({'DASWORK_NATIVE_VARIANT': 'licensed-v109'})

    @patch.object(deployment, 'run')
    def test_community_image_requires_extension_provenance_and_absent_license(self, run):
        labels = {'org.daswork.litellm-runtime': 'community-v109', 'org.daswork.source-commit': 'a' * 40,
                  'org.daswork.source-tree': 'b' * 40, 'org.daswork.extension-reference': 'c' * 40,
                  'org.daswork.source-input-sha256': 'd' * 64}
        values = {'DASWORK_NATIVE_VARIANT': 'community-v109', 'DASWORK_NATIVE_IMAGE': 'test/community:fixture'}
        config = {'Labels': labels, 'Env': []}

        def inspect():
            run.return_value = SimpleNamespace(stdout=json.dumps({'Id': IMAGE_ID, 'Config': config}))

        inspect()
        self.assertEqual(deployment.native_image(values), deployment.NativeImage(IMAGE_ID, False, False, community=True))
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
        labels['org.daswork.litellm-runtime'] = 'community-v109-base'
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
        values = {'DASWORK_NATIVE_VARIANT': 'community-v109'}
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
        candidate = deployment.NativeImage(IMAGE_ID, False, False, community=True)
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
    def test_absent_variant_selects_legacy_and_only_verified_images_enable_date_pricing(self, run):
        deployment.compose({}, ['ps'], build=True)
        args = run.call_args.args[0]
        self.assertIn(str(deployment.DEPLOYMENT / 'compose.legacy.yaml'), args)
        self.assertIn(str(deployment.DEPLOYMENT / 'compose.legacy-build.yaml'), args)
        for label, expected in [('none', False), ('daswork-router-cost-replay-off-peak-dates-v1', True)]:
            run.return_value = SimpleNamespace(stdout=json.dumps({'Id': IMAGE_ID, 'Config': {'Labels': {'org.daswork.runtime-patch': label}}}))
            self.assertEqual(deployment.native_image({}).legacy_date_pricing, expected)

    @patch.object(deployment, 'run')
    def test_clean_room_image_requires_source_identity_and_empty_license(self, run):
        labels = {'org.daswork.litellm-runtime': 'clean-room',
                  'org.daswork.source-commit': 'a' * 40, 'org.daswork.source-tree': 'b' * 40}
        values = {'DASWORK_NATIVE_IMAGE': 'test/candidate:fixture'}

        def inspect(env):
            run.return_value = SimpleNamespace(stdout=json.dumps({
                'Id': IMAGE_ID, 'Config': {'Labels': labels, 'Env': env},
            }))

        inspect(['LITELLM_LICENSE='])
        self.assertEqual(deployment.native_image(values), CANDIDATE)
        self.assertEqual(run.call_args.args[0][-1], values['DASWORK_NATIVE_IMAGE'])
        with self.assertRaisesRegex(RuntimeError, 'LITELLM_LICENSE'):
            deployment.native_image({**values, 'LITELLM_LICENSE': 'fixture'})
        inspect(['LITELLM_LICENSE=fixture'])
        with self.assertRaisesRegex(RuntimeError, 'LITELLM_LICENSE'):
            deployment.native_image(values)
        del labels['org.daswork.source-tree']
        inspect([])
        with self.assertRaisesRegex(RuntimeError, '源码标识'):
            deployment.native_image(values)

    @patch.object(deployment, 'compose')
    def test_clean_room_schema_initializes_only_an_empty_database(self, compose):
        for tables, action in [('0', '--initialize-schema'), ('11', '--check-schema')]:
            with self.subTest(tables=tables):
                compose.reset_mock()
                compose.return_value = SimpleNamespace(stdout=tables)
                self.assertEqual(deployment.initialize_native_database({}, CANDIDATE), tables == '0')
                self.assertEqual(compose.call_count, 2)
                self.assertEqual(compose.call_args.args[1], [
                    'run', '--rm', '--no-deps', '--pull', 'never', '-T', '--entrypoint', 'python', 'litellm',
                    '-m', 'daswork_enterprise', action,
                ])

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

    @patch.object(deployment, 'compose', return_value=SimpleNamespace(stdout='DENIED'))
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
        check_inference.assert_not_called()

    @patch.object(deployment, 'run')
    @patch.object(deployment, 'compose')
    @patch.object(deployment, 'resolved', return_value={'services': {'litellm': {}}})
    @patch.object(deployment, 'check_inference')
    @patch.object(deployment, 'request_status', side_effect=[200, 200, 404])
    def test_clean_room_smoke_checks_running_image_and_readiness_before_schema_and_hook(self, http, _inference,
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
        compose.side_effect = [service, SimpleNamespace(stdout='503\n'),
                               SimpleNamespace(stdout='SCHEMA OK'), SimpleNamespace(stdout='DENIED')]
        with self.assertRaisesRegex(RuntimeError, 'LiteLLM 未就绪'):
            deployment.smoke({}, ('localhost', 8443, object()), CANDIDATE)
        self.assertEqual(compose.call_count, 2)
        self.assertEqual(compose.call_args.args[1][:-1], ['exec', '-T', 'litellm', 'python', '-c'])
        self.assertIn('"/health/readiness"', compose.call_args.args[1][-1])

        http.side_effect = [200, 200, 404]
        compose.reset_mock()
        compose.side_effect = [service, SimpleNamespace(stdout='200\n'),
                               SimpleNamespace(stdout='SCHEMA OK'), SimpleNamespace(stdout='DENIED')]
        deployment.smoke({}, ('localhost', 8443, object()), CANDIDATE)
        self.assertEqual([call.args[1][-3:] for call in compose.call_args_list[2:]], [
            ['-m', 'daswork_enterprise', '--check-schema'], ['-m', 'daswork_enterprise', '--smoke-hook'],
        ])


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
        for service, spec in config['services'].items():
            self.assertEqual(set(spec['networks']), membership[service], service)
        for name, spec in config['networks'].items():
            self.assertEqual(spec['driver'], 'bridge')
            self.assertEqual(spec['name'], self.values['DASWORK_PROJECT'] + '_' + name)
            self.assertEqual(spec.get('internal', False), name != 'default')
        self.assertEqual(config['services']['backend']['networks']['default']['interface_name'], 'daswork-edge')

    def assert_test_labels(self, config):
        for name in ('enterprise-data', 'litellm-data'):
            self.assertEqual(config['networks'][name]['labels']['com.daswork.test-run'], 'abcdef12')

    def test_default_is_seven_services_with_private_stores(self):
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
        frontend = config['services']['frontend']
        self.assertEqual({(p['published'], p['target']) for p in frontend['ports']}, {('8002', 80), ('4000', 443)})
        self.assertIn('/etc/nginx/conf.d/inference.conf', {v['target'] for v in frontend['volumes']})
        native = config['services']['litellm']
        self.assertIn('redis', native['depends_on'])
        self.assertEqual(native['environment']['DASWORK_NATIVE_REDIS_PASSWORD'], self.values['ENTERPRISE_REDIS_PASSWORD'])
        database_mount = config['services']['litellm-postgres']['volumes'][0]
        self.assertEqual(database_mount['source'], 'native-postgres-data')
        self.assertEqual(config['volumes']['native-postgres-data']['name'], 'daswork-config-test_native-postgres-data')
        self.assertIn('native-management', config['services']['litellm']['networks']['default']['aliases'])
        self.assertNotIn('DASWORK_NATIVE_CONTROL_ORIGIN', native['environment'])
        self.assertEqual({v['target'] for v in native['volumes'] if v['target'].startswith('/run/daswork-native')},
                         {'/run/daswork-native/ca.crt', '/run/daswork-native/native.crt', '/run/daswork-native/native.key'})
        self.assertFalse(any(key.startswith('DASWORK_NATIVE_CONTROL_CLIENT_') or key == 'DASWORK_NATIVE_CONTROL_CERTIFICATE_SHA256'
                             for key in native['environment']))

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

    def test_community_overlay_reuses_v109_cli_without_license_or_legacy_hook(self):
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

    def test_legacy_runtime_and_builder_are_opt_in(self):
        root = deployment.DEPLOYMENT
        config = self.config(root / 'compose.dev.yaml', root / 'compose.legacy.yaml', root / 'compose.legacy-build.yaml')
        gateway = config['services']['litellm']
        self.assertEqual(gateway['image'], deployment.LEGACY_IMAGE)
        self.assertNotIn('platform', gateway)
        self.assertIn('--workers', gateway['command'])
        self.assertEqual(gateway['environment']['DASWORK_NATIVE_CONTROL_ORIGIN'], 'https://backend:9444')
        self.assertEqual(gateway['build']['context'], str(deployment.REPOSITORY / 'management/litellm-runtime/native-policy-v1'))
        self.assertTrue(config['services']['backend']['environment']['SPRING_PROFILES_ACTIVE'].endswith('enterprise-native-legacy'))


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
        config = self.config(root / 'compose.yml', root / 'compose.native-management.yml',
            root / 'compose.native-health.yml', root / 'compose.native-session.yml',
            root / 'compose.native-profile-session.yml', root / 'compose.native-budget-lease.yml',
            profiles=('budget-worker-peer',))
        self.assert_networks(config)
        self.assert_test_labels(config)
        self.assertEqual(config['services']['backend-peer']['networks']['default']['interface_name'], 'daswork-edge')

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

    def test_clean_room_fixture_uses_candidate_entrypoint_and_no_license_fixture(self):
        root = deployment.REPOSITORY / 'management/testing'
        self.env.update(MANAGEMENT_TEST_RUN_ID='abcdef12', TEST_SERVICE_PASSWORD='fixture', TEST_JWT_SECRET='fixture',
            TEST_DELIVERY_KEY='fixture', TEST_COMMAND_KEY_ID='fixture', TEST_COMMAND_KEYS='fixture',
            TEST_NATIVE_TLS_ROOT='/tmp/daswork-config-test', TEST_NATIVE_MASTER_KEY='fixture',
            TEST_NATIVE_SALT_KEY='fixture', TEST_NATIVE_MANAGEMENT_JSON='{}', TEST_NATIVE_IMAGE=IMAGE_ID,
            TEST_NATIVE_RESOURCES_ROOT=str(deployment.REPOSITORY / 'management/backend/ruoyi-admin/src/test/resources/enterprise'),
            MANAGEMENT_PRODUCTION_BACKEND_IMAGE_ID=IMAGE_ID, MANAGEMENT_PRODUCTION_FRONTEND_IMAGE_ID=IMAGE_ID)
        config = self.config(root / 'compose.yml', root / 'compose.native-management.yml',
            root / 'compose.native-clean-room.yml', root / 'compose.native-production-images.yml')
        self.assert_networks(config)
        self.assert_test_labels(config)
        gateway = config['services']['litellm']
        self.assertEqual(gateway['image'], IMAGE_ID)
        self.assertIsNone(gateway.get('entrypoint'))
        self.assertEqual(gateway['environment']['LITELLM_LICENSE'], '')
        self.assertNotIn('DASWORK_NATIVE_CONTRACT_MOCK_LICENSE', gateway['environment'])
        self.assertNotIn('DASWORK_NATIVE_SESSION_CHAIN_TEST', gateway['environment'])
        self.assertEqual(gateway['environment']['DASWORK_NATIVE_REDIS_PASSWORD'], self.env['TEST_SERVICE_PASSWORD'])
        self.assertEqual(gateway['environment']['DASWORK_NATIVE_REQUEST_ADMISSION_PROFILE'], 'LITELLM_SESSION_ADMISSION_V1')
        self.assertEqual(gateway['environment']['DASWORK_NATIVE_CONTROL_ORIGIN'], 'https://backend:9444')
        self.assertEqual(gateway['depends_on']['synthetic-provider']['condition'], 'service_healthy')
        provider = config['services']['synthetic-provider']
        self.assertNotIn('ports', provider)
        self.assertEqual(provider['networks']['default']['aliases'], ['api.provider.test'])
        for service in ('backend', 'frontend'):
            self.assertEqual(config['services'][service]['image'], IMAGE_ID)
            self.assertNotIn('build', config['services'][service])


if __name__ == '__main__':
    unittest.main()
