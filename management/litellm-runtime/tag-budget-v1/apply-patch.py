#!/usr/bin/env python3
"""Apply the Tag budget delta to an exported fixed LiteLLM snapshot."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def apply(snapshot):
    bundle = Path(__file__).resolve().parent
    manifest = json.loads((bundle / "manifest.json").read_text())
    patch = bundle / "0001-native-tag-budget-recovery.patch"
    if (snapshot / ".git").exists():
        raise ValueError("Export the fixed LiteLLM source before applying the Tag budget patch")
    if digest(patch) != manifest["patchSha256"]:
        raise ValueError("Tag budget patch content mismatch")
    for item in manifest["files"]:
        target = snapshot / item["path"]
        if target.is_symlink() or not target.resolve().is_relative_to(snapshot):
            raise ValueError("Invalid Tag budget patch target")
        before = digest(target) if target.exists() else None
        if before != item["sourceSha256"]:
            raise ValueError("Tag budget source mismatch: " + item["path"])
    options = ["git", "apply", "--whitespace=error-all"]
    subprocess.run([*options, "--check", str(patch)], cwd=snapshot, check=True)
    subprocess.run([*options, str(patch)], cwd=snapshot, check=True)
    for item in manifest["files"]:
        if digest(snapshot / item["path"]) != item["patchedSha256"]:
            raise ValueError("Tag budget patched source mismatch: " + item["path"])


if __name__ == "__main__":
    try:
        apply(Path(sys.argv[1]).resolve(strict=True))
    except (ValueError, OSError, subprocess.CalledProcessError) as error:
        raise SystemExit(str(error)) from None
