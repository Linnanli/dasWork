"""Create test-only Runtime A/B archives from verified engineering baselines."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import tarfile
import zipfile

PUBLIC_RELEASE = "26.1205.10035"
PUBLIC_ARCHIVES = {
    "darwin-x64": (317506008, "95ad2b2ad424371451cd29c357bae391dd153598f265ad3f60e6a3e4c79edc10"),
    "darwin-arm64": (289559132, "0d82d6c8a021879b17fbfafafa230da8d5a375012b35e5278b0c2fc14fa645e7"),
    "linux-x64": (352082836, "479f93d99f00e0ab37cc9ef8c3146a4a7366c5914778a8fcde8affd59467288a"),
}
BASE_COMMIT = "2f40a08f74f256f11fdb4dc5132e84d9383fd27c"
NATIVE_COMPONENT = "dependencies/native/libreoffice/"
LICENSE = "MPL-2.0 OR LGPL-3.0-or-later"
CODEX_COMPONENT = "provenance/codex-libreoffice-engineering.json"
CODEX_SOURCES = "provenance/codex-engineering-sources.json"
TEST_INPUTS = "provenance/engineering-runtime-inputs.json"
SAFE_NAME = re.compile(r'^[^/\\:*?"<>|\x00-\x1f]+$')
EXCLUDED = {
    "runtime.json", "provenance/libreoffice-source-build.json",
    "provenance/runtime-inputs.manifest.json", "provenance/THIRD_PARTY_NOTICES.txt",
    "provenance/component-smoke.json", "provenance/SBOM.json", "provenance/source-lock.json",
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def file_sha(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def json_bytes(value):
    return (json.dumps(value, ensure_ascii=False, indent=2) + "\n").encode()


def checked_path(path):
    require(all(part not in {".", ".."} and SAFE_NAME.fullmatch(part)
                for part in path.split("/")), f"Unsafe ZIP path: {path}")
    return path


def fetch_component(target, staging):
    size, expected = PUBLIC_ARCHIVES[target]
    name = f"codex-primary-runtime-{target}-{PUBLIC_RELEASE}.tar.xz"
    url = f"https://persistent.oaistatic.com/codex-primary-runtime/{PUBLIC_RELEASE}/{name}"
    archive_path = staging / name
    if not archive_path.exists():
        download = archive_path.with_suffix(".download")
        subprocess.run(
            ["curl", "--fail", "--silent", "--show-error", "--location", "--proto", "=https",
             "--proto-redir", "=https", "--connect-timeout", "20", "--retry", "3",
             "--max-time", "900", "--output", str(download), url],
            check=True,
        )
        require(download.stat().st_size == size and file_sha(download) == expected,
                f"Codex {target} archive differs from pinned bytes.")
        download.rename(archive_path)
    else:
        require(archive_path.stat().st_size == size and file_sha(archive_path) == expected,
                f"Cached Codex {target} archive differs from pinned bytes.")
    root = "codex-primary-runtime"
    component = "dependencies/native/libreoffice-headless"
    destination = staging / "vendor"
    destination.mkdir()
    with tarfile.open(archive_path, "r:xz") as archive:
        prefix = f"{root}/{component}"
        # Read the XZ stream once, retaining only the verified LibreOffice component.
        members = (member for member in archive
                   if member.name in {f"{root}/runtime.json", prefix}
                   or member.name.startswith(prefix + "/"))
        archive.extractall(destination, members=members, filter="data")
    runtime = json.loads((destination / root / "runtime.json").read_bytes())
    require(runtime["bundleVersion"] == PUBLIC_RELEASE
            and "libreoffice-headless" in runtime["nativeDependencies"],
            "Codex runtime identity is missing the expected component.")
    return destination / root / component, runtime["libreOfficeVersion"], {
        "url": url, "sha256": expected, "sizeBytes": size, "bundleVersion": PUBLIC_RELEASE
    }


def file_tree(directory, root, ancestors=()):
    real = directory.resolve(strict=True)
    require(real.is_relative_to(root) and real not in ancestors,
            f"LibreOffice component has an invalid directory link: {directory}")
    for child in sorted(directory.iterdir()):
        resolved = child.resolve(strict=True)
        require(resolved.is_relative_to(root), f"LibreOffice link escapes component: {child}")
        if resolved.is_dir():
            yield from file_tree(child, root, (*ancestors, real))
        else:
            require(resolved.is_file(), f"LibreOffice entry is not a regular file: {child}")
            yield child


def add_file(archive, name, source, mode, size):
    info = zipfile.ZipInfo(checked_path(name))
    info.create_system = 3
    info.external_attr = mode << 16
    info.file_size = size
    info.compress_type = zipfile.ZIP_DEFLATED
    info._compresslevel = 4
    digest = hashlib.sha256()
    written = 0
    with archive.open(info, "w") as output:
        while chunk := source.read(1024 * 1024):
            output.write(chunk)
            digest.update(chunk)
            written += len(chunk)
    require(written == size, f"Incorrect file size: {name}")
    return f"{mode:06o}\t{digest.hexdigest()}\t{name}\n", written


def add_data(archive, name, data):
    from io import BytesIO
    return add_file(archive, name, BytesIO(data), 0o100644, len(data))


def stage_release(target, baseline, output, version_suffix, component_root, vendor_receipt):
    output.mkdir(parents=True, exist_ok=False)
    base_archive = baseline / "primary-runtime.zip"
    base = json.loads((baseline / "provenance.json").read_bytes())
    require(base["target"] == target and base["productionTrust"] is False
            and base["releaseClass"] == "engineering-candidate"
            and base["bundleVersion"].startswith(f"{BASE_COMMIT}-{target}-")
            and base["archiveSha256"] == file_sha(base_archive),
            f"Baseline {target} {version_suffix} has unexpected identity.")
    public_release = vendor_receipt["publisherArchive"]["bundleVersion"]
    bundle_version = f"codex-lo-{public_release}-{target}-{version_suffix}"
    with zipfile.ZipFile(base_archive) as old:
        manifest = json.loads(old.read("runtime.json"))
        require(manifest["bundleFormatVersion"] == 4 and manifest["bundleVersion"] == base["bundleVersion"]
                and "-".join((manifest["target"]["platform"], manifest["target"]["arch"])) == target,
                "Expected a verified Runtime v4 baseline.")
        manifest["bundleVersion"] = bundle_version
        entrypoint = next(binary for binary in manifest["binaries"] if binary["name"] == "soffice")
        require(entrypoint["path"].startswith(NATIVE_COMPONENT), "Unexpected baseline LibreOffice location.")
        entrypoint["path"] = NATIVE_COMPONENT + vendor_receipt["entrypoint"]

        source_inventory = {
            "engineeringTestOnly": True,
            "baseArchiveSha256": base["archiveSha256"],
            "baseSourceLockSha256": base["sourceLockSha256"],
            "baseToolchainsScope": "all tools other than LibreOffice",
            "libreoffice": vendor_receipt,
        }
        lock = json_bytes(source_inventory)
        source_receipt = json_bytes(vendor_receipt)
        notices = "\n".join(line for line in old.read("provenance/THIRD_PARTY_NOTICES.txt")
                            .decode().splitlines() if not line.startswith("native: libreoffice-"))
        vendor_component = vendor_receipt["publisherComponent"]
        notices += (f"\n\nEngineering LibreOffice fixture: {vendor_component['version']} ({LICENSE})\n"
                    f"Publisher binary archive: {vendor_receipt['publisherArchive']['url']}\n"
                    f"Publisher source reference: {vendor_component['sourceRef']}\n"
                    "Temporary internal validation only.\n")
        notices = notices.encode()
        sbom = json.loads(old.read("provenance/SBOM.json"))
        sbom["bundleVersion"] = bundle_version
        sbom["engineeringTestOnly"] = True
        sbom["components"]["native"] = [
            entry for entry in sbom["components"]["native"] if entry.get("capability") != "libreoffice"
        ]
        sbom["libreofficeEngineeringInput"] = vendor_receipt
        sbom["toolchain"]["nativeRecipes"] = [
            recipe for recipe in sbom["toolchain"]["nativeRecipes"] if recipe["name"] != "libreoffice"
        ]
        manifest["sourceDigests"] = [
            item for item in manifest["sourceDigests"] if item["path"] not in EXCLUDED
        ] + [{"path": path, "sha256": sha(data)} for path, data in (
            (CODEX_COMPONENT, source_receipt), (CODEX_SOURCES, lock),
            ("provenance/THIRD_PARTY_NOTICES.txt", notices)
        )]

        names = set()
        inventory = []
        unpacked = 0
        with zipfile.ZipFile(output / "primary-runtime.zip", "w", allowZip64=False) as archive:
            def record(entry):
                nonlocal unpacked
                line, size = entry
                inventory.append(line)
                unpacked += size
            for info in old.infolist():
                path = checked_path(info.filename)
                mode = info.external_attr >> 16
                require(stat.S_ISREG(mode) and path not in names, f"Unsupported ZIP entry: {path}")
                names.add(path)
                if path in EXCLUDED or path.startswith(NATIVE_COMPONENT):
                    continue
                with old.open(info) as source:
                    record(add_file(archive, path, source, mode, info.file_size))
            for path in file_tree(component_root, component_root.resolve()):
                relative = path.relative_to(component_root).as_posix()
                details = path.stat()
                mode = 0o100755 if details.st_mode & 0o111 else 0o100644
                with path.open("rb") as source:
                    record(add_file(archive, NATIVE_COMPONENT + relative, source, mode, details.st_size))
            input_manifest = "".join(sorted(inventory, key=lambda line: line.split("\t", 2)[2]))
            input_manifest = json_bytes({"engineeringTestOnly": True, "payloadFiles": input_manifest.splitlines()})
            manifest_data = json_bytes(manifest)
            for path, data in (
                ("runtime.json", manifest_data), (CODEX_COMPONENT, source_receipt), (CODEX_SOURCES, lock),
                (TEST_INPUTS, input_manifest), ("provenance/THIRD_PARTY_NOTICES.txt", notices),
                ("provenance/SBOM.json", json_bytes(sbom)),
            ):
                record(add_data(archive, path, data))

    path = output / "primary-runtime.zip"
    archive_size = path.stat().st_size
    limits_path = Path("primary-runtime/runtime-hard-limits.json")
    limits = json.loads(limits_path.read_bytes())["targets"][target]
    require(archive_size <= limits["maxArchiveBytes"] and unpacked <= limits["maxUnpackedBytes"],
            "Engineering archive exceeds project Runtime hard limits.")
    archive_sha = file_sha(path)
    canonical = "".join(sorted(inventory, key=lambda line: line.split("\t", 2)[2])).encode()
    provenance = {
        "schemaVersion": "daswork-primary-runtime-provenance.v1",
        "builder": "temporary-codex-libreoffice-engineering",
        "engineeringTestOnly": True,
        "target": target,
        "bundleVersion": bundle_version,
        "archiveSha256": archive_sha,
        "archiveSizeBytes": archive_size,
        "releaseClass": "engineering-candidate",
        "productionTrust": False,
        "sourceLockSha256": sha(lock),
        "toolchainsLockSha256": base["toolchainsLockSha256"],
        "inputManifestSha256": sha(input_manifest),
        "hardLimitsSha256": file_sha(limits_path),
        "runtimeManifestSha256": sha(manifest_data),
        "canonicalFileManifestSha256": sha(canonical),
        "baselineArchiveSha256": base["archiveSha256"],
        "codexLibreOffice": vendor_receipt,
    }
    measurement = {
        "schemaVersion": "daswork-primary-runtime-p1a-build-unpack-measurement.v1",
        "engineeringTestOnly": True, "target": target, "archiveSha256": archive_sha,
        "archiveBytes": archive_size, "unpackedBytes": unpacked, "productionTrust": False,
    }
    (output / "runtime.json").write_bytes(manifest_data)
    (output / "provenance.json").write_bytes(json_bytes(provenance))
    (output / "build-unpack-measurement.json").write_bytes(json_bytes(measurement))
    (output / "libreoffice-engineering-input.json").write_bytes(source_receipt)
    print(f"{target} {version_suffix}: {archive_sha} ({archive_size} bytes)", flush=True)


def main():
    target, baseline, output, staging = sys.argv[1:5]
    staging = Path(staging)
    staging.mkdir(exist_ok=True, parents=True)
    if len(sys.argv) == 6:
        require(target == "darwin-x64", "The local cache control is Intel-only.")
        component, version = Path(sys.argv[5]), "25.2-headless-codex.1"
        publisher = {"bundleVersion": "26.1123.11515", "localCacheControl": True}
    else:
        component, version, publisher = fetch_component(target, staging)
    details = json.loads((component / "manifest.json").read_bytes())
    require("-".join((details["targetPlatform"], details["targetArch"])) == target
            and details["name"] == "libreoffice-headless" and details["version"] == version
            and re.fullmatch(r"[0-9a-f]{40}", details["sourceRef"])
            and re.fullmatch(r"[0-9a-f]{64}", details["patchSha256"]),
            "Publisher's LibreOffice component has unexpected identity.")
    payload = component / "libreoffice"
    if target.startswith("darwin-"):
        apps = list(payload.glob("*.app"))
        require(len(apps) == 1, "Expected exactly one macOS LibreOffice application.")
        entrypoint = f"{apps[0].name}/Contents/MacOS/soffice"
    else:
        entrypoint = "program/soffice"
    binary = (payload / entrypoint).resolve(strict=True)
    require(binary.is_relative_to(payload.resolve()) and os.access(binary, os.X_OK),
            "Missing executable LibreOffice entry point.")
    vendor_receipt = {
        "schemaVersion": "daswork-codex-libreoffice-engineering-input.v1",
        "engineeringTestOnly": True, "target": target, "publisherArchive": publisher,
        "publisherComponent": details, "entrypoint": entrypoint, "sofficeSha256": file_sha(binary),
    }
    output, baseline = Path(output), Path(baseline)
    # Both independently signed engineering versions keep the verified baseline
    # components and the same publisher test input. Their v4 bundle versions differ.
    for source, destination, suffix in (
        (baseline, output, "a"), (baseline, output / "upgrade", "b")
    ):
        stage_release(target, source, destination, suffix, payload, vendor_receipt)


if __name__ == "__main__":
    main()
