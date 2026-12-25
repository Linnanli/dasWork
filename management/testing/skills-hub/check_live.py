"""Extra acceptance checks for a disposable, local Skills Hub installation set up by Playwright."""

import base64
import hashlib
import json
import os
from pathlib import Path
import re
import ssl
import subprocess
import sys
import time
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from uuid import uuid4

from test_archives import archive, sized_plugin, skill

ORIGIN = os.environ["DASWORK_HUB_E2E_ORIGIN"]
PROJECT = os.environ["DASWORK_HUB_PROJECT"]
CA = os.environ["DASWORK_HUB_CA"]
INFERENCE = os.environ["DASWORK_HUB_INFERENCE"]
SAMPLES = Path(os.environ["DASWORK_HUB_E2E_DIR"])
ROOT = "/enterprise/skills-hub"
if (
    not (
        re.fullmatch("http://127[.]0[.]0[.]1:[0-9]+", ORIGIN)
        and re.fullmatch("https://127[.]0[.]0[.]1:[0-9]+", INFERENCE)
        and re.fullmatch("dwhub[a-z0-9]+", PROJECT)
    )
    or not __debug__
):
    raise RuntimeError("Use an isolated loopback installation with assertions enabled")


def request(path, token=None, data=None, *, content_type="application/json", method=None, expected=200):
    body = data if isinstance(data, bytes) else (json.dumps(data).encode() if data is not None else None)
    headers = {"Content-Type": content_type}
    if token:
        headers["Authorization"] = "Bearer " + token
    url = ORIGIN + "/api" + path
    try:
        response = urlopen(Request(url, body, headers, method=method), timeout=50)
    except HTTPError as error:
        response = error
    with response:
        status = response.status
        raw = response.read()
        if status != expected:
            raise AssertionError((path, status, "expected", expected))
        if response.headers.get_content_type() == "application/zip":
            assert expected == 200
            return raw
        result = json.loads(raw) if raw else {}
        if expected == 200:
            assert result.get("code", 200) in (200, "SUCCESS"), (path, result.get("code"))
        return result.get("data", result) if expected == 200 else result


def login(user="hubadmin", desktop=False):
    return request(
        "/desktop/auth/login" if desktop else "/enterprise/auth/login",
        data={"login": user, "password": os.environ["DASWORK_HUB_E2E_PASSWORD"]},
    )


def hub(path, token, data=None, **options):
    return request(ROOT + path, token, data, **options)


def upload(token, name, data, *, kind="SKILL", expected=200, **fields):
    boundary = uuid4().hex
    parts = [
        f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode()
        for k, v in dict(name=name, type=kind, **fields).items()
    ]
    body = (
        b"".join(parts)
        + (
            f'--{boundary}\r\nContent-Disposition: form-data; name="file"; '
            'filename="upload.zip"\r\nContent-Type: application/zip\r\n\r\n'
        ).encode()
        + data
    )
    return hub(
        "/upload",
        token,
        body + f"\r\n--{boundary}--\r\n".encode(),
        content_type="multipart/form-data; boundary=" + boundary,
        expected=expected,
    )


def wait_scan(token, sid, revision, *, passed=True):
    path = "/submissions/" + sid + "/scan"
    state = hub(path, token, {"revision": revision})
    assert state["scan"]["status"] == "running" and not state["passed"]
    deadline = time.monotonic() + 200
    while state["scan"]["status"] == "running":
        assert time.monotonic() < deadline
        time.sleep(2)
        state = hub(path, token)
    scan = state["scan"]
    print("scan", scan["status"], "passed", state["passed"], scan.get("error", ""), flush=True)
    assert state["passed"] is passed
    return {"revision": revision, "scanId": scan["id"], "digest": scan["archive_sha256"]}


def native(path, data=None, method=None, *, content_type="application/json", expected=200):
    # Admin key stays in the gateway. Never print response metadata or tokens.
    script = """
import base64, json, os, ssl, sys, urllib.error, urllib.request
path, body, method, content_type = json.loads(sys.stdin.read())
headers = {'Authorization':'Bearer '+os.environ['LITELLM_MASTER_KEY'],'Content-Type':content_type}
r=urllib.request.Request('https://localhost:4000/skill-hub/'+path,headers=headers, method=method,
                         data=None if body is None else base64.b64decode(body))
try:
    with urllib.request.urlopen(r,context=ssl.create_default_context(cafile='/run/daswork-native/ca.crt')) as f:
        print(json.dumps([f.status, json.load(f)]))
except urllib.error.HTTPError as error:
    print(json.dumps([error.code, None]))
"""
    payload = None
    if data is not None:
        payload = base64.b64encode(data if isinstance(data, bytes) else json.dumps(data).encode()).decode()
    result = subprocess.run(
        ["docker", "exec", "-i", PROJECT + "-litellm-1", "python", "-c", script],
        text=True,
        input=json.dumps([path, payload, method, content_type]),
        capture_output=True,
        check=True,
    )
    status, result = json.loads(result.stdout)
    assert status == expected, (path, status, "expected", expected)
    return result


def hidden_history():
    admin = login()["token"]
    item = native("skills/report")
    boundary = uuid4().hex
    files = archive({"SKILL.md": skill("report") + "\nA different revision.\n"})
    body = (
        f'--{boundary}\r\nContent-Disposition: form-data; name="expected_updated_at"\r\n\r\n'
        f'{item["updated_at"]}\r\n--{boundary}\r\nContent-Disposition: form-data; name="file"; '
        'filename="report.zip"\r\nContent-Type: application/zip\r\n\r\n'
    ).encode()
    native(
        "skills/report/upload",
        body + files + f"\r\n--{boundary}--\r\n".encode(),
        "PUT",
        content_type="multipart/form-data; boundary=" + boundary,
    )
    unverified = native("skills/report")
    assert unverified["version"] != item["version"] and not unverified["security_scan_passed"]
    employee = login("hubmember")["token"]
    assert all(row["name"] != "report" for row in hub("/market?type=SKILL&query=report", employee)["items"])
    hub("/market/report/download?version=" + unverified["version"], employee, expected=404)
    hub("/market/report", admin, expected=404)
    snapshots = native("skills/report/versions")["versions"]
    rejected = snapshots[0]
    original = snapshots[-1]
    native(
        "skills/report/versions/" + original["id"] + "/restore",
        {"expected_updated_at": unverified["updated_at"], "expected_skill_id": item["id"]},
    )
    entry = hub("/market/report", admin)
    versions = [v["id"] for v in entry["versions"]]
    assert original["id"] in versions and rejected["id"] not in versions
    hub("/lifecycle/report/evidence?versionId=" + rejected["id"], admin, expected=409)
    proof = hub("/lifecycle/report/evidence?versionId=" + original["id"], admin)
    args = {k: proof[k] for k in ("revision", "submissionId", "scanId", "digest")}
    hub(
        "/lifecycle/report/RESTORE",
        admin,
        dict(args, updated=entry["updated_at"], versionId=rejected["id"]),
        expected=409,
    )
    hub("/lifecycle/report/RESTORE", admin, dict(args, updated=entry["updated_at"], versionId=original["id"]))
    restored = hub("/market/report", admin)
    assert restored["version"] != entry["version"]
    assert hub("/market/report/download?version=" + restored["version"], admin).startswith(b"PK")
    print("hidden snapshot excluded and refused, verified native and Java restores", restored["version"])


def racing_rescan():
    from concurrent.futures import ThreadPoolExecutor

    control = Path(os.environ["DASWORK_HUB_CONTROL"])
    admin = login()["token"]
    name = "race-report"
    sid = upload(admin, name, archive({"SKILL.md": skill(name)}), version="1.0.0")["id"]
    sub = "/submissions/" + sid
    decision = wait_scan(admin, sid, 0)
    control.write_text(sid + "|rescan")
    try:
        with ThreadPoolExecutor(max_workers=1) as pool:
            approval = pool.submit(hub, sub + "/approve", admin, decision, expected=404)
            time.sleep(1.0)
            result = native("submissions/" + sid + "/scan", {}, "POST")
            assert result["scan"]["status"] == "running" and result["scan"]["id"] != decision["scanId"]
            approval.result(timeout=25)
    finally:
        control.write_text("")
    assert hub(sub, admin)["status"] == "approved"
    deadline = time.monotonic() + 200
    while hub(sub + "/scan", admin)["scan"]["status"] == "running":
        assert time.monotonic() < deadline
        time.sleep(2)
    assert not native("skills/" + name)["security_scan_passed"]
    assert hub("/market?type=SKILL&query=" + name, admin)["total"] == 0
    hub("/market/" + name, admin, expected=404)
    hub("/market/" + name + "/download?version=1.0.0", admin, expected=404)
    print("native rescan overlapped approval, scan marker false and enterprise market closed")


def load_accounts():
    # One account per connection avoids Sa-Token evicting earlier sessions of a single employee.
    def command(**fields):
        return dict(commandId=str(uuid4()), expectedVersion=0, reason="Hub load fixture", **fields)

    admin = login()["token"]
    try:
        department = next(
            row["id"] for row in request("/enterprise/departments", admin)["items"] if row["code"] == "HUB01"
        )
        for index in range(1, 21):
            name = f"hubload{index:02d}"
            if any(row["login"] == name for row in request("/enterprise/people?login=" + name, admin)["items"]):
                continue
            person = request("/enterprise/people", admin, command(name=name, login=name, departmentId=department))
            once = request("/enterprise/deliveries/" + person["deliveryId"] + "/claim", admin, {})
            limited = request(
                "/enterprise/auth/login", data={"login": name, "password": once["items"][0]["credential"]}
            )
            password = os.environ["DASWORK_HUB_E2E_PASSWORD"]
            request("/enterprise/auth/change-password", limited["token"], command(
                password=password, confirmPassword=password
            ))
            print("Created test employee", index, flush=True)
    finally:
        request("/enterprise/auth/logout", admin, {})


def seed():
    # Use real upload, scan and approval for every entry, including the item on page two.
    admin = login()["token"]
    member = login("hubmember")["token"]
    for i in range(1, 22):
        name = "paging-%02d" % i
        if hub("/market?type=SKILL&query=" + name, member)["total"]:
            continue
        sid = upload(
            member if i % 2 else admin, name, archive({"SKILL.md": skill(name)}), version="1.0.0", tags="office"
        )["id"]
        revision = hub("/submissions/" + sid, admin)["revision"]
        decision = wait_scan(admin, sid, revision)
        hub("/submissions/" + sid + "/approve", admin, decision)
        print("published", name, flush=True)
    assert hub("/market?type=SKILL&tag=office&query=paging-&size=20&page=2", member)["total"] == 21
    assert hub("/market?type=PLUGIN&tag=office&query=paging-", member)["total"] == 0


def publication_race():
    """Reuse the last paging fixture. Interleave writes after Java has checked the scan."""
    from concurrent.futures import ThreadPoolExecutor

    admin = login()["token"]
    name = "paging-21"
    item = hub("/market/" + name, admin)
    lifecycle = "/lifecycle/" + name
    path = "daswork/items/" + item["id"]

    def policy():
        decision, = native("daswork/policies/check", {"item_ids": [item["id"]]})["items"]
        return decision

    original = policy()
    assert original["can_install"] and original["can_use"]
    hub(lifecycle + "/UNLIST", admin, {"updated": item["updated_at"]})
    unlisted = policy()
    assert unlisted["can_use"] and not unlisted["can_install"]
    assert unlisted["revocation_revision"] == original["revocation_revision"]
    proof = hub(lifecycle + "/evidence", admin)
    target = {"name": name, "expected_updated_at": native("skills/" + name)["updated_at"]}
    command = dict(target, operation_id=str(uuid4()))
    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = [pool.submit(native, path + "/revoke", command) for _ in range(2)]
        first, retry = (response.result() for response in responses)
    assert first == retry == policy()
    assert first["revocation_revision"] == str(int(original["revocation_revision"]) + 1)
    assert not first["can_use"] and not first["can_install"]
    native(path + "/visibility", dict(target, visibility="public"), expected=409)
    assert policy() == first
    current = native("skills/" + name)
    args = {key: proof[key] for key in ("submissionId", "revision", "scanId", "digest")}
    hub(lifecycle + "/RELIST", admin, dict(args, updated=current["updated_at"]))
    native(path + "/revoke", command, expected=409)
    restored = policy()
    assert restored["can_install"] and restored["can_use"]
    assert restored["revocation_revision"] == first["revocation_revision"]
    assert restored["operation_id"] == command["operation_id"]
    print("stale relist rejected, concurrent retries counted once, replay after relist rejected", flush=True)


def sql(statement):
    return subprocess.run(
        [
            "docker",
            "exec",
            "-i",
            PROJECT + "-litellm-postgres-1",
            "psql",
            "-X",
            "-v",
            "ON_ERROR_STOP=1",
            "-U",
            "litellm",
            "-d",
            "litellm",
            "-At",
        ],
        input="BEGIN READ ONLY;\n" + statement + ";\nCOMMIT;",
        capture_output=True,
        text=True,
        check=True,
    ).stdout.splitlines()[1:-1]


def desktop_samples():
    """Seed a separately named pair so lifecycle tests never mutate the paging fixtures."""
    from io import BytesIO
    from PIL import Image

    admin = login()["token"]
    session = login("hubmember", desktop=True)
    token = session["token"]
    icon, screenshot = BytesIO(), BytesIO()
    Image.new("RGB", (16, 16), "green").save(icon, "PNG")
    Image.new("RGB", (320, 240), "navy").save(screenshot, "PNG")
    plugin = {
        "name": "channel-editor", "version": "1.0.0", "description": "Editor helpers",
        "skills": "./skills/", "author": {"name": "Test Team"},
        "interface": {
            "displayName": "Channel Editor", "shortDescription": "Format notes", "brandColor": "#22AA88",
            "defaultPrompt": ["Format the report"], "logo": "./assets/icon.png",
            "screenshots": ["./assets/preview.png"],
        },
    }
    plugin_zip = archive({
        ".codex-plugin/plugin.json": json.dumps(plugin),
        "assets/icon.png": icon.getvalue(), "assets/preview.png": screenshot.getvalue(),
        "skills/channel-doc/SKILL.md": skill("channel-doc"),
    })
    solo = archive({"SKILL.md": skill("channel-notes"), "templates/example.txt": "Topic\n"})
    try:
        for kind, name, payload in (("PLUGIN", "channel-editor", plugin_zip), ("SKILL", "channel-notes", solo)):
            path = "/desktop/ai/skills-hub/market?type=" + kind + "&query=" + name
            assert request(path, token)["total"] == 0
            sid = upload(admin, name, payload, kind=kind, version="1.0.0")["id"]
            assert request(path, token)["total"] == 0
            decision = wait_scan(admin, sid, 0)
            assert request(path, token)["total"] == 0
            hub("/submissions/" + sid + "/approve", admin, decision)
            result = request(path, token)
            assert result["total"] == 1 and result["items"][0]["name"] == name
            print("approved desktop fixture", name, flush=True)
    finally:
        request("/desktop/auth/logout", token, {})


def baseline():
    admin = login()["token"]
    member = login("hubmember")["token"]
    departments = request("/enterprise/departments", admin)
    assert "HUB01" in json.dumps(departments) or "Hub testing" in json.dumps(departments)
    request("/enterprise/departments", member, expected=403)
    desktop = login("hubmember", desktop=True)
    state = desktop.get("modelCredential", {}).get("state")
    print("organization and desktop login", desktop.get("purpose"), state, flush=True)
    assert desktop.get("purpose") == "NORMAL" and state == "READY" and desktop["modelCredential"]["key"]
    fingerprint = hashlib.sha256(desktop["modelCredential"]["key"].encode()).hexdigest()
    lookup = f"""SELECT count(*) FROM "LiteLLM_VerificationToken" WHERE token='{fingerprint}'"""
    token = desktop["token"]
    try:
        # The unlicensed test employee has no model grants. LiteLLM correctly blocks model use.
        assert sql(lookup) == ["1"]
        assert sql(lookup + " AND blocked") == ["1"]
        request("/desktop/auth/me", token)
    finally:
        request("/desktop/auth/logout", token, {})
    request("/desktop/auth/me", token, expected=401)
    for _ in range(15):
        if sql(lookup) == ["0"]:
            break
        time.sleep(1)
    else:
        raise AssertionError("Key still active after logout")
    print("desktop key delivered and session revoked", flush=True)
    for path in [
        "/skill-hub/skills",
        "/skill-hub/submissions",
        "/skill-hub/daswork/catalog?visibility=public",
        "/claude-code/plugins",
        "/skill-hub/codex-plugins/office-suite/manifest",
    ]:
        for prefix in [ORIGIN, ORIGIN + "/api", INFERENCE]:
            try:
                r = urlopen(prefix + path, context=ssl.create_default_context(cafile=CA), timeout=10)
            except HTTPError as e:
                r = e
            with r:
                assert r.status in (401, 403, 404) or r.headers.get_content_type() == "text/html"
                assert b"office-suite" not in r.read()
    print("native and enterprise market routes isolated", flush=True)


def check_restore():
    admin = login()["token"]
    item = native("skills/report")
    snapshots = native("skills/report/versions")["versions"]
    expected = {"expected_updated_at": item["updated_at"], "expected_skill_id": item["id"]}
    restored = native("skills/report/versions/" + snapshots[-1]["id"] + "/restore", expected)
    assert restored["security_scan_passed"]
    current = hub("/market/report", admin)
    assert current["version"] == restored["version"] != item["version"]
    assert len(current["versions"]) == len(snapshots) + 1
    assert hub("/market/report/download?version=" + current["version"], admin).startswith(b"PK")
    print("verified internal restore", current["version"])


def limits():
    member = login("hubmember")["token"]
    limit = 10 * 1024 * 1024
    data = sized_plugin(limit)
    assert len(data) == limit
    sid = upload(member, "zip-boundary", data, kind="PLUGIN", version="1.0.0")["id"]
    sub = "/submissions/" + sid
    try:
        detail = hub(sub, member)
        assert detail["plugin"]["sha256"] == hashlib.sha256(data).hexdigest()
        assert detail["status"] == "pending_review"
    finally:
        hub(sub + "/withdraw", member, {"revision": 0})
    error = upload(member, "zip-boundary", sized_plugin(limit + 1), kind="PLUGIN", version="1.0.0", expected=413)
    assert error["errorCode"] == "FILE_TOO_LARGE" and error["correlationId"]
    print("10 MiB accepted intact and withdrawn, 10 MiB plus one byte refused with 413")


def boundaries():
    admin, member = login()["token"], login("hubmember")["token"]

    def forged_count():
        return sum(row["skill_name"] == "forged" for row in hub("/submissions", admin)["items"])

    initial = forged_count()
    upload(member, "forged", archive({"SKILL.md": skill("forged")}), tags="DasWork-Codex-Plugin", expected=400)
    upload(member, "forged", archive({"SKILL.md": skill("forged"), "plugin.json": "{}"}), expected=400)
    upload(member, "forged", archive({"SKILL.md": skill("forged")}), kind="PLUGIN", expected=422)
    upload(member, "forged", archive({"../plugin.json": "{}"}), kind="PLUGIN", expected=422)
    assert forged_count() == initial
    print("refused reserved tag, mixed archive, invalid type and unsafe path", flush=True)
    data = (SAMPLES / "review-3.zip").read_bytes()
    name = "office-suite"
    current = hub("/market/" + name, member)
    assert current["version"] == "1.1.1"
    arg = {"updated": current["updated_at"], "kind": "PLUGIN", "version": "1.2.0"}
    sid = upload(member, name, (SAMPLES / "office-3.zip").read_bytes(), **arg)["id"]
    sub = "/submissions/" + sid
    hub(sub + "/scan", member, {"revision": 0}, expected=403)
    hub(sub + "/withdraw", admin, {"revision": 0}, expected=409)
    first = wait_scan(admin, sid, 0, passed=False)
    risk = hub(sub + "/scan", admin)["scan"]["report"]
    assert not risk["complete"] and risk["risk_score"] > 0
    assert any(
        f["file"] == "hooks/hooks.json" and f["start_line"] == 1 and f["rule_id"] == "BH1" for f in risk["findings"]
    )
    hub(sub + "/approve", admin, first, expected=409)
    assert first["digest"] == hashlib.sha256((SAMPLES / "office-3.zip").read_bytes()).hexdigest()
    assert hub("/market/" + name + "/download?version=1.1.1", member) == (SAMPLES / "review-1.zip").read_bytes()
    hub("/market/" + name + "/download?version=1.2.0", member, expected=409)
    new = upload(member, name, data, kind="PLUGIN", submission=sid, revision=0, version="1.2.0")
    assert new["id"] == sid and hub(sub, admin)["revision"] == 1
    assert hub(sub + "/scan", admin).get("scan") is None
    hub(sub + "/approve", admin, first, expected=409)
    clean = wait_scan(admin, sid, 1)
    assert clean["digest"] == hashlib.sha256(data).hexdigest()
    hub(sub + "/approve", member, clean, expected=403)
    hub(sub + "/approve", admin, dict(clean, digest="0" * 64), expected=409)
    rescanned = wait_scan(admin, sid, 1)
    assert rescanned["scanId"] != clean["scanId"] and rescanned["digest"] == clean["digest"]
    hub(sub + "/approve", admin, clean, expected=409)
    hub(sub + "/withdraw", member, {"revision": 1})
    hub(sub + "/approve", admin, rescanned, expected=409)
    print(
        "risk blocked, ZIP change invalidated scan, wrong hash/role, stale revision/report and withdrawal blocked",
        flush=True,
    )
    name = "unverified"
    sid = upload(member, name, archive({"SKILL.md": skill(name)}), version="1.0.0")["id"]
    native("submissions/" + sid + "/approve", {"expected_revision": 0}, "PUT")
    entry = native("skills/" + name)
    assert entry["visibility"] == "public" and not entry["security_scan_passed"]
    assert hub("/market?type=SKILL&query=" + name, member)["total"] == 0
    hub("/market/" + name, member, expected=404)
    hub("/market/" + name + "/download?version=1.0.0", admin, expected=404)
    hub("/lifecycle/" + name + "/evidence", admin, expected=404)
    print("native admin unscanned version excluded from list, detail, download and relisting", flush=True)


def versions():
    records = sql("""SELECT v.version,octet_length(v.content),encode(sha256(v.content),'hex'),
            v.manifest_json::json->'_litellm_review'->>'security_scan_passed'
        FROM "LiteLLM_ClaudeCodePluginVersion" v JOIN "LiteLLM_ClaudeCodePluginTable" p ON p.id=v.plugin_id
        WHERE p.name='office-suite' ORDER BY v.published_at""")
    for record in records:
        version, size, digest, verified = record.split("|")
        index = {"1.0.0": 1, "1.1.0": 2, "1.1.1": 1, "1.2.0": 3}[version]
        raw = (SAMPLES / f"review-{index}.zip").read_bytes()
        assert int(size) == len(raw) and digest == hashlib.sha256(raw).hexdigest() and verified == "true"
        print("retained", record)
    assert len(records) in (3, 4)
    return records


def lost_responses():
    from concurrent.futures import ThreadPoolExecutor

    control = Path(os.environ["DASWORK_HUB_CONTROL"])
    assert control.is_file()
    admin, member = login()["token"], login("hubmember")["token"]
    for fault, name in [("504", "office-suite"), ("delay", "timeout-report")]:
        if fault == "504":
            previous = hub("/market/" + name, member)
            data = (SAMPLES / "review-3.zip").read_bytes()
            sid = upload(member, name, data, kind="PLUGIN", version="1.2.0", updated=previous["updated_at"])["id"]
        else:
            sid = upload(admin, name, archive({"SKILL.md": skill(name)}), version="1.0.0")["id"]
        sub = "/submissions/" + sid
        decision = wait_scan(admin, sid, 0)
        control.write_text(sid + "|" + fault)
        try:
            start = time.monotonic()
            with ThreadPoolExecutor(max_workers=1) as pool:
                approval = pool.submit(hub, sub + "/approve", admin, decision)
                if fault == "delay":
                    time.sleep(1)
                    hub(sub + "/approve", admin, decision, expected=409)
                approval.result(timeout=45)
            elapsed = time.monotonic() - start
        finally:
            control.write_text("")
        if fault == "delay":
            assert elapsed >= 10
        hub(sub + "/approve", admin, decision, expected=409)
        assert hub(sub, admin)["status"] == "approved"
        market = hub("/market/" + name, admin)
        assert len(market["versions"]) == (4 if fault == "504" else 1)
        published = hub("/market/" + name + "/download?version=" + market["version"], member)
        if fault == "504":
            assert published == data and hashlib.sha256(data).hexdigest() == decision["digest"]
        print(
            fault,
            "reconciled, duplicate refused, version",
            market["version"],
            "seconds",
            round(elapsed, 1),
            flush=True,
        )
    versions()


def scanner_failure(reason):
    admin = login()["token"]
    name = "scanner-" + reason
    sid = upload(admin, name, archive({"SKILL.md": skill(name)}), version="1.0.0")["id"]
    sub = "/submissions/" + sid
    try:
        decision = wait_scan(admin, sid, 0, passed=False)
        error = hub(sub + "/scan", admin)["scan"]["error"]
        assert {"offline": "连接", "auth": "鉴权", "timeout": "超时", "invalid": "格式"}[reason] in error
        hub(sub + "/approve", admin, decision, expected=409)
        assert hub("/market?type=SKILL&query=" + name, admin)["total"] == 0
        hub("/market/" + name, admin, expected=404)
        hub("/market/" + name + "/download?version=1.0.0", admin, expected=404)
        print("fail closed", reason, flush=True)
    finally:
        hub(sub + "/withdraw", admin, {"revision": 0})


def rollback():
    baseline()
    versions()
    member = login("hubmember")["token"]
    path = "/api/enterprise/skills-hub/market/office-suite/download?version=1.2.0"
    try:
        result = urlopen(Request(ORIGIN + path, headers={"Authorization": "Bearer " + member}), timeout=30)
    except HTTPError as error:
        result = error
    with result:
        assert result.headers.get_content_type() != "application/zip" and not result.read().startswith(b"PK")
        print("rollback download unavailable", result.status, result.headers.get_content_type())


def returned():
    baseline()
    versions()
    member = login("hubmember")["token"]
    assert hub("/market/office-suite/download?version=1.2.0", member) == (SAMPLES / "review-3.zip").read_bytes()
    hub("/market/unverified/download?version=1.0.0", member, expected=404)
    assert hub("/market?type=SKILL&tag=office", member)["total"] == 21
    print("candidate restored, verified archive byte-identical, unverified unavailable", flush=True)


if __name__ == "__main__":
    mode = sys.argv[1]
    if mode in ("offline", "auth", "timeout", "invalid"):
        scanner_failure(mode)
    else:
        {
            "baseline": baseline,
            "desktop": desktop_samples,
            "history": hidden_history,
            "race": racing_rescan,
            "restore": check_restore,
            "seed": seed,
            "publication": publication_race,
            "load-accounts": load_accounts,
            "limits": limits,
            "boundaries": boundaries,
            "versions": versions,
            "lost": lost_responses,
            "rollback": rollback,
            "returned": returned,
        }[mode]()
