#!/usr/bin/env python3
"""Build the fixed LiteLLM community base or the DasWork extension image."""

import argparse
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile


RUNTIME = Path(__file__).resolve().parent
REPO = RUNTIME.parents[1]
BASELINE = "60994805fe6fe0b4f27c4bd7a9a91053152166a1"
REFERENCE = "b822a984fa8f7a610f6be9f6652e4353ec9636f4"
SOURCE_TREE = "d44eb4226d2b6b252151b35aa41f14ecaac134b2"
EXTRAS_PATH = "litellm-proxy-extras"
CORE_OVERLAYS = (
    "litellm/proxy/proxy_server.py",
    "litellm/proxy/management_endpoints/key_management_endpoints.py",
    "litellm/proxy/management_helpers/audit_logs.py",
)
CORE_CONTRACT_FILES = (*CORE_OVERLAYS,
                       "litellm/proxy/management_endpoints/organization_endpoints.py",
                       "litellm/proxy/auth/auth_checks.py", "litellm/proxy/_types.py",
                       "litellm/proxy/proxy_cli.py", "litellm/proxy/prisma_migration.py")


def git(*arguments):
    return subprocess.run(["git", "-C", str(REPO), *arguments], check=True, capture_output=True)


def prepare_context(context, base_only, revision=None):
    if git("rev-parse", f"{BASELINE}:litellm").stdout.decode().strip() != SOURCE_TREE:
        raise RuntimeError("Unexpected LiteLLM source tree for the fixed baseline")

    baseline = context / "baseline"
    for name in CORE_CONTRACT_FILES:
        target = baseline / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(git("show", f"{SOURCE_TREE}:{name}").stdout)
    (context / "schema.prisma").write_bytes(git("show", f"{SOURCE_TREE}:schema.prisma").stdout)
    def copy_input(source, destination):
        destination.parent.mkdir(parents=True, exist_ok=True)
        if revision is None:
            shutil.copyfile(REPO / source, destination)
        else:
            destination.write_bytes(git("show", f"{revision}:{source}").stdout)

    runtime = RUNTIME.relative_to(REPO)
    copy_input(runtime / "community-v109.Dockerfile", context / "Dockerfile")
    copy_input(runtime / "prepare-community-v109-wheel.py", context / "prepare-wheel.py")

    # Only read workspace metadata to export the immutable lock. The enterprise
    # package and its dependency subtree are pruned before creating the context.
    workspace_args = ["uv", "--no-cache", "export", "--frozen", "--offline", "--no-default-groups",
                      "--extra", "proxy", "--extra", "extra_proxy", "--extra", "proxy-runtime",
                      "--prune", "litellm-enterprise", "--no-emit-workspace", "--no-header", "--no-annotate"]
    with tempfile.TemporaryDirectory(prefix="daswork-community-v109-lock-") as lock_dir:
        lock = Path(lock_dir)
        for name in ("pyproject.toml", "uv.lock", "enterprise/pyproject.toml", f"{EXTRAS_PATH}/pyproject.toml"):
            target = lock / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(git("show", f"{BASELINE}:litellm/{name}").stdout)
        requirements = context / "requirements.txt"
        with requirements.open("w") as output:
            subprocess.run(workspace_args, cwd=lock, check=True, stdout=output)

    extension = context / "extension"
    extension.mkdir()
    patched = context / "patched"
    patched.mkdir()
    if not base_only:
        source = Path("litellm/daswork_enterprise")
        for name in CORE_OVERLAYS:
            copy_input(Path("litellm") / name, patched / name)
        copy_input(source / "pyproject.toml", extension / "pyproject.toml")
        package = str(source / "daswork_enterprise")
        if revision:
            files = git("ls-tree", "-rz", "--name-only", revision, "--", package).stdout
        else:
            files = git("ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", package).stdout
        for entry in files.split(b"\0"):
            if entry:
                path = Path(os.fsdecode(entry))
                if revision or (REPO / path).is_file():
                    copy_input(path, extension / path.relative_to(source))

    fingerprint = hashlib.sha256(SOURCE_TREE.encode())
    for path in sorted(path for path in context.rglob("*") if path.is_file()):
        fingerprint.update(str(path.relative_to(context)).encode() + b"\0")
        fingerprint.update(hashlib.sha256(path.read_bytes()).digest())
    return fingerprint.hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("image_tag")
    parser.add_argument("--base-only", action="store_true")
    parser.add_argument("--source-commit", help="Read project inputs from this Git commit for a release build")
    parser.add_argument("--iidfile", type=Path, help="Write the image ID returned by Docker to this file")
    parser.add_argument("--audit-output", type=Path, help="Verify the built image ID and write the JSON result here")
    args = parser.parse_args()
    revision = git("rev-parse", "--verify", "--end-of-options", f"{args.source_commit}^{{commit}}").stdout.decode().strip() if args.source_commit else None

    with tempfile.TemporaryDirectory(prefix="daswork-community-v109-build-") as directory:
        context = Path(directory) / "context"
        context.mkdir()
        iid_file = args.iidfile or Path(directory) / "image-id"
        fingerprint = prepare_context(context, args.base_only, revision)
        variant = "community-v109-base" if args.base_only else "community-v109"
        labels = ["--label", f"org.daswork.litellm-runtime={variant}",
                  "--label", f"org.daswork.source-commit={BASELINE}",
                  "--label", f"org.daswork.source-tree={SOURCE_TREE}",
                  "--label", f"org.daswork.source-input-sha256={fingerprint}"]
        if not args.base_only:
            labels.extend(("--label", f"org.daswork.extension-reference={REFERENCE}"))
        subprocess.run(["docker", "build", "--platform", "linux/amd64", "--progress", "plain",
                        *labels, "--iidfile", str(iid_file), "--tag", args.image_tag, str(context)], check=True)
        if args.audit_output:
            evidence = subprocess.check_output([sys.executable, RUNTIME / "verify-clean-room-image.py",
                iid_file.read_text().strip(), "--runtime", variant, "--source-commit", BASELINE, "--source-tree", SOURCE_TREE])
            with tempfile.NamedTemporaryFile(dir=args.audit_output.parent, delete=False) as output:
                output.write(evidence)
            os.replace(output.name, args.audit_output)


if __name__ == "__main__":
    main()
