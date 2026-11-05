from pathlib import Path
import json
root=Path(__file__).resolve().parents[5]
out=root/'management/testing/results/litellm-mig09-late-ack-20261104-evidence'
run=out/'budget_late_ack'
meta=json.loads((run/'native-round2-meta.json').read_text());assert meta['state']=='FINISHED' and meta['exitCode']==0
paths=list((run/'native-round2').rglob('native-budget-late-ack-proof.json'));assert len(paths)==1
proof=json.loads(paths[0].read_text());assert proof['accepted'] and proof['stage']=='PASSED'
original=proof['original'];claimed=original['claimed'];handoff=original['handoff']
assert original['nativeCompleted']['nativeStatus']==200
assert proof['beforeAckStop']['suspendPolicy']=='ALL' and proof['afterAckStop']['suspendPolicy']=='EVENT_THREAD'
assert not claimed['writeAckPresent'] and not original['afterHandoff']['writeAckPresent']
assert original['outboxBefore']['id']==handoff['id'] and handoff['worker']!=claimed['senderWorker']
assert handoff['fence']==2 and handoff['attempts']==2 and handoff['state']=='DONE'
assert original['ackTiming']['ackAfterLease'] and original['withAck']['writeAckPresent']
for key in ['sendClaim','senderEvent','senderWorker','senderFence','baseline','sendState']:
    assert claimed[key]==original['finishedIntent'][key]
assert original['finished']['state']=='SUCCEEDED' and original['finishedIntent']['lastCheck']=='MATCHED'
assert original['wakeEvent']['worker']==handoff['worker'] and original['wakeEvent']['eventType']=='RECONCILE' and original['wakeEvent']['state']=='DONE'
assert proof['witness']['intent']['senderWorker']==claimed['senderWorker'] and proof['witness']['originalUnchanged']
assert proof['followup']['intent']['senderWorker']==handoff['worker'] and proof['followup']['oldCommandReplayReadOnly']
assert float(proof['followup']['facts']['maxBudget'])==70
assert len([e for e in proof['nativeEvents'] if e['stage']=='WRITE_ENTERED'])==3
assert not [e for e in proof['nativeEvents'] if e['stage'] in ['INFERENCE_ENTERED','ACK_MASKED','HOLD_EXPIRED']]
resources=json.loads((run/'native-round2-docker-preservation-check.json').read_text());assert resources['originalIdsImagesStatesAndPortsUnchanged'] and all(not v for v in resources['ownedResourcesRemaining'].values())
runtime=json.loads((run/'native-round2-runtime-verification-meta.json').read_text());assert runtime['exitCode']==0
build=json.loads((run/'runtime-build-verification-native-round2.json').read_text())
data={'date':'2026-11-04','scope':'MIG-09 actual native HTTP 200, natural two-Java-worker lease takeover, late ACK persistence and peer-only reconcile','development':'TEST_ONLY_DEBUGGER_FIXTURE_DELIVERED_NO_PRODUCTION_CHANGE','localAcceptance':'ROUND_2_SELECTED_GROUP_PASSED','formalAcceptance':'NOT_RUN','wholeMIG09Complete':False,'mockEnterpriseLicense':True,'modelCalls':0,'paidSupplierCalls':0,'round':{'number':2,'label':meta['environment']['MANAGEMENT_TEST_RUN_ID'],'exitCode':meta['exitCode'],'elapsedSeconds':meta['elapsedSeconds'],'proof':str(paths[0].relative_to(root))},'previousRound':{'number':1,'label':'a604f11e','exitCode':1,'elapsedSeconds':292.27,'boundary':'Actual late ACK retained; completion poll timed out after whole-VM second stop; original failure preserved'},'processes':proof['processes'],'runtime':{k:build[k] for k in ['jarSha256','frontendFiles','nativeImageId','jarMatchesSeal','frontendFilesMatchSeal','nativeInstalledSourcesAndMountedFixtureMatch']},'stops':{'beforeAckPersistence':proof['beforeAckStop'],'afterAckPersistenceBeforeOldLeaseCheck':proof['afterAckStop']},'original':{k:original[k] for k in ['nativeId','before','nativeCompleted','claimed','outboxBefore','handoff','afterHandoff','browserBeforeAck','withAck','ackTiming','finished','finishedIntent','wakeEvent']},'witness':proof['witness'],'followup':proof['followup'],'nativeWriteEntries':3,'legacyTablesAndNativeKeySpendLogs':'All zero; assertions in original proof/spec','docker':resources,'checks':'See static-checks.json and final-batch-checks.json','preservation':'See final-preservation.json and sha256-manifest.json in the evidence directory','open':['Native shared cache/multiple instances and Redis faults','Complete EB/MF, natural month, full history/writer','Formal license/CNY/deployment gates']}
target=root/'management/testing/results/litellm-mig09-late-ack-20261104.json';assert not target.exists();target.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n')
print(json.dumps({'round':data['round'],'originalState':original['finished']['state'],'wakeWorkerIsPeer':True,'oldWorkerWitnessPassed':True,'followupBudget':'70','modelCalls':0},ensure_ascii=False))
