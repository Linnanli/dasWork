#!/usr/bin/env python3
"""Collect real Linux Engine procfs and Docker sources in an explicit isolated test helper."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import litellm_direct_ingress as ingress
import litellm_fleet as fleet
import litellm_local_pid_map as pid_map


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ["manifest", "manifest-sha256", "host-file", "host-sha256", "route", "route-sha256",
                 "cli-sha256", "output-dir", "private-key", "collector-id"]:
        parser.add_argument("--" + name, required=True)
    parser.add_argument("--include-executables", action="store_true")
    args = parser.parse_args()
    fleet.require(sys.platform == "linux", "LOCAL_LINUX_REQUIRED")
    fleet.require(fleet.matches(args.cli_sha256, fleet.HEX), "INVALID_DIGEST")
    executable = shutil.which("docker")
    fleet.require(executable is not None, "DOCKER_UNAVAILABLE")
    binary = Path(executable)
    fleet.require(binary.is_file() and not binary.is_symlink() and binary.stat().st_size <= 200_000_000
                  and hashlib.sha256(binary.read_bytes()).hexdigest() == args.cli_sha256,
                  "COLLECTOR_CLI_DIGEST_MISMATCH")
    manifest = fleet.pinned(args.manifest, args.manifest_sha256)
    binding = fleet.pinned(args.host_file, args.host_sha256)
    configured_route = fleet.pinned(args.route, args.route_sha256)
    fleet.validate_manifest(manifest, fleet.utcnow())
    host = fleet.bound_host(binding, manifest, args.manifest_sha256)
    ingress.route(configured_route, manifest, args.manifest_sha256)
    fleet.require(host["dockerContext"] == "engine-local", "COLLECTOR_CONTEXT_UNSUPPORTED")
    # A real CLI context in the helper points at the Engine socket mounted by the test owner.
    # Never import the desktop user's Docker config or credentials.
    for name in ["DOCKER_HOST", "DOCKER_CONTEXT", "DOCKER_TLS_VERIFY", "DOCKER_CERT_PATH", "DOCKER_API_VERSION"]:
        os.environ.pop(name, None)
    # Each fresh capture has a private CLI context, also when the owned helper is reused.
    os.environ["DOCKER_CONFIG"] = "/run/collector/docker-" + hashlib.sha256(args.output_dir.encode()).hexdigest()[:16]
    for command in [["context", "create", "engine-local", "--docker", "host=unix:///var/run/docker.sock"],
                    ["context", "use", "engine-local"]]:
        result = subprocess.run([executable, *command], capture_output=True, timeout=10)
        fleet.require(result.returncode == 0, "COLLECTOR_CONTEXT_UNAVAILABLE")
    output = Path(args.output_dir)
    fleet.require(output.is_absolute() and output.is_dir() and not output.is_symlink(), "INVALID_COLLECTOR_OUTPUT")
    run = fleet.DockerRunner()
    fleet.require(fleet.parse(run("engine-local", ["info", "--format", "{{json .ID}}"]))
                  == host["dockerEngineId"], "DOCKER_ENGINE_ID_MISMATCH")
    snapshot = fleet.observe(manifest, args.manifest_sha256, run, host_binding=binding,
                             host_binding_digest=args.host_sha256)
    snapshot_sha = fleet.write_new(str(output / "host-observation.json"), snapshot)
    census = fleet.census_host(manifest, args.manifest_sha256, binding, args.host_sha256,
                               snapshot, snapshot_sha, run)
    census_sha = fleet.write_new(str(output / "host-census.json"), census)
    # Defaults deliberately read this Linux process's real /proc and platform. No host identities are injected.
    mapped = pid_map.map_local_processes(manifest, args.manifest_sha256, binding, args.host_sha256,
                                         snapshot, snapshot_sha, census, census_sha, run,
                                         include_executables=args.include_executables)
    mapped_sha = fleet.write_new(str(output / "host-pid-map.json"), mapped)
    binaries = []
    for container in mapped["containers"]:
        for process in container["processes"]:
            pid = process["engineHostPid"]
            before = pid_map.proc_identity(pid)
            fleet.require(all(before[key] == process[key] for key in before), "PROCFS_PID_REUSED")
            executable = Path("/proc") / str(pid) / "exe"
            name = Path(os.readlink(executable)).name
            fleet.require(fleet.matches(name, r"[A-Za-z0-9_.-]{1,128}"), "PROCESS_EXECUTABLE_UNAVAILABLE")
            digest = hashlib.sha256()
            with executable.open("rb") as stream:
                total = 0
                while True:
                    part = stream.read(1_048_576)
                    if not part:
                        break
                    total += len(part)
                    fleet.require(total <= 200_000_000, "PROCESS_EXECUTABLE_TOO_LARGE")
                    digest.update(part)
            fleet.require(pid_map.proc_identity(pid) == before, "PROCFS_PID_REUSED")
            binaries.append({**process, "executableName": name, "executableSha256": digest.hexdigest()})
    fleet.write_new(str(output / "process-binaries.json"), {"processes": binaries,
                    "usedAsWorkerClassificationAuthority": False})
    direct = ingress.observe(manifest, args.manifest_sha256, configured_route, args.route_sha256,
                              snapshot, snapshot_sha, run)
    direct_sha = fleet.write_new(str(output / "direct-ingress.json"), direct)
    for name, digest, kind, validator in [
        ("host-observation", snapshot_sha, fleet.SIGNATURE_KIND, None),
        ("host-census", census_sha, fleet.CENSUS_SIGNATURE_KIND, None),
        ("host-pid-map", mapped_sha, fleet.PID_MAP_V2_SIGNATURE_KIND if args.include_executables
         else fleet.PID_MAP_SIGNATURE_KIND, pid_map.validate_map),
        ("direct-ingress", direct_sha, fleet.DIRECT_INGRESS_SIGNATURE_KIND, ingress.validate_observation)
    ]:
        signed = fleet.sign_document(str(output / (name + ".json")), digest, args.collector_id,
                                     args.private_key, kind, validator)
        fleet.write_new(str(output / (name + ".signature.json")), signed)
    result = {"schemaVersion": 1, "scope": "ISOLATED_LINUX_ENGINE_COLLECTOR", "platform": sys.platform,
              "dockerEngineId": host["dockerEngineId"], "dockerCliSha256": args.cli_sha256,
              "hostObservationSha256": snapshot_sha, "hostCensusSha256": census_sha,
              "hostPidMapSha256": mapped_sha, "directIngressSha256": direct_sha,
              "signedExecutableIdentities": args.include_executables,
              "realLinuxProcfs": True, "productionQualified": False, "runtimeQualified": False,
              "collectorSignatureCreated": True, "trustedCollectorSignatureUploaded": False}
    fleet.write_new(str(output / "capture.json"), result)
    print(json.dumps({"state": "COLLECTED", "hostPidMapSha256": mapped_sha}))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (fleet.FleetError, OSError, ValueError, subprocess.SubprocessError) as failure:
        print(str(failure) if isinstance(failure, fleet.FleetError) else "ENGINE_PID_COLLECTION_UNAVAILABLE",
              file=sys.stderr)
        raise SystemExit(1)
