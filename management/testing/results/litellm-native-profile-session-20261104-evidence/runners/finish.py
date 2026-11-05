from pathlib import Path
import hashlib
import json
import os
import re
import subprocess

root = Path(__file__).resolve().parents[5]
out = root / 'management/testing/results/litellm-native-profile-session-20261104-evidence'
scope = out / 'native_profile'
sha = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()
initial = json.loads((out / 'initial-worktree.json').read_text())
declared = [
    'management/frontend/tests/e2e/desktop-native-session.spec.ts',
    'management/frontend/tests/fixtures/native-management.ts',
    'management/frontend/tests/fixtures/native-session.ts',
    'docs/specs/litellm-native-current-scope.md',
    'docs/specs/litellm-a04-implementation-plan.md',
    'docs/specs/litellm-legacy-exit-plan-20261030.md',
    'management/testing/README.md',
]
missing = [name for name in initial['files'] if not (root / name).is_file()]
changed = [name for name, digest in initial['files'].items()
           if (root / name).is_file() and sha(root / name) != digest]
assert not missing
assert sorted(changed) == sorted(set(declared).intersection(initial['files']))
assert subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root, text=True).strip() == initial['head']
assert hashlib.sha256(subprocess.check_output(['git', 'ls-files', '--stage', '-z'], cwd=root)).hexdigest() == initial['stagedEntriesSha256']

def save(name, value):
    (out / name).write_text(json.dumps(value, indent=2, ensure_ascii=False) + '\n')

save('worktree-preservation-check.json', {
    'initialDirtyAndUntrackedFileCount': len(initial['files']),
    'headUnchanged': True, 'stagedEntriesUnchanged': True,
    'missingInitialFiles': missing, 'changedInitialFiles': changed,
    'previouslyCleanTrackedFilesChangedInThisBatch': sorted(set(declared) - set(initial['files'])),
    'allOtherInitialFilesUnchanged': True, 'noResetCleanStageOrCommit': True,
})
seal = json.loads((scope / 'seal-before-native-round3.json').read_text())
differences = {kind: [name for name, digest in seal[kind].items()
                     if not (root / name).is_file() or sha(root / name) != digest]
               for kind in ['sources', 'artifacts']}
assert differences == {'sources': [], 'artifacts': []}
save('actual-build-preservation-check.json', {
    'sourceCount': len(seal['sources']), 'artifactCount': len(seal['artifacts']),
    'changed': differences, 'allUnchanged': True, 'productionSourcesAndArtifactsUnchanged': True,
})
proof_path = next((scope / 'native-round3').rglob('native-session-chain-proof.json'))
proof = json.loads(proof_path.read_text())
assert not proof['positiveInferenceAccepted'] and len(proof['checkpoints']) == 5
rounds = []
for number in [1, 2, 3]:
    stem = f'native-round{number}'
    metadata = json.loads((scope / (stem + '-meta.json')).read_text())
    assert metadata['state'] == 'FINISHED' and metadata['exitCode'] == 1
    docker = json.loads((scope / (stem + '-docker-preservation-check.json')).read_text())
    assert docker['originalIdsImagesStatesAndPortsUnchanged']
    assert not any(docker['ownedResourcesRemaining'].values())
    original = json.loads((scope / f'seal-before-native-round{number}.json').read_text())
    rounds.append({
        'round': number, 'result': 'FAILED', 'elapsedSeconds': metadata['elapsedSeconds'],
        'exitCode': metadata['exitCode'], 'checkpointCount': 5 if number == 3 else 0,
        'sourceCount': len(original['sources']), 'artifactCount': len(original['artifacts']),
        'failure': {
            1: 'PostgreSQL bootstrap migration not finished; identity table absent',
            2: 'PostgreSQL temporary bootstrap server shutting down',
            3: 'Desktop bootstrap CONFIGURATION_READ unavailable; chat and logout not reached',
        }[number],
        'metadata': str((scope / (stem + '-meta.json')).relative_to(root)),
        'log': str((scope / (stem + '.log')).relative_to(root)),
        'dockerPreservation': str((scope / (stem + '-docker-preservation-check.json')).relative_to(root)),
    })
assert json.loads((scope / 'native-round3-runtime-verification-meta.json').read_text())['exitCode'] == 0
assert (out / 'typecheck-round3.exit').read_text().strip() == '0'
assert (out / 'lint-round3.exit').read_text().strip() == '0'
check = subprocess.run(['git', 'diff', '--check', '--', *declared], cwd=root, capture_output=True, text=True)
(out / 'diff-check.log').write_text(check.stdout + check.stderr)
assert check.returncode == 0

report = {
    'date': '2026-11-04',
    'scope': 'MIG-11 actual production Compose/profile normal Desktop session and logout; isolated local synthetic licence/upstream',
    'developmentDelivery': 'TEST_HARNESS_DELIVERED; strict TLS and PostgreSQL bootstrap fixture conditions corrected; no production fix applied',
    'localAcceptance': 'FAILED; round 3 reached five checkpoints, normal chat/logout whole group not passed',
    'formalAcceptance': 'NOT_RUN', 'paidSupplierCalls': 0, 'rounds': rounds,
    'checkpoints': proof['checkpoints'],
    'thirdRound': {
        **{key: proof.get(key) for key in [
            'primaryFailure', 'nativeDesktopDiagnostics', 'inferenceAuthObservations',
            'appServerProcessesExited', 'appServerProcessesRemaining',
            'nativeAuthObservations', 'nativeAuthCorrelation',
        ]},
        'bootstrapHttpStatusAndErrorCodeCaptured': False,
        'productionProfileActualContainerEnvironmentReadNotReached': True,
        'proof': str(proof_path.relative_to(root)),
    },
    'configurationFinding': {
        'property': 'enterprise.ai.native-credential.gateway-service-id',
        'productionProfileAndPackagedJarMissing': True, 'staticDefaultBlankRejected': True,
        'productionFixApplied': False, 'humanApprovalPending': True,
        'audit': str((out / 'production-profile-contract-audit.json').relative_to(root)),
        'proposedPatch': str((out / 'proposed-gateway-service-id-wiring.patch').relative_to(root)),
    },
    'verification': {
        'testTypecheck': 0, 'targetedLint': 0, 'diffCheck': 0,
        'runtimeBuildVerificationExitCode': 0,
        'sourceCount': len(seal['sources']), 'artifactCount': len(seal['artifacts']),
        'allSelectedSourcesAndArtifactsUnchanged': True, 'packagedProfileMatchesCurrentSource': True,
        'allOriginalDirtyAndUntrackedFilesPreservedExceptDeclaredEdits': True,
        'stagedEntriesUnchanged': True, 'headUnchanged': True,
        'fullDesktopBaselineRepeated': False,
        'previousFullBaselineStillFailedWithSeparateTargetedPasses': True,
    },
    'limits': {
        'licenceAndProvider': 'explicit test-only synthetic',
        'productionDockerfilesBuilt': False, 'signedHostPidAndIngressFactsImported': False,
        'sharedDeploymentSwitched': False, 'normalChatPassed': False,
        'logoutAndOriginalKeyCleanupPassed': False,
        'legacyTablesPostChatZeroWriteAssertionsExecuted': False,
        'historicalInitialHttp400ReproducedOrResolved': False,
    },
    'remainingBlockers': [
        'new production gateway-service-id wiring awaiting confirmation',
        'budget failed/systemError terminal closure awaiting confirmation',
        'managed credential DELETE whitelist awaiting confirmation',
        'enterprise web_search scope awaiting confirmation',
        'formal licence/CNY/deployment evidence, old state/SQL responsibility retirement and remaining implementation packages',
    ],
}
result = root / 'management/testing/results/litellm-native-profile-session-20261104.json'
result.write_text(json.dumps(report, indent=2, ensure_ascii=False) + '\n')
doc = root / 'docs/specs/litellm-mig11-profile-session-development-20261104.md'
(out / 'README.md').write_text(f'''# 2026-11-04 生产 profile 正常会话联验证据

当前结论：测试夹具已交付，三轮实际整组均失败；第三轮完成前 5 检查点，聊天/注销未通过，正式未验。生产配置缺口修复等待用户确认，补丁尚未应用。保留原失败，不拼接轮次。

- [三阶段开发记录]({os.path.relpath(doc, out)})
- [逐轮机器结论](../litellm-native-profile-session-20261104.json)
- [第 1 轮原日志](native_profile/native-round1.log)、[元数据](native_profile/native-round1-meta.json)、[资源核对](native_profile/native-round1-docker-preservation-check.json)
- [第 2 轮原日志](native_profile/native-round2.log)、[元数据](native_profile/native-round2-meta.json)、[资源核对](native_profile/native-round2-docker-preservation-check.json)
- [第 3 轮原日志](native_profile/native-round3.log)、[元数据](native_profile/native-round3-meta.json)、[资源核对](native_profile/native-round3-docker-preservation-check.json)
- [实际运行构建核对](native_profile/runtime-build-verification-native-round3.json)、[源码/构建保持](actual-build-preservation-check.json)、[JAR 内 profile](packaged-production-profile-check.json)
- [配置合同核对](production-profile-contract-audit.json)、[最小接线提案，未应用](proposed-gateway-service-id-wiring.patch)
- [原工作区快照](initial-worktree.json)、[暂存与原文件保持](worktree-preservation-check.json)
- [类型检查](typecheck-round3.log)及[退出码](typecheck-round3.exit)、[定向 lint](lint-round3.log)及[退出码](lint-round3.exit)、[差异检查](diff-check.log)

每轮 `sources-native-roundN/` 和 `seal-before-native-roundN.json` 保留当轮源码、装配文件、runner 与摘要。第 1 轮封存尚未扩展数据库迁移/完整测试装配文件；第 2/3 轮明确扩展，不能冒称三轮同一清单。第 3 轮输出目录的 `native-session-chain-proof.json` 保留实际失败阶段、协议/认证关联及进程退出证据。

许可和供应商均为测试合成，固定 OpenSSL 3.6.2 严格 TLS；没有生产 Dockerfile 构建、完整签名 host/PID/入口采集导入、共享部署切换或付费调用。初始与最终 Docker 核对分别对应各自轮次。
''')

checked = []
for path in [doc, out / 'README.md']:
    for target in re.findall(r'\[[^\]]*\]\(([^)]+)\)', path.read_text()):
        assert not target.startswith(('http:', 'https:'))
        assert (path.parent / target.split('#')[0]).is_file(), (path, target)
        checked.append({'file': str(path.relative_to(root)), 'target': target})
for name in declared:
    path = root / name
    if path.suffix == '.md':
        for line in path.read_text().splitlines():
            if 'MIG-11 当前正常会话联验' in line:
                for target in re.findall(r'\[[^\]]*\]\(([^)]+)\)', line):
                    assert (path.parent / target.split('#')[0]).is_file(), (path, target)
                    checked.append({'file': name, 'target': target})
save('link-check.json', {'scope': 'new record/index and changed current-entry links only', 'checked': checked, 'missing': []})
new_files = [root / 'management/frontend/tests/fixtures/native-profile-deployment.ts',
             root / 'management/testing/compose.native-profile-session.yml', doc, out / 'README.md']
assert all(all(line == line.rstrip() for line in path.read_text().splitlines()) for path in new_files)
print(json.dumps({'rounds': [(r['round'], r['elapsedSeconds'], r['sourceCount']) for r in rounds],
                  'initialFiles': len(initial['files']), 'changedInitialFiles': len(changed),
                  'sourceCount': len(seal['sources']), 'artifactCount': len(seal['artifacts']),
                  'linksChecked': len(checked)}))
