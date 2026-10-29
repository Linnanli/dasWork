#!/usr/bin/env python3
"""Read-only, operator-run Compose inventory. Container observations never grant retirement authority."""
import argparse
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import re
import selectors
import shutil
import subprocess
import sys
import tempfile
import time
import uuid

VERSION = {"core": "1.106.0", "enterprise": "0.1.76", "referenceCommit": "246c0e126b6ef09654af058a9f0cb966ad78c18d"}
GAPS = ["FLEET_COMPLETENESS_NOT_ATTESTED", "COLLECTOR_PROVENANCE_NOT_CONNECTED", "NATIVE_PROCESS_SET_NOT_CONNECTED", "DOCKER_EVENT_HISTORY_NOT_CONNECTED", "PROVIDER_AND_FEES_NOT_RECONCILED"]
REF = r"[A-Za-z0-9][A-Za-z0-9._:-]{0,127}"
CONTEXT = r"[A-Za-z0-9][A-Za-z0-9_.-]{0,63}"
PROJECT = r"[a-z0-9][a-z0-9_-]{0,62}"
SERVICE = r"[A-Za-z0-9][A-Za-z0-9_.-]{0,62}"
HEX = r"[a-f0-9]{64}"
IMAGE = r"sha256:" + HEX
SNAPSHOT_KIND = "DASWORK_LITELLM_COMPOSE_SNAPSHOT_V1"
SCOPE = "CONTAINER_METADATA_ONLY"
HOST_BINDING_KIND = "DASWORK_LITELLM_COMPOSE_HOST_BINDING_V1"
HOST_SNAPSHOT_KIND = "DASWORK_LITELLM_COMPOSE_HOST_SNAPSHOT_V1"
HOST_SCOPE = "HOST_CONTAINER_METADATA_ONLY"
CENSUS_KIND = "DASWORK_LITELLM_COMPOSE_HOST_PROCESS_CENSUS_V1"
CENSUS_SCOPE = "HOST_PROCESS_METADATA_ONLY"
CENSUS_GAPS = ["FLEET_COMPLETENESS_NOT_ATTESTED", "COLLECTOR_PROVENANCE_NOT_CONNECTED",
               "NATIVE_WORKER_CHANNELS_NOT_CONNECTED", "PROCESS_HISTORY_NOT_CONNECTED",
               "PROVIDER_AND_FEES_NOT_RECONCILED"]
HOST_GAPS = GAPS + ["ONLY_ONE_DECLARED_HOST_COLLECTED"]
CONTAINER_KEYS = {"id", "name", "imageId", "project", "service", "replica", "oneoff", "releaseId", "enterpriseId", "environment", "state", "startedAt", "restartCount", "pid", "health", "repoDigests"}
HOST_KEYS = {"hostId", "dockerContext", "expectedEngineId", "observedEngineId", "project", "startedAt", "finishedAt", "state", "listedContainerIds", "finalListedContainerIds", "containers", "issues"}
INSPECT_FORMAT = ('{"id":{{json .Id}},"name":{{json .Name}},"imageId":{{json .Image}},'
    '"project":{{json (index .Config.Labels "com.docker.compose.project")}},'
    '"service":{{json (index .Config.Labels "com.docker.compose.service")}},'
    '"replica":{{json (index .Config.Labels "com.docker.compose.container-number")}},'
    '"oneoff":{{json (index .Config.Labels "com.docker.compose.oneoff")}},'
    '"releaseId":{{json (index .Config.Labels "io.daswork.litellm.release-id")}},'
    '"enterpriseId":{{json (index .Config.Labels "io.daswork.litellm.enterprise-id")}},'
    '"environment":{{json (index .Config.Labels "io.daswork.litellm.environment")}},'
    '"state":{{json .State.Status}},"startedAt":{{json .State.StartedAt}},'
    '"restartCount":{{json .RestartCount}},"pid":{{json .State.Pid}},'
    '"health":{{if (index .State "Health")}}{{json (index (index .State "Health") "Status")}}{{else}}null{{end}}}')


class FleetError(Exception):
    """Only fixed, non-sensitive codes may cross the command boundary."""


def require(condition, code="INVALID_FLEET_INPUT"):
    if not condition:
        raise FleetError(code)


def matches(value, pattern):
    return isinstance(value, str) and re.fullmatch(pattern, value) is not None


def exact(value, fields):
    require(isinstance(value, dict) and value.keys() == set(fields))


def integer(value, low, high):
    return type(value) is int and low <= value <= high


def instant(value):
    require(matches(value, r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,9})?Z"))
    normalized = value[:-1]
    if "." in normalized:
        seconds, fraction = normalized.split(".")
        # Python 3.9 accepts only 3 or 6 digits. Keep original evidence bytes; datetime uses microseconds.
        normalized = seconds + "." + fraction[:6].ljust(6, "0")
    try:
        return dt.datetime.fromisoformat(normalized + "+00:00")
    except ValueError:
        raise FleetError("INVALID_FLEET_INPUT") from None


def utcnow():
    return dt.datetime.now(dt.timezone.utc)


def stamp():
    return utcnow().isoformat(timespec="microseconds").replace("+00:00", "Z")


def object_pairs(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result)
        result[key] = value
    return result


def parse(raw):
    try:
        return json.loads(raw.decode("utf-8", errors="strict"), object_pairs_hook=object_pairs,
                          parse_constant=lambda _: require(False))
    except (ValueError, UnicodeError, RecursionError):
        raise FleetError("INVALID_FLEET_INPUT") from None


def pinned(path, digest, maximum=1_048_576):
    require(matches(digest, HEX), "INVALID_DIGEST")
    path = Path(path)
    require(path.is_absolute(), "ABSOLUTE_FILE_REQUIRED")
    try:
        flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK
        with os.fdopen(os.open(path, flags), "rb") as stream:
            import stat
            require(stat.S_ISREG(os.fstat(stream.fileno()).st_mode), "REGULAR_FILE_REQUIRED")
            raw = stream.read(maximum + 1)
    except (OSError, ValueError):
        raise FleetError("INPUT_FILE_UNAVAILABLE") from None
    require(len(raw) <= maximum, "INPUT_TOO_LARGE")
    require(hashlib.sha256(raw).hexdigest() == digest, "DIGEST_MISMATCH")
    return parse(raw)


def validate_manifest(document, now=None):
    exact(document, {"schemaVersion", "enterpriseId", "environment", "revision", "issuedAt", "validUntil", "nativeVersion", "hosts"})
    require(type(document["schemaVersion"]) is int and document["schemaVersion"] == 1)
    try:
        require(str(uuid.UUID(document["enterpriseId"])) == document["enterpriseId"])
    except (ValueError, TypeError, AttributeError):
        raise FleetError("INVALID_FLEET_INPUT") from None
    require(matches(document["environment"], REF))
    require(matches(document["revision"], r"[1-9][0-9]{0,18}") and int(document["revision"]) <= 2**63 - 1)
    issued, until = instant(document["issuedAt"]), instant(document["validUntil"])
    require(issued < until)
    if now is not None:
        require(issued <= now < until, "FLEET_INPUT_NOT_CURRENT")
    require(document["nativeVersion"] == VERSION, "UNSUPPORTED_NATIVE_VERSION")
    hosts = document["hosts"]
    require(isinstance(hosts, list) and 1 <= len(hosts) <= 64)
    identities, contexts, engines, total = set(), set(), set(), 0
    for host in hosts:
        exact(host, {"hostId", "dockerContext", "dockerEngineId", "composeProject", "services"})
        try:
            require(str(uuid.UUID(host["hostId"])) == host["hostId"])
        except (ValueError, TypeError, AttributeError):
            raise FleetError("INVALID_FLEET_INPUT") from None
        for value, pattern, seen in [(host["hostId"], REF, identities), (host["dockerContext"], CONTEXT, contexts), (host["dockerEngineId"], REF, engines)]:
            require(matches(value, pattern) and value not in seen)
            seen.add(value)
        require(matches(host["composeProject"], PROJECT))
        require(isinstance(host["services"], list) and 1 <= len(host["services"]) <= 16)
        services, replicas = set(), 0
        for service in host["services"]:
            exact(service, {"serviceName", "releaseId", "imageDigest", "expectedReplicas"})
            require(matches(service["serviceName"], SERVICE) and service["serviceName"] not in services)
            services.add(service["serviceName"])
            require(matches(service["releaseId"], REF) and matches(service["imageDigest"], IMAGE))
            require(integer(service["expectedReplicas"], 1, 128))
            replicas += service["expectedReplicas"]
        require(replicas <= 512)
        total += replicas
    require(total <= 4096)
    return document


def bound_host(binding, manifest, manifest_digest):
    """Resolve an explicit host against exact deployment bytes; this is not host attestation."""
    exact(binding, {"schemaVersion", "kind", "enterpriseId", "environment", "hostId", "fleetRevision", "fleetSha256"})
    require(type(binding["schemaVersion"]) is int and binding["schemaVersion"] == 1 and binding["kind"] == HOST_BINDING_KIND)
    require(matches(manifest_digest, HEX), "INVALID_DIGEST")
    require(binding["enterpriseId"] == manifest["enterpriseId"] and binding["environment"] == manifest["environment"], "HOST_BINDING_SCOPE_MISMATCH")
    require(binding["fleetRevision"] == manifest["revision"], "HOST_BINDING_REVISION_MISMATCH")
    require(binding["fleetSha256"] == manifest_digest, "HOST_BINDING_MANIFEST_MISMATCH")
    for host in manifest["hosts"]:
        if binding["hostId"] == host["hostId"]:
            return host
    raise FleetError("HOST_BINDING_HOST_UNKNOWN")


class DockerRunner:
    """No shell, container exec, environment dump, image pull or Docker mutation."""
    def __init__(self):
        self.executable = shutil.which("docker")
        require(self.executable is not None, "DOCKER_UNAVAILABLE")

    def __call__(self, context, args):
        require(matches(context, CONTEXT))
        process = None
        try:
            process = subprocess.Popen([self.executable, "--context", context, *args], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
            selector = selectors.DefaultSelector()
            for pipe in [process.stdout, process.stderr]:
                os.set_blocking(pipe.fileno(), False)
                selector.register(pipe, selectors.EVENT_READ)
            output, error = bytearray(), bytearray()
            end = time.monotonic() + 30
            with selector:
                while selector.get_map():
                    remaining = end - time.monotonic()
                    require(remaining > 0, "DOCKER_TIMEOUT")
                    for key, _ in selector.select(min(remaining, .25)):
                        part = os.read(key.fd, 65536)
                        if not part:
                            selector.unregister(key.fileobj)
                            continue
                        target, maximum = (output, 1_048_576) if key.fileobj is process.stdout else (error, 16_384)
                        require(len(target) + len(part) <= maximum, "DOCKER_OUTPUT_TOO_LARGE")
                        target.extend(part)
            require(process.wait(timeout=max(.01, end - time.monotonic())) == 0, "DOCKER_READ_FAILED")
            return bytes(output)
        except (OSError, subprocess.TimeoutExpired):
            raise FleetError("DOCKER_READ_FAILED") from None
        finally:
            if process is not None:
                if process.poll() is None:
                    process.kill()
                process.wait()
                process.stdout.close()
                process.stderr.close()


def lines(raw):
    require(len(raw) <= 1_048_576, "DOCKER_OUTPUT_TOO_LARGE")
    return [parse(line) for line in raw.splitlines() if line.strip()]


def container_ids(run, host, enterprise_id, environment):
    identities = set()
    # Union both scopes: a misplaced same-enterprise/environment container must not disappear merely because its project changed.
    for filters in [["label=com.docker.compose.project=" + host["composeProject"]],
                    ["label=io.daswork.litellm.enterprise-id=" + enterprise_id, "label=io.daswork.litellm.environment=" + environment]]:
        args = ["container", "ls", "--all", "--no-trunc"]
        for selector in filters: args.extend(["--filter", selector])
        values = lines(run(host["dockerContext"], args + ["--format", "{{json .ID}}"] ))
        require(len(values) <= 2048 and all(matches(value, HEX) for value in values) and len(values) == len(set(values)), "INVALID_DOCKER_METADATA")
        identities.update(values)
        require(len(identities) <= 2048, "INVALID_DOCKER_METADATA")
    return sorted(identities)


def validate_container(row, include_digests=True):
    exact(row, CONTAINER_KEYS if include_digests else CONTAINER_KEYS - {"repoDigests"})
    require(matches(row["id"], HEX) and matches(row["imageId"], IMAGE))
    require(matches(row["name"], r"/[A-Za-z0-9][A-Za-z0-9_.-]{0,255}"))
    for key in ["project", "service", "replica", "oneoff", "releaseId", "enterpriseId", "environment"]:
        require(isinstance(row[key], str) and len(row[key]) <= 128 and not any(ord(c) < 32 for c in row[key]))
    require(isinstance(row["state"], str) and row["state"] in {"created", "running", "paused", "restarting", "removing", "exited", "dead"})
    instant(row["startedAt"])
    require(integer(row["restartCount"], 0, 2**53 - 1) and integer(row["pid"], 0, 2**31 - 1))
    require(row["health"] is None or isinstance(row["health"], str) and row["health"] in {"starting", "healthy", "unhealthy"})
    if include_digests:
        require(isinstance(row["repoDigests"], list) and len(row["repoDigests"]) <= 256
                and all(matches(v, IMAGE) for v in row["repoDigests"]) and row["repoDigests"] == sorted(set(row["repoDigests"])))
    return row


def inspect_containers(run, host, ids):
    rows = []
    for index in range(0, len(ids), 64):
        rows.extend(lines(run(host["dockerContext"], ["container", "inspect", "--format", INSPECT_FORMAT, *ids[index:index + 64]])))
    for row in rows:
        validate_container(row, False)
    require(sorted(row["id"] for row in rows) == ids, "INVALID_DOCKER_METADATA")
    return sorted(rows, key=lambda row: row["id"])


def top_processes(raw):
    """Parse only Docker's host PID, parent PID and PID namespace inode columns."""
    try:
        rows = raw.decode("ascii", errors="strict").splitlines()
    except UnicodeError:
        raise FleetError("INVALID_DOCKER_PROCESS_METADATA") from None
    require(2 <= len(rows) <= 4097 and rows[0].split() == ["PID", "PPID", "PIDNS"], "INVALID_DOCKER_PROCESS_METADATA")
    result = []
    for line in rows[1:]:
        parts = line.split()
        require(len(parts) == 3 and all(re.fullmatch(r"[0-9]+", part) for part in parts), "INVALID_DOCKER_PROCESS_METADATA")
        pid, parent, inode = map(int, parts)
        require(0 < pid <= 2**31 - 1 and 0 <= parent <= 2**31 - 1 and 0 < inode <= 2**63 - 1, "INVALID_DOCKER_PROCESS_METADATA")
        result.append({"engineHostPid": pid, "parentEngineHostPid": parent, "pidNamespaceInode": inode})
    result.sort(key=lambda row: row["engineHostPid"])
    require(len(result) == len({row["engineHostPid"] for row in result}), "INVALID_DOCKER_PROCESS_METADATA")
    return result


def census_host(manifest, manifest_digest, binding, binding_digest, snapshot, snapshot_digest, run=None, clock=utcnow):
    """Two read-only Engine process samples linked to one original clean host snapshot; never worker or retirement proof."""
    require(matches(manifest_digest, HEX) and matches(binding_digest, HEX) and matches(snapshot_digest, HEX), "INVALID_DIGEST")
    validate_manifest(manifest, clock())
    host = bound_host(binding, manifest, manifest_digest)
    validate_snapshot(snapshot)
    require(snapshot["kind"] == HOST_SNAPSHOT_KIND and snapshot["manifest"] == manifest
            and snapshot["manifestSha256"] == manifest_digest and snapshot["hostBinding"] == binding
            and snapshot["hostBindingSha256"] == binding_digest, "CENSUS_SOURCE_MISMATCH")
    source = snapshot["hosts"][0]
    require(source["hostId"] == host["hostId"] and source["state"] == "OBSERVED"
            and not source["issues"] and not snapshot["observationIssues"], "CENSUS_SOURCE_INCOMPLETE")
    configured = {service["serviceName"]: service for service in host["services"]}
    slots = set()
    for row in source["containers"]:
        service = configured.get(row["service"])
        slot = (row["service"], row["replica"])
        require(service is not None and row["project"] == host["composeProject"]
                and row["enterpriseId"] == manifest["enterpriseId"] and row["environment"] == manifest["environment"]
                and row["oneoff"].lower() == "false" and row["state"] == "running" and row["pid"] > 0
                and row["health"] not in {"starting", "unhealthy"}
                and row["releaseId"] == service["releaseId"] and service["imageDigest"] in row["repoDigests"]
                and matches(row["replica"], r"[1-9][0-9]{0,2}") and int(row["replica"]) <= service["expectedReplicas"]
                and slot not in slots, "CENSUS_SOURCE_INCOMPLETE")
        slots.add(slot)
    require(source["observedEngineId"] == host["dockerEngineId"]
            and source["listedContainerIds"] == source["finalListedContainerIds"]
            and source["listedContainerIds"] == sorted(row["id"] for row in source["containers"])
            and len(slots) == sum(service["expectedReplicas"] for service in configured.values()),
            "CENSUS_SOURCE_INCOMPLETE")
    now = clock()
    require(instant(snapshot["finishedAt"]) <= now < instant(snapshot["finishedAt"]) + dt.timedelta(seconds=300),
            "CENSUS_SOURCE_NOT_CURRENT")
    context = host["dockerContext"]
    expected_ids = sorted(row["id"] for row in source["containers"])
    expected_rows = sorted(({key: value for key, value in row.items() if key != "repoDigests"} for row in source["containers"]), key=lambda row: row["id"])
    if run is None:
        run = DockerRunner()
    require(parse(run(context, ["info", "--format", "{{json .ID}}"])) == host["dockerEngineId"], "DOCKER_ENGINE_ID_MISMATCH")
    require(container_ids(run, host, manifest["enterpriseId"], manifest["environment"]) == expected_ids,
            "CENSUS_CONTAINER_SET_CHANGED")
    require(inspect_containers(run, host, expected_ids) == expected_rows, "CENSUS_CONTAINER_METADATA_CHANGED")
    result = {"schemaVersion": 1, "kind": CENSUS_KIND, "scope": CENSUS_SCOPE, "captureId": str(uuid.uuid4()),
              "manifestSha256": manifest_digest, "hostBindingSha256": binding_digest,
              "sourceSnapshotSha256": snapshot_digest, "sourceCaptureId": snapshot["captureId"],
              "hostId": host["hostId"], "dockerEngineId": host["dockerEngineId"],
              "startedAt": stamp(), "finishedAt": None, "containers": [], "observationIssues": [],
              "retirementConclusion": "UNVERIFIED", "blockedReasons": list(CENSUS_GAPS)}
    before_count = 0
    for row in source["containers"]:
        processes = top_processes(run(context, ["top", row["id"], "-eo", "pid,ppid,pidns"]))
        require(row["pid"] in {process["engineHostPid"] for process in processes}, "CENSUS_ENTRY_PID_MISSING")
        before_count += len(processes)
        require(before_count <= 16_384, "CENSUS_TOO_MANY_PROCESSES")
        result["containers"].append({"containerId": row["id"], "entryEngineHostPid": row["pid"],
                                     "before": processes, "after": []})
    after_count = 0
    for row in result["containers"]:
        row["after"] = top_processes(run(context, ["top", row["containerId"], "-eo", "pid,ppid,pidns"]))
        after_count += len(row["after"])
        require(after_count <= 16_384, "CENSUS_TOO_MANY_PROCESSES")
        if row["before"] != row["after"]:
            result["observationIssues"].append("PROCESS_SET_CHANGED_DURING_CENSUS")
    if container_ids(run, host, manifest["enterpriseId"], manifest["environment"]) != expected_ids:
        result["observationIssues"].append("CONTAINER_SET_CHANGED_DURING_CENSUS")
    elif inspect_containers(run, host, expected_ids) != expected_rows:
        result["observationIssues"].append("CONTAINER_METADATA_CHANGED_DURING_CENSUS")
    if parse(run(context, ["info", "--format", "{{json .ID}}"])) != host["dockerEngineId"]:
        result["observationIssues"].append("DOCKER_ENGINE_ID_CHANGED_DURING_CENSUS")
    if clock() >= instant(manifest["validUntil"]):
        result["observationIssues"].append("FLEET_INPUT_EXPIRED_DURING_CENSUS")
    result["observationIssues"] = sorted(set(result["observationIssues"]))
    result["finishedAt"] = stamp()
    return validate_census(result)


def validate_census(document):
    """Validate the detached process artifact; source linkage is rechecked by the backend."""
    exact(document, {"schemaVersion", "kind", "scope", "captureId", "manifestSha256", "hostBindingSha256",
                     "sourceSnapshotSha256", "sourceCaptureId", "hostId", "dockerEngineId", "startedAt",
                     "finishedAt", "containers", "observationIssues", "retirementConclusion", "blockedReasons"})
    require(type(document["schemaVersion"]) is int and document["schemaVersion"] == 1
            and document["kind"] == CENSUS_KIND and document["scope"] == CENSUS_SCOPE
            and document["retirementConclusion"] == "UNVERIFIED"
            and document["blockedReasons"] == CENSUS_GAPS)
    for key in ["captureId", "sourceCaptureId", "hostId"]:
        try: require(str(uuid.UUID(document[key])) == document[key])
        except (ValueError, TypeError, AttributeError): raise FleetError("INVALID_FLEET_INPUT") from None
    for key in ["manifestSha256", "hostBindingSha256", "sourceSnapshotSha256"]:
        require(matches(document[key], HEX))
    require(matches(document["dockerEngineId"], REF)
            and instant(document["startedAt"]) <= instant(document["finishedAt"]))
    issues = document["observationIssues"]
    allowed = {"PROCESS_SET_CHANGED_DURING_CENSUS", "CONTAINER_SET_CHANGED_DURING_CENSUS",
               "CONTAINER_METADATA_CHANGED_DURING_CENSUS", "DOCKER_ENGINE_ID_CHANGED_DURING_CENSUS",
               "FLEET_INPUT_EXPIRED_DURING_CENSUS"}
    require(isinstance(issues, list) and all(isinstance(issue, str) for issue in issues))
    require(issues == sorted(set(issues)) and set(issues) <= allowed)
    containers = document["containers"]
    require(isinstance(containers, list) and 1 <= len(containers) <= 512 and all(isinstance(row, dict) for row in containers))
    ids = [row.get("containerId") for row in containers]
    require(all(matches(identity, HEX) for identity in ids) and ids == sorted(set(ids)))
    count_before = count_after = 0
    changed = False
    for row in containers:
        exact(row, {"containerId", "entryEngineHostPid", "before", "after"})
        require(matches(row["containerId"], HEX)
                and integer(row["entryEngineHostPid"], 1, 2**31 - 1))
        for key in ["before", "after"]:
            sample = row[key]
            require(isinstance(sample, list) and 1 <= len(sample) <= 4096)
            pids = []
            for process in sample:
                exact(process, {"engineHostPid", "parentEngineHostPid", "pidNamespaceInode"})
                require(integer(process["engineHostPid"], 1, 2**31 - 1)
                        and integer(process["parentEngineHostPid"], 0, 2**31 - 1)
                        and integer(process["pidNamespaceInode"], 1, 2**63 - 1))
                pids.append(process["engineHostPid"])
            require(pids == sorted(set(pids)))
        require(row["entryEngineHostPid"] in [process["engineHostPid"] for process in row["before"]])
        count_before += len(row["before"])
        count_after += len(row["after"])
        changed |= row["before"] != row["after"]
    require(count_before <= 16_384 and count_after <= 16_384
            and changed == ("PROCESS_SET_CHANGED_DURING_CENSUS" in issues))
    return document


def host_record(host):
    return {"hostId": host["hostId"], "dockerContext": host["dockerContext"], "expectedEngineId": host["dockerEngineId"],
        "observedEngineId": None, "project": host["composeProject"], "startedAt": stamp(), "finishedAt": None,
        "state": "UNAVAILABLE", "listedContainerIds": [], "finalListedContainerIds": [], "containers": [], "issues": []}


def observe_host(run, host, enterprise_id, environment):
    result = host_record(host)
    issues = result["issues"]
    context = host["dockerContext"]
    try:
        observed = parse(run(context, ["info", "--format", "{{json .ID}}"] ))
        require(matches(observed, REF), "INVALID_DOCKER_METADATA")
        result["observedEngineId"] = observed
        require(observed == host["dockerEngineId"], "DOCKER_ENGINE_ID_MISMATCH")
        ids = container_ids(run, host, enterprise_id, environment)
        result["listedContainerIds"] = ids
        rows = inspect_containers(run, host, ids)
        result["containers"] = [{**row, "repoDigests": []} for row in rows]
        for image in sorted({row["imageId"] for row in rows}):
            digests = parse(run(context, ["image", "inspect", "--format", "{{json .RepoDigests}}", image]))
            require(digests is None or isinstance(digests, list) and len(digests) <= 256 and all(isinstance(d, str) and len(d) <= 1024 for d in digests), "INVALID_DOCKER_METADATA")
            digests = sorted({d.rsplit("@", 1)[-1] for d in digests or [] if "@" in d and matches(d.rsplit("@", 1)[-1], IMAGE)})
            for row in result["containers"]:
                if row["imageId"] == image:
                    row["repoDigests"] = digests
        configured = {service["serviceName"]: service for service in host["services"]}
        slots = set()
        for row in result["containers"]:
            if row["project"] != host["composeProject"]: issues.append("COMPOSE_PROJECT_MISMATCH")
            if row["enterpriseId"] != enterprise_id or row["environment"] != environment: issues.append("FLEET_OWNERSHIP_LABEL_MISMATCH")
            service = configured.get(row["service"])
            if service is None:
                issues.append("UNREGISTERED_COMPOSE_SERVICE")
                continue
            if row["oneoff"].lower() != "false": issues.append("COMPOSE_ONEOFF_OR_UNKNOWN")
            slot = (row["service"], row["replica"])
            if not matches(row["replica"], r"[1-9][0-9]{0,2}") or int(row["replica"]) > service["expectedReplicas"] or slot in slots:
                issues.append("COMPOSE_REPLICA_ID_MISMATCH")
            slots.add(slot)
            if row["state"] != "running" or row["pid"] == 0: issues.append("CONTAINER_NOT_RUNNING")
            if row["health"] in {"starting", "unhealthy"}: issues.append("CONTAINER_HEALTH_NOT_READY")
            if row["releaseId"] != service["releaseId"]: issues.append("RELEASE_ID_MISMATCH")
            if service["imageDigest"] != row["imageId"] and service["imageDigest"] not in row["repoDigests"]:
                issues.append("IMAGE_DIGEST_NOT_VERIFIED")
        for service in host["services"]:
            if sum(row["service"] == service["serviceName"] for row in rows) != service["expectedReplicas"]:
                issues.append("COMPOSE_REPLICA_COUNT_MISMATCH")
        final_ids = container_ids(run, host, enterprise_id, environment)
        result["finalListedContainerIds"] = final_ids
        if ids != final_ids:
            issues.append("CONTAINER_SET_CHANGED_DURING_CAPTURE")
        elif rows != inspect_containers(run, host, ids):
            issues.append("CONTAINER_METADATA_CHANGED_DURING_CAPTURE")
        require(parse(run(context, ["info", "--format", "{{json .ID}}"] )) == observed, "DOCKER_ENGINE_ID_CHANGED_DURING_CAPTURE")
        result["state"] = "OBSERVED" if not issues else "INCOMPLETE"
    except FleetError as failure:
        # Neither command stderr nor an unexpected Docker payload is included in evidence.
        issues.append(str(failure) if str(failure) in {"DOCKER_TIMEOUT", "DOCKER_READ_FAILED", "DOCKER_OUTPUT_TOO_LARGE", "DOCKER_ENGINE_ID_MISMATCH", "DOCKER_ENGINE_ID_CHANGED_DURING_CAPTURE"} else "INVALID_DOCKER_METADATA")
    result["issues"] = sorted(set(issues))
    result["finishedAt"] = stamp()
    return result


def observe(manifest, digest, run, clock=utcnow, *, host_binding=None, host_binding_digest=None):
    require(matches(digest, HEX), "INVALID_DIGEST")
    validate_manifest(manifest, clock())
    hosts = manifest["hosts"]
    if host_binding is not None:
        require(matches(host_binding_digest, HEX), "INVALID_DIGEST")
        hosts = [bound_host(host_binding, manifest, digest)]
    else:
        require(host_binding_digest is None)
    result = {"schemaVersion": 1, "kind": SNAPSHOT_KIND, "scope": SCOPE, "captureId": str(uuid.uuid4()),
        "manifestSha256": digest, "manifest": manifest, "startedAt": stamp(), "finishedAt": None,
        "hosts": [], "observationIssues": [], "retirementConclusion": "UNVERIFIED", "blockedReasons": list(GAPS)}
    if host_binding is not None:
        result.update(kind=HOST_SNAPSHOT_KIND, scope=HOST_SCOPE, blockedReasons=list(HOST_GAPS),
                      hostBinding=host_binding, hostBindingSha256=host_binding_digest)
    for host in hosts:
        if clock() >= instant(manifest["validUntil"]):
            row = host_record(host)
            row.update(finishedAt=stamp(), issues=["FLEET_INPUT_EXPIRED_DURING_CAPTURE"])
        else:
            row = observe_host(run, host, manifest["enterpriseId"], manifest["environment"])
        result["hosts"].append(row)
    if any(host["issues"] for host in result["hosts"]): result["observationIssues"].append("HOST_OBSERVATION_INCOMPLETE")
    if clock() >= instant(manifest["validUntil"]): result["observationIssues"].append("FLEET_INPUT_EXPIRED_DURING_CAPTURE")
    result["finishedAt"] = stamp()
    return result


def validate_snapshot(snapshot):
    require(isinstance(snapshot, dict))
    host_only = snapshot.get("kind") == HOST_SNAPSHOT_KIND
    fields = {"schemaVersion", "kind", "scope", "captureId", "manifestSha256", "manifest", "startedAt", "finishedAt", "hosts", "observationIssues", "retirementConclusion", "blockedReasons"}
    exact(snapshot, fields | {"hostBinding", "hostBindingSha256"} if host_only else fields)
    require(type(snapshot["schemaVersion"]) is int and snapshot["schemaVersion"] == 1
            and snapshot["kind"] == (HOST_SNAPSHOT_KIND if host_only else SNAPSHOT_KIND) and snapshot["scope"] == (HOST_SCOPE if host_only else SCOPE))
    require(matches(snapshot["manifestSha256"], HEX) and snapshot["retirementConclusion"] == "UNVERIFIED" and snapshot["blockedReasons"] == (HOST_GAPS if host_only else GAPS))
    try:
        require(str(uuid.UUID(snapshot["captureId"])) == snapshot["captureId"])
    except (ValueError, TypeError, AttributeError):
        raise FleetError("INVALID_FLEET_INPUT") from None
    manifest = validate_manifest(snapshot["manifest"])
    expected_hosts = manifest["hosts"]
    if host_only:
        require(matches(snapshot["hostBindingSha256"], HEX), "INVALID_DIGEST")
        expected_hosts = [bound_host(snapshot["hostBinding"], manifest, snapshot["manifestSha256"])]
    require(instant(snapshot["startedAt"]) <= instant(snapshot["finishedAt"]))
    require(isinstance(snapshot["hosts"], list) and len(snapshot["hosts"]) == len(expected_hosts))
    for host, expected in zip(snapshot["hosts"], expected_hosts):
        exact(host, HOST_KEYS)
        require(host["hostId"] == expected["hostId"] and host["dockerContext"] == expected["dockerContext"] and host["expectedEngineId"] == expected["dockerEngineId"] and host["project"] == expected["composeProject"])
        require(host["observedEngineId"] is None or matches(host["observedEngineId"], REF))
        require(isinstance(host["state"], str) and host["state"] in {"OBSERVED", "INCOMPLETE", "UNAVAILABLE"} and instant(host["startedAt"]) <= instant(host["finishedAt"]))
        for key in ["listedContainerIds", "finalListedContainerIds"]:
            require(isinstance(host[key], list) and len(host[key]) <= 2048 and all(matches(v, HEX) for v in host[key]) and host[key] == sorted(set(host[key])))
        require(isinstance(host["containers"], list) and len(host["containers"]) <= 2048)
        for row in host["containers"]: validate_container(row)
        row_ids = [row["id"] for row in host["containers"]]
        require(len(row_ids) == len(set(row_ids)) and set(row_ids) <= set(host["listedContainerIds"]))
        require(isinstance(host["issues"], list) and len(host["issues"]) <= 32 and all(matches(v, r"[A-Z][A-Z0-9_]{0,95}") for v in host["issues"]))
    require(isinstance(snapshot["observationIssues"], list) and len(snapshot["observationIssues"]) <= 16 and all(matches(v, r"[A-Z][A-Z0-9_]{0,95}") for v in snapshot["observationIssues"]))
    return snapshot


def compare(before, after, before_digest, after_digest):
    validate_snapshot(before)
    validate_snapshot(after)
    require(matches(before_digest, HEX) and matches(after_digest, HEX))
    require(before["kind"] == after["kind"], "SNAPSHOT_COLLECTION_MODE_MISMATCH")
    host_only = before["kind"] == HOST_SNAPSHOT_KIND
    if host_only:
        require(before["hostBinding"]["hostId"] == after["hostBinding"]["hostId"], "SNAPSHOT_HOST_MISMATCH")
    require(before["manifest"]["enterpriseId"] == after["manifest"]["enterpriseId"] and before["manifest"]["environment"] == after["manifest"]["environment"], "SNAPSHOT_SCOPE_MISMATCH")
    require(instant(before["finishedAt"]) <= instant(after["startedAt"]), "SNAPSHOT_ORDER_INVALID")
    old = {host["hostId"]: host for host in before["hosts"]}
    new = {host["hostId"]: host for host in after["hosts"]}
    changes = []
    issues = set(before["observationIssues"] + after["observationIssues"])
    old_revision, new_revision = int(before["manifest"]["revision"]), int(after["manifest"]["revision"])
    if new_revision < old_revision: issues.add("FLEET_INPUT_REVISION_ROLLBACK")
    elif new_revision == old_revision and before["manifestSha256"] != after["manifestSha256"]: issues.add("FLEET_INPUT_REVISION_REUSED")
    for host_id in sorted(old.keys() | new.keys()):
        a, b = old.get(host_id), new.get(host_id)
        if a is None or b is None:
            changes.append({"kind": "HOST_ADDED" if a is None else "HOST_REMOVED_FROM_INPUT", "hostId": host_id, "before": a, "after": b})
            continue
        engine_changed = a["observedEngineId"] is not None and b["observedEngineId"] is not None and a["observedEngineId"] != b["observedEngineId"]
        if engine_changed or (a["dockerContext"], a["project"]) != (b["dockerContext"], b["project"]):
            changes.append({"kind": "HOST_CHANNEL_OR_ENGINE_CHANGED", "hostId": host_id, "before": a, "after": b})
        if b["state"] != "OBSERVED" or b["issues"]:
            changes.append({"kind": "HOST_OBSERVATION_INCOMPLETE", "hostId": host_id, "before": a, "after": b})
        previous = {row["id"]: row for row in a["containers"]}
        current = {row["id"]: row for row in b["containers"]}
        # An unavailable/partial observation cannot establish that an old container was deleted.
        for identity in sorted(previous.keys() | current.keys()):
            first, second = previous.get(identity), current.get(identity)
            if first == second: continue
            if first is None: kind = "CONTAINER_NEWLY_OBSERVED"
            elif second is None: kind = "CONTAINER_NO_LONGER_OBSERVED"
            elif any(first[key] != second[key] for key in ["startedAt", "restartCount", "pid"]): kind = "CONTAINER_RESTART_OR_PROCESS_CHANGE"
            else: kind = "CONTAINER_METADATA_CHANGED"
            changes.append({"kind": kind, "hostId": host_id, "before": first, "after": second})
        slots = {(r["service"], r["replica"]) for r in a["containers"] + b["containers"]}
        for service, replica in sorted(slots):
            removed = [r["id"] for r in a["containers"] if (r["service"], r["replica"]) == (service, replica) and r["id"] not in current]
            added = [r["id"] for r in b["containers"] if (r["service"], r["replica"]) == (service, replica) and r["id"] not in previous]
            if removed and added and a["state"] == b["state"] == "OBSERVED" and not a["issues"] and not b["issues"] and a["observedEngineId"] == b["observedEngineId"] and a["dockerContext"] == b["dockerContext"] and a["project"] == b["project"]:
                changes.append({"kind": "COMPOSE_SLOT_REPLACEMENT_OBSERVED", "hostId": host_id, "service": service, "replica": replica, "originalContainerIds": removed, "replacementContainerIds": added})
    result = {"schemaVersion": 1, "kind": "DASWORK_LITELLM_COMPOSE_HOST_COMPARISON_V1" if host_only else "DASWORK_LITELLM_COMPOSE_COMPARISON_V1", "scope": before["scope"],
        "beforeSha256": before_digest, "afterSha256": after_digest, "beforeCaptureId": before["captureId"], "afterCaptureId": after["captureId"],
        "manifestChanged": before["manifestSha256"] != after["manifestSha256"], "changes": changes,
        "retirementConclusion": "UNVERIFIED", "blockedReasons": list(before["blockedReasons"]) + ["SNAPSHOTS_DO_NOT_PROVE_INTERVENING_EVENTS"],
        "observationIssues": sorted(issues)}
    if host_only:
        result.update(hostId=before["hostBinding"]["hostId"], beforeHostBindingSha256=before["hostBindingSha256"], afterHostBindingSha256=after["hostBindingSha256"])
    return result


def write_new(path, document):
    path = Path(path)
    require(path.is_absolute(), "ABSOLUTE_OUTPUT_REQUIRED")
    raw = (json.dumps(document, ensure_ascii=False, indent=2, allow_nan=False) + "\n").encode("utf-8")
    require(len(raw) <= 16_777_216, "OUTPUT_TOO_LARGE")
    temporary = None
    try:
        fd, temporary = tempfile.mkstemp(prefix=".litellm-fleet-", dir=path.parent)
        with os.fdopen(fd, "wb") as stream:
            stream.write(raw)
            stream.flush()
            os.fsync(stream.fileno())
        os.link(temporary, path, follow_symlinks=False)
        directory = os.open(path.parent, os.O_RDONLY)
        try: os.fsync(directory)
        finally: os.close(directory)
    except FileExistsError:
        raise FleetError("OUTPUT_ALREADY_EXISTS") from None
    except (OSError, ValueError):
        raise FleetError("OUTPUT_UNAVAILABLE") from None
    finally:
        if temporary is not None: Path(temporary).unlink(missing_ok=True)
    return hashlib.sha256(raw).hexdigest()


SIGNATURE_KIND = "DASWORK_LITELLM_FLEET_SIGNATURE_V1"
CENSUS_SIGNATURE_KIND = "DASWORK_LITELLM_PROCESS_CENSUS_SIGNATURE_V1"
PID_MAP_SIGNATURE_KIND = "DASWORK_LITELLM_HOST_LOCAL_PID_MAP_SIGNATURE_V1"
PID_MAP_V2_SIGNATURE_KIND = "DASWORK_LITELLM_HOST_LOCAL_PID_MAP_SIGNATURE_V2"
DIRECT_INGRESS_SIGNATURE_KIND = "DASWORK_LITELLM_DIRECT_INGRESS_SIGNATURE_V1"


def signature_payload(collector_id, snapshot_digest, kind=SIGNATURE_KIND):
    require(matches(collector_id, CONTEXT) and matches(snapshot_digest, HEX)
            and kind in {SIGNATURE_KIND, CENSUS_SIGNATURE_KIND, PID_MAP_SIGNATURE_KIND,
                         PID_MAP_V2_SIGNATURE_KIND, DIRECT_INGRESS_SIGNATURE_KIND})
    return (kind + "\n" + collector_id + "\n" + snapshot_digest + "\n").encode("ascii")


def sign_snapshot(snapshot_path, snapshot_digest, collector_id, private_key):
    """Operator-only detached signature. No upload, trust enrollment, Docker mutation or completeness assertion."""
    return sign_document(snapshot_path, snapshot_digest, collector_id, private_key, SIGNATURE_KIND)


def sign_census(census_path, census_digest, collector_id, private_key):
    """Sign an original process census with a separate domain from container snapshots."""
    return sign_document(census_path, census_digest, collector_id, private_key, CENSUS_SIGNATURE_KIND)


def sign_document(document_path, document_digest, collector_id, private_key, kind, validator=None):
    document = pinned(document_path, document_digest, 16_777_216)
    if kind == SIGNATURE_KIND:
        validate_snapshot(document)
    elif kind == CENSUS_SIGNATURE_KIND:
        validate_census(document)
    else:
        require(kind in {PID_MAP_SIGNATURE_KIND, PID_MAP_V2_SIGNATURE_KIND, DIRECT_INGRESS_SIGNATURE_KIND} and validator is not None)
        validator(document)
        if kind in {PID_MAP_SIGNATURE_KIND, PID_MAP_V2_SIGNATURE_KIND}:
            require(document["schemaVersion"] == (1 if kind == PID_MAP_SIGNATURE_KIND else 2), "SIGNATURE_DOMAIN_MISMATCH")
    payload = signature_payload(collector_id, document_digest, kind)
    key_path = Path(private_key)
    require(key_path.is_absolute(), "ABSOLUTE_FILE_REQUIRED")
    try:
        import stat
        with os.fdopen(os.open(key_path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as stream:
            metadata = os.fstat(stream.fileno())
            require(stat.S_ISREG(metadata.st_mode) and metadata.st_mode & 0o077 == 0, "PRIVATE_KEY_PERMISSIONS_REQUIRED")
            key_bytes = stream.read(16_385)
        require(0 < len(key_bytes) <= 16_384, "PRIVATE_KEY_UNAVAILABLE")
        executable = shutil.which("openssl")
        require(executable is not None, "OPENSSL_UNAVAILABLE")
        # Work from the exact descriptor bytes, avoiding a second open of a replaceable input path.
        with tempfile.TemporaryDirectory(prefix="litellm-fleet-sign-") as temporary:
            root = Path(temporary)
            for name, raw in [("key.pem", key_bytes), ("message", payload)]:
                with os.fdopen(os.open(root / name, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb") as stream:
                    stream.write(raw)
            def execute(arguments):
                result = subprocess.run([executable, *arguments], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                        stderr=subprocess.DEVNULL, timeout=10, check=False)
                require(result.returncode == 0, "SIGNATURE_UNAVAILABLE")
                return result.stdout
            public = execute(["pkey", "-in", str(root / "key.pem"), "-passin", "pass:", "-pubout", "-outform", "DER"])
            require(len(public) == 44 and public[:12].hex() == "302a300506032b6570032100", "ED25519_KEY_REQUIRED")
            signature = execute(["pkeyutl", "-sign", "-rawin", "-inkey", str(root / "key.pem"), "-passin", "pass:", "-in", str(root / "message")])
            require(len(signature) == 64, "SIGNATURE_UNAVAILABLE")
    except (OSError, ValueError, subprocess.TimeoutExpired):
        raise FleetError("SIGNATURE_UNAVAILABLE") from None
    import base64
    return {"schemaVersion": 1, "kind": kind, "collectorId": collector_id,
            ("snapshotSha256" if kind == SIGNATURE_KIND else
             "censusSha256" if kind == CENSUS_SIGNATURE_KIND else
             "ingressSha256" if kind == DIRECT_INGRESS_SIGNATURE_KIND else "pidMapSha256"): document_digest,
            "signature": base64.b64encode(signature).decode("ascii")}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    for name in ["validate", "observe", "validate-host", "observe-host", "census-host"]:
        child = sub.add_parser(name)
        child.add_argument("--manifest", required=True)
        child.add_argument("--sha256", required=True)
        if name.endswith("-host"):
            child.add_argument("--host-file", required=True)
            child.add_argument("--host-sha256", required=True)
        if name == "census-host":
            child.add_argument("--snapshot", required=True)
            child.add_argument("--snapshot-sha256", required=True)
        if name in {"observe", "observe-host", "census-host"}: child.add_argument("--output", required=True)
    child = sub.add_parser("compare")
    for name in ["before", "after"]:
        child.add_argument("--" + name, required=True)
        child.add_argument("--" + name + "-sha256", required=True)
    child.add_argument("--output", required=True)
    for name, document_arg in [("sign", "snapshot"), ("sign-census", "census")]:
        child = sub.add_parser(name)
        child.add_argument("--" + document_arg, required=True)
        child.add_argument("--sha256", required=True)
        child.add_argument("--collector-id", required=True)
        child.add_argument("--private-key", required=True)
        child.add_argument("--output", required=True)
    args = parser.parse_args(argv)
    try:
        if args.command in {"sign", "sign-census"}:
            result = (sign_snapshot(args.snapshot, args.sha256, args.collector_id, args.private_key)
                      if args.command == "sign" else sign_census(args.census, args.sha256, args.collector_id, args.private_key))
            digest = write_new(args.output, result)
            print(json.dumps({"state": "DETACHED_SIGNATURE_WRITTEN", "sha256": digest, "retirementConclusion": "UNVERIFIED"}))
            return 0
        if args.command in {"validate", "observe", "validate-host", "observe-host", "census-host"}:
            manifest = validate_manifest(pinned(args.manifest, args.sha256), utcnow())
            binding = None
            if args.command.endswith("-host"):
                binding = pinned(args.host_file, args.host_sha256, 65_536)
                selected = bound_host(binding, manifest, args.sha256)
            if args.command in {"validate", "validate-host"}:
                result = {"state": "VALID_DEPLOYMENT_INPUT", "revision": manifest["revision"], "hostCount": len(manifest["hosts"]), "retirementConclusion": "UNVERIFIED"}
                if binding is not None:
                    result.update(state="VALID_HOST_BINDING_INPUT", hostId=selected["hostId"], manifestSha256=args.sha256, hostBindingSha256=args.host_sha256)
                print(json.dumps(result))
                return 0
            if args.command == "census-host":
                snapshot = pinned(args.snapshot, args.snapshot_sha256, 16_777_216)
                result = census_host(manifest, args.sha256, binding, args.host_sha256,
                                     snapshot, args.snapshot_sha256)
            else:
                result = observe(manifest, args.sha256, DockerRunner(), host_binding=binding,
                                 host_binding_digest=args.host_sha256 if binding is not None else None)
        else:
            result = compare(pinned(args.before, args.before_sha256, 16_777_216), pinned(args.after, args.after_sha256, 16_777_216), args.before_sha256, args.after_sha256)
        digest = write_new(args.output, result)
        print(json.dumps({"state": "EVIDENCE_WRITTEN", "sha256": digest, "retirementConclusion": "UNVERIFIED"}))
        return 3 if result["observationIssues"] else 0
    except FleetError as failure:
        print(json.dumps({"error": str(failure)}), file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
