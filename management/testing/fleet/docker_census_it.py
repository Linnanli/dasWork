"""Disposable real Docker check for the read-only host process census."""
import datetime as dt
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import uuid

MODULE = Path(__file__).resolve().parents[2] / "scripts/litellm_fleet.py"
spec = importlib.util.spec_from_file_location("litellm_fleet", MODULE)
fleet = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fleet)


@unittest.skipUnless(os.environ.get("DASWORK_FLEET_DOCKER_IT") == "1", "Explicit local Docker opt-in required")
class DockerCensusIT(unittest.TestCase):
    def test_host_process_census_links_real_engine_process_and_namespace(self):
        def docker(*args):
            result = subprocess.run(["docker", *args], capture_output=True, text=True, timeout=90)
            self.assertEqual(0, result.returncode, result.stderr[:500])
            return result.stdout.strip()

        context = docker("context", "show")
        endpoint = json.loads(docker("context", "inspect", context, "--format", "{{json .Endpoints.docker.Host}}"))
        self.assertTrue(endpoint.startswith("unix://"), "Use a local Unix Docker context for this fixture")
        image = json.loads(docker("image", "inspect", "--format", '{"id":{{json .Id}},"digests":{{json .RepoDigests}}}', "postgres:17-alpine"))
        self.assertTrue(image["digests"], "A cached digest-addressable image is required")
        image_digest = image["digests"][0].rsplit("@", 1)[-1]
        engine_id = json.loads(docker("--context", context, "info", "--format", "{{json .ID}}"))
        run_id = uuid.uuid4().hex[:12]
        enterprise_id = str(uuid.uuid4())
        project = "dw-census-it-" + run_id
        marker = "com.daswork.census-test-run=" + run_id
        container = None
        try:
            container = docker("--context", context, "run", "-d", "--rm", "--pull", "never", "--network", "none",
                               "--label", marker, "--label", "com.docker.compose.project=" + project,
                               "--label", "com.docker.compose.service=proxy",
                               "--label", "com.docker.compose.container-number=1",
                               "--label", "com.docker.compose.oneoff=False",
                               "--label", "io.daswork.litellm.release-id=fixture-release",
                               "--label", "io.daswork.litellm.enterprise-id=" + enterprise_id,
                               "--label", "io.daswork.litellm.environment=isolated-fixture",
                               "--entrypoint", "sleep", image["id"], "60")
            with tempfile.TemporaryDirectory(prefix="daswork-census-it-") as directory:
                root = Path(directory)
                now = fleet.utcnow()
                manifest = {"schemaVersion": 1, "enterpriseId": enterprise_id, "environment": "isolated-fixture",
                            "revision": "1", "issuedAt": (now - dt.timedelta(minutes=1)).isoformat().replace("+00:00", "Z"),
                            "validUntil": (now + dt.timedelta(hours=1)).isoformat().replace("+00:00", "Z"),
                            "nativeVersion": dict(fleet.VERSION),
                            "hosts": [{"hostId": str(uuid.uuid4()), "dockerContext": context, "dockerEngineId": engine_id,
                                       "composeProject": project,
                                       "services": [{"serviceName": "proxy", "releaseId": "fixture-release",
                                                     "imageDigest": image_digest, "expectedReplicas": 1}]}]}
                manifest_path = root / "fleet.json"
                manifest_path.write_text(json.dumps(manifest))
                manifest_sha = hashlib.sha256(manifest_path.read_bytes()).hexdigest()
                binding = {"schemaVersion": 1, "kind": fleet.HOST_BINDING_KIND, "enterpriseId": enterprise_id,
                           "environment": manifest["environment"], "hostId": manifest["hosts"][0]["hostId"],
                           "fleetRevision": "1", "fleetSha256": manifest_sha}
                host_path = root / "host.json"
                host_path.write_text(json.dumps(binding))
                host_sha = hashlib.sha256(host_path.read_bytes()).hexdigest()
                shared = ["--manifest", str(manifest_path), "--sha256", manifest_sha,
                          "--host-file", str(host_path), "--host-sha256", host_sha]

                def invoke(command, *args, expected=0):
                    result = subprocess.run([sys.executable, str(MODULE), command, *shared, *args],
                                            capture_output=True, text=True, timeout=180)
                    self.assertEqual(expected, result.returncode, result.stderr[:500])
                    return json.loads(result.stdout if expected == 0 else result.stderr)

                snapshot_path = root / "host-snapshot.json"
                snapshot_receipt = invoke("observe-host", "--output", str(snapshot_path))
                census_path = root / "process-census.json"
                census_receipt = invoke("census-host", "--snapshot", str(snapshot_path),
                                        "--snapshot-sha256", snapshot_receipt["sha256"], "--output", str(census_path))
                census = fleet.pinned(census_path, census_receipt["sha256"], 16_777_216)
                self.assertEqual(fleet.CENSUS_KIND, census["kind"])
                self.assertEqual(snapshot_receipt["sha256"], census["sourceSnapshotSha256"])
                self.assertEqual([], census["observationIssues"])
                self.assertEqual("UNVERIFIED", census["retirementConclusion"])
                self.assertEqual(container, census["containers"][0]["containerId"])
                before = census["containers"][0]["before"]
                self.assertEqual(before, census["containers"][0]["after"])
                self.assertIn(census["containers"][0]["entryEngineHostPid"], [row["engineHostPid"] for row in before])
                namespace = docker("--context", context, "exec", container, "readlink", "/proc/1/ns/pid")
                self.assertEqual(int(namespace[5:-1]), before[0]["pidNamespaceInode"])
                rejected_path = root / "wrong-pin.json"
                error = invoke("census-host", "--snapshot", str(snapshot_path),
                               "--snapshot-sha256", "a" * 64, "--output", str(rejected_path), expected=2)
                self.assertEqual("DIGEST_MISMATCH", error["error"])
                self.assertFalse(rejected_path.exists())
        finally:
            if container:
                docker("--context", context, "rm", "-f", container)
            self.assertEqual("", docker("--context", context, "container", "ls", "--all", "--quiet",
                                        "--filter", "label=" + marker))


if __name__ == "__main__":
    unittest.main(verbosity=2)
