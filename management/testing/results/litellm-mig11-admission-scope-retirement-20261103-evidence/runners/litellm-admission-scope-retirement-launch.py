from pathlib import Path
import json,hashlib,subprocess,sys,shutil,re
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig11-admission-scope-retirement-20261103-evidence';roundname='backend-round1'
methods='''businessCandidateObservationGenericAuthorityCannotCreateAnUnauthenticatedHold
businessCandidateObservationReplayRetainsDeadlineAndCannotChangeContentOrCredential
businessCandidateObservationFailureRollsBackHoldAndAuthenticatedSource
businessSentExecutionDeadlineQueryObservation
businessSentExecutionDeadlineUsesActualMtlsControllerAndNeverReturnsSendGrant
businessSignedReplacementRenewsAndPreparesAtomicallyWithoutChangingOriginalFacts
businessSignedReplacementReplayedSignatureAndGetCannotRenewAgain
businessSignedReplacementAuditFailureRollsBackLeaseCandidateReceiptAndConsumption
businessSignedReplacementExpiredOriginalChallengeCannotBeRefreshedOrConsumed
businessV2SentDeadlineRequiresCommittedAdmissionAndCannotRecoverUnknownOrCompletedSend
businessV2SentDeadlineDoesNotWaitForRootControlRequestOrSessionMutationLocks
businessV2SentDeadlineRequiresSignedRenewalAndRejectsRawLeaseAdvance
businessV2SentDeadlineAfterOriginalExpiryAndCandidateAdoptionKeepsOldInflightRequest
businessV2SentDeadlineHttpUsesActualMtlsAndNeverAcceptsExtensionOrSend
businessV2SentDeadlineQueryObservation
businessCurrentV2RetirementKeepsOriginalRecoveryAndCleanupOnActualMtls
businessCurrentV1RetirementKeepsOriginalRecoveryAndSecurityCleanupOnActualMtls
businessCurrentAuthorityRetirementRejectsActivationAndDispatchWithoutChangingOriginalFacts
businessLifecycleProductionAuthorityRejectsNewAuthenticatedRequestsAfterStop
businessRegistrationSourcePreservesCallerPlannerAndExactCredentialScope
businessAtomicAdmissionCommitsProofCountActivationAndSingleOpportunity
businessAtomicAdmissionCandidateAdoptsAndWithdrawsOldKeyInOneCommit
businessAtomicAdmissionBeforeCommitQualificationFailureRollsBackCountActivationAndSend'''.splitlines()
s=(root/'management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/gateway/NativeTurnActivationIT.java').read_text()
for n in methods:assert len(re.findall(r'void '+n+r'\(',s))==1,n
files=[p for p in json.loads((out/'allowed.json').read_text()) if p.endswith('.java')];files+=['management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/gateway/'+n+'.java' for n in ['HistoricalNativeBusinessRequestScopeFixture','LegacyAdmissionScopeRetirementTest']];assert len(files)==9
seal={p:hashlib.sha256((root/p).read_bytes()).hexdigest() for p in files};(out/(roundname+'-source-seal.json')).write_text(json.dumps(seal,indent=2)+'\n');(out/(roundname+'-selected-methods.json')).write_text(json.dumps(methods,indent=2)+'\n')
cmd=['./mvnw','-o','-B','-ntp','-Pdev,gen,integration-tests','-pl','ruoyi-admin','-am','-Dtest=LegacyAdmissionScopeRetirementTest','-Dsurefire.failIfNoSpecifiedTests=false','-Dit.test=NativeTurnActivationIT#'+'+'.join(methods)+',NativeManagementPublicHttpIT','-Ddaswork.native.public-http=true','-Ddaswork.native.public-http.image=daswork/litellm-native-policy:mig09-private-statistics-20261102','-Ddaswork.native.expected-image-id=sha256:8ee75635f962655bb0487b97627b9b33bf8f70750ed199c7ab02869c473c1a53','-Dfailsafe.failIfNoSpecifiedTests=false','verify']
shutil.copy2(__file__,out/'runners'/Path(__file__).name);sys.exit(subprocess.call([sys.executable,'/tmp/litellm-admission-scope-retirement-check.py',roundname,*cmd]))
