"""Seal this independent source/cache/build batch after every owned run is terminal."""
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import subprocess
from urllib.parse import unquote

ROOT = Path(__file__).resolve().parents[5]
OUT = Path(__file__).resolve().parents[1]
assert not (OUT / 'final-acceptance.json').exists()
docs = ['docs/specs/litellm-person-source-and-build-development-20261105.md',
        'docs/specs/litellm-progress-review-20261105.md',
        'docs/specs/litellm-native-current-scope.md',
        'docs/specs/litellm-a04-implementation-plan.md']
allowed = set(docs + ['management/frontend/Dockerfile'])

def sha(raw):
    return hashlib.sha256(raw).hexdigest()

def save(name, value):
    (OUT / name).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n')

def capture(args):
    return subprocess.check_output(args, cwd=ROOT, timeout=30)

before = json.loads((OUT / 'workspace-before.json').read_text())
missing, changed = [], []
for name, expected in before['files'].items():
    path = ROOT / name
    if not path.is_file():
        missing.append(name)
    elif sha(path.read_bytes()) != expected:
        changed.append(name)
index = capture(['git', 'ls-files', '--stage', '-z'])
head = capture(['git', 'rev-parse', 'HEAD']).decode().strip()
(OUT / 'git-status-after.bin').write_bytes(capture(['git', 'status', '--porcelain=v1', '-z', '--untracked-files=all']))
preservation = {'beforeFiles': len(before['files']), 'missing': missing, 'changed': changed,
                'unexpectedChanges': sorted(set(changed) - allowed),
                'headUnchanged': head == before['head'],
                'stagedEntriesUnchanged': sha(index) == before['stagedEntriesSha256']}
index_observation = json.loads((OUT / 'index-change-observation/observation.json').read_text())
preservation['stagedEntriesMatchObservedChangeSnapshot'] = sha(index) == index_observation['observedIndexSha256']
preservation['indexChangeCauseNotEstablished'] = True
preservation['agentRanStagingResetCommitOrCheckout'] = False
save('workspace-preservation.json', preservation)
assert not missing and not preservation['unexpectedChanges']
assert preservation['headUnchanged'] and preservation['stagedEntriesMatchObservedChangeSnapshot']

pins = json.loads((OUT / 'source-provenance.json').read_text())['sources']
assert all(sha((ROOT / name).read_bytes()) == row['sha256'] for name, row in pins.items())
source_context = json.loads((OUT / 'production-context-source-before.json').read_text())
source_context_shape = {k: type(v).__name__ for k, v in source_context.items()}
context_changed = [name for name, expected in source_context['files'].items()
                   if sha((ROOT / name).read_bytes()) != expected]
assert context_changed == ['management/frontend/Dockerfile'], context_changed

builds = []
for folder, role in [('production-build-verified-distribution', 'backend'),
                     ('production-build-verified-distribution', 'frontend'),
                     ('production-backend-verified-cache', 'backend'),
                     ('production-frontend-verified-cache', 'frontend'),
                     ('production-frontend-pnpm-cache', 'frontend'),
                     ('production-frontend-pnpm-cache-warm-r5', 'frontend'),
                     ('production-frontend-pnpm-cache-warm-r6', 'frontend')]:
    meta = json.loads((OUT / folder / (role + '-meta.json')).read_text())
    assert meta['state'] in ['FINISHED', 'TIMED_OUT']
    preserved = json.loads((OUT / folder / 'preservation.json').read_text())
    assert preserved['originalContainersUnchanged'] and preserved['productionInputsUnchanged']
    builds.append({'directory': folder, 'role': role, 'state': meta['state'],
                   'exitCode': meta['exitCode'], 'elapsedSeconds': meta['elapsedSeconds']})
audit = json.loads((OUT / 'native-api-scope.json').read_text())
cache_probe = json.loads((OUT / 'pnpm-cache-failure-probe/result.json').read_text())
cache_bootstrap_failure = json.loads((OUT / 'pnpm-cache-offline-after-interruption/result.json').read_text())
cache_followup = json.loads((OUT / 'pnpm-cache-offline-steps/result.json').read_text())
assert audit['accepted'] and not audit['fullPersonAggregationAccepted']
assert not cache_probe['accepted']
assert not cache_bootstrap_failure['accepted']
assert cache_followup['accepted']
docker_preservation = json.loads((OUT / 'final-docker-preservation.json').read_text())
assert docker_preservation['allOriginalContainersUnchanged'] and not docker_preservation['ownContainerResiduals']
assert docker_preservation['cacheProbeTestImageRemoved']

link_count, broken = 0, []
for name in docs:
    for target in re.findall(r'\]\(([^)]+)\)', (ROOT / name).read_text()):
        if target.startswith(('http:', 'https:', '#', 'codex:', 'plugin:')):
            continue
        path = target.split('#', 1)[0].strip('<>')
        if not path:
            continue
        link_count += 1
        if not ((ROOT / name).parent / unquote(path)).exists():
            broken.append({'document': name, 'target': target})
assert not broken, broken
for file in (OUT / 'runners').glob('*.py'):
    compile(file.read_text(), str(file), 'exec')
whitespace = []
for file in [ROOT / name for name in docs] + [ROOT / 'management/frontend/Dockerfile'] + list((OUT / 'runners').glob('*.py')):
    for number, line in enumerate(file.read_text().splitlines(), 1):
        if line.rstrip() != line:
            whitespace.append({'path': str(file.relative_to(ROOT)), 'line': number})
assert not whitespace
diff = subprocess.run(['git', 'diff', '--check', '--', *docs, 'management/frontend/Dockerfile'], cwd=ROOT, capture_output=True, text=True)
assert diff.returncode == 0, diff.stdout + diff.stderr

summary = {'observedAtUtc': datetime.now(timezone.utc).isoformat(), 'scope': 'SOURCE_AUDIT_AND_BUILD_CACHE_INCREMENT',
           'developmentDelivered': ['Native installed route/schema/SQL capability audit', 'Frontend native pnpm BuildKit store mount'],
           'nativeCapabilityAuditAccepted': audit['accepted'], 'fullPersonAggregationAccepted': False,
           'originalControlledFailureProbeAccepted': cache_probe['accepted'],
           'globalNetworkNoneBootstrapProbeAccepted': cache_bootstrap_failure['accepted'],
           'cacheOfflineAfterInterruptionAccepted': cache_followup['accepted'],
           'productionBuilds': builds, 'productionImagesAccepted': False, 'imageArtifactAndStartupAccepted': False,
           'formalAcceptance': False, 'goalComplete': False, 'paidModelCalls': 0, 'sharedDeploymentChanged': False,
           'budgetCloseRepair': 'USER_DECLINED_REPAIR_KEEP_EVIDENCE_ONLY', 'managedCredentialDeleteRepairAuthorized': False,
           'localLinksChecked': link_count, 'brokenLocalLinks': broken, 'runnerSyntaxAccepted': True,
           'targetDiffCheckExitCode': diff.returncode, 'sourceContextPinShape': source_context_shape,
           'gitVisibleContextFilesChecked': source_context['sourceFileCount'], 'contextChanged': context_changed,
           'workspacePreservation': preservation,
           'dockerPreservation': docker_preservation,
           'buildKitCachesRetained': ['daswork-management-pnpm-10', 'daswork-owned-pnpm-cache-probe-0c657dae']}
save('final-acceptance.json', summary)
seal = {'evidenceSha256': {str(f.relative_to(OUT)): sha(f.read_bytes()) for f in sorted(OUT.rglob('*')) if f.is_file() and f.name != 'evidence-sha256.json'},
        'currentFilesSha256': {name: sha((ROOT / name).read_bytes()) for name in docs + ['management/frontend/Dockerfile']}}
save('evidence-sha256.json', seal)
print(json.dumps({'sealedEvidenceFiles': len(seal['evidenceSha256']), 'localLinksChecked': link_count,
                  'cacheFollowupAccepted': cache_followup['accepted'], 'goalComplete': False}), flush=True)
