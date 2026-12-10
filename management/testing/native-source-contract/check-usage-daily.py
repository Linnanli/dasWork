"""Run inside the pinned, network-disabled LiteLLM image; no service or supplier call."""
import hashlib
import json
from dataclasses import replace
from pathlib import Path

from litellm.repositories.daily_activity_sql import build_aggregated_sql, build_where_clause
from litellm.types.repositories.daily_activity import DailyActivityScope, DailyActivityTable

root = Path('/app/.venv/lib/python3.13/site-packages/litellm')
expected = {
    'repositories/daily_activity_sql.py': 'd6fcf4991bb83396e64dc7eed8c0fc470c7bfbac0d1b7848680e7938ef0df5af',
    'proxy/management_endpoints/daily_activity_scopes.py': 'e9e944e797ed148e4c92a367914ecac9bb27464a0b358fec67ddefa06a9fb69b',
    'proxy/management_endpoints/daily_activity_routes.py': 'a646684baecce7016124ef0f291bedf1929ed2e20c263e7d7414d189cdac1dde',
}
for name, sha in expected.items():
    assert hashlib.sha256((root / name).read_bytes()).hexdigest() == sha, name

scope = DailyActivityScope(DailyActivityTable.ORGANIZATION, 'organization_id',
    ('dw-business',), ('dw-diagnostic',), None, '2026-10-01', '2026-10-22', None, -480)
where, params = build_where_clause(scope)
assert params == ('2026-10-01', '2026-10-22', ['dw-business'], ['dw-diagnostic'])
assert '"organization_id" = ANY($3::text[])' in where
assert 'NOT ("organization_id" = ANY($4::text[]))' in where
assert build_where_clause(replace(scope, timezone_offset_minutes=None)) == (where, params)
sql = build_aggregated_sql(scope, api_key_limit=1).sql
assert 'GROUP BY GROUPING SETS' in sql and '(date),' in sql and '()' in sql
assert 'AT TIME ZONE' not in sql and 'date >= $1' in sql and 'date <= $2' in sql
print(json.dumps({
    'status': 'PASS', 'assertions': 6, 'sourceSha256': expected,
    'supports': ['exact organization inclusion/exclusion', 'all-key aggregate separate from top-key breakdown'],
    'doesNotProve': ['Shanghai midnight bins', 'CNY identity', 'usage presence', 'completeness', 'historical department permission'],
    'supplierCalls': 0,
}))
