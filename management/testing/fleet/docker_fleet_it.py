"""Explicit local-Docker integration test; creates only uniquely labelled disposable sleep containers."""
import contextlib
import datetime as dt
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
import uuid

MODULE = Path(__file__).resolve().parents[2] / 'scripts/litellm_fleet.py'
spec = importlib.util.spec_from_file_location('fleet_under_test', MODULE)
fleet = importlib.util.module_from_spec(spec); spec.loader.exec_module(fleet)


class DockerFleetIT(unittest.TestCase):
    def test_real_container_snapshot_restart_replacement_and_unregistered_service(self):
        self.assertEqual('1', os.environ.get('DASWORK_FLEET_DOCKER_IT'), 'Explicit local integration-test opt-in is required')
        docker = shutil.which('docker'); self.assertIsNotNone(docker)
        def command(args):
            result = subprocess.run([docker, *args], capture_output=True, text=True, timeout=60)
            self.assertEqual(0, result.returncode, 'Disposable Docker fixture command failed')
            return result.stdout.strip()
        context = command(['context', 'show'])
        endpoint = json.loads(command(['context', 'inspect', context, '--format', '{{json .Endpoints.docker.Host}}']))
        self.assertTrue(endpoint.startswith('unix://'), 'Integration fixtures require a local Unix Docker context')
        base = ['--context', context]
        image = json.loads(command(base + ['image', 'inspect', '--format', '{"id":{{json .Id}},"digests":{{json .RepoDigests}}}', 'postgres:17-alpine']))
        self.assertTrue(image['digests'], 'Use an already cached digest-addressable image; this test never pulls')
        digest = image['digests'][0].rsplit('@', 1)[-1]
        engine = json.loads(command(base + ['info', '--format', '{{json .ID}}']))
        run_id = uuid.uuid4().hex[:12]; project = 'dw-litellm-fleet-it-' + run_id
        enterprise_id = str(uuid.uuid4())
        marker = 'com.daswork.fleet-test-run=' + run_id
        created, all_created = [], []
        artifacts = os.environ.get('DASWORK_FLEET_IT_ARTIFACTS')
        artifacts = Path(artifacts) / run_id if artifacts else None
        if artifacts is not None:
            self.assertTrue(artifacts.is_absolute(), 'Artifact directory must be absolute')
            artifacts.mkdir(mode=0o700)
        def retain(root):
            if artifacts is None: return
            for path in root.glob('*.json'):
                data = path.read_bytes()
                self.assertNotIn(b'must-never-appear-in-evidence', data)
                target = artifacts / path.name
                with target.open('xb') as stream: stream.write(data)
                target.chmod(0o600)
            index = {path.name: hashlib.sha256(path.read_bytes()).hexdigest() for path in artifacts.glob('*.json')}
            fleet.write_new(artifacts / 'artifact-hashes.json', index)
        def create(service='proxy', running=True, compose_project=None):
            args = ['run' if running else 'create']
            if running: args.append('--detach')
            args += ['--pull', 'never', '--label', marker, '--label', 'com.docker.compose.project=' + (compose_project or project),
                '--label', 'com.docker.compose.service=' + service, '--label', 'com.docker.compose.container-number=1',
                '--label', 'com.docker.compose.oneoff=False', '--label', 'io.daswork.litellm.release-id=fixture-release',
                '--label', 'io.daswork.litellm.enterprise-id=' + enterprise_id, '--label', 'io.daswork.litellm.environment=isolated-fixture',
                '--env', 'FLEET_SECRET_SENTINEL=must-never-appear-in-evidence', '--entrypoint', 'sleep', image['id'], '600']
            identity = command(base + args); created.append(identity); all_created.append(identity); return identity
        def cli(args, expected=0):
            result = subprocess.run([sys.executable, str(MODULE), *args], capture_output=True, text=True, timeout=180)
            detail = result.stderr
            if result.returncode != expected and '--output' in args:
                output = Path(args[args.index('--output') + 1])
                if output.is_file():
                    body = json.loads(output.read_text())
                    detail = json.dumps({'observationIssues': body.get('observationIssues'), 'hostIssues': [h['issues'] for h in body.get('hosts', [])]})
            self.assertEqual(expected, result.returncode, detail)
            self.assertNotIn('must-never-appear-in-evidence', result.stdout + result.stderr)
            return json.loads(result.stderr if expected == 2 else result.stdout)
        try:
            original = create()
            with tempfile.TemporaryDirectory(prefix='daswork-fleet-it-') as directory, contextlib.ExitStack() as retention:
                root = Path(directory); manifest_path = root / 'fleet.json'; now = fleet.utcnow()
                retention.callback(retain, root)
                manifest = {'schemaVersion': 1, 'enterpriseId': enterprise_id, 'environment': 'isolated-fixture', 'revision': '9007199254740993',
                    'issuedAt': (now - dt.timedelta(minutes=1)).isoformat().replace('+00:00', 'Z'),
                    'validUntil': (now + dt.timedelta(hours=1)).isoformat().replace('+00:00', 'Z'), 'nativeVersion': dict(fleet.VERSION),
                    'hosts': [{'hostId': str(uuid.uuid4()), 'dockerContext': context, 'dockerEngineId': engine, 'composeProject': project,
                               'services': [{'serviceName': 'proxy', 'releaseId': 'fixture-release', 'imageDigest': digest, 'expectedReplicas': 1}]}]}
                manifest_path.write_text(json.dumps(manifest)); pin = hashlib.sha256(manifest_path.read_bytes()).hexdigest()
                validated = cli(['validate', '--manifest', str(manifest_path), '--sha256', pin])
                self.assertEqual('9007199254740993', validated['revision'])
                host_path = root / 'host.json'
                host_binding = {'schemaVersion': 1, 'kind': fleet.HOST_BINDING_KIND, 'enterpriseId': enterprise_id,
                    'environment': manifest['environment'], 'hostId': manifest['hosts'][0]['hostId'],
                    'fleetRevision': manifest['revision'], 'fleetSha256': pin}
                host_path.write_text(json.dumps(host_binding)); host_pin = hashlib.sha256(host_path.read_bytes()).hexdigest()
                host_args = ['--host-file', str(host_path), '--host-sha256', host_pin]
                validated_host = cli(['validate-host', '--manifest', str(manifest_path), '--sha256', pin, *host_args])
                self.assertEqual('VALID_HOST_BINDING_INPUT', validated_host['state'])
                self.assertEqual(host_binding['hostId'], validated_host['hostId'])
                def capture(name, expected=0, host_only=False):
                    path = root / name
                    receipt = cli(['observe-host' if host_only else 'observe', '--manifest', str(manifest_path), '--sha256', pin,
                        *(host_args if host_only else []), '--output', str(path)], expected)
                    result = fleet.pinned(path, receipt['sha256'], 16_777_216); fleet.validate_snapshot(result)
                    self.assertNotIn('must-never-appear-in-evidence', path.read_text())
                    self.assertEqual('UNVERIFIED', result['retirementConclusion'])
                    if host_only:
                        self.assertEqual(fleet.HOST_SCOPE, result['scope'])
                        self.assertEqual(host_binding, result['hostBinding'])
                        self.assertIn('ONLY_ONE_DECLARED_HOST_COLLECTED', result['blockedReasons'])
                    return path, receipt['sha256'], result
                first_path, first_hash, first = capture('first.json')
                first_host_path, first_host_hash, first_host = capture('host-first.json', host_only=True)
                self.assertEqual(original, first_host['hosts'][0]['containers'][0]['id'])
                self.assertEqual(original, first['hosts'][0]['containers'][0]['id'])
                self.assertEqual('OBSERVED', first['hosts'][0]['state'])
                self.assertGreater(first['hosts'][0]['containers'][0]['pid'], 0)
                command(base + ['restart', '--time', '1', original])
                second_path, second_hash, second = capture('restarted.json')
                second_host_path, second_host_hash, second_host = capture('host-restarted.json', host_only=True)
                compared = root / 'restart-comparison.json'
                receipt = cli(['compare', '--before', str(first_path), '--before-sha256', first_hash, '--after', str(second_path), '--after-sha256', second_hash, '--output', str(compared)])
                comparison = fleet.pinned(compared, receipt['sha256'], 16_777_216)
                self.assertIn('CONTAINER_RESTART_OR_PROCESS_CHANGE', [row['kind'] for row in comparison['changes']])
                self.assertEqual(original, comparison['changes'][0]['before']['id'])
                host_compared = root / 'host-restart-comparison.json'
                receipt = cli(['compare', '--before', str(first_host_path), '--before-sha256', first_host_hash,
                    '--after', str(second_host_path), '--after-sha256', second_host_hash, '--output', str(host_compared)])
                host_comparison = fleet.pinned(host_compared, receipt['sha256'], 16_777_216)
                self.assertEqual(fleet.HOST_SCOPE, host_comparison['scope'])
                self.assertIn('CONTAINER_RESTART_OR_PROCESS_CHANGE', [row['kind'] for row in host_comparison['changes']])
                extra = create('unregistered', False)
                _, _, incomplete = capture('extra-service.json', 3)
                self.assertIn('UNREGISTERED_COMPOSE_SERVICE', incomplete['hosts'][0]['issues'])
                self.assertIn(extra, incomplete['hosts'][0]['listedContainerIds'])
                _, _, incomplete_host = capture('host-extra-service.json', 3, host_only=True)
                self.assertIn('UNREGISTERED_COMPOSE_SERVICE', incomplete_host['hosts'][0]['issues'])
                command(base + ['rm', '-f', extra]); created.remove(extra)
                misplaced = create('proxy', True, project + '-orphan')
                _, _, incomplete = capture('other-project.json', 3)
                self.assertIn('COMPOSE_PROJECT_MISMATCH', incomplete['hosts'][0]['issues'])
                self.assertIn(misplaced, incomplete['hosts'][0]['listedContainerIds'])
                command(base + ['rm', '-f', misplaced]); created.remove(misplaced)
                command(base + ['rm', '-f', original]); created.remove(original)
                replacement = create()
                third_path, third_hash, third = capture('replacement.json')
                third_host_path, third_host_hash, third_host = capture('host-replacement.json', host_only=True)
                compared = root / 'replacement-comparison.json'
                receipt = cli(['compare', '--before', str(second_path), '--before-sha256', second_hash, '--after', str(third_path), '--after-sha256', third_hash, '--output', str(compared)])
                comparison = fleet.pinned(compared, receipt['sha256'], 16_777_216)
                slot = next(row for row in comparison['changes'] if row['kind'] == 'COMPOSE_SLOT_REPLACEMENT_OBSERVED')
                self.assertEqual([original], slot['originalContainerIds']); self.assertEqual([replacement], slot['replacementContainerIds'])
                self.assertEqual(original, fleet.pinned(first_path, first_hash, 16_777_216)['hosts'][0]['containers'][0]['id'])
                self.assertIn('DOCKER_EVENT_HISTORY_NOT_CONNECTED', comparison['blockedReasons'])
                host_compared = root / 'host-replacement-comparison.json'
                receipt = cli(['compare', '--before', str(second_host_path), '--before-sha256', second_host_hash,
                    '--after', str(third_host_path), '--after-sha256', third_host_hash, '--output', str(host_compared)])
                host_comparison = fleet.pinned(host_compared, receipt['sha256'], 16_777_216)
                slot = next(row for row in host_comparison['changes'] if row['kind'] == 'COMPOSE_SLOT_REPLACEMENT_OBSERVED')
                self.assertEqual([original], slot['originalContainerIds']); self.assertEqual([replacement], slot['replacementContainerIds'])
                self.assertEqual('DASWORK_LITELLM_COMPOSE_HOST_COMPARISON_V1', host_comparison['kind'])
                self.assertEqual(original, fleet.pinned(first_host_path, first_host_hash, 16_777_216)['hosts'][0]['containers'][0]['id'])
                cli(['compare', '--before', str(first_path), '--before-sha256', first_hash,
                    '--after', str(second_host_path), '--after-sha256', second_host_hash, '--output', str(root / 'mixed-must-not-exist.json')], 2)
                self.assertFalse((root / 'mixed-must-not-exist.json').exists())
        finally:
            for identity in created:
                # IDs are only those returned by this run's own create commands; never prune or touch unrelated resources.
                command(base + ['rm', '-f', identity])
            remaining = command(base + ['container', 'ls', '--all', '--quiet', '--filter', 'label=' + marker])
            self.assertEqual('', remaining)
            if artifacts is not None:
                fleet.write_new(artifacts / 'cleanup.json', {'fixtureRunId': run_id, 'createdContainerIds': all_created,
                    'remainingFixtureContainerIds': [], 'cleanupObservedAt': fleet.stamp(), 'nativeLiteLlmRuntimeTested': False,
                    'fixtureImageId': image['id'], 'fixtureImageDigest': digest})


if __name__ == '__main__': unittest.main(verbosity=2)
