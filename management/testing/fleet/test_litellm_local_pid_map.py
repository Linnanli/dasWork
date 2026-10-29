"""Host-local PID mapping tests use isolated procfs and Docker metadata fixtures."""
import copy
import base64
import hashlib
import contextlib
import importlib.util
import io
import json
import os
from pathlib import Path
import stat
import sys
import tempfile
import subprocess
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from test_litellm_fleet import DockerFixture, binding, host_snapshot, manifest

MODULE = Path(__file__).resolve().parents[2] / "scripts/litellm_local_pid_map.py"
sys.path.insert(0, str(MODULE.parent))
spec = importlib.util.spec_from_file_location("litellm_local_pid_map", MODULE)
mapping = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mapping)
fleet = mapping.fleet


class LocalDocker(DockerFixture):
    def __init__(self, endpoint):
        super().__init__()
        self.endpoint = endpoint

    def __call__(self, context, args):
        if args[0] == "context":
            self.calls.append((context, args))
            return json.dumps(self.endpoint).encode()
        return super().__call__(context, args)


def proc_fixture(root, pid=1234, start=777, namespace="4026534049", nspid=None):
    directory = root / str(pid)
    (directory / "ns").mkdir(parents=True, exist_ok=True)
    (directory / "ns" / "pid").unlink(missing_ok=True)
    (directory / "ns" / "pid").symlink_to("pid:[" + namespace + "]")
    (directory / "status").write_text("Name:\tfixture\nNSpid:\t" + (nspid or f"{pid}\t1") + "\n")
    fields = ["S"] + ["1"] * 18 + [str(start)]
    (directory / "stat").write_text(f"{pid} (fixture worker) " + " ".join(fields) + "\n")


class LocalPidMapTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        socket_path = str(self.root / "docker.sock")
        real_stat = os.stat
        def socket_stat(path, *args, **kwargs):
            if str(path) == socket_path:
                return SimpleNamespace(st_mode=stat.S_IFSOCK)
            return real_stat(path, *args, **kwargs)
        patcher = patch.object(mapping.os, "stat", side_effect=socket_stat)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.run = LocalDocker("unix://" + socket_path)
        self.document = manifest()
        self.source = host_snapshot(self.run, self.document)
        self.census = fleet.census_host(self.document, "e" * 64, binding(self.document),
                                        "f" * 64, self.source, "a" * 64, self.run)
        proc_fixture(self.root / "proc")

    def map(self, **overrides):
        values = dict(manifest=self.document, manifest_sha="e" * 64,
                      binding=binding(self.document), binding_sha="f" * 64,
                      snapshot=self.source, snapshot_sha="a" * 64,
                      census=self.census, census_sha="b" * 64,
                      run=self.run, proc_root=self.root / "proc", system="linux")
        values.update(overrides)
        return mapping.map_local_processes(**values)

    def test_stable_local_process_maps_to_namespace_pid_and_start_ticks(self):
        result = self.map()
        mapping.validate_map(result)
        self.assertEqual(mapping.KIND, result["kind"])
        self.assertEqual("b" * 64, result["censusSha256"])
        process = result["containers"][0]["processes"][0]
        self.assertEqual({"engineHostPid": 1234, "parentEngineHostPid": 2,
                          "pidNamespaceInode": 4026534049, "namespacePid": 1,
                          "hostStartTicks": 777}, process)
        self.assertEqual("UNVERIFIED", result["retirementConclusion"])
        self.assertIn("HOST_LOCAL_PROCFS_NOT_INDEPENDENTLY_ATTESTED", result["blockedReasons"])
        self.assertEqual(4, self.run.top_calls)

    def executable_fixture(self, content=b"\x7fELFexplicit-nonexecuted-fixture"):
        binary = self.root / "python3.13"
        binary.write_bytes(content)
        link = self.root / "proc" / "1234" / "exe"
        link.unlink(missing_ok=True)
        link.symlink_to(binary)
        return binary

    def test_v2_reads_actual_executable_bytes_for_every_original_process(self):
        binary = self.executable_fixture()
        result = self.map(include_executables=True)
        self.assertEqual((2, mapping.KIND_V2), (result["schemaVersion"], result["kind"]))
        process = result["containers"][0]["processes"][0]
        self.assertEqual("python3.13", process["executableName"])
        self.assertEqual(hashlib.sha256(binary.read_bytes()).hexdigest(), process["executableSha256"])
        self.assertEqual(1, len(result["containers"][0]["processes"]))
        for change in [{"schemaVersion": 1}, {"kind": mapping.KIND}, {"schemaVersion": True}]:
            invalid = {**result, **change}
            with self.assertRaises(fleet.FleetError): mapping.validate_map(invalid)
        for field in mapping.EXECUTABLE_KEYS:
            invalid = copy.deepcopy(result)
            del invalid["containers"][0]["processes"][0][field]
            with self.assertRaises(fleet.FleetError): mapping.validate_map(invalid)

    def test_v2_missing_or_non_elf_executable_cannot_be_silently_excluded(self):
        with self.assertRaisesRegex(fleet.FleetError, "PROCFS_EXECUTABLE_UNAVAILABLE"):
            self.map(include_executables=True)
        self.executable_fixture(b"text-only-explicit-fixture")
        with self.assertRaisesRegex(fleet.FleetError, "PROCFS_EXECUTABLE_UNAVAILABLE"):
            self.map(include_executables=True)

    def test_v2_exec_change_without_pid_restart_fails_closed(self):
        binary = self.executable_fixture()
        original = mapping.proc_executable
        reads = 0
        def change(*args):
            nonlocal reads
            reads += 1
            if reads == 2: binary.write_bytes(b"\x7fELFchanged-at-same-pid")
            return original(*args)
        with patch.object(mapping, "proc_executable", side_effect=change):
            with self.assertRaisesRegex(fleet.FleetError, "PROCFS_EXECUTABLE_CHANGED"):
                self.map(include_executables=True)

    def test_v2_signature_cannot_be_replayed_as_v1(self):
        self.executable_fixture()
        key = self.root / "private.pem"
        subprocess.run(["openssl", "genpkey", "-algorithm", "ED25519", "-out", str(key)],
                       check=True, capture_output=True)
        key.chmod(0o600)
        path = self.root / "v2.json"; digest = fleet.write_new(path, self.map(include_executables=True))
        signed = mapping.sign_map(path, digest, "fixture-collector", key)
        self.assertEqual(fleet.PID_MAP_V2_SIGNATURE_KIND, signed["kind"])
        with self.assertRaisesRegex(fleet.FleetError, "SIGNATURE_DOMAIN_MISMATCH"):
            fleet.sign_document(path, digest, "fixture-collector", key, fleet.PID_MAP_SIGNATURE_KIND, mapping.validate_map)
        public = self.root / "public.pem"
        subprocess.run(["openssl", "pkey", "-in", str(key), "-pubout", "-out", str(public)],
                       check=True, capture_output=True)
        signature = self.root / "signature"; signature.write_bytes(base64.b64decode(signed["signature"]))
        for kind, expected in [(fleet.PID_MAP_V2_SIGNATURE_KIND, 0), (fleet.PID_MAP_SIGNATURE_KIND, 1)]:
            message = self.root / "message"; message.write_bytes(fleet.signature_payload("fixture-collector", digest, kind))
            result = subprocess.run(["openssl", "pkeyutl", "-verify", "-rawin", "-pubin", "-inkey", str(public),
                                     "-in", str(message), "-sigfile", str(signature)], capture_output=True)
            self.assertEqual(expected, result.returncode)

    def test_remote_docker_and_non_linux_stop_before_procfs_or_engine_reads(self):
        with self.assertRaisesRegex(fleet.FleetError, "LOCAL_LINUX_REQUIRED"):
            self.map(system="darwin")
        self.assertEqual(2, self.run.top_calls)
        self.run.endpoint = "tcp://remote.invalid:2376"
        with self.assertRaisesRegex(fleet.FleetError, "LOCAL_DOCKER_CONTEXT_REQUIRED"):
            self.map()
        self.assertEqual(2, self.run.top_calls)

    def test_namespace_mismatch_or_wrong_host_pid_namespace_fails_closed(self):
        proc_fixture(self.root / "proc", namespace="4026534050")
        with self.assertRaisesRegex(fleet.FleetError, "PID_MAP_NAMESPACE_MISMATCH"):
            self.map()
        proc_fixture(self.root / "proc", nspid="9999\t1")
        with self.assertRaisesRegex(fleet.FleetError, "PROCFS_NOT_HOST_PID_NAMESPACE"):
            self.map()

    def test_process_reuse_after_second_engine_sample_fails_closed(self):
        original = mapping.proc_identity
        calls = 0
        def changed(*args):
            nonlocal calls
            calls += 1
            result = original(*args)
            if calls == 2:
                result["hostStartTicks"] += 1
            return result
        with patch.object(mapping, "proc_identity", side_effect=changed):
            with self.assertRaisesRegex(fleet.FleetError, "PID_MAP_PROCESS_CHANGED"):
                self.map()

    def test_source_and_census_changes_stop_before_docker(self):
        bad = copy.deepcopy(self.census)
        bad["sourceSnapshotSha256"] = "c" * 64
        count = len(self.run.calls)
        with self.assertRaisesRegex(fleet.FleetError, "PID_MAP_CENSUS_INCOMPLETE"):
            self.map(census=bad)
        self.assertEqual(count, len(self.run.calls))
        bad = copy.deepcopy(self.census)
        bad["observationIssues"] = ["PROCESS_SET_CHANGED_DURING_CENSUS"]
        bad["containers"][0]["after"].append({"engineHostPid": 2345,
            "parentEngineHostPid": 1234, "pidNamespaceInode": 4026534049})
        with self.assertRaisesRegex(fleet.FleetError, "PID_MAP_CENSUS_INCOMPLETE"):
            self.map(census=bad)
        self.assertEqual(count, len(self.run.calls))

    def test_procfs_symlink_and_malformed_stat_are_rejected_without_raw_content(self):
        identity = self.root / "proc" / "1234"
        (identity / "stat").write_text("1234 (private-marker) S\n")
        with self.assertRaisesRegex(fleet.FleetError, "PROCFS_IDENTITY_INVALID"):
            self.map()
        (identity / "stat").unlink()
        (identity / "stat").symlink_to(self.root / "secret")
        (self.root / "secret").write_text("private-marker")
        with self.assertRaisesRegex(fleet.FleetError, "PROCFS_IDENTITY_UNAVAILABLE"):
            self.map()

    def test_detached_signature_binds_exact_map_bytes_and_has_its_own_domain(self):
        key = self.root / "private.pem"
        public = self.root / "public.pem"
        subprocess.run(["openssl", "genpkey", "-algorithm", "ED25519", "-out", str(key)],
                       check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        key.chmod(0o600)
        subprocess.run(["openssl", "pkey", "-in", str(key), "-pubout", "-out", str(public)],
                       check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        path = self.root / "pid-map.json"
        digest = fleet.write_new(path, self.map())
        signed = mapping.sign_map(path, digest, "fixture-collector", key)
        self.assertEqual(fleet.PID_MAP_SIGNATURE_KIND, signed["kind"])
        self.assertEqual(digest, signed["pidMapSha256"])
        output = self.root / "pid-map-signature.json"
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(0, mapping.main(["sign", "--pid-map", str(path), "--sha256", digest,
                "--collector-id", "fixture-collector", "--private-key", str(key), "--output", str(output)]))
        self.assertEqual(signed, json.loads(output.read_text()))
        signature = self.root / "signature"
        signature.write_bytes(base64.b64decode(signed["signature"]))
        for kind, expected in [(fleet.PID_MAP_SIGNATURE_KIND, 0),
                               (fleet.CENSUS_SIGNATURE_KIND, 1)]:
            message = self.root / "message"
            message.write_bytes(fleet.signature_payload("fixture-collector", digest, kind))
            result = subprocess.run(["openssl", "pkeyutl", "-verify", "-rawin", "-pubin",
                                     "-inkey", str(public), "-in", str(message),
                                     "-sigfile", str(signature)],
                                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            self.assertEqual(expected, result.returncode)
        with self.assertRaisesRegex(fleet.FleetError, "DIGEST_MISMATCH"):
            mapping.sign_map(path, hashlib.sha256(b"different").hexdigest(), "fixture-collector", key)


if __name__ == "__main__":
    unittest.main()
