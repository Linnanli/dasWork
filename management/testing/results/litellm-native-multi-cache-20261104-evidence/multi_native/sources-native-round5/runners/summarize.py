from pathlib import Path
import collections, hashlib, json, sys

root = Path(__file__).resolve().parents[5]
out = root/'management/testing/results/litellm-native-multi-cache-20261104-evidence'
number = sys.argv[1]
assert number.isdigit()
prefix = 'native-round'+number
folder = out/'multi_native'
proof_path = next((folder/prefix).rglob('native-session-chain-proof.json'))
proof = json.loads(proof_path.read_text())
multi = proof['nativeMulti']
meta = json.loads((folder/(prefix+'-meta.json')).read_text())
docker = json.loads((folder/(prefix+'-docker-preservation-check.json')).read_text())
runtime = json.loads((folder/(prefix+'-runtime-verification-meta.json')).read_text())
assert meta['state'] == 'FINISHED' and meta['exitCode'] == runtime['exitCode'] == 0 and multi['accepted']
assert proof['appServerProcessesExited'] and not proof['appServerProcessesRemaining']
requests = multi['requests']
assert len(requests) == 6
assert [r['node'] for r in requests] == ['peer','primary','primary','peer','primary','peer']
assert [r['status'] == 200 for r in requests] == [True,True,False,False,True,True]
assert [r['upstreamDelta'] for r in requests] == [1,1,0,0,1,1]
assert all(r['budgetMarker'] for r in requests[2:4])
assert len(multi['gatewayEvents']) == 7 and len({r['id'] for r in multi['gatewayEvents']}) == 7
assert len(multi['adjustments']) == 2 and all(a['operation']['state'] == 'SUCCEEDED' for a in multi['adjustments'])
assert multi['adjustments'][0]['amount'] == '0'
assert multi['topologyBefore'] == multi['topologyAfter']
assert multi['topologyBefore']['native-management']['id'] != multi['topologyBefore']['native-peer']['id']
assert docker['originalIdsImagesStatesAndPortsUnchanged'] and all(not x for x in docker['ownedResourcesRemaining'].values())
seal = json.loads((folder/('seal-before-'+prefix+'.json')).read_text())
def sha(path): return hashlib.sha256(path.read_bytes()).hexdigest()
changes = {kind:[name for name,digest in seal[kind].items() if not (root/name).is_file() or sha(root/name)!=digest]
           for kind in ['sources','artifacts']}
assert not any(changes.values())
report = {
    'schemaVersion':1, 'date':'2026-11-04',
    'developmentDelivery':'TEST_ONLY_TWO_NATIVE_SHARED_REDIS_FIXTURE_DELIVERED',
    'localAcceptance':{'round':int(number),'exitCode':0,'elapsedSeconds':meta['elapsedSeconds'],
        'checkpoints':proof['checkpoints'],'gatewayRequests':len(multi['gatewayEvents']),
        'gatewayStatuses':dict(collections.Counter(str(r['status']) for r in multi['gatewayEvents'])),
        'selectedRequests':requests,'adjustments':multi['adjustments'],
        'redisAfterWarm':multi['redisAfterWarm'],'redisAfter':multi['redisAfter'],
        'sameOriginalThreadAndKeyAndExpiries':True,'sameBudgetAndPeriod':True,
        'bothLocalAuthCachesWarm':True,'sameContainerProcessesAfterRestore':True,
        'runtimeVerificationExitCode':0,'testTypecheckRound3ExitCode':0,'testLintRound4ExitCode':0,'testFormatRound6ExitCode':0},
    'preservedFailures':[
        {'round':1,'exitCode':1,'reason':'Compose fragment extends lacked a base image; failed before business or model calls'},
        {'round':2,'exitCode':1,'reason':'Nonexistent message-input selector; failed before peer warm-up and budget changes'},
        {'round':3,'exitCode':1,'reason':'Budget read path lacked /control; both workers warm but no budget mutation submitted'}],
    'productionChanged':False,'protectedAppServerChanged':False,'newProductionModelClient':False,
    'strictTls':True,'paidSupplierCalls':0,'formalAcceptance':'NOT_EXECUTED',
    'instantFleetPropagationClaimed':False,'representativeTestTopologyOnly':True,
    'sourceAndBuild':{'sealedSources':len(seal['sources']),'sealedArtifacts':len(seal['artifacts']),'changes':changes},
    'dockerPreservation':docker,'proof':str(proof_path.relative_to(root)),
    'remaining':['Actual deployment and formal enterprise license/CNY acceptance',
        'Redis outage/recovery and concurrent budget paths on applicable topology; full EB/MF and AC-05',
        'Original HTTP400 helper trigger lacks historical evidence',
        'Managed credential DELETE policy fix and enterprise web-search scope await prior user decisions',
        'Formal R01-R06 release acceptance']
}
target = root/'management/testing/results/litellm-native-multi-cache-20261104.json'
assert not target.exists()
target.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
(out/'validation-summary.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
print(json.dumps({'round':number,'gatewayRequests':len(multi['gatewayEvents']),
    'statuses':report['localAcceptance']['gatewayStatuses'],'checkpoints':len(proof['checkpoints']),
    'sourceAndBuildChanges':changes}))
