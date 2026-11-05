from pathlib import Path
import json,sys
root=Path(__file__).resolve().parents[5]
out=root/'management/testing/results/litellm-l15-model-controls-20261104-evidence'
number=sys.argv[1];assert number.isdigit()
run=json.loads((out/f'model_controls/native-round{number}-meta.json').read_text())
proof_path=next((out/f'model_controls/native-round{number}').rglob('native-session-chain-proof.json'))
proof=json.loads(proof_path.read_text());control=proof['modelControls']
assert run['exitCode']==0 and control['accepted'] and proof['appServerProcessesExited'] and proof['desktopClientsClosed']
assert len(proof['inferenceAuthObservations'])==3
assert all(row['status']==200 and row['bearerPresent'] and not row['failureClasses'] for row in proof['inferenceAuthObservations'])
assert sorted(row['status'] for row in control['defaultRace'])==[200,409]
assert sum(row['status']==200 for row in control['enableRace'])==1
rejected=next(row for row in control['enableRace'] if row['status']!=200)
assert (rejected['status']==409 and rejected['code'] in ['VERSION_CONFLICT','MODEL_QUALIFICATION_SOURCE_CHANGED']) or (rejected['status']==422 and rejected['code']=='MODEL_ACTIVATION_NOT_READY' and rejected['blockedReasons']==['MODEL_QUALIFICATION_SOURCE_CHANGED'])
assert len(control['synchronization'])==5 and all(row['nativeReadbackMatched']==1 for row in control['synchronization'])
docker=json.loads((out/f'model_controls/native-round{number}-docker-preservation-check.json').read_text())
assert docker['originalIdsImagesStatesAndPortsUnchanged'] and all(not values for values in docker['ownedResourcesRemaining'].values())
report={'date':'2026-11-04','scope':'L15 selected actual default/current activation concurrency group',
 'developmentDelivered':True,'localSelectedGroupAccepted':True,'formalAcceptance':False,'overallGoalComplete':False,
 'paidSupplierCalls':0,'acceptedRound':int(number),'exitCode':run['exitCode'],'elapsedSeconds':run['elapsedSeconds'],
 'checkpointCount':len(proof['checkpoints']),'singleWorker':True,'retries':0,
 'strictTls':True,'opensslVersion':'OpenSSL 3.6.2','nativeImageId':run['environment']['MANAGEMENT_NATIVE_EXPECTED_IMAGE_ID'],
 'defaultRace':control['defaultRace'],'enableRace':control['enableRace'],
 'defaultUi':control['defaultUi'],'disabledDefault':control['disabledDefault'],
 'synchronization':control['synchronization'],'pendingReadOnlySourceWindows':control.get('pendingSyncSourceReads',0),
 'defaultDoesNotGrantAccess':control['defaultDoesNotGrantAccess'],
 'actualChatModelIdsAfterChanges':control['actualChatModelIds'],
 'nativeInference':proof['inferenceAuthObservations'],
 'originalSessionAndNativeKeyRetained':control['originalSessionAndNativeKeyRetained'],
 'zeroLegacyWrites':control['zeroLegacyWrites'],'appServerProcessesExited':proof['appServerProcessesExited'],
 'authFailuresByClass':{name:sum(row.get('classification')==name for row in proof['nativeAuthObservations']) for name in sorted(set(row['classification'] for row in proof['nativeAuthObservations'] if 'classification' in row))},
 'observerClosedCount':sum(row['kind']=='OBSERVER_CLOSED' for row in proof['nativeAuthObservations']),
 'dockerPreservation':docker,'priorFailedRounds':[1,2],'priorFailureRetained':True,
 'evidenceDirectory':str(out.relative_to(root)), 'proof':str(proof_path.relative_to(root))}
target=root/'management/testing/results/litellm-l15-model-controls-20261104.json';assert not target.exists()
target.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
print(json.dumps(report,ensure_ascii=False,indent=2))
