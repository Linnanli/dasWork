"""Seal this batch only after both production build attempts are terminal."""
import ast
import hashlib
import json
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[5]
OUT = Path(__file__).resolve().parents[1]
DOCS = [
    "docs/specs/litellm-native-current-scope.md",
    "docs/specs/litellm-a04-implementation-plan.md",
    "docs/specs/litellm-legacy-exit-plan-20261030.md",
    "management/testing/README.md",
]
NEW_DOC = "docs/specs/litellm-mig11-production-build-development-20261104.md"
REPORT = "management/testing/results/litellm-native-production-build-20261104.json"


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def save(name, value):
    (OUT / name).write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n")


for role in ("backend", "frontend"):
    for round_number in (1, 2):
        meta = json.loads((OUT / f"{role}-round{round_number}-meta.json").read_text())
        assert meta["state"] in ("FINISHED", "TIMED_OUT"), (role, round_number, meta["state"])

containers = json.loads((OUT / "docker-preservation-check-round2-correction.json").read_text())
assert containers["originalContainerIdsImagesStatesConfiguredPortsUnchanged"]
assert not containers["additionalContainerIds"]

baseline = json.loads((OUT / "worktree-before.json").read_text())
missing = []
unexpected = []
changed = []
for name, expected in baseline["originalFiles"].items():
    path = ROOT / name
    if not path.is_file():
        missing.append(name)
    elif sha(path) != expected:
        changed.append(name)
        if name not in DOCS:
            unexpected.append(name)
for name in DOCS:
    before = OUT / "documentation-before" / name
    assert before.is_file() and sha(before) == baseline["originalFiles"][name], name
    # Existing document bytes must remain intact after the single inserted update.
    old = before.read_bytes()
    now = (ROOT / name).read_bytes()
    title, rest = old.split(b"\n\n", 1)
    assert now.startswith(title + b"\n\n") and now.endswith(rest), name

head = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
index = hashlib.sha256(subprocess.check_output(["git", "ls-files", "--stage", "-z"], cwd=ROOT)).hexdigest()
production = json.loads((OUT / "source-seal.json").read_text())["sourceSha256"]
source_mismatches = [name for name, expected in production.items() if sha(ROOT / name) != expected]
check = {
    "originalFileCount": len(baseline["originalFiles"]),
    "missingOriginalFiles": missing, "unexpectedOriginalFileChanges": unexpected,
    "allowedDocumentationUpdates": changed,
    "originalDocumentationBytesPreservedInSnapshots": True,
    "headUnchanged": head == baseline["head"],
    "indexUnchanged": index == baseline["stagedEntriesSha256"],
    "productionInputMismatches": source_mismatches,
}
save("worktree-preservation-final.json", check)
assert not missing and not unexpected and not source_mismatches
assert check["headUnchanged"] and check["indexUnchanged"]

for script in (OUT / "runners").glob("*.py"):
    ast.parse(script.read_text())
links = []
for name in [NEW_DOC, *DOCS]:
    path = ROOT / name
    # Only new batch links are checked here; unchanged historical links are outside this change.
    for target in re.findall(r"\]\(([^)]+)\)", path.read_text()):
        if "production-build" not in target:
            continue
        resolved = (path.parent / target.split("#", 1)[0]).resolve()
        assert resolved.exists(), (name, target)
        links.append({"source": name, "target": target, "exists": True})
save("documentation-and-runner-checks.json", {"newBatchLinks": links, "runnerAstPassed": True})

for name in [*DOCS, NEW_DOC, REPORT]:
    target = OUT / "final-state-snapshot" / name
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes((ROOT / name).read_bytes())

manifest_path = OUT / "evidence-sha256.json"
entries = {
    str(path.relative_to(OUT)): sha(path)
    for path in sorted(OUT.rglob("*"))
    if path.is_file() and path != manifest_path
}
save("evidence-sha256.json", {
    "scope": "IMMUTABLE_BATCH_SNAPSHOTS_NOT_FUTURE_LIVE_DOCUMENT_STATE",
    "files": entries,
})
mismatches = [name for name, expected in entries.items() if sha(OUT / name) != expected]
assert not mismatches, mismatches
print(json.dumps({"preservation": check, "sealedFiles": len(entries), "manifestMismatches": mismatches}))
