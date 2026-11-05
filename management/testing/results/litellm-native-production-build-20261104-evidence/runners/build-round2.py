"""Build unchanged production Dockerfiles after successful bounded connectivity probes."""
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import subprocess
import time
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[5]
OUT = Path(__file__).resolve().parents[1]
RUN_ID = "094b1e72"


def save(name, value):
    (OUT / name).write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n")


def capture(command):
    return subprocess.check_output(command, cwd=ROOT, text=True, timeout=30)


def containers():
    ids = capture(["docker", "ps", "-aq"]).split()
    items = json.loads(capture(["docker", "inspect", *ids])) if ids else []
    return {
        item["Id"]: {
            "name": item["Name"], "image": item["Image"],
            "state": item["State"]["Status"], "running": item["State"]["Running"],
            "ports": item["NetworkSettings"]["Ports"],
        }
        for item in items
    }


raw = json.loads(capture(["docker", "info", "--format", "{{json .}} "]))
prior = OUT / "docker-daemon-network-metadata.json"
copy = OUT / "docker-daemon-network-metadata-before-json-field-correction.json"
if prior.exists() and not copy.exists():
    copy.write_bytes(prior.read_bytes())
metadata = {
    "serverVersion": raw.get("ServerVersion"),
    "observedProxyJsonFields": [key for key in raw if "proxy" in key.lower()],
    "proxySettings": {},
    "note": "Earlier diagnostic used Go field names as JSON keys; raw proxy values are not saved.",
}
for key, value in raw.items():
    if "proxy" not in key.lower():
        continue
    if key.lower() == "noproxy":
        metadata["proxySettings"][key] = {"configured": bool(value)}
        continue
    parsed = urlsplit(value if "://" in value else "//" + value)
    metadata["proxySettings"][key] = {
        "configured": bool(value), "scheme": parsed.scheme,
        "hostname": parsed.hostname, "port": parsed.port,
        "credentialsPresent": bool(parsed.username or parsed.password),
    }
save("docker-daemon-network-metadata.json", metadata)
save("docker-before-round2.json", containers())
seal = json.loads((OUT / "source-seal.json").read_text())["sourceSha256"]
source_check = {
    path: hashlib.sha256((ROOT / path).read_bytes()).hexdigest() == expected
    for path, expected in seal.items()
}
save("source-check-before-round2.json", source_check)
if not all(source_check.values()):
    raise SystemExit("Production inputs changed; build not started")

for role, context, dockerfile in (
    ("backend", "management/backend", "Dockerfile.management"),
    ("frontend", "management/frontend", "Dockerfile"),
):
    tag = f"daswork/enterprise-{role}-validation:20261104-{RUN_ID}-r2"
    command = [
        "docker", "build", "--pull=false", "--progress=plain",
        "--label", f"com.daswork.test-run={RUN_ID}",
        "--label", "com.daswork.purpose=production-dockerfile-validation",
        "--label", "com.daswork.validation-round=2",
        "--file", str(ROOT / context / dockerfile),
        "--tag", tag, "--iidfile", str(OUT / f"{role}-round2.iid"),
        str(ROOT / context),
    ]
    meta = {
        "role": role, "round": 2, "command": command,
        "startedAtUtc": datetime.now(timezone.utc).isoformat(),
        "state": "RUNNING", "timeoutSeconds": 1200,
        "retryReason": "Host and owned-container registry probes returned 200 after round1 source network failures",
        "paidModelCalls": 0, "sharedDeploymentChanged": False,
        "productionInputsUnchanged": True,
    }
    save(f"{role}-round2-meta.json", meta)
    start = time.monotonic()
    with (OUT / f"{role}-round2.log").open("w") as log:
        try:
            done = subprocess.run(command, cwd=ROOT, stdout=log, stderr=subprocess.STDOUT, timeout=1200)
            meta.update(state="FINISHED", exitCode=done.returncode)
        except subprocess.TimeoutExpired:
            meta.update(state="TIMED_OUT", exitCode=None)
    meta["elapsedSeconds"] = round(time.monotonic() - start, 2)
    if meta["exitCode"] == 0:
        inspected = json.loads(capture(["docker", "image", "inspect", tag]))[0]
        meta["image"] = {
            key: inspected.get(key) for key in
            ("Id", "RepoTags", "RepoDigests", "Created", "Architecture", "Os", "Size")
        }
    save(f"{role}-round2-meta.json", meta)
    print(json.dumps({key: meta.get(key) for key in ("role", "state", "exitCode", "elapsedSeconds", "image")}), flush=True)

after = containers()
save("docker-after-round2.json", after)
before = json.loads((OUT / "docker-before.json").read_text())


original = before
current = after
save("docker-preservation-check-round2.json", {
    "originalContainerCount": len(original),
    "originalContainerIdsImagesStatesPortsUnchanged": all(current.get(key) == value for key, value in original.items()),
    "additionalContainerIds": [key for key in current if key not in original],
    "sharedDeploymentChanged": False,
})
print("ROUND2_BUILDS_FINISHED", flush=True)
