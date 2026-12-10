#!/usr/bin/env python3
"""Register verified legacy metadata; this tool never receives a key or recomputes a digest."""
import argparse
import json
from pathlib import Path
import re
import subprocess
import sys


def literal(value):
    return "'" + value.replace("'", "''") + "'"


def registration_sql(manifest, apply=False):
    if not isinstance(manifest, list) or not manifest:
        raise ValueError("Manifest must be a nonempty list of verified command groups.")
    seen = set()
    sql = ["\\set ON_ERROR_STOP on\n"]
    for item in manifest:
        if not isinstance(item, dict) or set(item) != {"commandId", "keyId", "algorithm", "canonicalVersion", "source"}:
            raise ValueError("Manifest accepts only commandId, keyId, algorithm, canonicalVersion and source.")
        if not all(isinstance(value, str) for value in item.values()):
            raise ValueError("Manifest values must be strings.")
        if not re.fullmatch(r"[A-Za-z0-9._:-]{8,128}", item["commandId"]) or item["commandId"] in seen:
            raise ValueError("Command IDs must be valid and unique.")
        if not re.fullmatch(r"[A-Za-z0-9._-]{1,64}", item["keyId"]):
            raise ValueError("Invalid key ID.")
        if item["algorithm"] != "HMAC_SHA256" or item["canonicalVersion"] != "LEGACY_JSON_V1":
            raise ValueError("Only the verified legacy algorithm/version can be registered.")
        if not 1 <= len(item["source"]) <= 400 or any(ord(c) < 32 for c in item["source"]):
            raise ValueError("A bounded, single-line deployment evidence reference is required.")
        seen.add(item["commandId"])
        # A SQL string literal does not protect the surrounding dollar-quoted body.
        # Choose a delimiter absent from every supplied value, including the evidence reference.
        delimiter_index = 0
        delimiter = "$register$"
        while any(delimiter in value for value in item.values()):
            delimiter_index += 1
            delimiter = f"$register_{delimiter_index}$"
        cid, kid, alg, version, source = (literal(item[key]) for key in ["commandId", "keyId", "algorithm", "canonicalVersion", "source"])
        mutations = f"""    update enterprise_command set command_hash_key_id={kid},hash_algorithm={alg},canonical_version={version}
        where command_id={cid} and command_hash_key_id is null and hash_algorithm is null and canonical_version is null;
    get diagnostics updated_count = row_count;
    changed_count := changed_count + updated_count;
    update enterprise_command_claim set command_hash_key_id={kid},hash_algorithm={alg},canonical_version={version}
        where command_id={cid} and command_hash_key_id is null and hash_algorithm is null and canonical_version is null;
    get diagnostics updated_count = row_count;
    changed_count := changed_count + updated_count;
    if changed_count > 0 then
        insert into enterprise_audit(actor_login,action,object_type,object_id,before_value,after_value,reason,result)
        values('database-maintenance','REGISTER_COMMAND_HISTORY','COMMAND',{cid},'{{}}'::jsonb,
            jsonb_build_object('keyId',{kid},'algorithm',{alg},'canonicalVersion',{version},'source',{source}),
            '已按核实部署来源登记历史摘要元数据','SUCCESS');
    end if;""" if apply else ""
        sql.append(f"""begin;
set local standard_conforming_strings = on;
do {delimiter}
declare
    r record;
    owner_id bigint;
    original_hash text;
    found_count integer := 0;
    changed_count integer := 0;
    updated_count integer;
begin
    perform id from enterprise_instance where id=1 for update;
    if not found then raise exception 'INSTANCE_UNAVAILABLE'; end if;
    for r in
        select actor_id,request_hash,command_hash_key_id,hash_algorithm,canonical_version from enterprise_command where command_id={cid}
        union all
        select actor_id,request_hash,command_hash_key_id,hash_algorithm,canonical_version from enterprise_command_claim where command_id={cid}
    loop
        if found_count > 0 and (r.actor_id is distinct from owner_id or r.request_hash is distinct from original_hash) then
            raise exception 'LEGACY_COMMAND_PAIR_CONFLICT';
        end if;
        owner_id := r.actor_id;
        original_hash := r.request_hash;
        found_count := found_count + 1;
        if r.command_hash_key_id is not null or r.hash_algorithm is not null or r.canonical_version is not null then
            if r.command_hash_key_id is distinct from {kid} or r.hash_algorithm is distinct from {alg} or r.canonical_version is distinct from {version} then
                raise exception 'LEGACY_METADATA_CONFLICT';
            end if;
        end if;
    end loop;
    if found_count = 0 then raise exception 'LEGACY_COMMAND_NOT_FOUND'; end if;
{mutations}
end;
{delimiter};
{"commit" if apply else "rollback"};
""")
    sql.append("select 'UNVERIFIED_COMMANDS',count(*) from enterprise_command where command_hash_key_id is null;\n")
    sql.append("select 'UNVERIFIED_CLAIMS',count(*) from enterprise_command_claim where command_hash_key_id is null;\n")
    return "".join(sql)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", type=Path, required=True)
    parser.add_argument("--apply", action="store_true", help="Commit each group; default performs checks and rolls back.")
    parser.add_argument("--writers-stopped", action="store_true", help="Confirm all command writers were drained before committing.")
    parser.add_argument("--emit-sql", action="store_true", help="Emit metadata-only SQL for an independently controlled psql execution.")
    args = parser.parse_args()
    if args.apply and not args.writers_stopped:
        parser.error("--apply requires --writers-stopped after draining old writers.")
    try:
        sql = registration_sql(json.loads(args.manifest.read_text()), args.apply)
    except (ValueError, OSError):
        parser.error("Invalid or unreadable verified metadata manifest; no database changes were made.")
    if args.emit_sql:
        sys.stdout.write(sql)
        return
    # Uses the explicitly selected enterprise project. No host database or default Compose fallback.
    launcher = Path(__file__).resolve().parents[2] / "deployments/daswork/daswork"
    result = subprocess.run([str(launcher), "compose", "exec", "-T", "postgres", "bash", "-c",
        'exec psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'], input=sql, text=True,
        stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if result.returncode:
        sys.exit("History registration failed; keep writers stopped and inspect the verified manifest/database state.")
    print("History registration applied." if args.apply else "History checks passed; dry-run rolled back all metadata changes.")
    print(result.stdout)


if __name__ == "__main__":
    main()
