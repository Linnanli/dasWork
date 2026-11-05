"""One current-source full-unit batch using the existing stability runner."""
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import subprocess
import time

OUT = Path(__file__).resolve().parent
ROOT = OUT.parents[3]
APP = ROOT / "desktop-app"
FLAGS = (
    "DASWORK_PRIMARY_RUNTIME_MIGRATION",
    "DASWORK_PRIMARY_RUNTIME_STRESS",
    "DASWORK_REAL_PRIMARY_RUNTIME_SMOKE",
)
opt_in = {name: os.environ.get(name) == "1" for name in FLAGS}
if any(opt_in.values()):
    raise SystemExit("Unrelated real-runtime opt-in is active; full unit batch not started")


def save(name, value):
    (OUT / name).write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n")


def inputs():
    files = set()
    for directory in (
        APP / "src", APP / "scripts",
        APP / "vendors/codex-app-server-client/src",
        APP / "vendors/codex-app-server-client/dist",
    ):
        files.update(path for path in directory.rglob("*") if path.is_file())
    files.update(path for path in APP.iterdir() if path.is_file())
    return {
        str(path.relative_to(ROOT)): hashlib.sha256(path.read_bytes()).hexdigest()
        for path in sorted(files)
    }


before = inputs()
save("full-unit-inputs-before.json", before)
command = [
    "node", "scripts/run-app-unit-stability.mjs",
    "--check=full-unit", "--repetitions=1",
]
meta = {
    "command": command,
    "startedAtUtc": datetime.now(timezone.utc).isoformat(),
    "state": "RUNNING", "optInFlagsEnabled": opt_in,
    "scope": "ONE_BATCH_EXISTING_UNIT_PROJECT_PLUS_ALL_SEVEN_LOCAL_GIT_FILES",
    "existingWorkerTopologyUnchanged": True,
    "testAssertionsTimeoutsRetriesSkipsUnchanged": True,
    "paidModelCalls": 0, "sharedDeploymentChanged": False,
    "inputFileCount": len(before),
}
save("full-unit-meta.json", meta)
start = time.monotonic()
with (OUT / "full-unit.log").open("w") as log:
    child = subprocess.Popen(command, cwd=APP, stdout=log, stderr=subprocess.STDOUT)
    meta["runnerPid"] = child.pid
    save("full-unit-meta.json", meta)
    result = child.wait()
after = inputs()
save("full-unit-inputs-after.json", after)
changed = [name for name, value in before.items() if after.get(name) != value]
added = [name for name in after if name not in before]
meta.update(
    state="FINISHED", exitCode=result,
    elapsedSeconds=round(time.monotonic() - start, 2),
    finishedAtUtc=datetime.now(timezone.utc).isoformat(),
    changedInputs=changed, addedInputs=added,
)
save("full-unit-meta.json", meta)
print(json.dumps(meta), flush=True)
