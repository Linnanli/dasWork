#!/usr/bin/env python3
"""Compare an organization spend-log export with independent Nginx receipts."""

import argparse
import csv
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta, timezone
from hashlib import sha256
import json
from pathlib import Path
import re
import sys
from zoneinfo import ZoneInfo


def digest(value):
    return sha256(value.encode()).hexdigest()


def milliseconds(value):
    if not re.fullmatch(r"[0-9]{1,16}\.[0-9]{3}", value):
        raise ValueError
    return int(value.replace(".", ""))


def read_ingress(paths):
    fields = {"endedUnixSeconds", "elapsedSeconds", "ingressId", "method",
              "route", "status", "upstreamStatus", "callId"}
    for number, path in enumerate(paths, 1):
        with path.open(encoding="utf-8") as stream:
            for line, raw in enumerate(stream, 1):
                try:
                    row = json.loads(raw)
                    if (not isinstance(row, dict) or row.keys() != fields
                            or not all(isinstance(value, str) for value in row.values())
                            or not re.fullmatch(r"[0-9a-f]{32}", row["ingressId"])
                            or row["route"] not in ("/responses", "/v1/responses")
                            or not re.fullmatch(r"[1-5][0-9]{2}", row["status"])):
                        raise ValueError
                    end = milliseconds(row["endedUnixSeconds"])
                    elapsed = milliseconds(row["elapsedSeconds"])
                    if elapsed > end:
                        raise ValueError
                    upstream_status = row["upstreamStatus"] if row["upstreamStatus"] not in ("", "-") else ""
                    call_id = row["callId"] if row["callId"] not in ("", "-") else ""
                    if call_id and not upstream_status:
                        raise ValueError
                    yield (end - elapsed, row["ingressId"], upstream_status, call_id, row["status"])
                except ValueError:
                    raise ValueError(f"invalid ingress input {number}, line {line}") from None


def read_native(path, start, end):
    with path.open(encoding="utf-8", newline="") as stream:
        rows = csv.DictReader(stream, strict=True)
        fields = {"request_id", "litellm_call_id", "started_at_utc", "status"}
        header = rows.fieldnames or []
        if not fields <= set(header) or len(header) != len(set(header)):
            raise ValueError("invalid native CSV header")
        for row in rows:
            try:
                if None in row or None in row.values() or not row["request_id"]:
                    raise ValueError
                moment = datetime.strptime(row["started_at_utc"], "%Y-%m-%dT%H:%M:%S.%fZ")
                if not start <= moment.replace(tzinfo=timezone.utc) < end:
                    raise ValueError
            except ValueError:
                raise ValueError(f"invalid native CSV row or date window, line {rows.line_num}") from None
            yield row["request_id"], row["litellm_call_id"], row["status"]


def reconcile(day, native_path, ingress_paths):
    zone = ZoneInfo("Asia/Shanghai")
    start, end = [datetime(d.year, d.month, d.day, tzinfo=zone).astimezone(timezone.utc)
                  for d in (day, day + timedelta(days=1))]
    begin_ms, end_ms = int(start.timestamp()) * 1000, int(end.timestamp()) * 1000
    native = list(read_native(native_path, start, end))
    request_counts = Counter(request_id for request_id, _, _ in native)
    native_counts = Counter(call_id for _, call_id, _ in native if call_id)
    ingress_counts = Counter()
    by_call = defaultdict(list)
    in_day = []
    for when, ingress_id, upstream_status, call_id, status in read_ingress(ingress_paths):
        same_day = begin_ms <= when < end_ms
        ingress_counts[ingress_id] += 1
        if call_id:
            by_call[call_id].append((ingress_id, same_day, upstream_status, status))
        if same_day:
            in_day.append((ingress_id, upstream_status, call_id, status))

    matched = set()
    across_start_boundary = 0
    status_consistent = 0
    exceptions = defaultdict(set)
    for request_id, call_id, native_status in native:
        if request_counts[request_id] > 1:
            exceptions["duplicateNativeRequestIds"].add(digest(request_id))
        if not call_id:
            exceptions["nativeRequestsWithoutCallId"].add(digest(request_id))
            continue
        if native_counts[call_id] > 1:
            exceptions["duplicateNativeCallIds"].add(digest(call_id))
        receipts = by_call[call_id]
        for ingress_id, _, _, _ in receipts:
            if ingress_counts[ingress_id] > 1:
                exceptions["duplicateIngressIds"].add(digest(ingress_id))
        if not receipts:
            exceptions["nativeCallIdsWithoutIngress"].add(digest(call_id))
        if len(receipts) > 1:
            exceptions["duplicateIngressCallIds"].add(digest(call_id))
        if len(receipts) == 1 and native_counts[call_id] == request_counts[request_id] == 1:
            ingress_id, same_day, upstream_status, status = receipts[0]
            if ingress_counts[ingress_id] == 1:
                matched.add(call_id)
                across_start_boundary += not same_day
                # Multiple attempts, ingress rewrites and client disconnects need the original receipt.
                if (status != upstream_status or status == "499"
                        or not re.fullmatch(r"[245][0-9]{2}", upstream_status)
                        or native_status not in ("success", "failure")):
                    exceptions["matchedCallIdsWithUnverifiableOutcome"].add(digest(call_id))
                elif (status.startswith("2")) != (native_status == "success"):
                    # A stream can fail after a successful HTTP response has started.
                    exceptions["matchedCallIdsWithHttpNativeOutcomeDifference"].add(digest(call_id))
                else:
                    status_consistent += 1

    edge = Counter()
    for ingress_id, upstream_status, call_id, status in in_day:
        if ingress_counts[ingress_id] > 1:
            exceptions["duplicateIngressIds"].add(digest(ingress_id))
        if call_id:
            if call_id not in native_counts:
                exceptions["ingressCallIdsOutsideOrganizationExport"].add(digest(call_id))
            if len(by_call[call_id]) > 1:
                exceptions["duplicateIngressCallIds"].add(digest(call_id))
        elif upstream_status:
            exceptions["ingressWithUpstreamStatusWithoutCallId"].add(digest(ingress_id))
        else:
            edge[status] += 1

    return {
        "windowUtc": [start.isoformat(), end.isoformat()],
        "nativeOrganizationRows": len(native),
        "ingressStartsInWindow": len(in_day),
        "oneToOneCallIdMatches": len(matched),
        "oneToOneStatusConsistent": status_consistent,
        "matchesStartingOutsideIngressWindow": across_start_boundary,
        "ingressWithoutUpstreamStatusByHttpStatus": dict(sorted(edge.items())),
        "exceptionsSha256": {name: sorted(ids) for name, ids in sorted(exceptions.items())},
        "fullNaturalDayVerified": False,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--day", required=True, type=date.fromisoformat)
    parser.add_argument("--native-csv", required=True, type=Path)
    parser.add_argument("ingress_jsonl", type=Path, nargs="+")
    args = parser.parse_args()
    try:
        report = reconcile(args.day, args.native_csv, args.ingress_jsonl)
    except (OSError, ValueError, csv.Error, OverflowError) as error:
        print(f"Cannot reconcile: {error}", file=sys.stderr)
        return 2
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return int(bool(report["exceptionsSha256"]))


if __name__ == "__main__":
    sys.exit(main())
