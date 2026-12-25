"""Verify pinned community wheels and record each reviewed overlay or new migration."""

import base64
import csv
import hashlib
import io
from pathlib import Path
import shutil
import sys
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


def files_at(root):
    return {path.relative_to(root).as_posix(): path.read_bytes()
            for path in root.rglob("*") if path.is_file()}


def record_entry(name, content):
    digest = base64.urlsafe_b64encode(hashlib.sha256(content).digest()).decode().rstrip("=")
    return name, "sha256=" + digest, str(len(content))


def patched_record(original, overlays, additions):
    output = io.StringIO(newline="")
    writer = csv.writer(output, lineterminator="\n")
    recorded = set()
    for name, digest, size in csv.reader(original.decode().splitlines()):
        if name in overlays:
            writer.writerow(record_entry(name, overlays[name]))
            recorded.add(name)
        else:
            writer.writerow((name, digest, size))
    if recorded != overlays.keys():
        raise RuntimeError("An overlay is absent from the original wheel RECORD")
    for name, content in sorted(additions.items()):
        writer.writerow(record_entry(name, content))
    return output.getvalue().encode()


def prepare(wheel, target, baseline, overlays, additions=None):
    additions = additions or {}
    if not overlays.keys() <= baseline.keys():
        raise RuntimeError("Every overlay must have a fixed baseline file")
    with ZipFile(wheel) as original:
        for name, content in baseline.items():
            if original.read(name) != content:
                raise RuntimeError(f"Public wheel differs from the fixed source for {name}")
        for name in additions:
            if (not Path(name).match("litellm_proxy_extras/migrations/*/migration.sql")
                    or len(Path(name).parts) != 4 or ".." in Path(name).parts or name in original.namelist()):
                raise RuntimeError(f"Only new migration files can be added: {name}")
        Path(target).parent.mkdir(parents=True, exist_ok=True)
        if not overlays and not additions:
            shutil.copyfile(wheel, target)
            return
        record, = (name for name in original.namelist() if name.endswith(".dist-info/RECORD"))
        updates = {**overlays, record: patched_record(original.read(record), overlays, additions)}
        with ZipFile(target, "w") as patched:
            for item in original.infolist():
                content = updates[item.filename] if item.filename in updates else original.read(item)
                patched.writestr(item, content)
            for name, content in sorted(additions.items()):
                item = ZipInfo(name)
                item.external_attr = 0o100644 << 16
                patched.writestr(item, content, compress_type=ZIP_DEFLATED)


if __name__ == "__main__":
    source, destination, baseline_dir, patch_dir, *added = map(Path, sys.argv[1:])
    prepare(source, destination, files_at(baseline_dir), files_at(patch_dir), files_at(added[0]) if added else {})
