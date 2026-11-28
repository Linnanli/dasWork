"""Compare management writes on isolated LiteLLM 1.109.1 fixtures. Only synthetic records are created."""

import argparse
from collections import Counter
import hashlib
import json
import os
from pathlib import Path
import ssl
import subprocess
import time
from urllib.error import HTTPError
from urllib.request import build_opener, HTTPSHandler, ProxyHandler, Request
from uuid import uuid4


def decoded(value):
    while isinstance(value, str):
        try:
            value = json.loads(value)
        except ValueError:
            break
    return value


class Fixture:
    def __init__(self, args):
        self.url = args.gateway.rstrip("/")
        self.master = os.environ["DASWORK_TEST_MASTER_KEY"]
        self.db = args.database_container
        self.opener = build_opener(ProxyHandler({}), HTTPSHandler(context=ssl.create_default_context(cafile=args.ca)))

    def api(self, path, body=None, *, credential=None, method=None, expected=200):
        request = Request(self.url + path, data=None if body is None else json.dumps(body).encode(), method=method,
                          headers={"Content-Type": "application/json", "Authorization": "Bearer " + (credential or self.master)})
        try:
            response = self.opener.open(request, timeout=45)
        except HTTPError as error:
            response = error
        with response:
            status = response.status
            if expected is not None and status != expected:
                raise AssertionError(f"{request.get_method()} {path.split('?')[0]} expected {expected}, received {status}")
            return status, json.load(response)

    def query(self, sql, **bindings):
        command = ["docker", "exec", "-i", self.db, "sh", "-c",
                   'exec psql -XqAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"', "psql"]
        for name, value in bindings.items():
            command.extend(("-v", f"{name}={value}"))
        result = subprocess.run(command, input=sql, capture_output=True, text=True, check=True, timeout=20)
        return json.loads(result.stdout)


def snapshot(value):
    obj = decoded(value)
    if obj is None:
        return None
    if not isinstance(obj, dict):
        raise AssertionError("Native audit snapshot is not an object")
    metadata = decoded(obj.get("metadata"))
    return {"fields": sorted(obj), "tags": obj.get("tags"),
            "metadata_tags": metadata.get("tags") if isinstance(metadata, dict) else None}


def verify(args):
    fixture = Fixture(args)
    _, health = fixture.api("/health/license")
    assert health["license_type"] == args.edition and health["has_license"] == (args.edition == "enterprise")
    prefix = "review-" + uuid4().hex[:12]
    user, team, budget, org = (f"{prefix}-{name}" for name in ("admin", "team", "budget", "org"))
    ids = {user: "admin", team: "team", budget: "budget", org: "org"}
    secrets = [fixture.master]
    model_names = []
    for label in ("user-model", "key-model"):
        name = f"{prefix}-{label}"
        credential = f"fixture-{uuid4().hex}"
        secrets.append(credential)
        fixture.api("/model/new", {"model_name": name, "model_info": {"id": name},
                                  "litellm_params": {"model": "openai/fixture", "api_key": credential,
                                                     "api_base": "https://localhost.invalid/v1"}})
        ids[name] = label
        model_names.append(name)
    user_model, key_model = model_names
    fixture.api("/budget/new", {"budget_id": budget, "max_budget": 100})
    fixture.api("/user/new", {"user_id": user, "user_role": "proxy_admin", "models": [user_model],
                             "auto_create_key": False})
    _, scoped = fixture.api("/key/generate", {"key_alias": user, "user_id": user, "models": [key_model]})
    secrets.append(scoped["key"])
    scoped_fingerprint = hashlib.sha256(scoped["key"].encode()).hexdigest()
    ids[scoped_fingerprint] = "scoped-key"

    model_checks = {}
    for label, models in (("user_model", [user_model]), ("key_model", [key_model]), ("all_models", [])):
        org_id = org if label == "user_model" else f"{org}-{label}"
        ids[org_id] = label + "-org"
        status, _ = fixture.api("/organization/new", {"organization_id": org_id, "organization_alias": org_id,
                               "budget_id": budget, "models": models}, credential=scoped["key"], expected=None)
        stored = fixture.query('SELECT coalesce(json_agg(models),\'[]\') FROM "LiteLLM_OrganizationTable" '
                               "WHERE organization_id=:'org';", org=org_id)
        model_checks[label] = {"http": status, "row_count": len(stored), "models_match": stored == [models]}
    assert model_checks["user_model"] == {"http": 200, "row_count": 1, "models_match": True}, model_checks
    assert model_checks["key_model"]["http"] == 403 and model_checks["key_model"]["row_count"] == 0, model_checks
    assert model_checks["all_models"]["http"] == 400 and model_checks["all_models"]["row_count"] == 0, model_checks

    fixture.api("/organization/info?organization_id=" + org)
    fixture.api("/organization/update", {"organization_id": org, "max_budget": 90}, method="PATCH")
    fixture.api("/team/new", {"team_id": team, "team_alias": team, "organization_id": org})
    fixture.api("/team/update", {"team_id": team, "team_alias": team + "-updated"}, credential=scoped["key"])
    fixture.api("/user/update", {"user_id": user, "user_alias": user + "-updated"})
    keys = []
    for label in ("employee-key", "second-key"):
        _, issued = fixture.api("/key/generate", {"key_alias": prefix + label, "team_id": team, "organization_id": org,
                               "tags": ["old"], "metadata": {"fixture": True}})
        key = issued["key"]
        keys.append(key)
        secrets.append(key)
        ids[hashlib.sha256(key.encode()).hexdigest()] = label
    fixture.api("/key/update", {"key": keys[0], "tags": ["new"]})
    _, info = fixture.api("/v2/key/info", {"keys": [keys[0]]})
    assert info["info"][0]["metadata"] == {"fixture": True, "tags": ["new"]}
    fixture.api("/key/delete", {"keys": keys})

    service_alias = prefix + "-service"
    _, plain_service = fixture.api("/key/service-account/generate", {"key_alias": service_alias + "-plain", "team_id": team,
                                                                    "organization_id": org})
    secrets.append(plain_service["key"])
    ids[hashlib.sha256(plain_service["key"].encode()).hexdigest()] = "plain-service-key"
    service_status, service = fixture.api("/key/service-account/generate", {"key_alias": service_alias,
                                          "team_id": team, "organization_id": org, "tags": ["old"]}, expected=None)
    service_count = fixture.query('SELECT count(*) FROM "LiteLLM_VerificationToken" WHERE key_alias=:\'alias\';',
                                  alias=service_alias)
    if args.edition == "community":
        assert (service_status, service_count) == (403, 0), (service_status, service_count)
    else:
        assert (service_status, service_count) == (200, 1), (service_status, service_count)
        secrets.append(service["key"])

    fixture.api(f"/model/{user_model}/update", {"litellm_params": {"rpm": 42}}, method="PATCH")
    for model in model_names:
        fixture.api("/model/delete", {"id": model})
    expected = Counter({("user-model", "created"): 1, ("key-model", "created"): 1, ("admin", "created"): 1,
                        ("admin", "updated"): 1, ("plain-service-key", "created"): 1, ("user-model", "updated"): 1,
                        ("user-model", "deleted"): 1, ("key-model", "deleted"): 1,
                        ("scoped-key", "created"): 1, ("team", "created"): 1, ("team", "updated"): 1,
                        ("employee-key", "created"): 1, ("employee-key", "updated"): 1, ("employee-key", "deleted"): 1,
                        ("second-key", "created"): 1, ("second-key", "deleted"): 1})
    def audit_rows():
        return fixture.query('SELECT coalesce(json_agg(a),\'[]\') FROM (SELECT table_name, object_id, action, changed_by, '
                             'changed_by_api_key, before_value, updated_values FROM "LiteLLM_AuditLog" '
                             "WHERE object_id IN (SELECT jsonb_array_elements_text(:'ids'::jsonb))) a;", ids=json.dumps(list(ids)))

    deadline = time.monotonic() + 15
    while True:
        rows = audit_rows()
        counts = Counter((ids[row["object_id"]], row["action"]) for row in rows)
        if counts == expected or time.monotonic() >= deadline:
            break
        time.sleep(0.25)
    assert counts == expected, {"observed": sorted(counts.items()), "expected": sorted(expected.items())}
    raw = json.dumps(rows)
    assert all(secret not in raw for secret in secrets), "Plaintext credential present in native audit"
    events = []
    for row in rows:
        actor = row["changed_by"]
        actor_key = row["changed_by_api_key"]
        if (ids[row["object_id"]], row["action"]) == ("team", "updated"):
            assert actor == user and actor_key == scoped_fingerprint
            actor_label, key_label = "scoped_admin", "scoped_key_fingerprint"
        else:
            assert actor == "default_user_id" and actor_key in ("", "litellm_proxy_master_key")
            actor_label, key_label = actor, "master_alias" if actor_key else "empty"
        events.append({"object": ids[row["object_id"]], "table": row["table_name"], "action": row["action"],
                       "actor": actor_label, "actor_key": key_label,
                       "before": snapshot(row["before_value"]), "after": snapshot(row["updated_values"])})
    rebound = next(event for event in events if (event["object"], event["action"]) == ("employee-key", "updated"))
    assert rebound["before"]["metadata_tags"] == ["old"]
    assert rebound["after"]["metadata_tags"] == rebound["after"]["tags"] == ["new"]
    return {"edition": args.edition, "organization_models": model_checks,
            "service_account_with_tags": {"http": service_status, "created_rows": service_count},
            "single_key_rebind_preserved_metadata": True, "untagged_service_account_http": 200, "batch_deleted_keys": len(keys),
            "no_plaintext_credentials": True, "organization_and_budget_audit_rows": 0,
            "audit_events": sorted(events, key=lambda event: (event["object"], event["action"]))}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--gateway", required=True)
    parser.add_argument("--ca", required=True)
    parser.add_argument("--database-container", required=True)
    parser.add_argument("--edition", choices=("community", "enterprise"), required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--reference", type=Path, help="Compare against the JSON produced on the licensed fixture")
    args = parser.parse_args()
    observed = verify(args)
    if args.reference:
        reference = json.loads(args.reference.read_text())
        assert reference["edition"] == "enterprise" and observed["edition"] == "community"
        for field in observed.keys() - {"edition", "service_account_with_tags"}:
            assert observed[field] == reference[field], f"Official comparison differs for {field}"
    args.output.write_text(json.dumps(observed, ensure_ascii=False, indent=2) + "\n")
