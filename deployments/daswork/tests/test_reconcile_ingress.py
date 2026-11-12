import csv
from datetime import datetime, timezone
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "reconcile-ingress.py"
MIDNIGHT = int(datetime(2026, 11, 11, 16, tzinfo=timezone.utc).timestamp())


def receipt(index, call_id, started_ms, status="200", upstream_status="200", elapsed_ms=1):
    end_ms = MIDNIGHT * 1000 + started_ms + elapsed_ms
    return {
        "endedUnixSeconds": f"{end_ms // 1000}.{end_ms % 1000:03d}",
        "elapsedSeconds": f"{elapsed_ms // 1000}.{elapsed_ms % 1000:03d}",
        "ingressId": f"{index:032x}",
        "method": "POST",
        "route": "/responses",
        "status": status,
        "upstreamStatus": upstream_status,
        "callId": call_id,
    }


class ReconcileIngressTest(unittest.TestCase):
    def run_audit(self, native, *segments):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            csv_path = root / "native.csv"
            with csv_path.open("w", newline="") as out:
                writer = csv.writer(out)
                writer.writerow(["request_id", "litellm_call_id", "started_at_utc", "status"])
                writer.writerows(native)
            ingress_files = []
            for index, segment in enumerate(segments):
                path = root / f"ingress-{index}.jsonl"
                path.write_text("".join(json.dumps(row) + "\n" for row in segment))
                ingress_files.append(str(path))
            return subprocess.run(
                [sys.executable, str(SCRIPT), "--day", "2026-11-12", "--native-csv",
                 str(csv_path), *ingress_files], capture_output=True, text=True,
            )

    def test_use_call_id_and_keep_match_across_ingress_start_boundary(self):
        result = self.run_audit(
            [("r1", "a", "2026-11-11T16:00:00.000000Z", "success"),
             ("r2", "b", "2026-11-12T15:59:59.999999Z", "failure")],
            [receipt(1, "a", -1), receipt(3, "ignored", 86400000)],
            [receipt(2, "b", 0, "500", "500")],
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        report = json.loads(result.stdout)
        self.assertEqual(report["oneToOneCallIdMatches"], 2)
        self.assertEqual(report["oneToOneStatusConsistent"], 2)
        self.assertEqual(report["matchesStartingOutsideIngressWindow"], 1)
        self.assertEqual(report["ingressStartsInWindow"], 1)
        self.assertFalse(report["fullNaturalDayVerified"])

    def test_equal_totals_do_not_hide_missing_or_ambiguous_ids(self):
        ts = "2026-11-11T16:00:01.000000Z"
        result = self.run_audit(
            [("r1", "repeated", ts, "success"), ("r1", "repeated", ts, "success"),
             ("looks-like-call-id", "", ts, "failure"), ("r4", "missing", ts, "success"),
             ("r5", "edge-overlap", ts, "success"), ("r6", "good", ts, "success"),
             ("another-without-id", "", ts, "failure")],
            [receipt(1, "repeated", 0), receipt(2, "repeated", 1),
             receipt(3, "-", 2, "401", "401"), receipt(4, "-", 3, "405", "-"),
             receipt(5, "looks-like-call-id", 4), receipt(6, "good", 5),
             receipt(7, "edge-overlap", 6)],
            [receipt(7, "edge-overlap", -1)],
        )
        self.assertEqual(result.returncode, 1, result.stderr)
        report = json.loads(result.stdout)
        self.assertEqual(report["nativeOrganizationRows"], report["ingressStartsInWindow"])
        self.assertEqual(report["oneToOneCallIdMatches"], 1)
        self.assertEqual(report["ingressWithoutUpstreamStatusByHttpStatus"], {"405": 1})
        exceptions = report["exceptionsSha256"]
        self.assertEqual(set(exceptions), {
            "duplicateIngressCallIds", "duplicateIngressIds", "duplicateNativeCallIds",
            "duplicateNativeRequestIds", "ingressCallIdsOutsideOrganizationExport",
            "ingressWithUpstreamStatusWithoutCallId", "nativeCallIdsWithoutIngress",
            "nativeRequestsWithoutCallId",
        })
        self.assertEqual(exceptions["nativeCallIdsWithoutIngress"], [sha256(b"missing").hexdigest()])
        self.assertNotIn("looks-like-call-id", result.stdout)

    def test_unique_ids_do_not_hide_outcome_differences_or_ambiguous_receipts(self):
        ts = "2026-11-11T16:00:01.000000Z"
        result = self.run_audit(
            [("r1", "stream-failed", ts, "failure"), ("r2", "native-success", ts, "success"),
             ("r3", "retried", ts, "success"), ("r4", "disconnected", ts, "failure"),
             ("r5", "rewritten", ts, "failure"), ("r6", "unknown", ts, ""),
             ("r7", "normal", ts, "success")],
            [receipt(1, "stream-failed", 0), receipt(2, "native-success", 1, "500", "500"),
             receipt(3, "retried", 2, "200", "502, 200"),
             receipt(4, "disconnected", 3, "499", "499"),
             receipt(5, "rewritten", 4, "404", "502"), receipt(6, "unknown", 5),
             receipt(7, "normal", 6)],
        )
        self.assertEqual(result.returncode, 1, result.stderr)
        report = json.loads(result.stdout)
        self.assertEqual(report["oneToOneCallIdMatches"], 7)
        self.assertEqual(report["oneToOneStatusConsistent"], 1)
        self.assertEqual(report["exceptionsSha256"], {
            "matchedCallIdsWithHttpNativeOutcomeDifference": sorted(
                sha256(value).hexdigest() for value in (b"stream-failed", b"native-success")),
            "matchedCallIdsWithUnverifiableOutcome": sorted(
                sha256(value).hexdigest() for value in (b"retried", b"disconnected", b"rewritten", b"unknown")),
        })
        self.assertFalse(report["fullNaturalDayVerified"])

    def test_reject_native_export_for_wrong_day_and_malformed_ingress(self):
        outside = [("r1", "a", "2026-11-12T16:00:00.000000Z", "success")]
        for result in (
            self.run_audit(outside, []),
            self.run_audit([], [dict(receipt(1, "a", 0), endedUnixSeconds="NaN")]),
        ):
            self.assertEqual(result.returncode, 2)
            self.assertEqual(result.stdout, "")


if __name__ == "__main__":
    unittest.main()
