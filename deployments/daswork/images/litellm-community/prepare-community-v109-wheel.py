"""Check the public core wheel against the fixed source and apply local overlays."""

import base64
import csv
import hashlib
import io
from pathlib import Path
import shutil
import sys
from zipfile import ZipFile


def files_at(root):
    return {path.relative_to(root).as_posix(): path.read_bytes()
            for path in root.rglob("*") if path.is_file()}


def patched_record(original, overlays):
    output = io.StringIO(newline="")
    writer = csv.writer(output, lineterminator="\n")
    for name, digest, size in csv.reader(original.decode().splitlines()):
        if name in overlays:
            content = overlays[name]
            digest = "sha256=" + base64.urlsafe_b64encode(hashlib.sha256(content).digest()).decode().rstrip("=")
            size = str(len(content))
        writer.writerow((name, digest, size))
    return output.getvalue().encode()


def prepare(wheel, target, baseline, overlays):
    if not overlays.keys() <= baseline.keys():
        raise RuntimeError("Every overlay must have a fixed baseline file")
    with ZipFile(wheel) as original:
        for name, content in baseline.items():
            if original.read(name) != content:
                raise RuntimeError(f"Public wheel differs from the fixed source for {name}")
        if overlays:
            record = "litellm-1.109.1.dist-info/RECORD"
            updates = {**overlays, record: patched_record(original.read(record), overlays)}
            with ZipFile(target, "w") as patched:
                for item in original.infolist():
                    content = updates[item.filename] if item.filename in updates else original.read(item)
                    patched.writestr(item, content)
        else:
            shutil.copyfile(wheel, target)


if __name__ == "__main__":
    source, destination, baseline_dir, patch_dir = map(Path, sys.argv[1:])
    prepare(source, destination, files_at(baseline_dir), files_at(patch_dir))
