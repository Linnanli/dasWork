"""Read-only local topology and fixed-image source audit; no shared service starts."""
import ast
from datetime import datetime
import hashlib
import json
from pathlib import Path
import platform
import subprocess
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[5]
OUT = Path(__file__).resolve().parents[1]
IMAGE = 'sha256:8ee75635f962655bb0487b97627b9b33bf8f70750ed199c7ab02869c473c1a53'


def capture(args):
    return subprocess.check_output(args, cwd=ROOT, text=True, timeout=45)


def save(name, value):
    path = OUT / name
    assert not path.exists()
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n')


baseline = json.loads((OUT / 'multi_native/native-round1-docker-original.json').read_text())
rows = json.loads(capture(['docker', 'inspect', *baseline]))
selected = [row for row in rows if any(name in row['Name'] for name in
            ['dascowork-enterprise-', 'dascowork-management-', 'litellm-enterprise-validation-', 'dascowork-ai-gateway-validation-'])]
save('local-exit-inventory.json', {
    'scope': 'CURRENT_LOCAL_DOCKER_CONTEXT_ONLY_NOT_DEPLOYMENT_COMPLETENESS',
    'dockerContext': capture(['docker', 'context', 'show']).strip(),
    'localHostNameSha256': hashlib.sha256(platform.node().encode()).hexdigest(),
    'originalContainersInspected': len(rows),
    'candidateContainers': [{'id': row['Id'], 'name': row['Name'], 'image': row['Image'],
        'state': row['State']['Status'], 'pid': row['State']['Pid'],
        'entrypointProgram': (row['Config'].get('Entrypoint') or [None])[0],
        'entrypointAndArgumentsSha256': hashlib.sha256(json.dumps([
            row['Config'].get('Entrypoint'), row['Config'].get('Cmd')]).encode()).hexdigest(),
        'configuredPorts': row['HostConfig']['PortBindings']} for row in selected],
    'sharedServicesStarted': False,
    'legacyKeyStock': 'UNOBSERVED_DO_NOT_INFER_ZERO_FROM_STOPPED_CONTAINERS',
    'unknownOperationStock': 'UNOBSERVED', 'legacyCsvStock': 'UNOBSERVED',
    'remainingOwnership': {
        'deploymentHostAndEntryCompleteness': 'DEPLOYMENT_OWNER_REQUIRED',
        'oldKeysUnknownAndCleanup': 'EXISTING_BACKEND_ORIGINAL_RECEIPT_AND_CLEANUP_HANDLERS',
        'csv': 'EXISTING_V1_OWNER_SCOPE_EXPIRY_SHA_DOWNLOAD_AND_CLEANUP'},
    'exitAllowed': False,
})

paths = ['proxy/db/db_spend_update_writer.py', 'proxy/spend_tracking/spend_tracking_utils.py']
code = "from importlib.metadata import distribution;from pathlib import Path;import hashlib,json;root=Path(distribution('litellm').locate_file('litellm'));names=" + repr(paths) + ";print(json.dumps({name:hashlib.sha256((root/name).read_bytes()).hexdigest() for name in names}))"
installed = json.loads(capture(['docker', 'run', '--rm', '--network', 'none',
    '--label', 'com.daswork.test-run=61f2d948', '--entrypoint', 'python', IMAGE, '-c', code]))
sources = {}
for name in paths:
    path = ROOT / 'reference-projects/litellm/litellm' / name
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    tree = ast.parse(path.read_text())
    relevant = [{'function': node.name, 'line': node.lineno, 'endLine': node.end_lineno}
                for node in ast.walk(tree) if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))
                and ('daily' in node.name or node.name in ['_record_request_error', '_batch_database_updates', 'spend_tracking_payload'])]
    sources[name] = {'sha256': digest, 'installedImageSha256': installed[name],
                     'installedMatchesLocal': digest == installed[name], 'functions': relevant}
assert all(value['installedMatchesLocal'] for value in sources.values())
cases = []
for raw in ['2026-11-05T15:59:59+00:00', '2026-11-05T16:00:00+00:00', '2026-11-05T23:59:59+00:00']:
    instant = datetime.fromisoformat(raw)
    cases.append({'utcInstant': raw, 'nativeSourceDateExpression': raw.split('T')[0],
                  'shanghaiDate': instant.astimezone(ZoneInfo('Asia/Shanghai')).date().isoformat()})
save('statistics-source-audit.json', {
    'scope': 'INSTALLED_SOURCE_AND_DATE_EXPRESSION_AUDIT_ONLY_NOT_ACTUAL_WRITER_ACCEPTANCE',
    'fixedImage': IMAGE, 'network': 'none', 'paidModelCalls': 0, 'sources': sources,
    'dateCases': cases,
    'conclusion': 'NATIVE_DAILY_DATE_CANNOT_BE_RELABELED_AS_SHANGHAI_DAY',
    'personAggregation': 'REQUIRES_COMPLETE_AUTHORIZED_NATIVE_SOURCE_NOT_CURRENT_MEMBERSHIP_OR_LOG_SUBSET',
    'historicalScope': 'EXISTING_RECORDED_ORGANIZATION_DIRECT_TEAM_AND_TAG_INTERSECT_CURRENT_WEB_GRANTS',
    'remainingWriterBranches': ['failure_or_error', 'redis_buffer_and_drain', 'all_entity_dimensions',
                               'cross_day_and_late_settlement', 'non_model_kinds_and_cache'],
    'actualWriterBranchesAcceptedThisRound': [],
    'newCollectionChain': False, 'statisticsDefinitionChanged': False,
})
print('Local exit inventory and installed-source audit saved; no stock-drain or writer acceptance claimed.')
