#!/usr/bin/env python3
"""Link a clean Docker census to host-local Linux procfs identities; never retirement authority."""
import argparse
import hashlib
import os
from pathlib import Path
import re
import stat
import sys
import uuid

import litellm_fleet as fleet

KIND = "DASWORK_LITELLM_HOST_LOCAL_PID_MAP_V1"
KIND_V2 = "DASWORK_LITELLM_HOST_LOCAL_PID_MAP_V2"
SCOPE = "HOST_LOCAL_PROCFS_METADATA_ONLY"
GAPS = ["FLEET_COMPLETENESS_NOT_ATTESTED", "NATIVE_WORKER_CHANNELS_NOT_CONNECTED",
        "PROCESS_HISTORY_NOT_CONNECTED", "PROVIDER_AND_FEES_NOT_RECONCILED",
        "HOST_LOCAL_PROCFS_NOT_INDEPENDENTLY_ATTESTED"]
PROCESS_KEYS = {"engineHostPid", "parentEngineHostPid", "pidNamespaceInode",
                "namespacePid", "hostStartTicks"}
EXECUTABLE_KEYS = {"executableName", "executableSha256"}


def _read_file(directory, name):
    fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
    try:
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            raise fleet.FleetError("PROCFS_IDENTITY_UNAVAILABLE")
        raw = os.read(fd, 16_385)
        fleet.require(0 < len(raw) <= 16_384, "PROCFS_IDENTITY_UNAVAILABLE")
        return raw.decode("ascii")
    finally:
        os.close(fd)


def _start_ticks(raw, pid):
    # The second stat field is parenthesized and can contain spaces or closing parentheses.
    prefix = str(pid) + " ("
    close = raw.rfind(") ")
    fleet.require(raw.startswith(prefix) and close > len(prefix), "PROCFS_IDENTITY_INVALID")
    fields = raw[close + 2:].split()
    fleet.require(len(fields) >= 20 and re.fullmatch(r"[1-9][0-9]*", fields[19]) is not None,
                  "PROCFS_IDENTITY_INVALID")
    return int(fields[19])


def proc_identity(pid, proc_root=Path("/proc")):
    """Read one process via directory descriptors and reject PID reuse during the read."""
    fleet.require(fleet.integer(pid, 1, 2**31 - 1), "PROCFS_IDENTITY_INVALID")
    flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
    descriptors = []
    try:
        root = os.open(proc_root, flags); descriptors.append(root)
        process = os.open(str(pid), flags, dir_fd=root); descriptors.append(process)
        before = _start_ticks(_read_file(process, "stat"), pid)
        status = _read_file(process, "status")
        ns = os.open("ns", flags, dir_fd=process); descriptors.append(ns)
        link = os.readlink("pid", dir_fd=ns)
        match = re.fullmatch(r"pid:\[([1-9][0-9]*)\]", link)
        fleet.require(match is not None, "PROCFS_IDENTITY_INVALID")
        pid_lines = [line for line in status.splitlines() if line.startswith("NSpid:")]
        fleet.require(len(pid_lines) == 1, "PROCFS_IDENTITY_INVALID")
        values = pid_lines[0].split()[1:]
        fleet.require(len(values) >= 2 and all(re.fullmatch(r"[1-9][0-9]*", v) for v in values)
                      and int(values[0]) == pid, "PROCFS_NOT_HOST_PID_NAMESPACE")
        after = _start_ticks(_read_file(process, "stat"), pid)
        fleet.require(before == after, "PROCFS_PID_REUSED")
        inode = int(match.group(1))
        fleet.require(inode <= 2**63 - 1 and int(values[-1]) <= 2**31 - 1,
                      "PROCFS_IDENTITY_INVALID")
        return {"engineHostPid": pid, "pidNamespaceInode": inode,
                "namespacePid": int(values[-1]), "hostStartTicks": before}
    except (OSError, UnicodeError, ValueError):
        raise fleet.FleetError("PROCFS_IDENTITY_UNAVAILABLE") from None
    finally:
        for descriptor in reversed(descriptors):
            os.close(descriptor)


def local_unix_endpoint(run, context):
    raw = fleet.parse(run(context, ["context", "inspect", context, "--format",
                                    "{{json .Endpoints.docker.Host}}"]))
    fleet.require(isinstance(raw, str) and raw.startswith("unix:///"),
                  "LOCAL_DOCKER_CONTEXT_REQUIRED")
    path = raw[len("unix://"):]
    fleet.require(path.startswith("/") and len(path) <= 255
                  and all(32 <= ord(character) < 127 for character in path)
                  and not any(part in {"", ".", ".."} for part in path.split("/")[1:]),
                  "LOCAL_DOCKER_CONTEXT_REQUIRED")
    try:
        mode = os.stat(path, follow_symlinks=False).st_mode
    except (OSError, ValueError):
        raise fleet.FleetError("LOCAL_DOCKER_CONTEXT_REQUIRED") from None
    fleet.require(stat.S_ISSOCK(mode), "LOCAL_DOCKER_CONTEXT_REQUIRED")
    return raw


def proc_executable(pid, proc_root=Path("/proc")):
    """Hash the actual running ELF, rechecking both the descriptor and /proc executable link."""
    fleet.require(fleet.integer(pid, 1, 2**31 - 1), "PROCFS_IDENTITY_INVALID")
    flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
    descriptors = []
    try:
        root = os.open(proc_root, flags); descriptors.append(root)
        process = os.open(str(pid), flags, dir_fd=root); descriptors.append(process)
        name = Path(os.readlink("exe", dir_fd=process)).name
        fleet.require(fleet.matches(name, r"[A-Za-z0-9_.-]{1,128}"), "PROCFS_EXECUTABLE_UNAVAILABLE")
        executable = os.open("exe", os.O_RDONLY | os.O_NONBLOCK, dir_fd=process); descriptors.append(executable)
        before = os.fstat(executable)
        fleet.require(stat.S_ISREG(before.st_mode) and 4 <= before.st_size <= 200_000_000,
                      "PROCFS_EXECUTABLE_UNAVAILABLE")
        digest = hashlib.sha256(); total = 0
        while True:
            part = os.read(executable, 1_048_576)
            if not part:
                break
            if total == 0:
                fleet.require(part.startswith(b"\x7fELF"), "PROCFS_EXECUTABLE_UNAVAILABLE")
            total += len(part)
            fleet.require(total <= 200_000_000, "PROCFS_EXECUTABLE_UNAVAILABLE")
            digest.update(part)
        current = os.open("exe", os.O_RDONLY | os.O_NONBLOCK, dir_fd=process); descriptors.append(current)
        identity = lambda value: (value.st_dev, value.st_ino, value.st_size, value.st_mtime_ns, value.st_ctime_ns)
        fleet.require(total == before.st_size and identity(before) == identity(os.fstat(executable))
                      == identity(os.fstat(current)) and Path(os.readlink("exe", dir_fd=process)).name == name,
                      "PROCFS_EXECUTABLE_CHANGED")
        return {"executableName": name, "executableSha256": digest.hexdigest()}
    except (OSError, ValueError):
        raise fleet.FleetError("PROCFS_EXECUTABLE_UNAVAILABLE") from None
    finally:
        for descriptor in reversed(descriptors):
            os.close(descriptor)


def validate_map(document):
    fleet.exact(document, {"schemaVersion", "kind", "scope", "captureId", "censusSha256",
                           "censusCaptureId", "sourceSnapshotSha256", "manifestSha256",
                           "hostBindingSha256", "hostId", "dockerEngineId", "startedAt",
                           "finishedAt", "containers", "retirementConclusion", "blockedReasons"})
    version = document["schemaVersion"]
    fleet.require(type(version) is int and version in {1, 2}
                  and document["kind"] == (KIND if version == 1 else KIND_V2) and document["scope"] == SCOPE
                  and document["retirementConclusion"] == "UNVERIFIED"
                  and document["blockedReasons"] == GAPS)
    for key in ["captureId", "censusCaptureId", "hostId"]:
        try: fleet.require(str(uuid.UUID(document[key])) == document[key])
        except (TypeError, ValueError, AttributeError): raise fleet.FleetError("INVALID_FLEET_INPUT") from None
    for key in ["censusSha256", "sourceSnapshotSha256", "manifestSha256", "hostBindingSha256"]:
        fleet.require(fleet.matches(document[key], fleet.HEX))
    fleet.require(fleet.matches(document["dockerEngineId"], fleet.REF)
                  and fleet.instant(document["startedAt"]) <= fleet.instant(document["finishedAt"]))
    rows = document["containers"]
    fleet.require(isinstance(rows, list) and 1 <= len(rows) <= 512)
    identities = []
    all_pids = set()
    native_pids = set()
    total = 0
    for row in rows:
        fleet.exact(row, {"containerId", "entryEngineHostPid", "processes"})
        fleet.require(fleet.matches(row["containerId"], fleet.HEX)
                      and fleet.integer(row["entryEngineHostPid"], 1, 2**31 - 1)
                      and isinstance(row["processes"], list) and 1 <= len(row["processes"]) <= 4096)
        identities.append(row["containerId"])
        pids = []
        for process in row["processes"]:
            fleet.exact(process, PROCESS_KEYS if version == 1 else PROCESS_KEYS | EXECUTABLE_KEYS)
            if version == 2:
                fleet.require(fleet.matches(process["executableName"], r"[A-Za-z0-9_.-]{1,128}")
                              and fleet.matches(process["executableSha256"], fleet.HEX))
            fleet.require(fleet.integer(process["engineHostPid"], 1, 2**31 - 1)
                          and fleet.integer(process["parentEngineHostPid"], 0, 2**31 - 1)
                          and fleet.integer(process["pidNamespaceInode"], 1, 2**63 - 1)
                          and fleet.integer(process["namespacePid"], 1, 2**31 - 1)
                          and fleet.integer(process["hostStartTicks"], 1, 2**63 - 1))
            pids.append(process["engineHostPid"])
            fleet.require(process["engineHostPid"] not in all_pids
                          and (process["pidNamespaceInode"], process["namespacePid"]) not in native_pids)
            all_pids.add(process["engineHostPid"])
            native_pids.add((process["pidNamespaceInode"], process["namespacePid"]))
        fleet.require(pids == sorted(set(pids)) and row["entryEngineHostPid"] in pids)
        total += len(pids)
    fleet.require(identities == sorted(set(identities)) and total <= 16_384)
    return document


def map_local_processes(manifest, manifest_sha, binding, binding_sha, snapshot,
                        snapshot_sha, census, census_sha, run=None, proc_root=Path("/proc"),
                        system=sys.platform, clock=fleet.utcnow, include_executables=False):
    """Require one clean, recent census and recheck Engine/process/procfs identity twice."""
    fleet.require(all(fleet.matches(value, fleet.HEX) for value in
                      [manifest_sha, binding_sha, snapshot_sha, census_sha]), "INVALID_DIGEST")
    now = clock()
    fleet.validate_manifest(manifest, now)
    host = fleet.bound_host(binding, manifest, manifest_sha)
    fleet.validate_snapshot(snapshot)
    fleet.validate_census(census)
    fleet.require(snapshot["kind"] == fleet.HOST_SNAPSHOT_KIND
                  and snapshot["manifest"] == manifest
                  and snapshot["manifestSha256"] == manifest_sha
                  and snapshot["hostBinding"] == binding
                  and snapshot["hostBindingSha256"] == binding_sha
                  and snapshot["hosts"][0]["hostId"] == host["hostId"]
                  and snapshot["hosts"][0]["state"] == "OBSERVED"
                  and not snapshot["hosts"][0]["issues"] and not snapshot["observationIssues"],
                  "PID_MAP_SOURCE_MISMATCH")
    fleet.require(census["manifestSha256"] == manifest_sha
                  and census["hostBindingSha256"] == binding_sha
                  and census["sourceSnapshotSha256"] == snapshot_sha
                  and census["sourceCaptureId"] == snapshot["captureId"]
                  and census["hostId"] == host["hostId"]
                  and census["dockerEngineId"] == host["dockerEngineId"]
                  and not census["observationIssues"]
                  and all(row["before"] == row["after"] for row in census["containers"]),
                  "PID_MAP_CENSUS_INCOMPLETE")
    fleet.require(fleet.instant(snapshot["finishedAt"]) <= fleet.instant(census["startedAt"])
                  <= fleet.instant(census["finishedAt"]) <= now
                  < fleet.instant(snapshot["finishedAt"]) + fleet.dt.timedelta(seconds=300)
                  and now < fleet.instant(census["finishedAt"]) + fleet.dt.timedelta(seconds=300),
                  "PID_MAP_SOURCE_NOT_CURRENT")
    fleet.require(system == "linux", "LOCAL_LINUX_REQUIRED")
    context = host["dockerContext"]
    if run is None:
        run = fleet.DockerRunner()
    endpoint = local_unix_endpoint(run, context)
    source_rows = snapshot["hosts"][0]["containers"]
    expected_ids = sorted(row["id"] for row in source_rows)
    source_by_id = {row["id"]: row for row in source_rows}
    fleet.require(expected_ids == [row["containerId"] for row in census["containers"]]
                  and all(source_by_id[row["containerId"]]["pid"] == row["entryEngineHostPid"]
                          for row in census["containers"]),
                  "PID_MAP_CENSUS_INCOMPLETE")
    expected_rows = sorted(({key: value for key, value in row.items() if key != "repoDigests"}
                            for row in source_rows), key=lambda row: row["id"])

    def engine_sample():
        fleet.require(fleet.parse(run(context, ["info", "--format", "{{json .ID}}"]))
                      == host["dockerEngineId"], "DOCKER_ENGINE_ID_MISMATCH")
        fleet.require(fleet.container_ids(run, host, manifest["enterpriseId"], manifest["environment"])
                      == expected_ids, "CENSUS_CONTAINER_SET_CHANGED")
        fleet.require(fleet.inspect_containers(run, host, expected_ids) == expected_rows,
                      "CENSUS_CONTAINER_METADATA_CHANGED")
        for row in census["containers"]:
            fleet.require(fleet.top_processes(run(context, ["top", row["containerId"],
                                                           "-eo", "pid,ppid,pidns"])) == row["after"],
                          "PID_MAP_PROCESS_SET_CHANGED")

    engine_sample()
    fleet.require(type(include_executables) is bool, "INVALID_FLEET_INPUT")
    result = {"schemaVersion": 2 if include_executables else 1, "kind": KIND_V2 if include_executables else KIND,
              "scope": SCOPE, "captureId": str(uuid.uuid4()),
              "censusSha256": census_sha, "censusCaptureId": census["captureId"],
              "sourceSnapshotSha256": snapshot_sha, "manifestSha256": manifest_sha,
              "hostBindingSha256": binding_sha, "hostId": host["hostId"],
              "dockerEngineId": host["dockerEngineId"], "startedAt": fleet.stamp(),
              "finishedAt": None, "containers": [], "retirementConclusion": "UNVERIFIED",
              "blockedReasons": list(GAPS)}
    seen = set()
    seen_native = set()
    for row in census["containers"]:
        processes = []
        for process in row["after"]:
            pid = process["engineHostPid"]
            fleet.require(pid not in seen, "PID_MAP_PROCESS_OVERLAP")
            seen.add(pid)
            identity = proc_identity(pid, proc_root)
            executable = proc_executable(pid, proc_root) if include_executables else {}
            if include_executables:
                fleet.require(proc_identity(pid, proc_root) == identity, "PID_MAP_PROCESS_CHANGED")
            fleet.require(identity["pidNamespaceInode"] == process["pidNamespaceInode"],
                          "PID_MAP_NAMESPACE_MISMATCH")
            native = (identity["pidNamespaceInode"], identity["namespacePid"])
            fleet.require(native not in seen_native, "PID_MAP_NATIVE_PID_OVERLAP")
            seen_native.add(native)
            processes.append({**process, "namespacePid": identity["namespacePid"],
                              "hostStartTicks": identity["hostStartTicks"], **executable})
        fleet.require(next(item for item in processes if item["engineHostPid"] == row["entryEngineHostPid"])["namespacePid"] == 1,
                      "PID_MAP_ENTRY_NOT_NAMESPACE_INIT")
        result["containers"].append({"containerId": row["containerId"],
                                     "entryEngineHostPid": row["entryEngineHostPid"], "processes": processes})
    engine_sample()
    fleet.require(local_unix_endpoint(run, context) == endpoint, "LOCAL_DOCKER_CONTEXT_CHANGED")
    for row in result["containers"]:
        for process in row["processes"]:
            identity = proc_identity(process["engineHostPid"], proc_root)
            fleet.require(all(identity[key] == process[key] for key in
                              ["pidNamespaceInode", "namespacePid", "hostStartTicks"]),
                          "PID_MAP_PROCESS_CHANGED")
            if include_executables:
                fleet.require(proc_executable(process["engineHostPid"], proc_root)
                              == {key: process[key] for key in EXECUTABLE_KEYS}, "PROCFS_EXECUTABLE_CHANGED")
                fleet.require(proc_identity(process["engineHostPid"], proc_root) == identity,
                              "PID_MAP_PROCESS_CHANGED")
    fleet.require(clock() < fleet.instant(snapshot["finishedAt"]) + fleet.dt.timedelta(seconds=300)
                  and clock() < fleet.instant(manifest["validUntil"]), "PID_MAP_SOURCE_NOT_CURRENT")
    result["finishedAt"] = fleet.stamp()
    return validate_map(result)


def sign_map(map_path, digest, collector_id, private_key):
    """Detached collector signature over the exact local map bytes and a distinct domain."""
    document = validate_map(fleet.pinned(map_path, digest, 16_777_216))
    kind = fleet.PID_MAP_SIGNATURE_KIND if document["schemaVersion"] == 1 else fleet.PID_MAP_V2_SIGNATURE_KIND
    return fleet.sign_document(map_path, digest, collector_id, private_key, kind, validate_map)


def main(argv=None):
    if argv is None:
        argv = sys.argv[1:]
    if argv and argv[0] == "sign":
        parser = argparse.ArgumentParser(description="Sign an original local PID map")
        parser.add_argument("--pid-map", required=True)
        parser.add_argument("--sha256", required=True)
        parser.add_argument("--collector-id", required=True)
        parser.add_argument("--private-key", required=True)
        parser.add_argument("--output", required=True)
        args = parser.parse_args(argv[1:])
        try:
            result = sign_map(args.pid_map, args.sha256, args.collector_id, args.private_key)
            digest = fleet.write_new(args.output, result)
            print(fleet.json.dumps({"state": "DETACHED_SIGNATURE_WRITTEN", "sha256": digest,
                                    "retirementConclusion": "UNVERIFIED"}))
            return 0
        except fleet.FleetError as error:
            print(fleet.json.dumps({"error": str(error)}), file=sys.stderr)
            return 2
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--manifest-sha256", required=True)
    parser.add_argument("--host-file", required=True)
    parser.add_argument("--host-sha256", required=True)
    parser.add_argument("--snapshot", required=True)
    parser.add_argument("--snapshot-sha256", required=True)
    parser.add_argument("--census", required=True)
    parser.add_argument("--census-sha256", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--include-executables", action="store_true", help="Emit separately signed V2 identities for every process")
    args = parser.parse_args(argv)
    try:
        result = map_local_processes(
            fleet.pinned(args.manifest, args.manifest_sha256),
            args.manifest_sha256,
            fleet.pinned(args.host_file, args.host_sha256, 65_536),
            args.host_sha256,
            fleet.pinned(args.snapshot, args.snapshot_sha256, 16_777_216),
            args.snapshot_sha256,
            fleet.pinned(args.census, args.census_sha256, 16_777_216),
            args.census_sha256, include_executables=args.include_executables)
        digest = fleet.write_new(args.output, result)
        print(fleet.json.dumps({"state": "HOST_LOCAL_PID_MAP_WRITTEN", "sha256": digest,
                                "retirementConclusion": "UNVERIFIED"}))
        return 0
    except fleet.FleetError as error:
        print(fleet.json.dumps({"error": str(error)}), file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
