"""Inspect the installed native routes and generated SQL without starting a server."""
import ast
from dataclasses import fields
import hashlib
import json
from pathlib import Path
import re

OUT = Path('/evidence/native-api-scope.json')
assert not OUT.exists()
proof = {'scope': 'INSTALLED_ROUTE_SCHEMA_SQL_CAPABILITY_AUDIT', 'accepted': False,
         'databaseUsed': False, 'httpApiCalled': False, 'modelCalls': 0,
         'fullPersonAggregationAccepted': False, 'formalAcceptance': False}
try:
    import litellm
    native = Path(litellm.__file__).parent
    expected = json.loads(Path('/probe/source-pins.json').read_text())
    actual = {name: hashlib.sha256((native / name).read_bytes()).hexdigest() for name in expected}
    proof['installedSourceSha256'] = actual
    proof['installedMatchesPinnedSource'] = actual == expected
    assert actual == expected
    from litellm.proxy.management_endpoints.daily_activity_routes import router
    from litellm.repositories.daily_activity_sql import build_user_page_sql, adjust_dates_for_timezone
    from litellm.types.repositories.daily_activity import DailyActivityScope, DailyActivityTable, UserSpendRow

    def query_fields(dependency):
        result = {p.name for p in dependency.query_params}
        for child in dependency.dependencies:
            result.update(query_fields(child))
        return result

    targets = ('/user/daily/activity/aggregated', '/user/daily/activity/aggregated/users',
               '/organization/daily/activity/aggregated/users', '/tag/daily/activity/aggregated/users')
    proof['routes'] = {}
    for target in targets:
        route = next((r for r in router.routes if r.path == target), None)
        proof['routes'][target] = {'registered': route is not None,
            'queryFields': sorted(query_fields(route.dependant)) if route else []}
    schema = Path('/app/schema.prisma').read_text()
    proof['schemaSha256'] = hashlib.sha256(schema.encode()).hexdigest()
    proof['dailyTableFields'] = {}
    for name in ('LiteLLM_DailyUserSpend', 'LiteLLM_DailyOrganizationSpend', 'LiteLLM_DailyTagSpend'):
        block = re.search(r'^model ' + name + r' \{(.*?)^\}', schema, re.M | re.S).group(1)
        proof['dailyTableFields'][name] = re.findall(r'^\s+(\w+)\s+\w', block, re.M)
    proof['userPageRowFields'] = [item.name for item in fields(UserSpendRow)]
    proof['generatedUserPageQueries'] = {}
    for label, ids in [('global', None), ('one-native-user', ('probe-user',))]:
        scope = DailyActivityScope(table=DailyActivityTable.USER, entity_id_field='user_id',
            entity_ids=ids, exclude_entity_ids=(), api_keys=None, start_date='2026-11-05',
            end_date='2026-11-05', model=None, timezone_offset_minutes=-480)
        query = build_user_page_sql(scope, offset=0, limit=2)
        proof['generatedUserPageQueries'][label] = {'sql': query.sql, 'params': query.params}
    process = Path('/opt/daswork-policy/daswork_native_policy/process.py')
    process_tree = ast.parse(process.read_text())
    private_reads = next(node for node in process_tree.body if isinstance(node, ast.Assign)
        and any(isinstance(t, ast.Name) and t.id == 'PRIVATE_READS' for t in node.targets))
    proof['installedProcess'] = {'sha256': hashlib.sha256(process.read_bytes()).hexdigest(),
        'privateReads': ast.literal_eval(private_reads.value.args[0])}
    proof['historicalTimezoneDateArguments'] = adjust_dates_for_timezone(
        '2026-11-01', '2026-11-02', -480, include_current_utc_day=False)
    proof['conclusion'] = {
        'userPageNativeScope': 'GLOBAL_USER_DAILY_WITH_OPTIONAL_USER_FILTER',
        'organizationOrTagUserPageRegistered': False,
        'historicalDepartmentFieldsOnUserDaily': False,
        'managementBusinessScopeStillRequired': True,
        'currentMembershipCannotAuthorizeAllHistory': True,
        'newReadWhitelistOrGlobalUserQueryNotImplemented': True}
    assert proof['routes']['/user/daily/activity/aggregated/users']['registered']
    assert not proof['routes']['/organization/daily/activity/aggregated/users']['registered']
    assert not proof['routes']['/tag/daily/activity/aggregated/users']['registered']
    assert not {'organization_ids', 'team_ids', 'tags'} & set(
        proof['routes']['/user/daily/activity/aggregated/users']['queryFields'])
    assert not {'organization_id', 'team_id', 'tags'} & set(proof['dailyTableFields']['LiteLLM_DailyUserSpend'])
    proof['accepted'] = True
except BaseException as error:
    proof['failureClass'] = type(error).__name__
    raise
finally:
    OUT.write_text(json.dumps(proof, indent=2) + '\n')
    print(json.dumps({'auditAccepted': proof['accepted'], 'fullPersonAggregationAccepted': False}), flush=True)
