"""Verify a probe projection against a scenario manifest and its reference side."""

import argparse
import json
from collections import Counter
from decimal import Decimal
from pathlib import Path


PAIRED_FIELDS = (
    "status", "attempt_paths", "error_fields", "events", "output", "usage", "fee", "attempt_fees",
)


def require(condition, message):
    if not condition:
        raise ValueError(message)


def read_json(path):
    def unique_keys(pairs):
        result = {}
        for key, value in pairs:
            require(key not in result, f"{path.name}: duplicate key {key}")
            result[key] = value
        return result

    return json.loads(path.read_text(), object_pairs_hook=unique_keys, parse_float=Decimal)


def compare_headers(reference, candidate, expected, context, audit, gaps):
    require(
        isinstance(expected["content_type"], str)
        and reference.get("content-type") == candidate.get("content-type") == expected["content_type"],
        f"{context}: content-type differs from expected framing",
    )
    require(reference == expected["reference_headers"], f"{context}: reference headers differ from expectations")
    for headers in (reference, candidate):
        require(all(isinstance(value, str) for value in headers.values()), f"{context}: invalid response header value")
    differences = {}
    for header in sorted(reference.keys() | candidate.keys()):
        observed = [reference.get(header), candidate.get(header)]
        if observed[0] != observed[1]:
            differences[header] = observed
    exceptions = expected.get("header_exceptions", {})
    require(
        differences.keys() == exceptions.keys(),
        f"{context}: unexpected header differences {sorted(differences.keys() ^ exceptions.keys())}",
    )
    for header, observed in differences.items():
        exception = exceptions[header]
        require(
            observed == [exception["reference"], exception["candidate"]],
            f"{context}: {header} differs from the documented exception",
        )
        require(
            isinstance(exception["reason"], str) and bool(exception["reason"].strip()),
            f"{context}: {header} exception needs a reason",
        )
        require(type(exception["accepted"]) is bool, f"{context}: {header} exception needs an acceptance decision")
        if exception["accepted"] is not True:
            require(audit, f"{context}: unresolved header difference {header}")
            gaps[header] += 1


def compare_daily(reference, candidate, expected, context, audit, gaps):
    if expected is None:
        require(audit, f"{context}: missing daily expectations")
        require("daily" not in reference and "daily" not in candidate, f"{context}: unverified daily evidence")
        gaps["missing_daily"] += 1
        return
    for role, log in (("reference", reference), ("candidate", candidate)):
        rows = expected[role]
        require(isinstance(rows, dict) and bool(rows), f"{context}/{role}: expected daily rows are empty")
        require(log.get("daily") == rows, f"{context}/{role}: daily rows differ from expectations")
    first, second = expected["reference"], expected["candidate"]
    differences = {scope for scope in first.keys() | second.keys() if first.get(scope) != second.get(scope)}
    exceptions = expected.get("exceptions", {})
    require(differences == exceptions.keys(), f"{context}: unexplained daily differences")
    for scope, exception in exceptions.items():
        require(
            isinstance(exception["reason"], str) and bool(exception["reason"].strip()),
            f"{context}/{scope}: daily exception needs a reason",
        )
        require(type(exception["accepted"]) is bool, f"{context}/{scope}: daily exception needs an acceptance decision")
        if exception["accepted"] is not True:
            require(audit, f"{context}/{scope}: unresolved daily difference")
            gaps["report/" + scope] += 1


def verify(projection, manifest, *, audit):
    require(bool(manifest), "no expected pairs")
    expected_keys = {f"{name}-{role}" for name in manifest for role in ("reference", "after")}
    require(
        projection.keys() == expected_keys,
        f"missing pairs or unexpected roles: {sorted(projection.keys() ^ expected_keys)}",
    )
    report = {}
    for name, expected in manifest.items():
        reference, candidate = projection[f"{name}-reference"], projection[f"{name}-after"]
        samples = expected["samples"]
        require(bool(samples), f"{name}: no expected samples")
        for role, log in (("reference", reference), ("candidate", candidate)):
            require(log["cleanup_exit"] == log["unmatched_fee_rows"] == 0, f"{name}/{role}: incomplete capture")
            require(log["runtime"] == expected["runtime"][role], f"{name}/{role}: unexpected runtime")
            require(
                [row["label"] for row in log["samples"]] == list(samples),
                f"{name}/{role}: missing, duplicate, reordered or unexpected samples",
            )
        gaps = Counter()
        for first, second in zip(reference["samples"], candidate["samples"], strict=True):
            label = first["label"]
            context = f"{name}/{label}"
            sample = samples[label]
            require(first["status"] == sample["status"], f"{context}: unexpected status")
            for field in PAIRED_FIELDS:
                require(first[field] == second[field], f"{context}: {field} differs")
            require(
                int(first["fee"] is not None) + len(first["attempt_fees"]) == sample["fee_rows"],
                f"{context}: unexpected number of fee rows",
            )
            compare_headers(first["headers"], second["headers"], sample, context, audit, gaps)
        compare_daily(reference, candidate, expected["daily"], name, audit, gaps)
        report[name] = {
            "samples": len(samples),
            "fee_rows_per_side": sum(sample["fee_rows"] for sample in samples.values()),
            "gaps": dict(gaps),
        }
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("projection", type=Path)
    parser.add_argument("--audit", action="store_true", help="Report documented archive gaps")
    args = parser.parse_args()
    try:
        report = verify(read_json(args.projection), read_json(args.manifest), audit=args.audit)
    except (ValueError, TypeError, KeyError, OSError) as error:
        parser.exit(1, f"Pair verification failed: {error}\n")
    print(json.dumps(report, indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
