"""Pinned native timing source contract; run in the network-disabled fixed image, without services."""
import ast
import hashlib
import json
from pathlib import Path

from litellm.types.proxy.management_endpoints.common_daily_activity import SpendMetrics

root = Path('/app/.venv/lib/python3.13/site-packages/litellm')
expected = {
    'proxy/db/db_spend_update_writer.py': '26af6692e69467a85fc7d9fdf27bd86d5719c376241899a9134ae4ed929f9640',
    'repositories/daily_activity_sql.py': 'd6fcf4991bb83396e64dc7eed8c0fc470c7bfbac0d1b7848680e7938ef0df5af',
    'proxy/management_endpoints/common_daily_activity.py': '535ec0e1a97ae191657dd76b1c35466902510fdb1e539f10903e1010ef512cb7',
    'types/proxy/management_endpoints/common_daily_activity.py': 'e0f9521167c5655d631141a558221087c55e74014fae59bd3200cf2b33879c91',
}
# Source identities are explicit. The helper is compiled from the actual pinned file,
# with deferred annotations only, rather than duplicating its sampling rule here.
for name, sha in expected.items():
    assert hashlib.sha256((root / name).read_bytes()).hexdigest() == sha, name

writer = (root / 'proxy/db/db_spend_update_writer.py').read_text()
tree = ast.parse(writer)
helpers = [node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == '_timed_request_duration_ms']
assert len(helpers) == 1
module = ast.Module(body=[ast.ImportFrom(module='__future__', names=[ast.alias(name='annotations')], level=0), helpers[0]], type_ignores=[])
namespace = {}
exec(compile(ast.fix_missing_locations(module), str(root / 'proxy/db/db_spend_update_writer.py'), 'exec'), namespace)
sample = namespace['_timed_request_duration_ms']
cases = [
    ({'request_duration_ms': 123}, 'success', False, 123),
    ({'request_duration_ms': 0}, 'success', False, 0),
    ({}, 'success', False, None),
    ({'request_duration_ms': -1}, 'success', False, None),
    ({'request_duration_ms': 1.25}, 'success', False, None),
    ({'request_duration_ms': '123'}, 'success', False, None),
    ({'request_duration_ms': 123}, 'failure', False, None),
    ({'request_duration_ms': 123}, 'unknown', False, None),
    ({'request_duration_ms': 123}, 'success', True, None),
]
for payload, status, internal, result in cases:
    assert sample(payload, status, internal) == result
assert 'total_response_time_ms=timed_duration_ms or 0' in writer
assert 'timed_requests=0 if timed_duration_ms is None else 1' in writer

sql = (root / 'repositories/daily_activity_sql.py').read_text()
assert 'SUM(total_response_time_ms)::bigint AS total_response_time_ms' in sql
assert 'SUM(timed_requests)::bigint AS timed_requests' in sql
aggregate = (root / 'proxy/management_endpoints/common_daily_activity.py').read_text()
assert 'total_response_time_ms=aggregated["totals"].total_response_time_ms' in aggregate
assert 'total_timed_requests=aggregated["totals"].timed_requests' in aggregate
fields = SpendMetrics.model_fields
assert fields['total_response_time_ms'].default == 0 and fields['timed_requests'].default == 0
assert not any('ttft' in field.lower() or 'percentile' in field.lower() for field in fields)

print(json.dumps({
    'status': 'PASS', 'helperCases': len(cases), 'sourceChecks': 5,
    'sourceSha256': expected,
    'supports': ['recorded successful non-internal call timing', 'valid zero milliseconds is a timed sample',
                 'sum milliseconds divided by timed sample count, never all requests'],
    'doesNotProve': ['writer execution or real latency', 'all model calls', 'business end-to-end latency',
                     'all-success coverage', 'TTFT', 'percentiles', 'Shanghai day boundaries'],
    'supplierCalls': 0,
}))
