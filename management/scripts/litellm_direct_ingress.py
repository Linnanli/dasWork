#!/usr/bin/env python3
"""Operator read-only proof of a Docker-published direct native ingress.

The initial profile covers one literal IPv4 endpoint, one container and one
explicit uvicorn worker. Proxies, DNS/LB endpoints and shared namespaces need
their own routing source; a container list cannot substitute for one.
"""
import argparse
import datetime as dt
import hashlib
import ipaddress
import json
import sys
from urllib.parse import urlsplit
import uuid

import litellm_fleet as fleet

KIND = "DASWORK_LITELLM_DIRECT_INGRESS_V1"
ROUTE_KIND = "DASWORK_LITELLM_DIRECT_ROUTE_V1"
PROFILE = "DOCKER_PUBLISHED_SINGLE_WORKER_V1"
SIGNATURE_KIND = "DASWORK_LITELLM_DIRECT_INGRESS_SIGNATURE_V1"
ENTRYPOINT = ["/app/.venv/bin/python", "-m", "uvicorn", "daswork_native_policy.app:create_app", "--factory"]
FORMAT = ('{"containerId":{{json .Id}},"imageId":{{json .Image}},'
          '"state":{{json .State.Status}},"entryEngineHostPid":{{json .State.Pid}},'
          '"containerStartedAt":{{json .State.StartedAt}},"restartCount":{{json .RestartCount}},'
          '"networkMode":{{json .HostConfig.NetworkMode}},"pidMode":{{json .HostConfig.PidMode}},'
          '"ports":{{json .NetworkSettings.Ports}},"entrypoint":{{json .Config.Entrypoint}},'
          '"command":{{json .Config.Cmd}}}')
OBSERVATION_KEYS = {"schemaVersion", "kind", "profile", "captureId", "enterpriseId", "environment",
                    "manifestSha256", "routeSha256", "sourceCaptureId", "sourceSnapshotSha256", "hostId",
                    "dockerEngineId", "origin", "containerId", "imageId", "entryEngineHostPid",
                    "containerStartedAt", "restartCount", "commandSha256", "startedAt", "finishedAt"}


def _uuid(value):
    try:
        fleet.require(str(uuid.UUID(value)) == value)
    except (ValueError, TypeError, AttributeError):
        raise fleet.FleetError("INVALID_DIRECT_INGRESS_INPUT") from None


def endpoint(origin):
    try:
        value = urlsplit(origin)
        address = ipaddress.IPv4Address(value.hostname)
        fleet.require(value.scheme == "https" and value.username is None and value.password is None
                      and value.path == "" and not value.query and not value.fragment
                      and value.port is not None and 1 <= value.port <= 65535
                      and str(address) == value.hostname and not address.is_unspecified
                      and int(str(address).split(".")[0]) < 224 and origin == f"https://{address}:{value.port}")
        return str(address), str(value.port)
    except (ValueError, TypeError):
        raise fleet.FleetError("INVALID_DIRECT_INGRESS_ORIGIN") from None


def route(document, manifest, manifest_digest):
    fleet.exact(document, {"schemaVersion", "kind", "profile", "enterpriseId", "environment",
                           "manifestSha256", "hostId", "origin"})
    fleet.require(type(document["schemaVersion"]) is int and document["schemaVersion"] == 1
                  and document["kind"] == ROUTE_KIND and document["profile"] == PROFILE
                  and document["enterpriseId"] == manifest["enterpriseId"]
                  and document["environment"] == manifest["environment"]
                  and document["manifestSha256"] == manifest_digest, "DIRECT_ROUTE_SCOPE_MISMATCH")
    # This is an explicit supported topology, never a fallback for an unknown LB.
    fleet.require(len(manifest["hosts"]) == 1, "DIRECT_ROUTE_TOPOLOGY_UNSUPPORTED")
    host = manifest["hosts"][0]
    fleet.require(document["hostId"] == host["hostId"] and len(host["services"]) == 1
                  and host["services"][0]["expectedReplicas"] == 1, "DIRECT_ROUTE_TOPOLOGY_UNSUPPORTED")
    endpoint(document["origin"])
    return host


def _runtime(row, original, origin):
    fleet.exact(row, {"containerId", "imageId", "state", "entryEngineHostPid", "containerStartedAt",
                      "restartCount", "networkMode", "pidMode", "ports", "entrypoint", "command"})
    for actual, source in [("containerId", "id"), ("imageId", "imageId"), ("state", "state"),
                           ("entryEngineHostPid", "pid"), ("containerStartedAt", "startedAt"), ("restartCount", "restartCount")]:
        fleet.require(type(row[actual]) is type(original[source]) and row[actual] == original[source],
                      "DIRECT_INGRESS_SOURCE_CHANGED")
    address, port = endpoint(origin)
    fleet.require(row["state"] == "running" and row["pidMode"] == ""
                  and (fleet.matches(row["networkMode"], fleet.PROJECT) or fleet.matches(row["networkMode"], fleet.HEX))
                  and row["networkMode"] not in {"host", "none"}
                  and row["ports"] == {"4000/tcp": [{"HostIp": address, "HostPort": port}]},
                  "DIRECT_INGRESS_PORT_MAPPING_UNVERIFIED")
    fleet.require(row["entrypoint"] == ENTRYPOINT and type(row["command"]) is list
                  and all(type(part) is str for part in row["command"]), "DIRECT_INGRESS_ENTRYPOINT_UNVERIFIED")
    args = row["command"]
    fleet.require(len(args) % 2 == 0, "DIRECT_INGRESS_ENTRYPOINT_UNVERIFIED")
    options = dict(zip(args[::2], args[1::2]))
    # Explicit workers=1 overrides WEB_CONCURRENCY. Reload/factory/app overrides are refused.
    fleet.require(len(options) * 2 == len(args) and set(options) == {
        "--host", "--port", "--workers", "--lifespan", "--ssl-keyfile", "--ssl-certfile"}
        and all(options.get(k) == v for k, v in {"--host": "0.0.0.0", "--port": "4000",
                                                "--workers": "1", "--lifespan": "on"}.items())
        and all(fleet.matches(options[k], r"/[A-Za-z0-9_./-]{1,255}")
                for k in ["--ssl-keyfile", "--ssl-certfile"]), "DIRECT_INGRESS_ENTRYPOINT_UNVERIFIED")
    # Do not serialize arguments or paths, including rejected ones, in evidence/errors.
    command_digest = hashlib.sha256(json.dumps([row["entrypoint"], args], separators=(",", ":")).encode()).hexdigest()
    return command_digest


def observe(manifest, manifest_digest, configured_route, route_digest, snapshot, snapshot_digest, run=None, clock=fleet.utcnow):
    fleet.validate_manifest(manifest, clock())
    for digest in [manifest_digest, route_digest, snapshot_digest]:
        fleet.require(fleet.matches(digest, fleet.HEX), "INVALID_DIGEST")
    host = route(configured_route, manifest, manifest_digest)
    fleet.validate_snapshot(snapshot)
    fleet.require(snapshot["kind"] == fleet.HOST_SNAPSHOT_KIND and snapshot["manifest"] == manifest
                  and snapshot["manifestSha256"] == manifest_digest and not snapshot["observationIssues"]
                  and len(snapshot["hosts"]) == 1 and snapshot["hosts"][0]["hostId"] == host["hostId"],
                  "DIRECT_INGRESS_SOURCE_UNAVAILABLE")
    source = snapshot["hosts"][0]
    fleet.require(source["state"] == "OBSERVED" and not source["issues"] and len(source["containers"]) == 1
                  and fleet.instant(snapshot["finishedAt"]) <= clock()
                  < fleet.instant(snapshot["finishedAt"]) + dt.timedelta(seconds=300), "DIRECT_INGRESS_SOURCE_UNAVAILABLE")
    original = source["containers"][0]
    expected = [original["id"]]
    fleet.require(source["listedContainerIds"] == source["finalListedContainerIds"] == expected,
                  "DIRECT_INGRESS_SOURCE_UNAVAILABLE")
    run = run or fleet.DockerRunner()
    started = clock().isoformat().replace("+00:00", "Z")
    def read():
        fleet.require(fleet.parse(run(host["dockerContext"], ["info", "--format", "{{json .ID}}"])) == host["dockerEngineId"],
                      "DIRECT_INGRESS_ENGINE_CHANGED")
        fleet.require(fleet.container_ids(run, host, manifest["enterpriseId"], manifest["environment"]) == expected,
                      "DIRECT_INGRESS_CONTAINER_SET_CHANGED")
        row = fleet.parse(run(host["dockerContext"], ["container", "inspect", "--format", FORMAT, original["id"]]))
        return row, _runtime(row, original, configured_route["origin"])
    before, digest = read()
    after, final_digest = read()
    finished = clock()
    fleet.require(before == after and digest == final_digest, "DIRECT_INGRESS_CHANGED_DURING_CAPTURE")
    fleet.require(finished < fleet.instant(manifest["validUntil"])
                  and finished < fleet.instant(snapshot["finishedAt"]) + dt.timedelta(seconds=300)
                  and finished < fleet.instant(started) + dt.timedelta(seconds=60), "DIRECT_INGRESS_CAPTURE_EXPIRED")
    return validate_observation({"schemaVersion": 1, "kind": KIND, "profile": PROFILE, "captureId": str(uuid.uuid4()),
        "enterpriseId": manifest["enterpriseId"], "environment": manifest["environment"], "manifestSha256": manifest_digest,
        "routeSha256": route_digest, "sourceCaptureId": snapshot["captureId"], "sourceSnapshotSha256": snapshot_digest,
        "hostId": host["hostId"], "dockerEngineId": host["dockerEngineId"], "origin": configured_route["origin"],
        "containerId": original["id"], "imageId": original["imageId"], "entryEngineHostPid": original["pid"],
        "containerStartedAt": original["startedAt"], "restartCount": original["restartCount"], "commandSha256": digest,
        "startedAt": started, "finishedAt": finished.isoformat().replace("+00:00", "Z")})


def validate_observation(document):
    fleet.exact(document, OBSERVATION_KEYS)
    fleet.require(type(document["schemaVersion"]) is int and document["schemaVersion"] == 1
                  and document["kind"] == KIND and document["profile"] == PROFILE)
    for field in ["captureId", "enterpriseId", "sourceCaptureId", "hostId"]: _uuid(document[field])
    for field in ["manifestSha256", "routeSha256", "sourceSnapshotSha256", "containerId", "commandSha256"]:
        fleet.require(fleet.matches(document[field], fleet.HEX))
    fleet.require(fleet.matches(document["imageId"], fleet.IMAGE)
                  and fleet.matches(document["environment"], fleet.REF)
                  and fleet.matches(document["dockerEngineId"], fleet.REF)
                  and fleet.integer(document["entryEngineHostPid"], 1, 2**31 - 1)
                  and fleet.integer(document["restartCount"], 0, 2**53 - 1))
    endpoint(document["origin"])
    fleet.require(fleet.instant(document["containerStartedAt"]) <= fleet.instant(document["startedAt"])
                  <= fleet.instant(document["finishedAt"])
                  < fleet.instant(document["startedAt"]) + dt.timedelta(seconds=60))
    return document


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    collect = commands.add_parser("observe")
    for name in ["manifest", "manifest-sha256", "route", "route-sha256", "snapshot", "snapshot-sha256", "output"]:
        collect.add_argument("--" + name, required=True)
    sign = commands.add_parser("sign")
    for name in ["observation", "sha256", "collector-id", "private-key", "output"]:
        sign.add_argument("--" + name, required=True)
    args = parser.parse_args(argv)
    try:
        if args.action == "sign":
            result = fleet.sign_document(args.observation, args.sha256, args.collector_id, args.private_key,
                                         SIGNATURE_KIND, validate_observation)
        else:
            result = observe(fleet.pinned(args.manifest, args.manifest_sha256), args.manifest_sha256,
                fleet.pinned(args.route, args.route_sha256), args.route_sha256,
                fleet.pinned(args.snapshot, args.snapshot_sha256, 8_388_608), args.snapshot_sha256)
        digest = fleet.write_new(args.output, result)
        print(json.dumps({"state": "WRITTEN", "sha256": digest}))
        return 0
    except (fleet.FleetError, OSError, ValueError) as error:
        print(str(error) if isinstance(error, fleet.FleetError) else "DIRECT_INGRESS_UNAVAILABLE", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
