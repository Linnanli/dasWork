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

from community_v114_source import BASELINE, REPO, SOURCE_TREE, git, verify_source_tree


RUNTIME = Path(__file__).resolve().parent
REFERENCE = "3d2f586a6e6177a8cbe416204d638f78ac9624ed"
EXTRAS_PATH = "litellm/proxy-extras"
CORE_OVERLAYS = (
    "litellm/proxy/proxy_server.py",
    "litellm/proxy/management_endpoints/key_management_endpoints.py",
    "litellm/proxy/management_helpers/audit_logs.py",
)
EXTRAS_SCHEMA = "litellm_proxy_extras/schema.prisma"
MARKET_MIGRATION = "migrations/20261225000000_daswork_market_revocation/migration.sql"
CORE_CONTRACT_FILES = (
    *CORE_OVERLAYS,
    "litellm/models/plugin_upload.py",
    "litellm/proxy/anthropic_endpoints/claude_code_endpoints/claude_code_marketplace.py",
    "litellm/proxy/discovery_endpoints/skill_hub_endpoints.py",
    "litellm/repositories/plugin_publication.py",
    "litellm/repositories/plugin_upload_repository.py",
    "litellm/types/proxy/claude_code_endpoints.py",
    "litellm/types/proxy/skill_hub.py",
    "litellm/proxy/schema.prisma",
    "litellm/proxy/management_endpoints/organization_endpoints.py",
    "litellm/proxy/auth/auth_checks.py",
    "litellm/proxy/_types.py",
    "litellm/proxy/proxy_cli.py",
    "litellm/proxy/prisma_migration.py",
)


def prepare_context(context, base_only, revision=None):
    verify_source_tree()

    baseline = context / "baseline"
    for name in CORE_CONTRACT_FILES:
        target = baseline / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(git("show", f"{SOURCE_TREE}:{name}").stdout)
    extras_baseline = context / "extras-baseline" / EXTRAS_SCHEMA
    extras_baseline.parent.mkdir(parents=True)
    extras_baseline.write_bytes(git("show", f"{SOURCE_TREE}:{EXTRAS_PATH}/{EXTRAS_SCHEMA}").stdout)

    def copy_input(source, destination):
        destination.parent.mkdir(parents=True, exist_ok=True)
        if revision is None:
            shutil.copyfile(REPO / source, destination)
        else:
            destination.write_bytes(git("show", f"{revision}:{source}").stdout)

    runtime = RUNTIME.relative_to(REPO)
    copy_input(runtime / "community-v114.Dockerfile", context / "Dockerfile")
    copy_input(runtime / "prepare-community-v114-wheel.py", context / "prepare-wheel.py")

    # Both variants export the pinned community lock.
    # Never copy the upstream enterprise package into the Docker context.
    workspace_args = ["uv", "--no-cache", "export", "--frozen", "--offline", "--no-default-groups",
                      "--extra", "proxy", "--extra", "extra_proxy", "--extra", "proxy-runtime",
                      "--prune", "litellm-enterprise", "--no-emit-workspace", "--no-header", "--no-annotate"]
    with tempfile.TemporaryDirectory(prefix="daswork-community-v114-lock-") as lock_dir:
        lock = Path(lock_dir)
        for name in ("pyproject.toml", "uv.lock", "litellm/enterprise/pyproject.toml",
                     f"{EXTRAS_PATH}/pyproject.toml", "litellm/packaging/litellm-proxy/pyproject.toml"):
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
    extras_patched, additions = context / "extras-patched", context / "extras-added"
    extras_patched.mkdir()
    additions.mkdir()
    schema = context / "schema.prisma"
    schema.write_bytes(git("show", f"{SOURCE_TREE}:litellm/schema.prisma").stdout)
    if not base_only:
        source = Path("litellm/daswork_enterprise")
        for name in CORE_OVERLAYS:
            copy_input(Path("litellm") / name, patched / name)
        copy_input(source / MARKET_MIGRATION, additions / "litellm_proxy_extras" / MARKET_MIGRATION)
        for name in ("pyproject.toml", "requirements.txt"):
            copy_input(source / name, extension / name)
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


def build_dashboard(context):
    # The 1.114.2 wheel no longer ships the UI. Export the same immutable source
    # as the proxy, without passing deployment secrets or local Next.js overrides.
    source = context.parent / "dashboard"
    source.mkdir()
    archive = git("archive", "--format=tar", f"{SOURCE_TREE}:litellm/ui/litellm-dashboard")
    subprocess.run(["tar", "-xf", "-"], cwd=source, input=archive.stdout, check=True)
    inherited = {"PATH", "HOME", "TMPDIR", "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "NODE_EXTRA_CA_CERTS",
                 "SSL_CERT_FILE", "NPM_CONFIG_CACHE", "NPM_CONFIG_REGISTRY", "RAYON_NUM_THREADS"}
    env = {key: value for key, value in os.environ.items() if key.upper() in inherited}
    env.update(NEXT_TELEMETRY_DISABLED="1", NODE_OPTIONS="--max-old-space-size=5120")
    subprocess.run(["npm", "ci", "--prefer-offline", "--ignore-scripts", "--no-audit", "--no-fund"],
                   cwd=source, env=env, check=True)
    subprocess.run(["npm", "run", "build"], cwd=source, env=env, check=True)
    (source / "out").rename(context / "dashboard")


def matches_local_build(tag, image_id, fingerprint):
    # Only reuse a tag still pointing to this deployment's last verified build.
    template = '{{.Id}} {{index .Config.Labels "org.daswork.source-input-sha256"}}'
    result = subprocess.run(["docker", "image", "inspect", "--format", template, tag],
                            text=True, capture_output=True, timeout=15)
    return result.returncode == 0 and result.stdout.strip() == f"{image_id} {fingerprint}"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("image_tag")
    parser.add_argument("--base-only", action="store_true")
    parser.add_argument("--source-commit", help="Read project inputs from this Git commit for a release build")
    parser.add_argument("--iidfile", type=Path, help="Write the image ID returned by Docker to this file")
    parser.add_argument("--reuse-image-id", help="Development only: reuse a recorded image if its inputs still match")
    parser.add_argument("--audit-output", type=Path, help="Verify the built image ID and write the JSON result here")
    parser.add_argument("--wheelhouse", type=Path, help="Use a local directory of locked Python packages and build dependencies instead of PyPI")
    args = parser.parse_args()
    package_source = []
    if args.wheelhouse:
        if not args.wheelhouse.is_dir():
            parser.error("--wheelhouse must be a directory")
        package_source = ["--build-context", f"python-packages={args.wheelhouse.resolve()}", "--build-arg", "USE_WHEELHOUSE=1"]
    if args.reuse_image_id and (args.source_commit or args.base_only or args.audit_output or args.wheelhouse):
        parser.error("--reuse-image-id is only supported for local development builds without --wheelhouse")
    revision = git("rev-parse", "--verify", "--end-of-options", f"{args.source_commit}^{{commit}}").stdout.decode().strip() if args.source_commit else None

    with tempfile.TemporaryDirectory(prefix="daswork-community-v114-build-") as directory:
        context = Path(directory) / "context"
        context.mkdir()
        iid_file = args.iidfile or Path(directory) / "image-id"
        fingerprint = prepare_context(context, args.base_only, revision)
        if args.reuse_image_id and matches_local_build(args.image_tag, args.reuse_image_id, fingerprint):
            iid_file.write_text(args.reuse_image_id)
            print("LiteLLM 构建输入未变化，复用本地镜像。")
            return
        build_dashboard(context)
        variant = "community-v114-base" if args.base_only else "community-v114"
        labels = ["--label", f"org.daswork.litellm-runtime={variant}",
                  "--label", f"org.daswork.source-commit={BASELINE}",
                  "--label", f"org.daswork.source-tree={SOURCE_TREE}",
                  "--label", f"org.daswork.source-input-sha256={fingerprint}"]
        if not args.base_only:
            labels.extend(("--label", f"org.daswork.extension-reference={REFERENCE}"))
        subprocess.run(["docker", "build", "--platform", "linux/amd64", "--progress", "plain",
                        *package_source, *labels, "--iidfile", str(iid_file), "--tag", args.image_tag, str(context)], check=True)
        if args.audit_output:
            evidence = subprocess.check_output([sys.executable, RUNTIME / "verify-community-v114-image.py",
                iid_file.read_text().strip(), "--runtime", variant])
            with tempfile.NamedTemporaryFile(dir=args.audit_output.parent, delete=False) as output:
                output.write(evidence)
            os.replace(output.name, args.audit_output)


if __name__ == "__main__":
    main()
