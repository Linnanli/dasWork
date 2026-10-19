#!/usr/bin/env python3
"""Check (default) or regenerate the fixed native pricing field/content manifest; never calculate charges."""
import argparse
import ast
import hashlib
import json
import subprocess
from pathlib import Path

COMMIT = "246c0e126b6ef09654af058a9f0cb966ad78c18d"
ROOT = Path(__file__).resolve().parents[3]
REFERENCE = ROOT / "reference-projects/litellm"
DESTINATION = ROOT / "management/backend/ruoyi-admin/src/main/resources/native/litellm-pricing-schema-v1.json"
TOKENS = ("cost", "pricing", "price", "billing", "multiplier", "discount", "fee")

def expected():
    revision = subprocess.check_output(["git", "-C", str(REFERENCE), "rev-parse", "HEAD"], text=True).strip()
    if revision != COMMIT:
        raise SystemExit("Reference commit differs from the fixed target")
    if subprocess.check_output(["git", "-C", str(REFERENCE), "status", "--porcelain"], text=True).strip():
        raise SystemExit("Reference worktree must be clean before checking or regenerating the fixed manifest")
    fields = set()
    for node in ast.parse((REFERENCE / "litellm/types/utils.py").read_text()).body:
        if isinstance(node, ast.ClassDef) and node.name in ("ModelInfoBase", "MirroredPricingParams", "CustomPricingLiteLLMParams"):
            fields.update(member.target.id for member in node.body if isinstance(member, ast.AnnAssign)
                          and isinstance(member.target, ast.Name) and any(token in member.target.id for token in TOKENS))
    body = (REFERENCE / "litellm/model_prices_and_context_window_backup.json").read_bytes()
    fields.update(key for row in json.loads(body).values() if isinstance(row, dict) for key in row if any(token in key for token in TOKENS))
    return {"schemaVersion": "LITELLM_NATIVE_PRICING_SCHEMA_V1", "referenceCommit": COMMIT,
            "core": "1.106.0", "enterprise": "0.1.76", "catalogId": "litellm-local-cost-map",
            "catalogVersion": hashlib.sha1(b"blob %d\0" % len(body) + body).hexdigest(),
            "catalogSha256": hashlib.sha256(body).hexdigest(), "pricingFields": sorted(fields),
            "sourceFiles": {name: hashlib.sha256((REFERENCE / name).read_bytes()).hexdigest() for name in
                            ("litellm/types/utils.py", "litellm/router.py", "litellm/proxy/proxy_server.py", "litellm/litellm_core_utils/get_model_cost_map.py")}}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--check", action="store_true")
    mode.add_argument("--write", action="store_true")
    args = parser.parse_args()
    manifest = expected()
    content = json.dumps(manifest, indent=2) + "\n"
    if args.write:
        DESTINATION.write_text(content)
    elif DESTINATION.read_text() != content:
        raise SystemExit("Native pricing manifest differs from fixed reference; inspect before --write")
    print(json.dumps({"status": "PASS", "pricingFields": len(manifest["pricingFields"]), "catalogRevision": manifest["catalogVersion"]}))

if __name__ == "__main__":
    main()
