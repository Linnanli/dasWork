"""Direct routing observations are separate from worker/configuration qualification."""
import copy
import datetime as dt
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import litellm_direct_ingress as ingress
import litellm_fleet as fleet
from test_litellm_fleet import DockerFixture, manifest, host_snapshot, CID


def configured(document):
    return {"schemaVersion": 1, "kind": ingress.ROUTE_KIND, "profile": ingress.PROFILE,
            "enterpriseId": document["enterpriseId"], "environment": document["environment"],
            "manifestSha256": "e" * 64, "hostId": document["hosts"][0]["hostId"], "origin": "https://127.0.0.1:14000"}


def runtime(source):
    row = source["hosts"][0]["containers"][0]
    return {"containerId": row["id"], "imageId": row["imageId"], "state": row["state"],
            "entryEngineHostPid": row["pid"], "containerStartedAt": row["startedAt"], "restartCount": row["restartCount"],
            "networkMode": "fixture_default", "pidMode": "", "ports": {"4000/tcp": [{"HostIp": "127.0.0.1", "HostPort": "14000"}]},
            "entrypoint": list(ingress.ENTRYPOINT), "command": ["--host", "0.0.0.0", "--port", "4000", "--workers", "1",
                "--lifespan", "on", "--ssl-keyfile", "/fixture/key.pem", "--ssl-certfile", "/fixture/cert.pem"]}


class DirectIngressTest(unittest.TestCase):
    def setUp(self):
        self.document = manifest()
        self.source = host_snapshot(document=self.document)
        self.route = configured(self.document)
        self.row = runtime(self.source)
        self.base = DockerFixture()
        self.calls = []
        self.reads = 0

    def run_docker(self, context, args):
        self.calls.append(args)
        if args[:2] == ["container", "inspect"]:
            self.reads += 1
            self.assertEqual(ingress.FORMAT, args[3])
            return json.dumps(self.row).encode()
        return self.base(context, args)

    def observe(self, **kwargs):
        return ingress.observe(self.document, "e" * 64, self.route, "f" * 64, self.source, "a" * 64,
                               kwargs.pop("run", self.run_docker), **kwargs)

    def test_actual_port_mapping_and_original_container_are_retained_without_command_or_paths(self):
        result = self.observe()
        self.assertEqual(2, self.reads)
        self.assertEqual(CID, result["containerId"])
        self.assertEqual(self.source["captureId"], result["sourceCaptureId"])
        self.assertEqual("a" * 64, result["sourceSnapshotSha256"])
        self.assertEqual(self.route["origin"], result["origin"])
        raw = json.dumps(result)
        for secret in ["/fixture/key.pem", "/fixture/cert.pem", "entrypoint", "command\""]:
            self.assertNotIn(secret, raw)
        self.assertNotIn("retirementConclusion", result)
        self.assertNotIn("qualified", result)

    def test_proxy_dns_unbound_and_ambiguous_origins_are_not_direct_sources(self):
        for origin in ["https://proxy.example:4000", "https://0.0.0.0:4000", "https://[::1]:4000", "http://127.0.0.1:4000",
                       "https://127.0.0.1:4000/", "https://user@127.0.0.1:4000", "https://127.0.0.1:4000?x=1",
                       "https://127.0.0.1:04000", "https://240.0.0.1:4000"]:
            with self.subTest(origin=origin), self.assertRaises(fleet.FleetError): ingress.endpoint(origin)

    def test_docker_network_content_id_is_accepted_as_well_as_named_network(self):
        self.row["networkMode"] = "f" * 64
        self.assertEqual(CID, self.observe()["containerId"])

    def test_multi_host_replica_and_service_scope_is_rejected_before_docker(self):
        for change in [lambda d: d["hosts"].append(copy.deepcopy(d["hosts"][0])),
                       lambda d: d["hosts"][0]["services"][0].update(expectedReplicas=2),
                       lambda d: d["hosts"][0]["services"].append(copy.deepcopy(d["hosts"][0]["services"][0]))]:
            doc = copy.deepcopy(self.document); change(doc)
            with self.subTest(document=doc), self.assertRaises(fleet.FleetError):
                ingress.route(self.route, doc, "e" * 64)
        self.assertEqual([], self.calls)

    def test_extra_or_wildcard_publish_host_shared_pid_and_wrong_entrypoint_are_refused(self):
        cases = [("ports", {"4000/tcp": [{"HostIp": "0.0.0.0", "HostPort": "14000"}]}),
                 ("ports", {"4000/tcp": [{"HostIp": "127.0.0.1", "HostPort": "14001"}]}),
                 ("ports", {**self.row["ports"], "4001/tcp": None}), ("pidMode", "host"),
                 ("networkMode", "host"), ("networkMode", "container:" + CID),
                 ("entrypoint", ["sh", "-c", "secret-command"]), ("entryEngineHostPid", 999)]
        for key, value in cases:
            row = copy.deepcopy(self.row); row[key] = value
            with self.subTest(field=key), self.assertRaises(fleet.FleetError):
                ingress._runtime(row, self.source["hosts"][0]["containers"][0], self.route["origin"])

    def test_implicit_multiple_duplicate_workers_and_reload_are_refused(self):
        original = self.row["command"]
        for args in [original[:4] + original[6:], [x if x != "1" else "2" for x in original],
                     original + ["--reload", "true"], original + ["--workers", "1"]]:
            row = copy.deepcopy(self.row); row["command"] = args
            with self.subTest(args=args), self.assertRaises(fleet.FleetError):
                ingress._runtime(row, self.source["hosts"][0]["containers"][0], self.route["origin"])

    def test_changed_engine_container_set_and_capture_are_refused(self):
        self.base.engine = "another-engine"
        with self.assertRaisesRegex(fleet.FleetError, "ENGINE_CHANGED"): self.observe()
        self.base.engine = "fixture-engine"; self.base.rows = []
        with self.assertRaisesRegex(fleet.FleetError, "CONTAINER_SET_CHANGED"): self.observe()
        self.base.rows = DockerFixture().rows
        def changed(context, args):
            if self.reads == 1: self.row["restartCount"] += 1
            return self.run_docker(context, args)
        with self.assertRaisesRegex(fleet.FleetError, "SOURCE_CHANGED"): self.observe(run=changed)

    def test_stale_incomplete_and_foreign_source_is_rejected(self):
        for change in [lambda s: s["hosts"][0].update(state="INCOMPLETE"),
                       lambda s: s.update(manifestSha256="c" * 64),
                       lambda s: s.update(finishedAt=(fleet.utcnow()-dt.timedelta(seconds=301)).isoformat().replace("+00:00", "Z"))]:
            source = copy.deepcopy(self.source); change(source)
            with self.subTest(source=source), self.assertRaises(fleet.FleetError):
                ingress.observe(self.document, "e" * 64, self.route, "f" * 64, source, "a" * 64, self.run_docker)
        self.assertEqual([], self.calls)

    def test_signature_has_distinct_domain_and_original_byte_digest(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary); source = root / "ingress.json"; key = root / "key.pem"
            digest = fleet.write_new(source, self.observe())
            subprocess.run(["openssl", "genpkey", "-algorithm", "ED25519", "-out", str(key)], check=True, capture_output=True)
            key.chmod(0o600)
            signed = fleet.sign_document(str(source), digest, "fixture-collector", str(key), ingress.SIGNATURE_KIND, ingress.validate_observation)
            self.assertEqual(digest, signed["ingressSha256"])
            self.assertNotIn("pidMapSha256", signed)
            public = root / "public.pem"; message = root / "message"; signature = root / "signature"
            subprocess.run(["openssl", "pkey", "-in", str(key), "-pubout", "-out", str(public)], check=True, capture_output=True)
            import base64
            signature.write_bytes(base64.b64decode(signed["signature"]))
            for domain, expected in [(ingress.SIGNATURE_KIND, 0), (fleet.SIGNATURE_KIND, 1)]:
                message.write_bytes(fleet.signature_payload("fixture-collector", digest, domain))
                result = subprocess.run(["openssl", "pkeyutl", "-verify", "-pubin", "-inkey", str(public), "-rawin",
                    "-in", str(message), "-sigfile", str(signature)], capture_output=True)
                self.assertEqual(expected, result.returncode)


if __name__ == "__main__": unittest.main()
