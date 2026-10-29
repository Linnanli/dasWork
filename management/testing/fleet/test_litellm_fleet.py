"""Synthetic metadata tests. No fixture grants fleet, process, retirement or fee authority."""
import contextlib
import copy
import datetime as dt
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch, Mock

MODULE = Path(__file__).resolve().parents[2] / 'scripts/litellm_fleet.py'
spec = importlib.util.spec_from_file_location('litellm_fleet', MODULE)
fleet = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fleet)
CID, OTHER = 'a' * 64, 'b' * 64
IMAGE, DIGEST = 'sha256:' + 'c' * 64, 'sha256:' + 'd' * 64


def manifest():
    now = fleet.utcnow()
    return {'schemaVersion': 1, 'enterpriseId': '843ac3a5-d4ad-48e4-9f68-71c2457d7c99', 'environment': 'fixture', 'revision': '9007199254740993',
        'issuedAt': (now - dt.timedelta(days=1)).isoformat().replace('+00:00', 'Z'),
        'validUntil': (now + dt.timedelta(days=1)).isoformat().replace('+00:00', 'Z'), 'nativeVersion': dict(fleet.VERSION),
        'hosts': [{'hostId': 'c4288d65-8968-40c8-8f19-bd953b959967', 'dockerContext': 'fixture-context', 'dockerEngineId': 'fixture-engine',
                   'composeProject': 'fixture-litellm', 'services': [{'serviceName': 'proxy', 'releaseId': 'fixture-release', 'imageDigest': DIGEST, 'expectedReplicas': 1}]}]}


def container(identity=CID):
    return {'id': identity, 'name': '/fixture-proxy-1', 'imageId': IMAGE, 'project': 'fixture-litellm', 'service': 'proxy', 'replica': '1',
        'oneoff': 'False', 'releaseId': 'fixture-release', 'enterpriseId': '843ac3a5-d4ad-48e4-9f68-71c2457d7c99', 'environment': 'fixture', 'state': 'running', 'startedAt': '2026-10-17T00:00:00.123456789Z',
        'restartCount': 0, 'pid': 1234, 'health': None}


class DockerFixture:
    def __init__(self, rows=None):
        self.rows = [container()] if rows is None else rows
        self.calls = []
        self.engine = 'fixture-engine'
        self.digests = ['fixture.invalid/image@' + DIGEST]
        self.final_ids = None
        self.list_count = 0
        self.fail = False
        self.top_outputs = []
        self.top_calls = 0

    def __call__(self, context, args):
        self.calls.append((context, args))
        if self.fail: raise fleet.FleetError('DOCKER_READ_FAILED')
        if args[0] == 'info': return json.dumps(self.engine).encode()
        if args[0] == 'top':
            self.top_calls += 1
            assert args[2:] == ['-eo', 'pid,ppid,pidns']
            return self.top_outputs.pop(0) if self.top_outputs else b'PID PPID PIDNS\n1234 2 4026534049\n'
        if args[:2] == ['container', 'ls']:
            self.list_count += 1
            values = self.final_ids if self.final_ids is not None and self.list_count > 2 else [row['id'] for row in self.rows if
                ('label=com.docker.compose.project=' + row['project'] in args) or
                ('label=io.daswork.litellm.enterprise-id=' + row['enterpriseId'] in args and 'label=io.daswork.litellm.environment=' + row['environment'] in args)]
        elif args[:2] == ['container', 'inspect']:
            values = [row for row in self.rows if row['id'] in args[4:]]
        elif args[:2] == ['image', 'inspect']: return json.dumps(self.digests).encode()
        else: raise AssertionError(args)
        return b'\n'.join(json.dumps(value).encode() for value in values)


def snapshot(runner=None, document=None):
    return fleet.observe(document or manifest(), 'e' * 64, runner or DockerFixture())


def binding(document, digest='e' * 64, index=0):
    return {'schemaVersion': 1, 'kind': fleet.HOST_BINDING_KIND, 'enterpriseId': document['enterpriseId'],
        'environment': document['environment'], 'hostId': document['hosts'][index]['hostId'],
        'fleetRevision': document['revision'], 'fleetSha256': digest}


def two_hosts():
    document = manifest(); second = copy.deepcopy(document['hosts'][0])
    second.update(hostId='53939db9-e083-4321-bd6e-f6874282b4c6', dockerContext='second', dockerEngineId='second-engine')
    document['hosts'].append(second)
    return document


def host_snapshot(runner=None, document=None, index=0):
    document = document or manifest()
    return fleet.observe(document, 'e' * 64, runner or DockerFixture(),
        host_binding=binding(document, index=index), host_binding_digest='f' * 64)


class FleetTest(unittest.TestCase):
    def test_local_image_content_id_is_an_exact_pin_without_registry_digest_claim(self):
        document = manifest(); document['hosts'][0]['services'][0]['imageDigest'] = IMAGE
        run = DockerFixture(); run.digests = []
        result = snapshot(run, document)
        self.assertEqual('OBSERVED', result['hosts'][0]['state'])
        self.assertEqual([], result['hosts'][0]['containers'][0]['repoDigests'])
        run.rows[0]['imageId'] = DIGEST
        self.assertIn('IMAGE_DIGEST_NOT_VERIFIED', snapshot(run, document)['hosts'][0]['issues'])

    def test_process_census_links_original_host_snapshot_and_retains_both_samples(self):
        document = manifest(); run = DockerFixture(); source = host_snapshot(run, document)
        result = fleet.census_host(document, 'e' * 64, binding(document), 'f' * 64, source, 'a' * 64, run)
        self.assertEqual(fleet.CENSUS_KIND, result['kind'])
        self.assertEqual(source['captureId'], result['sourceCaptureId'])
        self.assertEqual('a' * 64, result['sourceSnapshotSha256'])
        self.assertEqual(1234, result['containers'][0]['entryEngineHostPid'])
        self.assertEqual(result['containers'][0]['before'], result['containers'][0]['after'])
        self.assertEqual(4026534049, result['containers'][0]['before'][0]['pidNamespaceInode'])
        self.assertEqual(2, run.top_calls)
        self.assertEqual([], result['observationIssues'])
        self.assertEqual('UNVERIFIED', result['retirementConclusion'])
        self.assertIn('NATIVE_WORKER_CHANNELS_NOT_CONNECTED', result['blockedReasons'])

    def test_process_census_retains_process_change_without_claiming_worker_completeness(self):
        document = manifest(); run = DockerFixture(); source = host_snapshot(run, document)
        run.top_outputs = [b'PID PPID PIDNS\n1234 2 4026534049\n',
                           b'PID PPID PIDNS\n1234 2 4026534049\n2345 1234 4026534049\n']
        result = fleet.census_host(document, 'e' * 64, binding(document), 'f' * 64, source, 'a' * 64, run)
        self.assertEqual(['PROCESS_SET_CHANGED_DURING_CENSUS'], result['observationIssues'])
        self.assertEqual(1, len(result['containers'][0]['before']))
        self.assertEqual(2, len(result['containers'][0]['after']))
        self.assertEqual('UNVERIFIED', result['retirementConclusion'])

    def test_process_census_rejects_malformed_top_and_source_before_docker(self):
        for raw in [b'', b'PID PPID CMD\n1 0 sleep\n', b'PID PPID PIDNS\n1 0 -1\n',
                    b'PID PPID PIDNS\n1 0 4026534049\n1 0 4026534049\n',
                    b'PID PPID PIDNS\n1 0 4026534049 secret\n']:
            with self.subTest(raw=raw), self.assertRaises(fleet.FleetError): fleet.top_processes(raw)
        document = manifest(); source = host_snapshot(document=document)
        with patch.object(fleet, 'DockerRunner') as constructor:
            with self.assertRaisesRegex(fleet.FleetError, 'CENSUS_SOURCE_MISMATCH'):
                fleet.census_host(document, 'e' * 64, binding(document), 'a' * 64, source, 'a' * 64)
            constructor.assert_not_called()

    def test_docker_fractional_timestamps_work_on_python39_without_rewriting_original_nanoseconds(self):
        for size in range(1, 10):
            fraction = '123456789'[:size]
            parsed = fleet.instant('2026-10-17T00:00:00.' + fraction + 'Z')
            self.assertEqual(int(fraction[:6].ljust(6, '0')), parsed.microsecond)
        row = container(); fleet.validate_container(row, False)
        self.assertEqual('2026-10-17T00:00:00.123456789Z', row['startedAt'])
        for value in ['2026-10-17T00:00:00.1234567890Z', '2026-02-30T00:00:00Z', '2026-10-17T00:00:60Z',
                      '2026-10-17T00:00:00+00:00', '2026-10-17T00:00:00.Z']:
            with self.subTest(value=value), self.assertRaises(fleet.FleetError): fleet.instant(value)

    def test_host_binding_is_exact_to_scope_revision_manifest_and_registered_host(self):
        document = manifest(); good = binding(document)
        self.assertIs(document['hosts'][0], fleet.bound_host(good, document, 'e' * 64))
        cases = [('enterpriseId', '11111111-1111-1111-1111-111111111111', 'HOST_BINDING_SCOPE_MISMATCH'),
                 ('environment', 'elsewhere', 'HOST_BINDING_SCOPE_MISMATCH'),
                 ('fleetRevision', '9007199254740992', 'HOST_BINDING_REVISION_MISMATCH'),
                 ('fleetRevision', 9007199254740993, 'HOST_BINDING_REVISION_MISMATCH'),
                 ('fleetSha256', 'a' * 64, 'HOST_BINDING_MANIFEST_MISMATCH'),
                 ('hostId', '11111111-1111-1111-1111-111111111111', 'HOST_BINDING_HOST_UNKNOWN'),
                 ('schemaVersion', True, 'INVALID_FLEET_INPUT'), ('kind', 'PROVEN_HOST', 'INVALID_FLEET_INPUT'),
                 ('dockerContext', 'arbitrary-context', 'INVALID_FLEET_INPUT'), ('apiKey', 'private-marker', 'INVALID_FLEET_INPUT')]
        for key, value, code in cases:
            bad = copy.deepcopy(good); bad[key] = value
            with self.subTest(key=key, value=value), self.assertRaisesRegex(fleet.FleetError, '^' + code + '$'):
                fleet.bound_host(bad, document, 'e' * 64)
        for key in good:
            bad = copy.deepcopy(good); del bad[key]
            with self.subTest(missing=key), self.assertRaises(fleet.FleetError): fleet.bound_host(bad, document, 'e' * 64)

    def test_bound_capture_queries_only_selected_context_retains_full_manifest_and_never_claims_full_fleet(self):
        document = two_hosts(); run = DockerFixture(); run.engine = 'second-engine'
        result = host_snapshot(run, document, 1); fleet.validate_snapshot(result)
        self.assertEqual(fleet.HOST_SNAPSHOT_KIND, result['kind']); self.assertEqual(fleet.HOST_SCOPE, result['scope'])
        self.assertEqual(2, len(result['manifest']['hosts'])); self.assertEqual(1, len(result['hosts']))
        self.assertEqual('53939db9-e083-4321-bd6e-f6874282b4c6', result['hosts'][0]['hostId'])
        self.assertEqual({'second'}, {context for context, _ in run.calls})
        self.assertEqual('OBSERVED', result['hosts'][0]['state'])
        self.assertIn('ONLY_ONE_DECLARED_HOST_COLLECTED', result['blockedReasons'])
        self.assertEqual('UNVERIFIED', result['retirementConclusion'])
        result = host_snapshot(document=document)
        result['hosts'].append(copy.deepcopy(result['hosts'][0]))
        with self.assertRaises(fleet.FleetError): fleet.validate_snapshot(result)

    def test_host_binding_mismatch_missing_pin_and_expiry_skip_all_docker_calls(self):
        document = manifest(); bad = binding(document); bad['fleetSha256'] = 'a' * 64; run = Mock()
        with self.assertRaisesRegex(fleet.FleetError, 'HOST_BINDING_MANIFEST_MISMATCH'):
            fleet.observe(document, 'e' * 64, run, host_binding=bad, host_binding_digest='f' * 64)
        with self.assertRaisesRegex(fleet.FleetError, 'INVALID_DIGEST'):
            fleet.observe(document, 'e' * 64, run, host_binding=binding(document))
        values = [fleet.utcnow(), fleet.utcnow() + dt.timedelta(days=2)]
        clock = Mock(side_effect=lambda: values.pop(0) if len(values) > 1 else values[0])
        result = fleet.observe(document, 'e' * 64, run, clock, host_binding=binding(document), host_binding_digest='f' * 64)
        run.assert_not_called(); fleet.validate_snapshot(result)
        self.assertEqual(document['hosts'][0]['hostId'], result['hosts'][0]['hostId'])
        self.assertIn('FLEET_INPUT_EXPIRED_DURING_CAPTURE', result['observationIssues'])

    def test_host_cli_validates_both_pinned_files_before_constructing_docker_or_writing_evidence(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory); source = root / 'fleet.json'; host = root / 'private-node.json'; output = root / 'out.json'
            document = two_hosts(); source.write_text(json.dumps(document)); pin = hashlib.sha256(source.read_bytes()).hexdigest()
            good = binding(document, pin)
            def invoke(value, pin_override=None):
                host.write_text(json.dumps(value)); host_pin = hashlib.sha256(host.read_bytes()).hexdigest()
                stderr = io.StringIO()
                with patch.object(fleet, 'DockerRunner') as constructor, contextlib.redirect_stderr(stderr):
                    status = fleet.main(['observe-host', '--manifest', str(source), '--sha256', pin, '--host-file', str(host),
                        '--host-sha256', pin_override or host_pin, '--output', str(output)])
                constructor.assert_not_called(); self.assertFalse(output.exists())
                self.assertEqual(2, status); self.assertNotIn(str(host), stderr.getvalue())
                self.assertNotIn('private-marker', stderr.getvalue())
                return json.loads(stderr.getvalue())['error']
            for key, value in [('enterpriseId', 'elsewhere'), ('environment', 'other'), ('fleetRevision', '1'),
                               ('fleetSha256', 'a' * 64), ('hostId', 'unknown'), ('secret', 'private-marker')]:
                bad = {**good, key: value}
                with self.subTest(key=key): invoke(bad)
            self.assertEqual('DIGEST_MISMATCH', invoke(good, 'a' * 64))
            self.assertEqual('INPUT_TOO_LARGE', invoke({**good, 'secret': 'x' * 65_536}))
            host.write_text(json.dumps(good)); host_pin = hashlib.sha256(host.read_bytes()).hexdigest()
            stdout = io.StringIO()
            with patch.object(fleet, 'DockerRunner') as constructor, contextlib.redirect_stdout(stdout):
                self.assertEqual(0, fleet.main(['validate-host', '--manifest', str(source), '--sha256', pin,
                    '--host-file', str(host), '--host-sha256', host_pin]))
            constructor.assert_not_called(); self.assertEqual('VALID_HOST_BINDING_INPUT', json.loads(stdout.getvalue())['state'])
            self.assertEqual(2, json.loads(stdout.getvalue())['hostCount'])

    def test_bound_cli_records_engine_mismatch_as_unavailable_and_does_not_inspect_containers(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory); source, host, output = [root / name for name in ['fleet.json', 'host.json', 'out.json']]
            document = manifest(); source.write_text(json.dumps(document)); pin = hashlib.sha256(source.read_bytes()).hexdigest()
            host.write_text(json.dumps(binding(document, pin))); host_pin = hashlib.sha256(host.read_bytes()).hexdigest()
            runner = DockerFixture(); runner.engine = 'unexpected-engine'
            with patch.object(fleet, 'DockerRunner', return_value=runner), contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(3, fleet.main(['observe-host', '--manifest', str(source), '--sha256', pin,
                    '--host-file', str(host), '--host-sha256', host_pin, '--output', str(output)]))
            result = json.loads(output.read_text()); fleet.validate_snapshot(result)
            self.assertEqual([('fixture-context', ['info', '--format', '{{json .ID}}'])], runner.calls)
            self.assertEqual('UNAVAILABLE', result['hosts'][0]['state'])
            self.assertIn('DOCKER_ENGINE_ID_MISMATCH', result['hosts'][0]['issues'])
            self.assertEqual('UNVERIFIED', result['retirementConclusion'])

    def test_host_comparison_preserves_restart_replacement_and_unknown_originals_in_explicit_host_scope(self):
        before = host_snapshot(); row = container(); row.update(restartCount=1, pid=5678)
        after = host_snapshot(DockerFixture([row]))
        result = fleet.compare(before, after, 'a' * 64, 'b' * 64)
        self.assertEqual('DASWORK_LITELLM_COMPOSE_HOST_COMPARISON_V1', result['kind'])
        self.assertEqual(fleet.HOST_SCOPE, result['scope']); self.assertEqual(before['hostBinding']['hostId'], result['hostId'])
        self.assertEqual('f' * 64, result['beforeHostBindingSha256'])
        self.assertIn('CONTAINER_RESTART_OR_PROCESS_CHANGE', [row['kind'] for row in result['changes']])
        replacement = host_snapshot(DockerFixture([container(OTHER)]))
        result = fleet.compare(after, replacement, 'a' * 64, 'b' * 64)
        slot = next(row for row in result['changes'] if row['kind'] == 'COMPOSE_SLOT_REPLACEMENT_OBSERVED')
        self.assertEqual([CID], slot['originalContainerIds']); self.assertEqual([OTHER], slot['replacementContainerIds'])
        runner = DockerFixture(); runner.fail = True
        result = fleet.compare(replacement, host_snapshot(runner), 'a' * 64, 'b' * 64)
        self.assertIn(OTHER, [row['before']['id'] for row in result['changes'] if row['kind'] == 'CONTAINER_NO_LONGER_OBSERVED'])
        self.assertIn('ONLY_ONE_DECLARED_HOST_COLLECTED', result['blockedReasons'])
        self.assertFalse(any(row['kind'] == 'COMPOSE_SLOT_REPLACEMENT_OBSERVED' for row in result['changes']))

    def test_host_snapshot_cannot_be_mixed_with_full_fleet_other_host_or_unbound_manifest(self):
        before, after = host_snapshot(), snapshot()
        with self.assertRaisesRegex(fleet.FleetError, 'SNAPSHOT_COLLECTION_MODE_MISMATCH'):
            fleet.compare(before, after, 'a' * 64, 'b' * 64)
        document = two_hosts(); runner = DockerFixture(); runner.engine = 'second-engine'
        after = host_snapshot(runner, document, 1)
        with self.assertRaisesRegex(fleet.FleetError, 'SNAPSHOT_HOST_MISMATCH'):
            fleet.compare(before, after, 'a' * 64, 'b' * 64)
        for key, value in [('kind', fleet.SNAPSHOT_KIND), ('scope', fleet.SCOPE),
                           ('manifestSha256', 'a' * 64), ('hostBindingSha256', ''), ('blockedReasons', fleet.GAPS)]:
            bad = copy.deepcopy(before); bad[key] = value
            with self.subTest(key=key), self.assertRaises(fleet.FleetError): fleet.validate_snapshot(bad)
        bad = copy.deepcopy(before); bad['hostBinding']['fleetRevision'] = '1'
        with self.assertRaisesRegex(fleet.FleetError, 'HOST_BINDING_REVISION_MISMATCH'): fleet.validate_snapshot(bad)

    def test_manifest_requires_real_nonempty_scope_pinned_versions_and_unambiguous_hosts(self):
        good = manifest()
        self.assertEqual('9007199254740993', fleet.validate_manifest(good, fleet.utcnow())['revision'])
        changes = [('hosts', []), ('schemaVersion', True), ('revision', '0'), ('revision', str(2**63)),
                   ('nativeVersion', {**fleet.VERSION, 'core': 'latest'}), ('qualified', True)]
        for field, value in changes:
            bad = copy.deepcopy(good); bad[field] = value
            with self.subTest(field=field, value=value), self.assertRaises(fleet.FleetError): fleet.validate_manifest(bad)
        for field in ['hostId', 'dockerContext', 'dockerEngineId']:
            bad = copy.deepcopy(good); second = copy.deepcopy(bad['hosts'][0]); bad['hosts'].append(second)
            second.update(hostId='53939db9-e083-4321-bd6e-f6874282b4c6', dockerContext='second', dockerEngineId='second-engine')
            second[field] = good['hosts'][0][field]
            with self.subTest(field=field), self.assertRaises(fleet.FleetError): fleet.validate_manifest(bad)
        for bad_name in ['../prod', 'prod;touch /tmp/x', '--host=elsewhere', 'ssh://host']:
            bad = copy.deepcopy(good); bad['hosts'][0]['dockerContext'] = bad_name
            with self.subTest(context=bad_name), self.assertRaises(fleet.FleetError): fleet.validate_manifest(bad)

    def test_raw_input_pin_strict_json_limits_and_regular_file_only(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory); source = root / 'fleet.json'; raw = json.dumps(manifest()).encode(); source.write_bytes(raw)
            digest = hashlib.sha256(raw).hexdigest()
            self.assertEqual('fixture', fleet.pinned(source, digest)['environment'])
            source.write_bytes(raw + b' ')
            with self.assertRaisesRegex(fleet.FleetError, 'DIGEST_MISMATCH'): fleet.pinned(source, digest)
            source.write_bytes(raw); link = root / 'link'; link.symlink_to(source)
            with self.assertRaises(fleet.FleetError): fleet.pinned(link, digest)
            fifo = root / 'fifo'; os.mkfifo(fifo)
            with self.assertRaisesRegex(fleet.FleetError, 'REGULAR_FILE_REQUIRED'): fleet.pinned(fifo, digest)
            with self.assertRaisesRegex(fleet.FleetError, 'INPUT_TOO_LARGE'): fleet.pinned(source, digest, 2)
        for raw in [b'{"a":1,"a":2}', b'{"a":NaN}', b'{"a":Infinity}', b'{}{}', b'\xc3\x28']:
            with self.subTest(raw=raw), self.assertRaises(fleet.FleetError): fleet.parse(raw)

    def test_invalid_expired_input_never_constructs_a_docker_client_or_leaks_path(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / 'private-customer-fleet.json'
            document = manifest(); document['validUntil'] = document['issuedAt']; source.write_text(json.dumps(document))
            stderr = io.StringIO()
            with patch.object(fleet, 'DockerRunner') as constructor, contextlib.redirect_stderr(stderr):
                self.assertEqual(2, fleet.main(['observe', '--manifest', str(source), '--sha256', hashlib.sha256(source.read_bytes()).hexdigest(), '--output', str(Path(directory) / 'out.json')]))
            constructor.assert_not_called()
            self.assertNotIn(str(source), stderr.getvalue())
            self.assertEqual({'error': 'INVALID_FLEET_INPUT'}, json.loads(stderr.getvalue()))

    def test_success_is_only_container_metadata_and_queries_are_read_only(self):
        run = DockerFixture(); result = snapshot(run)
        fleet.validate_snapshot(result)
        host = result['hosts'][0]
        self.assertEqual('OBSERVED', host['state']); self.assertEqual([], host['issues'])
        self.assertEqual([DIGEST], host['containers'][0]['repoDigests'])
        self.assertEqual('UNVERIFIED', result['retirementConclusion']); self.assertEqual(fleet.GAPS, result['blockedReasons'])
        self.assertEqual({('container', 'ls'), ('container', 'inspect'), ('image', 'inspect'), ('info', '--format')}, {tuple(args[:2]) for _, args in run.calls})
        self.assertIn('--all', run.calls[1][1]); self.assertNotIn('.Env', fleet.INSPECT_FORMAT)
        self.assertNotIn('{{json .}}', fleet.INSPECT_FORMAT)

    def test_engine_mismatch_stops_before_container_read(self):
        run = DockerFixture(); run.engine = 'different-engine'; result = snapshot(run)
        self.assertEqual(['DOCKER_ENGINE_ID_MISMATCH'], result['hosts'][0]['issues'])
        self.assertEqual(1, len(run.calls)); self.assertEqual([], result['hosts'][0]['containers'])
        self.assertEqual(['HOST_OBSERVATION_INCOMPLETE'], result['observationIssues'])

    def test_missing_replicas_extra_services_stopped_state_release_and_image_drift_remain_gaps(self):
        variations = [('state', 'exited', 'CONTAINER_NOT_RUNNING'), ('releaseId', 'other', 'RELEASE_ID_MISMATCH'),
                      ('service', 'unknown', 'UNREGISTERED_COMPOSE_SERVICE'), ('replica', '2', 'COMPOSE_REPLICA_ID_MISMATCH'),
                      ('oneoff', 'True', 'COMPOSE_ONEOFF_OR_UNKNOWN'), ('health', 'unhealthy', 'CONTAINER_HEALTH_NOT_READY'),
                      ('enterpriseId', '', 'FLEET_OWNERSHIP_LABEL_MISMATCH')]
        for field, value, reason in variations:
            row = container(); row[field] = value
            with self.subTest(field=field): self.assertIn(reason, snapshot(DockerFixture([row]))['hosts'][0]['issues'])
        self.assertIn('COMPOSE_REPLICA_COUNT_MISMATCH', snapshot(DockerFixture([]))['hosts'][0]['issues'])
        run = DockerFixture(); run.digests = None
        self.assertIn('IMAGE_DIGEST_NOT_VERIFIED', snapshot(run)['hosts'][0]['issues'])
        self.assertIn('COMPOSE_REPLICA_ID_MISMATCH', snapshot(DockerFixture([container(), container(OTHER)]))['hosts'][0]['issues'])

    def test_owned_container_in_another_project_is_still_discovered_and_blocks_the_observation(self):
        extra = container(OTHER); extra['project'] = 'unregistered-project'
        result = snapshot(DockerFixture([container(), extra]))
        host = result['hosts'][0]
        self.assertEqual([CID, OTHER], host['listedContainerIds'])
        self.assertIn('COMPOSE_PROJECT_MISMATCH', host['issues'])
        self.assertIn('COMPOSE_REPLICA_COUNT_MISMATCH', host['issues'])
        self.assertEqual('INCOMPLETE', host['state'])

    def test_capture_race_retains_both_lists_and_cannot_become_a_stable_observation(self):
        run = DockerFixture(); run.final_ids = [OTHER]; result = snapshot(run)
        host = result['hosts'][0]
        self.assertEqual([CID], host['listedContainerIds']); self.assertEqual([OTHER], host['finalListedContainerIds'])
        self.assertEqual(CID, host['containers'][0]['id'])
        self.assertEqual('INCOMPLETE', host['state']); self.assertIn('CONTAINER_SET_CHANGED_DURING_CAPTURE', host['issues'])
        fleet.validate_snapshot(result)

    def test_expiry_during_capture_keeps_every_expected_host_and_skips_external_calls(self):
        document = manifest(); values = [fleet.utcnow(), fleet.utcnow() + dt.timedelta(days=2)]
        clock = Mock(side_effect=lambda: values.pop(0) if len(values) > 1 else values[0]); run = Mock()
        result = fleet.observe(document, 'e' * 64, run, clock)
        run.assert_not_called(); self.assertEqual(1, len(result['hosts']))
        self.assertIn('FLEET_INPUT_EXPIRED_DURING_CAPTURE', result['observationIssues'])
        fleet.validate_snapshot(result)

    def test_restarts_replacements_and_unavailability_preserve_original_ids_without_deletion_claims(self):
        before = snapshot()
        row = container(); row.update(startedAt='2026-10-17T00:01:00Z', restartCount=1, pid=5678)
        after = snapshot(DockerFixture([row]))
        result = fleet.compare(before, after, 'a' * 64, 'b' * 64)
        self.assertEqual('CONTAINER_RESTART_OR_PROCESS_CHANGE', result['changes'][0]['kind'])
        self.assertEqual(0, result['changes'][0]['before']['restartCount'])
        replacement = snapshot(DockerFixture([container(OTHER)]))
        result = fleet.compare(after, replacement, 'a' * 64, 'b' * 64)
        slot = next(row for row in result['changes'] if row['kind'] == 'COMPOSE_SLOT_REPLACEMENT_OBSERVED')
        self.assertEqual([CID], slot['originalContainerIds']); self.assertEqual([OTHER], slot['replacementContainerIds'])
        run = DockerFixture(); run.fail = True; missing = snapshot(run)
        result = fleet.compare(replacement, missing, 'a' * 64, 'b' * 64)
        missing_container = next(row for row in result['changes'] if row['kind'] == 'CONTAINER_NO_LONGER_OBSERVED')
        self.assertEqual(OTHER, missing_container['before']['id'])
        self.assertFalse(any(row['kind'] == 'HOST_CHANNEL_OR_ENGINE_CHANGED' for row in result['changes']))
        self.assertIn('HOST_OBSERVATION_INCOMPLETE', [row['kind'] for row in result['changes']])
        self.assertEqual('UNVERIFIED', result['retirementConclusion'])
        self.assertFalse(any(row['kind'] == 'COMPOSE_SLOT_REPLACEMENT_OBSERVED' for row in result['changes']))

    def test_snapshot_scope_time_order_and_unknown_proof_fields_are_rejected(self):
        before, after = snapshot(), snapshot()
        after['manifest']['environment'] = 'other'
        with self.assertRaisesRegex(fleet.FleetError, 'SNAPSHOT_SCOPE_MISMATCH'): fleet.compare(before, after, 'a' * 64, 'b' * 64)
        after = copy.deepcopy(before); after['startedAt'] = before['startedAt']
        with self.assertRaisesRegex(fleet.FleetError, 'SNAPSHOT_ORDER_INVALID'): fleet.compare(before, after, 'a' * 64, 'b' * 64)
        bad = copy.deepcopy(before); bad['retirementQualified'] = True
        with self.assertRaises(fleet.FleetError): fleet.validate_snapshot(bad)
        bad = copy.deepcopy(before); bad['hosts'][0]['containers'][0]['environmentVariables'] = {'SECRET': 'never-accepted'}
        with self.assertRaises(fleet.FleetError): fleet.validate_snapshot(bad)

    def test_manifest_revision_reuse_and_rollback_are_reported_without_discarding_original_facts(self):
        before, after = snapshot(), snapshot()
        after['manifestSha256'] = 'f' * 64
        result = fleet.compare(before, after, 'a' * 64, 'b' * 64)
        self.assertIn('FLEET_INPUT_REVISION_REUSED', result['observationIssues'])
        after['manifest']['revision'] = '1'
        result = fleet.compare(before, after, 'a' * 64, 'b' * 64)
        self.assertIn('FLEET_INPUT_REVISION_ROLLBACK', result['observationIssues'])
        self.assertEqual(before['captureId'], result['beforeCaptureId'])
        self.assertEqual('UNVERIFIED', result['retirementConclusion'])

    def test_new_evidence_files_are_private_atomic_and_never_overwrite_existing_or_symlink(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory); path = root / 'capture.json'; document = snapshot()
            digest = fleet.write_new(path, document)
            self.assertEqual(hashlib.sha256(path.read_bytes()).hexdigest(), digest)
            self.assertEqual(0o600, path.stat().st_mode & 0o777)
            original = path.read_bytes()
            with self.assertRaisesRegex(fleet.FleetError, 'OUTPUT_ALREADY_EXISTS'): fleet.write_new(path, {})
            self.assertEqual(original, path.read_bytes())
            link = root / 'link.json'; link.symlink_to(path)
            with self.assertRaisesRegex(fleet.FleetError, 'OUTPUT_ALREADY_EXISTS'): fleet.write_new(link, {})
            self.assertEqual([], list(root.glob('.litellm-fleet-*')))

    def test_subprocess_output_is_bounded_and_child_is_reaped_without_forwarding_stderr(self):
        original_popen = subprocess.Popen; processes = []
        def start(_args, **kwargs):
            process = original_popen([sys.executable, '-c', 'import sys,time;sys.stderr.write("private-marker");sys.stdout.buffer.write(b"x"*1200000);sys.stdout.flush();time.sleep(30)'], **kwargs)
            processes.append(process); return process
        runner = object.__new__(fleet.DockerRunner); runner.executable = '/fixture/docker'
        with patch.object(fleet.subprocess, 'Popen', side_effect=start):
            with self.assertRaisesRegex(fleet.FleetError, '^DOCKER_OUTPUT_TOO_LARGE$'): runner('fixture-context', ['info'])
        self.assertTrue(all(p.poll() is not None for p in processes))


class CollectorSignatureTests(unittest.TestCase):
    """Real local OpenSSL signatures; metadata and keys are isolated fixtures, never production sources."""

    def test_process_census_signature_has_distinct_domain_and_strict_samples(self):
        import base64
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary); key = root / 'key.pem'; public = root / 'public.pem'
            subprocess.run(['openssl', 'genpkey', '-algorithm', 'ED25519', '-out', str(key)], check=True,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); key.chmod(0o600)
            subprocess.run(['openssl', 'pkey', '-in', str(key), '-pubout', '-out', str(public)], check=True,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            document = manifest(); source = host_snapshot(document=document)
            evidence = fleet.census_host(document, 'e' * 64, binding(document), 'f' * 64, source, 'a' * 64, DockerFixture())
            path = root / 'census.json'; digest = fleet.write_new(path, evidence)
            signed = fleet.sign_census(path, digest, 'fixture-collector', key)
            self.assertEqual(fleet.CENSUS_SIGNATURE_KIND, signed['kind'])
            self.assertEqual(digest, signed['censusSha256'])
            (root / 'signature').write_bytes(base64.b64decode(signed['signature']))
            for kind, expected in [(fleet.CENSUS_SIGNATURE_KIND, 0), (fleet.SIGNATURE_KIND, 1)]:
                (root / 'message').write_bytes(fleet.signature_payload('fixture-collector', digest, kind))
                result = subprocess.run(['openssl', 'pkeyutl', '-verify', '-rawin', '-pubin', '-inkey', str(public),
                                         '-in', str(root / 'message'), '-sigfile', str(root / 'signature')],
                                        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                self.assertEqual(expected, result.returncode)
            output = root / 'signature.json'
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(0, fleet.main(['sign-census', '--census', str(path), '--sha256', digest,
                    '--collector-id', 'fixture-collector', '--private-key', str(key), '--output', str(output)]))
            self.assertEqual(signed, json.loads(output.read_text()))
            damaged = copy.deepcopy(evidence); damaged['containers'][0]['after'][0]['engineHostPid'] = 9999
            with self.assertRaises(fleet.FleetError): fleet.validate_census(damaged)
            damaged = copy.deepcopy(evidence); damaged['retirementConclusion'] = 'VERIFIED'
            with self.assertRaises(fleet.FleetError): fleet.validate_census(damaged)

    def test_detached_signature_binds_collector_and_exact_snapshot_bytes(self):
        import base64
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            key, public = root / 'key.pem', root / 'public.pem'
            subprocess.run(['openssl', 'genpkey', '-algorithm', 'ED25519', '-out', str(key)], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            key.chmod(0o600)
            document = snapshot()
            path = root / 'snapshot.json'
            digest = fleet.write_new(path, document)
            signed = fleet.sign_snapshot(path, digest, 'fixture-collector', key)
            self.assertEqual(digest, signed['snapshotSha256'])
            self.assertEqual('fixture-collector', signed['collectorId'])
            self.assertEqual(64, len(base64.b64decode(signed['signature'])))
            self.assertEqual({'schemaVersion', 'kind', 'collectorId', 'snapshotSha256', 'signature'}, signed.keys())
            subprocess.run(['openssl', 'pkey', '-in', str(key), '-pubout', '-out', str(public)], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            (root / 'signature').write_bytes(base64.b64decode(signed['signature']))
            for collector, expected in [('fixture-collector', 0), ('different-collector', 1)]:
                (root / 'message').write_bytes(fleet.signature_payload(collector, digest))
                result = subprocess.run(['openssl', 'pkeyutl', '-verify', '-rawin', '-pubin', '-inkey', str(public), '-in', str(root / 'message'), '-sigfile', str(root / 'signature')], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                self.assertEqual(expected, result.returncode)
            output = root / 'signature.json'
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(0, fleet.main(['sign', '--snapshot', str(path), '--sha256', digest, '--collector-id', 'fixture-collector', '--private-key', str(key), '--output', str(output)]))
            self.assertEqual(signed, json.loads(output.read_text()))
            self.assertEqual(0o600, output.stat().st_mode & 0o777)
            with contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(2, fleet.main(['sign', '--snapshot', str(path), '--sha256', digest, '--collector-id', 'fixture-collector', '--private-key', str(key), '--output', str(output)]))
            self.assertEqual(signed, json.loads(output.read_text()))

    def test_bad_key_permissions_symlink_digest_and_non_ed25519_are_rejected(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            key = root / 'key.pem'
            subprocess.run(['openssl', 'genpkey', '-algorithm', 'EC', '-pkeyopt', 'ec_paramgen_curve:P-256', '-out', str(key)], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            key.chmod(0o600)
            path = root / 'snapshot.json'
            digest = fleet.write_new(path, snapshot())
            with self.assertRaisesRegex(fleet.FleetError, '^ED25519_KEY_REQUIRED$'):
                fleet.sign_snapshot(path, digest, 'fixture-collector', key)
            key.chmod(0o644)
            with self.assertRaisesRegex(fleet.FleetError, '^PRIVATE_KEY_PERMISSIONS_REQUIRED$'):
                fleet.sign_snapshot(path, digest, 'fixture-collector', key)
            link = root / 'link.pem'; link.symlink_to(key)
            with self.assertRaisesRegex(fleet.FleetError, '^SIGNATURE_UNAVAILABLE$'):
                fleet.sign_snapshot(path, digest, 'fixture-collector', link)
            with self.assertRaisesRegex(fleet.FleetError, '^DIGEST_MISMATCH$'):
                fleet.sign_snapshot(path, 'a' * 64, 'fixture-collector', key)
            with self.assertRaises(fleet.FleetError):
                fleet.signature_payload('invalid\ncollector', digest)

    def test_signing_failure_never_exposes_private_key_or_openssl_error(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary); key = root / 'key.pem'; key.write_text('private-marker-not-a-key'); key.chmod(0o600)
            path = root / 'snapshot.json'; digest = fleet.write_new(path, snapshot()); error = io.StringIO()
            with contextlib.redirect_stderr(error):
                result = fleet.main(['sign', '--snapshot', str(path), '--sha256', digest, '--collector-id', 'fixture-collector', '--private-key', str(key), '--output', str(root / 'signature.json')])
            self.assertEqual(2, result); self.assertIn('SIGNATURE_UNAVAILABLE', error.getvalue())
            self.assertNotIn('private-marker', error.getvalue()); self.assertNotIn(str(key), error.getvalue()); self.assertFalse((root / 'signature.json').exists())


if __name__ == '__main__': unittest.main()
