from pathlib import Path
import hashlib,json

root=Path(__file__).resolve().parents[5]
out=root/'management/testing/results/litellm-native-multi-cache-20261104-evidence'
folder=out/'multi_native'
rounds=[]
reasons={1:'Compose extends fragment lacked image; before business/model calls',
 2:'Nonexistent message-input test selector; no peer warm-up or budget changes',
 3:'Budget read test path lacked /control; warm-up passed, no budget mutation submitted',
 4:'Primary budget rejection observed; next process had two CREATED auth-command timeouts, no peer HTTP request',
 5:'Same failure repeated without timeout/retry changes; peer zero-budget and restore unexecuted'}
for number in range(1,6):
 prefix='native-round'+str(number)
 meta=json.loads((folder/(prefix+'-meta.json')).read_text())
 docker=json.loads((folder/(prefix+'-docker-preservation-check.json')).read_text())
 assert meta['state']=='FINISHED' and meta['exitCode']==1
 assert docker['originalIdsImagesStatesAndPortsUnchanged'] and all(not x for x in docker['ownedResourcesRemaining'].values())
 rounds.append({'round':number,'exitCode':meta['exitCode'],'elapsedSeconds':meta['elapsedSeconds'],'reason':reasons[number],
                'dockerPreserved':True,'ownedResourcesRemaining':docker['ownedResourcesRemaining']})
proof_path=next((folder/'native-round5').rglob('native-session-chain-proof.json'))
proof=json.loads(proof_path.read_text());multi=proof['nativeMulti']
assert multi['accepted'] is False and proof['appServerProcessesExited'] and not proof['appServerProcessesRemaining']
assert [r['status'] for r in multi['gatewayEvents']]==[200,200,200,422]
assert [r['upstreamDelta'] for r in multi['requests']]==[1,1,0]
assert len(multi['adjustments'])==1 and multi['adjustments'][0]['operation']['state']=='SUCCEEDED'
assert len(proof['checkpoints'])==9
assert multi['topologyBefore']['native-management']['id']!=multi['topologyBefore']['native-peer']['id']
assert multi['topologyBefore']['native-management']['image']==multi['topologyBefore']['native-peer']['image']
for number in [4,5]:
 runtime=json.loads((folder/('native-round'+str(number)+'-runtime-verification-meta.json')).read_text())
 assert runtime['exitCode']==0
 gap=json.loads((out/('round'+str(number)+'-auth-gap.json')).read_text())
 assert len(gap['authTimeouts'])==2 and not gap['peerRequestAfterZeroBudgetObserved'] and not gap['restoreExecuted']
seal=json.loads((folder/'seal-before-native-round5.json').read_text())
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
changes={kind:[name for name,digest in seal[kind].items() if not (root/name).is_file() or sha(root/name)!=digest]
         for kind in ['sources','artifacts']}
assert not any(changes.values())
report={'schemaVersion':1,'date':'2026-11-04','developmentDelivery':'TEST_ONLY_TWO_NATIVE_SHARED_REDIS_FIXTURE_DELIVERED',
 'localAcceptance':'WHOLE_GROUP_FAILED','formalAcceptance':'NOT_EXECUTED','rounds':rounds,
 'latestRoundObserved':{'round':5,'checkpoints':proof['checkpoints'],'gatewayStatuses':[r['status'] for r in multi['gatewayEvents']],
   'nativeBudgetOperationState':multi['adjustments'][0]['operation']['state'],
   'primaryBudgetRejectUpstreamDelta':0,'sameOriginalThreadKeyAndExpiriesInObservedSteps':True,
   'budgetAndPeriodPreservedInObservedWrite':True,'bothLocalAuthCachesWarm':True,
   'redisAfterWarm':multi['redisAfterWarm'],'runtimeVerificationExitCode':0,
   'peerZeroBudgetRequestObserved':False,'budgetRestoreExecuted':False},
 'validation':{'testTypecheckRound3ExitCode':0,'testLintRound4ExitCode':0,'testFormatRound6ExitCode':0},
 'productionChanged':False,'protectedAppServerChanged':False,'newProductionModelClient':False,
 'strictTls':True,'paidSupplierCalls':0,'timeoutsOrRetriesChanged':False,
 'instantFleetPropagationClaimed':False,'representativeTestTopologyOnly':True,
 'historical400SpecificHelperTriggerProven':False,'currentAuthTimeoutUniqueCauseProven':False,
 'observerStageBoundary':'CREATED only proves absence of observed thread/turn RPC; initialize not observed',
 'sourceAndBuild':{'sealedSources':len(seal['sources']),'sealedArtifacts':len(seal['artifacts']),'changes':changes},
 'proof':str(proof_path.relative_to(root)),
 'remaining':['Narrow initialization/authentication diagnostics after native budget 422',
   'Second worker zero-budget refusal and both-worker restore; this whole group remains failed',
   'Redis outage/recovery and concurrent paths on applicable deployment; full EB/MF/AC-05',
   'Original HTTP400 helper trigger lacks historical evidence',
   'Managed credential DELETE policy fix and enterprise web-search scope await prior user decisions',
   'Formal enterprise license/CNY/deployment/R01-R06 acceptance']}
target=root/'management/testing/results/litellm-native-multi-cache-20261104.json'
assert not target.exists()
target.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
(out/'validation-summary.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
print(json.dumps({'localAcceptance':report['localAcceptance'],'rounds':len(rounds),
 'lastStatuses':report['latestRoundObserved']['gatewayStatuses'],'sources':len(seal['sources']),'artifacts':len(seal['artifacts'])}))
