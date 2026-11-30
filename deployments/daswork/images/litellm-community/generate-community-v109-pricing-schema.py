#!/usr/bin/env python3
"""Check (default) or regenerate the pricing schema for the pinned community image."""

import argparse
import ast
import hashlib
import json

from community_v109_source import BASELINE, CORE_VERSION, PRICING_CATALOG, PRICING_TYPES, REPO, SOURCE_TREE, git, verify_source_tree


DESTINATION = REPO / "management/backend/ruoyi-admin/src/main/resources/native/litellm-pricing-schema-v1.json"
TOKENS = ("cost", "pricing", "price", "billing", "multiplier", "discount", "fee")
PRICING_CLASSES = {"ModelInfoBase", "MirroredPricingParams", "CustomPricingLiteLLMParams"}


def expected():
    verify_source_tree()
    types = git("show", f"{SOURCE_TREE}:{PRICING_TYPES}").stdout
    catalog = git("show", f"{SOURCE_TREE}:{PRICING_CATALOG}").stdout
    fields = set()
    for node in ast.parse(types).body:
        if isinstance(node, ast.ClassDef) and node.name in PRICING_CLASSES:
            fields.update(member.target.id for member in node.body if isinstance(member, ast.AnnAssign)
                          and isinstance(member.target, ast.Name) and any(token in member.target.id for token in TOKENS))
    fields.update(key for row in json.loads(catalog).values() if isinstance(row, dict)
                  for key in row if any(token in key for token in TOKENS))
    return {
        "schemaVersion": "LITELLM_NATIVE_PRICING_SCHEMA_V1",
        "referenceCommit": BASELINE,
        "referenceTree": SOURCE_TREE,
        "core": CORE_VERSION,
        "catalogId": "litellm-local-cost-map",
        "catalogVersion": git("rev-parse", f"{SOURCE_TREE}:{PRICING_CATALOG}").stdout.decode().strip(),
        "catalogSha256": hashlib.sha256(catalog).hexdigest(),
        "pricingFields": sorted(fields),
        "sourceFiles": {PRICING_TYPES: hashlib.sha256(types).hexdigest()},
    }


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
        raise SystemExit("Native pricing manifest differs from the pinned community source; inspect before --write")
    print(json.dumps({"status": "PASS", "pricingFields": len(manifest["pricingFields"]), "catalogRevision": manifest["catalogVersion"]}))


if __name__ == "__main__":
    main()
