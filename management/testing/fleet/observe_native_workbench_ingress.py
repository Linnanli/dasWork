#!/usr/bin/env python3
"""Read actual local Compose ingress using the production collectors; never grant qualification."""
import argparse
import datetime as dt
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import uuid

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import litellm_direct_ingress as ingress
import litellm_fleet as fleet


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ["project", "enterprise-id", "image-id", "origin", "output"]:
        parser.add_argument("--" + name, required=True)
    args = parser.parse_args()
    fleet.require(fleet.matches(args.project, r"daswork-native-workbench-[a-f0-9]{8}"))
    ingress._uuid(args.enterprise_id)
    fleet.require(fleet.matches(args.image_id, fleet.IMAGE))
    fleet.require(ingress.endpoint(args.origin)[0] == "127.0.0.1")
    run = fleet.DockerRunner()
    def docker(values):
        return subprocess.run(["docker", *values], capture_output=True, check=True, timeout=15).stdout
    context = docker(["context", "show"]).decode().strip()
    engine = fleet.parse(docker(["info", "--format", "{{json .ID}}"]))
    now = fleet.utcnow()
    host = str(uuid.uuid4())
    manifest = {
        "schemaVersion": 1, "enterpriseId": args.enterprise_id,
        "environment": "native-workbench-development", "revision": "1", "nativeVersion": fleet.VERSION,
        "issuedAt": (now-dt.timedelta(seconds=60)).isoformat().replace("+00:00", "Z"),
        "validUntil": (now+dt.timedelta(seconds=600)).isoformat().replace("+00:00", "Z"),
        "hosts": [{"hostId": host, "dockerContext": context, "dockerEngineId": engine, "composeProject": args.project,
                   "services": [{"serviceName": "native", "releaseId": "native-workbench-policy",
                                 "imageDigest": args.image_id, "expectedReplicas": 1}]}]
    }
    def digest(value):
        raw = (json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + "\n").encode("utf-8")
        return hashlib.sha256(raw).hexdigest()
    manifest_hash = digest(manifest)
    binding = {"schemaVersion": 1, "kind": fleet.HOST_BINDING_KIND, "enterpriseId": args.enterprise_id,
               "environment": manifest["environment"], "hostId": host, "fleetRevision": "1", "fleetSha256": manifest_hash}
    snapshot = fleet.observe(manifest, manifest_hash, run, host_binding=binding, host_binding_digest=digest(binding))
    fleet.write_new(args.output + ".source.json", {"manifest": manifest, "hostBinding": binding,
                    "hostObservation": snapshot, "businessQualification": False})
    fleet.require(snapshot["hosts"][0]["state"] == "OBSERVED", "WORKBENCH_HOST_SOURCE_INCOMPLETE")
    route = {"schemaVersion": 1, "kind": ingress.ROUTE_KIND, "profile": ingress.PROFILE,
             "enterpriseId": args.enterprise_id, "environment": manifest["environment"],
             "manifestSha256": manifest_hash, "hostId": host, "origin": args.origin}
    observed = ingress.observe(manifest, manifest_hash, route, digest(route), snapshot, digest(snapshot), run)
    fleet.write_new(args.output, {"manifest": manifest, "hostBinding": binding,
        "hostObservation": snapshot, "route": route, "observation": observed,
        "businessQualification": False, "signedProductionPidChain": False})
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (fleet.FleetError, OSError, ValueError, subprocess.SubprocessError) as failure:
        print(str(failure) if isinstance(failure, fleet.FleetError) else "WORKBENCH_DIRECT_INGRESS_UNAVAILABLE", file=sys.stderr)
        raise SystemExit(1)
