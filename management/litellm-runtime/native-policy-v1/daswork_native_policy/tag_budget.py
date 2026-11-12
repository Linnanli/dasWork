"""Offline schema and period maintenance for the versioned Tag budget patch."""
import argparse
from datetime import datetime
from hashlib import sha256
import json
from math import isclose, isfinite
import os
from pathlib import Path
import sys
from uuid import uuid4


BUNDLE = Path("/app/daswork")
TABLE = 'public."Daswork_TagBudgetPending"'
PATCH = "daswork-native-tag-budget-recovery-v1"


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def schema_bundle():
    manifest = BUNDLE / "tag-budget-manifest.json"
    if not manifest.is_file():
        return None
    facts = json.loads(manifest.read_text())
    schema = (BUNDLE / "tag-budget-pending.sql").read_bytes()
    require(facts["patchId"] == PATCH and sha256(schema).hexdigest() == facts["schemaSha256"],
            "Tag 预算迁移文件校验失败")
    return schema.decode(), PATCH + ":" + facts["schemaSha256"]


def schema_identity(db):
    return db.execute(
        "SELECT to_regclass(%s) IS NOT NULL, obj_description(to_regclass(%s), 'pg_class')", (TABLE, TABLE)
    ).fetchone()


def require_schema(db, identity, *, ready=False):
    allowed = {identity + ":ready"}
    if not ready:
        allowed.add(identity)
    exists, installed = schema_identity(db)
    require(exists and installed in allowed,
            "Tag 预算 schema 未就绪，请在维护窗口执行 ./daswork migrate --native-tag-budget")


def open_database():
    import psycopg

    return psycopg.connect(os.environ["DATABASE_URL"], connect_timeout=5,
                           options="-c lock_timeout=5000 -c statement_timeout=15000")


def check_startup_schema():
    bundle = schema_bundle()
    if bundle is not None:
        try:
            with open_database() as db:
                require_schema(db, bundle[1], ready=True)
        except RuntimeError:
            raise
        except Exception as error:
            raise RuntimeError("无法核对 Tag 预算 schema（" + type(error).__name__ + "）") from None


def mark_schema(db, identity):
    from psycopg import sql

    db.execute(sql.SQL("COMMENT ON TABLE " + TABLE + " IS {}").format(sql.Literal(identity)))


def install_schema(db, bundle):
    ddl, identity = bundle
    with db.transaction():
        db.execute("SELECT pg_advisory_xact_lock(hashtext(%s))", (PATCH,))
        exists, installed = schema_identity(db)
        if exists:
            require(installed in (identity, identity + ":ready"), "现有 Tag 预算表的版本与所选镜像不符")
        else:
            db.execute(ddl)
            mark_schema(db, identity)


def read_expected(stream, period_identity):
    """Read independently reconciled spend and periods, with duplicate JSON keys rejected."""
    def unique_pairs(pairs):
        result = dict(pairs)
        require(len(result) == len(pairs), "排空核对文件包含重复字段")
        return result

    entries = json.load(stream, object_pairs_hook=unique_pairs)
    require(isinstance(entries, dict), "排空核对文件应为以 Tag 名称为键的对象")
    result = {}
    for tag, entry in entries.items():
        require(tag and isinstance(entry, dict) and set(entry) == {"budgetId", "resetAt", "spend"},
                "排空核对文件字段无效")
        budget_id, reset_at, spend = (entry[key] for key in ("budgetId", "resetAt", "spend"))
        require(isinstance(budget_id, str) and budget_id and isinstance(reset_at, str)
                and type(spend) in (int, float) and isfinite(spend) and spend >= 0, "排空核对文件值无效")
        reset = datetime.fromisoformat(reset_at)
        require(reset.tzinfo is not None, "排空核对文件的 resetAt 必须带时区")
        result[tag] = (period_identity(budget_id, reset), spend)
    return result


def coordination_cache(db):
    import yaml
    from litellm.caching.redis_cache import RedisCache
    from litellm.proxy._types import CoordinationRedisParams
    from litellm.proxy.proxy_server import _resolve_coordination_redis_env_refs, build_redis_usage_cache

    row = db.execute(
        """SELECT param_value->'coordination_redis' FROM public."LiteLLM_Config"
           WHERE param_name = 'general_settings'"""
    ).fetchone()
    saved = row[0] if row and isinstance(row[0], dict) else {}
    params = CoordinationRedisParams.model_validate(_resolve_coordination_redis_env_refs(saved))
    if not params.has_connection_target():
        config = yaml.safe_load(Path(os.environ["CONFIG_FILE_PATH"]).read_text())
        raw = config["general_settings"]["coordination_redis"]
        params = CoordinationRedisParams.model_validate(_resolve_coordination_redis_env_refs(raw))
    cache = build_redis_usage_cache(params.model_dump(exclude_none=True))
    require(type(cache) is RedisCache, "Tag 预算迁移需要单实例协调 Redis")
    return cache


def reconcile(db, cache, expected, *, rollback):
    from redis.exceptions import WatchError
    from litellm.proxy.spend_tracking.tag_budget_journal import TagBudgetJournal, pending_tag_key
    from litellm.proxy.spend_tracking.tag_budget_rollover import TAG_COUNTER_PREFIX, TAG_PERIOD_PREFIX, period_identity, period_marker_key

    rows = db.execute(
        """SELECT t.tag_name, t.budget_id, b.budget_reset_at, t.spend
           FROM public."LiteLLM_TagTable" AS t
           JOIN public."LiteLLM_BudgetTable" AS b USING (budget_id)
           WHERE b.budget_reset_at IS NOT NULL ORDER BY t.tag_name"""
    ).fetchall()
    require(set(expected) == {tag for tag, *_ in rows}, "排空核对文件与当前有周期的 Tag 集合不一致")
    require(not db.execute("SELECT EXISTS (SELECT 1 FROM " + TABLE + " WHERE NOT settled)").fetchone()[0],
            "PostgreSQL 仍有待写费用或周期发布，请先用预算候选完成恢复")

    redis = cache.redis_client
    require(redis.info("persistence")["aof_enabled"] == 1, "协调 Redis 必须启用 AOF")
    namespace = cache.check_and_fix_namespace
    names = [tag for tag, *_ in rows]
    counters = [namespace(TAG_COUNTER_PREFIX + tag) for tag in names]
    markers = [namespace(period_marker_key(TAG_COUNTER_PREFIX + tag)) for tag in names]
    pending = {namespace(pending_tag_key(tag)) for tag in names}
    pending.update(redis.scan_iter(match=namespace(pending_tag_key("*"))))
    journal = TagBudgetJournal(cache).name
    pending.add(journal)
    existing_markers = {
        key.decode() if isinstance(key, bytes) else key
        for key in redis.scan_iter(match=namespace(TAG_PERIOD_PREFIX + "*"))
    } if rollback else set()
    try:
        with redis.pipeline() as tx:
            tx.watch(*pending, *counters, *markers, *existing_markers)
            require(not tx.exists(*pending), "Redis 仍有待确认费用，请先用预算候选完成恢复")
            current = tx.mget(counters + markers) if rows else []
            publish = {}
            for index, (tag, budget_id, reset_at, spend) in enumerate(rows):
                period, verified = expected[tag]
                require(period == period_identity(budget_id, reset_at) and isfinite(spend)
                        and isclose(verified, spend, rel_tol=0, abs_tol=1e-12),
                        "PostgreSQL 周期或余额与独立排空核对不一致")
                amount, marker = current[index], current[index + len(rows)]
                require(amount is None or isclose(verified, float(amount), rel_tol=0, abs_tol=1e-12),
                        "Redis 余额与独立排空核对不一致")
                require(marker is None or marker in (period, period.encode()), "Redis 已有不同的 Tag 周期")
                if marker is None:
                    publish[markers[index]] = period
            removals = existing_markers - set(markers)
            removals.update(marker for marker, value in zip(markers, current[len(rows):]) if value is not None)
            tx.multi()
            if rollback and removals:
                tx.delete(*removals)
            elif not rollback and publish:
                tx.mset(publish)
            tx.execute()
    except WatchError:
        raise RuntimeError("核对期间 Redis 已变化，请确认 LiteLLM 已停止后重试") from None
    # Confirm the Redis write before enabling the new schema in PostgreSQL.
    with redis.pipeline(transaction=False) as barrier:
        barrier.set(journal + "-fsync", uuid4().hex, ex=60)
        barrier.execute_command("WAITAOF", 1, 0, 1500)
        _, persisted = barrier.execute()
    require(persisted[0] == 1, "Redis AOF 未确认周期标记，请核对后重试")
    return len(rows), len(removals if rollback else publish)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("operation", choices=("upgrade", "rollback"))
    args = parser.parse_args()
    bundle = schema_bundle()
    require(bundle is not None, "请为维护命令选择带 Tag 预算补丁的镜像")
    from litellm.proxy.spend_tracking.tag_budget_rollover import period_identity

    expected = read_expected(sys.stdin, period_identity)
    with open_database() as db:
        if args.operation == "upgrade":
            install_schema(db, bundle)
        db.execute("SELECT pg_advisory_xact_lock(hashtext(%s))", (PATCH,))
        require_schema(db, bundle[1])
        db.execute('LOCK TABLE public."LiteLLM_TagTable", public."LiteLLM_BudgetTable", '
                   'public."LiteLLM_Config", ' + TABLE + ' IN SHARE MODE')
        count, changed = reconcile(db, coordination_cache(db), expected, rollback=args.operation == "rollback")
        mark_schema(db, bundle[1] if args.operation == "rollback" else bundle[1] + ":ready")
    print(json.dumps({"operation": args.operation, "verifiedTags": count, "changedMarkers": changed}))


if __name__ == "__main__":
    try:
        main()
    except RuntimeError as error:
        sys.exit(str(error))
    except Exception as error:
        # Driver and config errors can contain connection strings.
        sys.exit("Tag 预算维护失败（" + type(error).__name__ + "）")
