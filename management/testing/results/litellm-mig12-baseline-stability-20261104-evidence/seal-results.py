"""Verify original worktree contents, bounded edits, historical evidence and this batch."""
import ast
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess

OUT = Path(__file__).resolve().parent
ROOT = OUT.parents[3]
EDITED = [
    "desktop-app/src/renderer/src/components/images/ImagePreviewDialog.test.tsx",
    "desktop-app/scripts/run-app-unit-stability.mjs",
]
DOCS = [
    "docs/specs/litellm-native-current-scope.md",
    "docs/specs/litellm-a04-implementation-plan.md",
    "docs/specs/git-one-shot-workflow-development-20261103.md",
    "management/testing/README.md",
]
NEW_DOC = "docs/specs/litellm-mig12-baseline-stability-development-20261104.md"
REPORT = "management/testing/results/litellm-mig12-baseline-stability-20261104.json"


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def save(name, value):
    (OUT / name).write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n")


meta = json.loads((OUT / "full-unit-meta.json").read_text())
assert meta["state"] == "FINISHED" and meta["exitCode"] == 0
assert not meta["changedInputs"] and not meta["addedInputs"]
baseline = json.loads((OUT / "worktree-before.json").read_text())
missing, changed, unexpected = [], [], []
for name, prior in baseline["originalFiles"].items():
    path = ROOT / name
    if "symlink" in prior:
        matches = path.is_symlink() and os.readlink(path) == prior["symlink"]
    else:
        matches = path.is_file() and sha(path) == prior["sha256"]
    if not path.is_symlink() and not path.exists():
        missing.append(name)
    elif not matches:
        changed.append(name)
        if name not in EDITED + DOCS:
            unexpected.append(name)
for name in EDITED:
    assert sha(OUT / "before" / name) == baseline["originalFiles"][name]["sha256"]
contract = json.loads((OUT / "documentation-change-contract.json").read_text())
for name in DOCS:
    old = (OUT / "documentation-before" / name).read_bytes()
    assert hashlib.sha256(old).hexdigest() == baseline["originalFiles"][name]["sha256"]
    current = (ROOT / name).read_bytes()
    title, rest = current.split(b"\n\n", 1)
    _, retained = rest.split(b"\n\n", 1)
    normalized = title + b"\n\n" + retained
    if name.endswith("litellm-a04-implementation-plan.md"):
        replacement = contract["planCurrentL11Replacement"]
        assert normalized.count(replacement["after"].encode()) == 1
        normalized = normalized.replace(replacement["after"].encode(), replacement["before"].encode(), 1)
    assert normalized == old, name
head = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
index = hashlib.sha256(subprocess.check_output(["git", "ls-files", "--stage", "-z"], cwd=ROOT)).hexdigest()
historical = json.loads((OUT / "historical-evidence-references.json").read_text())
historical_mismatches = [name for name, expected in historical.items() if sha(ROOT / name) != expected]
check = {
    "originalFileCount": len(baseline["originalFiles"]),
    "missingOriginalFiles": missing, "unexpectedOriginalFileChanges": unexpected,
    "allowedChanges": changed, "originalsArchivedForAllChangedFiles": True,
    "headUnchanged": head == baseline["head"],
    "indexUnchanged": index == baseline["indexSha256"],
    "historicalEvidenceMismatches": historical_mismatches,
}
save("worktree-preservation-final.json", check)
assert not missing and not unexpected and not historical_mismatches
assert check["headUnchanged"] and check["indexUnchanged"]

links = []
for name in [NEW_DOC, *DOCS]:
    path = ROOT / name
    for target in re.findall(r"\]\(([^)]+)\)", path.read_text()):
        if "baseline-stability" not in target:
            continue
        assert (path.parent / target.split("#", 1)[0]).resolve().exists(), (name, target)
        links.append({"source": name, "target": target, "exists": True})
for script in OUT.glob("*.py"):
    ast.parse(script.read_text())
save("documentation-and-runner-checks.json", {"newBatchLinks": links, "pythonAstPassed": True})
for name in [*EDITED, *DOCS, NEW_DOC, REPORT]:
    target = OUT / "final-state-snapshot" / name
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes((ROOT / name).read_bytes())
manifest = OUT / "evidence-sha256.json"
files = {
    str(path.relative_to(OUT)): sha(path)
    for path in sorted(OUT.rglob("*"))
    if path.is_file() and path != manifest
}
save("evidence-sha256.json", {"scope": "BATCH_FILES_AND_SNAPSHOTS_NOT_FUTURE_LIVE_STATE", "files": files})
assert not [name for name, expected in files.items() if sha(OUT / name) != expected]
print(json.dumps({"preservation": check, "sealedFiles": len(files), "manifestMismatches": []}))
