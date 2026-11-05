"""Exercise the installed native queue/rollup writer against owned PG and Redis.

Inputs are synthetic callback-shaped payloads, not model requests. No daily or
spend-log SQL inserts, model client, scheduler replacement or production changes.
"""
import asyncio
from datetime import datetime, timedelta, timezone
from decimal import Decimal
import hashlib
import json
import os
from pathlib import Path
import traceback

REPORT = Path('/evidence/writer-round2.json')
assert not REPORT.exists()
proof = {
    'scope': 'INSTALLED_NATIVE_QUEUE_ROLLUP_REAL_POSTGRES_REDIS_SYNTHETIC_PAYLOADS',
    'accepted': False, 'formalAcceptance': False, 'paidModelCalls': 0,
    'modelClientUsed': False, 'appServerOrElectronUsed': False,
    'javaOrManagementApiUsed': False, 'spendLogInsertionTested': False,
    'schedulerPodLockTested': False, 'sqlDailyOrLogRowsInsertedByProbe': 0,
    'productionRulesChanged': False, 'checkpoints': [],
}


def checkpoint(name):
    proof['checkpoints'].append(name)
    REPORT.write_text(json.dumps(proof, indent=2) + '\n')
    print('NATIVE_WRITER_CHECKPOINT ' + name, flush=True)


def payload(name, start, end, *, failed=False, tool=False, cache=False, tokens=(10, 5), cost=0.02):
    return {
        'request_id': 'writer-probe-' + name, 'api_key': 'owned-writer-probe-hash',
        'user': 'probe-user', 'team_id': 'probe-team', 'organization_id': 'probe-org',
        'end_user': 'probe-end-user', 'agent_id': 'probe-agent',
        'request_tags': json.dumps(['probe-tag', 'probe-parent-tag']),
        'startTime': start, 'endTime': end, 'call_type': 'mcp_call' if tool else 'aresponses',
        'model': '' if tool else 'gpt-4o-mini', 'model_group': '' if tool else 'probe-group',
        'custom_llm_provider': '' if tool else 'openai',
        'prompt_tokens': tokens[0], 'completion_tokens': tokens[1], 'spend': cost,
        'metadata': json.dumps({'status': 'failure' if failed else 'success',
            'usage_object': {'prompt_tokens_details': {'cached_tokens': 6 if cache else 2,
                                                      'cache_write_tokens': 0 if cache else 1}}
                            if tokens[0] else {}}),
        **({'mcp_namespaced_tool_name': 'probe/tool'} if tool else {}),
        'cache_hit': str(cache),
    }


async def main():
    import litellm
    native_root = Path(litellm.__file__).parent
    expected = json.loads(Path('/probe/native-source-pins.json').read_text())
    actual = {name: hashlib.sha256((native_root / name).read_bytes()).hexdigest() for name in expected}
    proof['installedSourceSha256'] = actual
    proof['installedMatchesPinnedLocalSource'] = actual == expected
    assert actual == expected, 'Installed writer dependencies differ from the inspected source'
    proof['installedSchemaSha256'] = hashlib.sha256(Path('/app/schema.prisma').read_bytes()).hexdigest()
    from litellm.proxy.db.db_spend_update_writer import DBSpendUpdateWriter
    from litellm.proxy.db.daily_spend_bulk_upsert import DAILY_SPEND_TABLES
    from litellm.proxy.utils import PrismaClient
    from litellm.proxy.proxy_server import proxy_logging_obj
    from litellm.caching import RedisCache
    from litellm.constants import REDIS_DAILY_TAG_SPEND_UPDATE_BUFFER_KEY, SPEND_ROLLUP_LOCK_TIMEOUT_MS

    client = PrismaClient(database_url=os.environ['DATABASE_URL'], proxy_logging_obj=proxy_logging_obj)
    blocker = PrismaClient(database_url=os.environ['DATABASE_URL'], proxy_logging_obj=proxy_logging_obj)
    redis = RedisCache(host='writer-redis', port=6379, password=os.environ['WRITER_REDIS_PASSWORD'])
    await client.connect()
    await blocker.connect()
    writer = DBSpendUpdateWriter()
    entities = {'user': ('probe-user', 'daily_spend_update_queue'),
                'team': ('probe-team', 'daily_team_spend_update_queue'),
                'org': ('probe-org', 'daily_org_spend_update_queue'),
                'end_user': ('probe-end-user', 'daily_end_user_spend_update_queue'),
                'agent': ('probe-agent', 'daily_agent_spend_update_queue'),
                'tag': ('probe-tag', 'daily_tag_spend_update_queue')}
    try:
        checkpoint('installed-source-and-real-database-connected')

        async def enqueue(value):
            for kind in entities:
                if kind == 'org':
                    await writer.add_spend_log_transaction_to_daily_org_transaction(
                        value, client, org_id=value['organization_id'])
                else:
                    await getattr(writer, f'add_spend_log_transaction_to_daily_{kind}_transaction')(value, client)

        async def flush():
            for kind, (_, queue) in entities.items():
                method = 'org' if kind == 'org' else kind
                await writer._flush_daily_spend_queue(
                    queue=getattr(writer, queue), entity_type=kind,
                    commit=getattr(DBSpendUpdateWriter, f'update_daily_{method}_spend'),
                    n_retry_times=0, prisma_client=client, proxy_logging_obj=proxy_logging_obj)

        async def rows(kind, entity):
            table = DAILY_SPEND_TABLES[kind]
            return await client.db.query_raw(
                f'SELECT date, model, mcp_namespaced_tool_name AS tool, '
                f'sum(api_requests)::text AS requests, sum(successful_requests)::text AS successful, '
                f'sum(failed_requests)::text AS failed, sum(prompt_tokens)::text AS input_tokens, '
                f'sum(completion_tokens)::text AS output_tokens, sum(cache_read_input_tokens)::text AS cache_read, '
                f'sum(cache_creation_input_tokens)::text AS cache_write, sum(spend)::text AS spend '
                f'FROM "{table.name}" WHERE "{table.entity_id_column}"=$1::text '
                f'GROUP BY date,model,mcp_namespaced_tool_name ORDER BY date,model,mcp_namespaced_tool_name', entity)

        cases = [
            payload('before-shanghai', '2026-11-05T15:59:59+00:00', '2026-11-05T16:00:02+00:00'),
            payload('failure', '2026-11-05T15:59:59+00:00', '2026-11-05T16:00:04+00:00',
                    failed=True, tokens=(0, 0), cost=0),
            payload('after-shanghai', '2026-11-05T16:00:01+00:00', '2026-11-05T16:00:03+00:00', tokens=(4, 2), cost=.01),
            payload('cache-hit', '2026-11-05T16:01:00+00:00', '2026-11-05T16:01:01+00:00', cache=True, tokens=(6, 0), cost=0),
            payload('after-utc', '2026-11-06T00:00:01+00:00', '2026-11-06T00:00:02+00:00', tokens=(2, 1), cost=.005),
            payload('tool', '2026-11-05T16:01:00+00:00', '2026-11-05T16:01:01+00:00', tool=True, tokens=(0, 0), cost=.2),
        ]
        for value in cases:
            await enqueue(value)
        await flush()
        observed = {kind: await rows(kind, identity) for kind, (identity, _) in entities.items()}
        proof['firstFlush'] = observed
        expected = [
            ('2026-11-05', '', 'probe/tool', '1', '1', '0', '0', '0', '0', '0', Decimal('.2')),
            ('2026-11-05', 'gpt-4o-mini', '', '4', '3', '1', '20', '7', '10', '2', Decimal('.03')),
            ('2026-11-06', 'gpt-4o-mini', '', '1', '1', '0', '2', '1', '2', '1', Decimal('.005')),
        ]
        def require_rows(actual_rows):
            assert len(actual_rows) == 3, actual_rows
            for row, exp in zip(actual_rows, expected):
                fields = ('date', 'model', 'tool', 'requests', 'successful', 'failed', 'input_tokens',
                          'output_tokens', 'cache_read', 'cache_write')
                assert tuple(row[k] or '' for k in fields) == exp[:-1], row
                assert abs(Decimal(row['spend']) - exp[-1]) < Decimal('1e-10'), row
        for values in observed.values():
            require_rows(values)
        require_rows(await rows('tag', 'probe-parent-tag'))
        checkpoint('six-entity-families-failure-cache-tool-and-native-date-rows-match')
        await flush()
        assert {kind: await rows(kind, identity) for kind, (identity, _) in entities.items()} == observed
        checkpoint('empty-second-flush-does-not-duplicate-native-rollups')

        late = payload('late', '2026-11-05T15:59:58+00:00', '2026-11-06T00:01:00+00:00', tokens=(3, 2), cost=.007)
        await enqueue(late)
        await flush()
        late_rows = {kind: await rows(kind, identity) for kind, (identity, _) in entities.items()}
        for values in late_rows.values():
            old = next(row for row in values if row['date'] == '2026-11-05' and row['model'])
            assert (old['requests'], old['successful'], old['failed'], old['input_tokens'], old['output_tokens']) == ('5', '4', '1', '23', '9')
            assert abs(Decimal(old['spend']) - Decimal('.037')) < Decimal('1e-10')
        proof['afterLateFlush'] = late_rows
        proof['dateBoundaryConclusion'] = 'UTC_START_DATE_NOT_SHANGHAI_CALENDAR_DAY'
        checkpoint('late-arrival-retains-original-start-date-after-next-utc-day-was-written')

        redis_writer = DBSpendUpdateWriter(redis_cache=redis)
        fault = payload('redis-fault', '2026-11-05T16:01:00+00:00', '2026-11-05T16:01:01+00:00')
        fault['request_tags'] = '["probe-fault-tag"]'
        await redis_writer.add_spend_log_transaction_to_daily_tag_transaction(fault, client)
        await redis_writer.redis_update_buffer.store_in_memory_daily_tag_spend_updates_in_redis(
            daily_tag_spend_update_queue=redis_writer.daily_tag_spend_update_queue)
        buffered_before = redis.redis_client.llen(REDIS_DAILY_TAG_SPEND_UPDATE_BUFFER_KEY)
        assert buffered_before > 0
        assert not await rows('tag', 'probe-fault-tag')
        checkpoint('real-redis-buffer-holds-native-tag-increment-before-database-drain')
        proof['nativeLockTimeoutMs'] = SPEND_ROLLUP_LOCK_TIMEOUT_MS
        async with blocker.db.tx(timeout=timedelta(seconds=30)) as transaction:
            await transaction.execute_raw('LOCK TABLE "LiteLLM_DailyTagSpend" IN ACCESS EXCLUSIVE MODE')
            try:
                await redis_writer._drain_and_commit_daily_tag_spend_from_redis(
                    prisma_client=client, n_retry_times=0, proxy_logging_obj=proxy_logging_obj)
            except Exception as error:
                proof['expectedLockFailureClass'] = type(error).__name__
            else:
                raise AssertionError('The real table lock did not reject the native commit')
            buffered_after = redis.redis_client.llen(REDIS_DAILY_TAG_SPEND_UPDATE_BUFFER_KEY)
            assert buffered_after == buffered_before
        assert not await rows('tag', 'probe-fault-tag')
        checkpoint('real-postgres-lock-timeout-restores-drained-tag-buffer-without-database-row')
        retry_writer = DBSpendUpdateWriter(redis_cache=redis)
        await retry_writer._drain_and_commit_daily_tag_spend_from_redis(
            prisma_client=client, n_retry_times=0, proxy_logging_obj=proxy_logging_obj)
        recovered = await rows('tag', 'probe-fault-tag')
        assert len(recovered) == 1 and recovered[0]['requests'] == '1'
        assert redis.redis_client.llen(REDIS_DAILY_TAG_SPEND_UPDATE_BUFFER_KEY) == 0
        await retry_writer._drain_and_commit_daily_tag_spend_from_redis(
            prisma_client=client, n_retry_times=0, proxy_logging_obj=proxy_logging_obj)
        assert await rows('tag', 'probe-fault-tag') == recovered
        proof['redisRecovery'] = {'bufferedBefore': buffered_before, 'bufferedAfterFailedCommit': buffered_after,
                                 'bufferedAfterRecovery': 0, 'recoveredRows': recovered}
        checkpoint('fresh-writer-drains-restored-buffer-once-after-lock-release')
        logs = await client.db.query_raw('SELECT count(*)::text AS count FROM "LiteLLM_SpendLogs"')
        assert logs[0]['count'] == '0'
        proof['spendLogCount'] = 0
        proof['accepted'] = True
    finally:
        await redis.disconnect()
        await blocker.disconnect()
        await client.disconnect()


try:
    asyncio.run(asyncio.wait_for(main(), timeout=240))
except BaseException as error:
    proof['accepted'] = False
    proof['failure'] = {'class': type(error).__name__, 'checkpoint': proof['checkpoints'][-1:]}
    traceback.print_exc()
finally:
    REPORT.write_text(json.dumps(proof, indent=2) + '\n')
if not proof['accepted']:
    raise SystemExit(1)
