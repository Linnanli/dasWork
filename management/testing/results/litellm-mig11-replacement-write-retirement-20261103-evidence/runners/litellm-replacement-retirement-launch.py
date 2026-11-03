from pathlib import Path
import json,hashlib,subprocess,sys,shutil,re
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig11-replacement-write-retirement-20261103-evidence';round='backend-round1'
methods='''businessSignedReplacementRenewsAndPreparesAtomicallyWithoutChangingOriginalFacts
businessSignedReplacementReplayedSignatureAndGetCannotRenewAgain
businessSignedReplacementConcurrentSameSignatureHasOneRenewal
businessSignedReplacementConcurrentDifferentIntentsDoNotRenewTwice
businessSignedReplacementInvalidSignatureCannotConsumeOrRenew
businessSignedReplacementPreparedGenerationCannotRenew
businessSignedReplacementAuditFailureRollsBackLeaseCandidateReceiptAndConsumption
businessSignedReplacementSqlCannotConsumeWithoutReceiptOrRewriteHistory
businessSignedReplacementExpiredOriginalChallengeCannotBeRefreshedOrConsumed
businessReplacementKeyIssuesAndClaimsOnceWithoutAdoptionOrOldRevocation
businessReplacementKeyGenericIssueAndSqlRemainClosedWithoutSeparateConsent
businessReplacementKeyReplayAndFreshIntentCannotCreateOrClaimTwice
businessReplacementKeyConcurrentDifferentIssueSignaturesHaveOneNativeSend
businessReplacementKeyClaimOutputFailureConsumesAndRevokesOnlyCandidate
businessReplacementKeyLostCreateReplyNeverResendsOrRecoversMaterial
businessReplacementKeyCurrentWithdrawalRejectsWithoutNativeSend
businessReplacementKeyStaleVersionOrSequenceCannotAuthorizeNativeSend
businessReplacementKeyAuditFailureAndLateWithdrawalRollBackConsent
businessReplacementKeyLateWithdrawalDuringNativeCreateCannotDeliver
businessReplacementKeySqlCannotForgeReceiptOrReopenConsumedAction
businessReplacementCleanupSignedActionDeletesOnlyAdoptedCandidateAndKeepsInFlight
businessReplacementCleanupDeleteWithoutAcknowledgmentStaysPendingAndGetDoesNotRetry
businessReplacementCleanupUnavailableNativeRuntimeDoesNotUndoCommittedRevocation
businessReplacementCleanupWrongSignatureCannotConsumeOrWithdraw
businessReplacementCleanupUnknownOrNonActionSourceRetainsOriginalRefusal
businessReplacementCleanupCommitFailureRollsBackReceiptRevocationAndSignature
businessReplacementCleanupConcurrentSameSignatureHasOneCommandAndDelete
businessReplacementCleanupFreshLegalOwnerCanCleanOldSessionCandidate
businessReplacementCleanupSqlCannotRetargetCandidateConsentToOriginalKey
businessReplacementCleanupSurvivesBusinessWithdrawal
businessCurrentV1RetirementKeepsOriginalRecoveryAndSecurityCleanupOnActualMtls
businessCurrentV2RetirementKeepsOriginalRecoveryAndCleanupOnActualMtls
businessCurrentReplacementRetirementKeepsBothOriginalQueriesWithoutWritesOrNativeSends'''.splitlines()
testsource=(root/'management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/gateway/NativeTurnActivationIT.java').read_text()
for method in methods:assert len(re.findall(r'void '+method+r'\(',testsource))==1,method
files=[p for p in json.loads((out/'allowed.json').read_text()) if p.endswith('.java')]
t=root/'management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise'
files+=sorted(str(p.relative_to(root)) for p in t.rglob('*.java') if p.name in ['HistoricalNativeCredentialReplacementIntentFixture.java','HistoricalDesktopCredentialReplacementServiceFixture.java','HistoricalDesktopReplacementKeyServiceFixture.java','HistoricalDesktopCredentialReplacementControllerFixture.java','HistoricalDesktopReplacementKeyControllerFixture.java','LegacyReplacementWriteRetirementTest.java'])
assert len(files)==15
seal={p:hashlib.sha256((root/p).read_bytes()).hexdigest() if (root/p).exists() else None for p in files}
(out/(round+'-source-seal.json')).write_text(json.dumps(seal,indent=2)+'\n');(out/(round+'-selected-methods.json')).write_text(json.dumps(methods,indent=2)+'\n')
cmd=['./mvnw','-o','-B','-ntp','-Pdev,gen,integration-tests','-pl','ruoyi-admin','-am','-Dtest=LegacyReplacementWriteRetirementTest,NativeRequestFixtureIsolationTest','-Dsurefire.failIfNoSpecifiedTests=false','-Dit.test=NativeTurnActivationIT#'+'+'.join(methods)+',NativeManagementPublicHttpIT','-Ddaswork.native.public-http=true','-Ddaswork.native.public-http.image=daswork/litellm-native-policy:mig09-private-statistics-20261102','-Ddaswork.native.expected-image-id=sha256:8ee75635f962655bb0487b97627b9b33bf8f70750ed199c7ab02869c473c1a53','-Dfailsafe.failIfNoSpecifiedTests=false','verify']
shutil.copy2(__file__,out/'runners'/Path(__file__).name)
sys.exit(subprocess.call([sys.executable,'/tmp/litellm-replacement-retirement-check.py',round,*cmd]))
