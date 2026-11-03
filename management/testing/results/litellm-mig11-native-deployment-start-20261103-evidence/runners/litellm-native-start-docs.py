from pathlib import Path
import json
import shutil

root = Path('/Users/nallylin/Documents/code/dasCowork')
stem = 'litellm-mig11-native-deployment-start-20261103'
out = root / 'management/testing/results' / (stem + '-evidence')
rounds = [json.loads((out / f'native-round{i}/result.json').read_text()) for i in (1, 2, 3)]
assert [r['state'] for r in rounds] == ['FAILED', 'FAILED', 'PASSED']
assert len(rounds[2]['checkpoints']) == 10
assert all(r['cleanupExitCode'] == 0 and not any(r['preservation'][n] for n in
    ['missingOriginal', 'changedOriginal', 'ownedContainersRemaining', 'newContainersRemaining']) for r in rounds)
assert all(not r['preservation'][n] for r in rounds[1:]
           for n in ['ownedNetworksRemaining', 'ownedVolumesRemaining'])

def replace(path, old, new):
    p = root / path
    value = p.read_text()
    assert value.count(old) == 1, path
    p.write_text(value.replace(old, new))

record = root / 'docs/specs/litellm-mig11-native-deployment-start-development-20261103.md'
assert not record.exists()
record.write_text('''# MIG-11 原生部署实际启动增量

日期：2026-11-03。当前结论：**隔离启动验证入口已交付，第三轮同次选定场景通过；共享部署切换、MIG-11 整包和正式验收未完成。**

## 范围与交付

按[业务审查](litellm-integration-business-logic-review-20261028.md)、[现行范围](litellm-native-current-scope.md)、[实施计划](litellm-a04-implementation-plan.md)及[旧链退出方案](litellm-legacy-exit-plan-20261030.md)继续，承接[前批部署接线](litellm-mig11-native-deployment-wiring-development-20261103.md)。前批只完成配置/构建检查，本批补实际启动和选定通道验证；没有修改已确认业务规则、生产源码、Compose、profile 或 JAR。

新增可显式运行的[隔离验证脚本](../../management/testing/native-deployment-smoke.py)。它复用真实 `enterprise-native-compose.sh` 和两份生产 Compose，以额外测试覆盖指定唯一项目、带本批标签的网络/卷、回环随机端口、全新 PG/Redis 和证书。原生 schema 仅在本轮全新测试数据库中初始化，不执行生产迁移。生产已有数据库与已应用 SQL 不改写，不切换共享部署。

脚本要求本机已有的原生/JRE 镜像及各自完整镜像 ID，关闭拉取/构建。后端用精确 JRE 镜像直接启动只读挂载的现有 JAR，未验证 Dockerfile 重新构建；JAR profile 与当前源码逐字节相同。原生使用当前镜像实际 policy factory/ENTRYPOINT、HTTPS 和 `LITELLM_SESSION_ADMISSION_V1`，没有换成假服务器或模拟许可。

测试使用一日有效 CA、双向证书及独立 Java bundle；原生仅挂载自身所需证书/配置，无法读取 Java 控制端私钥及环境文件。fleet/trust/route/channel 文件是本轮独立声明的测试配置，引用实际镜像/容器 ID；未导入 host/PID/入口采集观察，不能作为完整部署证明或模型资格。测试网络为独立普通 bridge，不声称阻断外网；模型列表为空，Provider 地址为测试域名，不启用模型或发送推理。

新增文件仅为测试入口、记录和报告，没有新增生产 API、表、状态、后台任务、服务或模型客户端。必要的测试覆盖用于在不替换现有部署的条件下核实真实装配，已有负责层继续执行证书、摘要、身份及会话检查。

## 本机验收与分轮失败

原始证据：[目录](../../management/testing/results/litellm-mig11-native-deployment-start-20261103-evidence/)。结构化结果：[报告](../../management/testing/results/litellm-mig11-native-deployment-start-20261103.json)。三轮均已观察到进程终态，不拼接各轮结果。

| 轮次 | 观察结果 | 原因及边界 |
| --- | --- | --- |
| 第 1 轮 | 失败，仅完成独立配置解析 | 本机 Docker 的 internal 网络没有实际发布主机端口，脚本读取空端口数组失败；原脚本、失败及日志保留。随后独立 Redis 探针确认 internal 与普通 bridge 的差异，探针资源清理完成 |
| 第 2 轮 | 失败，实际原生及 Java profile 已启动 | 测试把原生加密落库值与提交明文直接比较；既有原生实现及集成测试均明确其加密保存，属于本批测试断言错误。原失败保留，未修改生产加密或凭据合同 |
| 第 3 轮 | 同次选定场景通过，10 个检查点，进程退出 0 | 修正为原生容器内用其自带解密函数比对，只输出布尔结果；此轮独立完成下列全部检查，不累加前轮数量 |

第三轮同次观察：

- 生产 Compose 入口实际解析到 `management,enterprise,enterprise-native`，固定原生服务及完整 JAR 均启动并响应；当前 JAR SHA256 为 `c101c277e78f2bd408ebced345fd53a518451b748bee933bd14ba00ebb4824c1`。
- Java 公共初始化、Web 登录、Provider 创建及原生凭据保存/现状查询实际成功；原生数据库保存密文，容器内解密与本轮提交值一致。公共元数据仍为 `PRESENT`、`submittedValueConfirmed=false`，测试没有改变公开确认语义，也不输出明文或密文。
- 物理 mTLS 已登记 worker 的未知 Key 返回 403 `SESSION_KEY_NOT_ACTIVE`；同 CA 未登记客户端返回 401 `SERVICE_IDENTITY_UNTRUSTED`。普通 HTTP 返回 403 `SERVICE_CHANNEL_REQUIRED`，无客户端证书在 TLS 阶段拒绝。
- 实际原生容器使用自身配置的证书、CA、Java 服务端 pin、`MtlsControlClient` 和当前 `SessionAdmission`，未知会话检查拒绝；它是负向通道验证，未执行模型推理或正常 Key 准入。
- 没有许可环境注入或许可 mock；有效输入的 `/organization/new` 返回真实 403 企业许可拒绝。原生 Key 和 Java 会话 Key 均为 0，模型及付费调用为 0。

本轮使用的镜像、运行中容器身份/入口/端口、各检查结果及清理保留在同一目录。三轮各自退出后均保持原有 28 个容器、8 个运行实例的身份、镜像、状态及主机端口。三轮清理命令均成功；第一轮仅记录容器残留数，第二、三轮另记录网络/卷，最终独立核对全部本批标签资源无残留。

文档收口脚本首次因第一轮旧格式缺少网络残留字段而在写文档前报错，原脚本及错误保留；修正为逐轮按实际存在的字段核对，并以最终独立检查补齐当前残留核对，不向原轮次填造字段。

未重跑前批未受影响的 Spring/Compose 配置测试、后端编译或前端/Desktop 测试。最终核对脚本语法、源文件/JAR 摘要、文档链接、差异、开批 12108 个文件及 index/staged/HEAD；旧证据、SQL、桌面及 app-server 保留结果见结构化报告和封存清单。

## 用户仍不能完成的操作、阻碍与下一步

本批解决“只有配置检查，没有实际启动证据”的缺口。当前共享企业服务未切换，不能由本批结果认定员工正常登录发 Key、启用模型、正式推理、预算/CNY 或迁移整体可用；10 个检查点也不等于 10 项独立测试或完整新链通过。

正式环境仍缺有效企业许可、真实 CNY 定价/预算验收、实际部署输入与当前 host/PID/入口采集导入，以及 Java/Main/Hook/helper 完整正常和故障矩阵。已有合成模型/模拟许可的旧批次不能替代。本期不增设许可替代能力、不重置累计付费上限，必要未知结果查询、安全撤销/清理及 SQL 兼容继续保留。

下一步优先核对其余实施包在当前新链下的入口与故障缺口，继续不依赖正式许可的已授权开发；实际部署材料具备后，在独立环境完成正常会话、授权预算及协调切换验收。当前单 worker/字面 IPv4 证明边界保持，多实例另验。
''')

replace('docs/specs/litellm-native-current-scope.md',
    '含 MIG-11 可选原生部署接线及旧准入准备退出增量',
    '含 MIG-11 原生部署实际启动、可选接线及旧准入准备退出增量')
replace('docs/specs/litellm-native-current-scope.md',
    '本批 [MIG-11 企业后端原生部署接线](litellm-mig11-native-deployment-wiring-development-20261103.md)交付可选 Spring profile 和 Compose 入口，连接运维已部署服务，复用既有校验、交付 Redis 与部署文件合同。4 项 Spring 配置测试及最终 19 项 Compose 检查通过；未启动服务或执行共享切换，实际许可/CNY、部署证明内容、完整新链及正式验收仍开放。',
    '最新 [MIG-11 原生部署实际启动](litellm-mig11-native-deployment-start-development-20261103.md)交付独立测试入口，复用前批可选 profile/Compose 和现有 JAR，第三轮同次通过实际启动、凭据加密落库核对、物理 mTLS 及未知会话拒绝；前两轮测试错误保留。未模拟许可、未调用模型，测试资源已清理，共享部署未切换；正常会话发 Key、实际许可/CNY、完整部署证明、新链及正式验收仍开放。前批[部署接线](litellm-mig11-native-deployment-wiring-development-20261103.md)的 4 项 Spring 配置测试和最终 19 项 Compose 检查保留原范围，不重复计数。')
replace('docs/specs/litellm-legacy-exit-plan-20261030.md',
    '2026-11-03 部署接线进度：[本批](litellm-mig11-native-deployment-wiring-development-20261103.md)新增企业后端的可选原生 profile/Compose 入口，固定新会话准入合同并传入现有 mTLS、管理凭据及受信部署文件配置。本机只完成配置和构建核对，未启停共享部署；不证明存量退出、SQL 依赖解除或协调切换完成，原结果查询、UNKNOWN 和安全清理继续保留。',
    '2026-11-03 当前部署进度：[实际启动增量](litellm-mig11-native-deployment-start-development-20261103.md)复用[前批可选接线](litellm-mig11-native-deployment-wiring-development-20261103.md)，第三轮在独立项目同次完成真实 Java/原生启动、凭据及 mTLS/未知会话拒绝，前两轮失败保留；没有模拟许可或模型调用，共享部署未切换。测试声明文件未替代当前 host/PID/入口采集证明，不证明存量退出、SQL 依赖解除、正常推理或协调切换完成，原结果查询、UNKNOWN 和安全清理继续保留。')
replace('docs/specs/litellm-a04-implementation-plan.md',
    '新增可选企业后端原生 profile/Compose 接线，见[部署接线增量](litellm-mig11-native-deployment-wiring-development-20261103.md)，只完成配置验收、未切换实际部署；',
    '已交付可选企业后端原生 profile/Compose [接线](litellm-mig11-native-deployment-wiring-development-20261103.md)及[隔离实际启动验证](litellm-mig11-native-deployment-start-development-20261103.md)，第三轮同次核对启动、凭据及物理 mTLS/未知会话拒绝，未切换共享部署，正常会话及正式新链仍待验；')
plan = root / 'docs/specs/litellm-a04-implementation-plan.md'
plan.write_text(plan.read_text() + '\n2026-11-03 MIG-11 原生部署实际启动：新增独立可复跑测试入口，复用前批生产 Compose/profile 和现有 JAR。第一轮因本机 internal 网络端口发布失败，第二轮因误将密文与明文比较失败，均保留；第三轮同次选定场景通过（10 个检查点）：实际 Java/原生启动、凭据加密落库及原生解密一致、mTLS 身份区分/无证书拒绝、原生当前会话客户端拒绝未知 Key。真实无许可企业接口 403，零 Key、零模型/付费调用；原 28/8 容器保持且无测试残留。未验证正常 Key、完整 host/PID/入口证明或共享切换，正式许可/CNY、完整新链和整包仍待验，见[本批记录](litellm-mig11-native-deployment-start-development-20261103.md)。\n')

runbook = root / 'management/docs/enterprise-native-deployment.md'
runbook.write_text(runbook.read_text() + '''
## 隔离启动验证

已有本机镜像和打包 JAR 时，可使用[测试入口](../testing/native-deployment-smoke.py)核对实际 profile 启动、凭据通道及物理 mTLS/未知会话拒绝。它在唯一测试项目中追加覆盖，不替换共享后端；初始化的原生 schema 仅属于全新测试库，不能用于生产迁移。需要 Docker、Python 3、openssl 和已安装的 Compose；不拉取/构建镜像。默认 JAR 为 `backend/ruoyi-admin/target/ruoyi-admin.jar`，其内 profile 必须与当前源码一致。

在仓库根目录执行，镜像名称和完整 ID 均填写本机已核实的值，输出目录必须不存在：

```sh
python3 management/testing/native-deployment-smoke.py --run \\
  --native-image "$NATIVE_SMOKE_IMAGE" --native-image-id "$NATIVE_SMOKE_IMAGE_ID" \\
  --java-image "$JAVA_SMOKE_IMAGE" --java-image-id "$JAVA_SMOKE_IMAGE_ID" \\
  --output-dir /tmp/全新隔离启动结果目录
```

测试使用临时证书、声明文件及合成凭据，没有许可 mock、模型或付费请求。普通独立 bridge 不代表外网阻断；退出前按标签核对并清理自身容器/网络/卷，检查原有容器身份及状态。失败记录保留，不覆盖旧轮次；清理失败时保留临时目录供所属资源清理。成功只证明该测试范围，不能把测试声明文件当作完整部署证明，不能替代正常会话、实际许可/CNY 或正式切换。[本机分轮结果](../../docs/specs/litellm-mig11-native-deployment-start-development-20261103.md)与[测试说明](../testing/README.md)记录适用范围。
''')
readme = root / 'management/testing/README.md'
value = readme.read_text()
assert value.startswith('# 管理端自动化测试\n\n')
readme.write_text(value.replace('# 管理端自动化测试\n\n', '''# 管理端自动化测试

2026-11-03 MIG-11 原生部署实际启动：[开发及三阶段记录](../../docs/specs/litellm-mig11-native-deployment-start-development-20261103.md)、[逐轮结果](results/litellm-mig11-native-deployment-start-20261103.json)。新增显式 `python3 management/testing/native-deployment-smoke.py --run`（仓库根目录），完整参数及依赖见[部署说明](../docs/enterprise-native-deployment.md#隔离启动验证)。复用真实 Compose/profile、现有 JAR 和固定镜像，在唯一测试项目实际启动；第三轮同次选定场景通过，10 个检查点不计为 10 项独立测试。前两轮 internal 网络端口与密文断言失败保留，零许可模拟、零模型/付费调用；原 28 个容器/8 运行保持，测试容器/网络/卷无残留。未验证正常 Key/推理、完整部署证明或共享切换，不计正式验收，不重复前批未受影响的配置、前端和 Desktop 测试。

''', 1))

report = {'schemaVersion': 1, 'date': '2026-11-03', 'package': 'MIG-11',
    'increment': 'Isolated actual enterprise-native Compose startup and selected control-path smoke',
    'currentConclusion': 'DELIVERED_SELECTED_LOCAL_ROUND3_PASSED_PACKAGE_AND_FORMAL_INCOMPLETE',
    'development': {'status': 'DELIVERED', 'runner': 'management/testing/native-deployment-smoke.py',
        'productionCodeOrConfigurationChanged': False, 'productionArtifactsRebuilt': False,
        'newApiTableStateWorkerServiceOrModelClient': False,
        'actualProductionComposeEntryPointAndProfile': True,
        'additionalTestOverlay': True, 'backendStartup': 'pinned existing JRE image + existing read-only JAR',
        'nativeSchemaInitialization': 'fresh test-owned database only',
        'fleetDocuments': 'isolated declared test configuration; no host/PID/direct-ingress observations imported'},
    'localAcceptance': {'status': 'PASSED_SELECTED_ROUND3_WITH_RETAINED_PRIOR_FAILURES',
        'rounds': [{'round': i, 'terminalExitCodeObserved': 0 if i == 3 else 1,
                    'evidence': f'native-round{i}/result.json', 'result': value}
                   for i, value in enumerate(rounds, 1)],
        'round1Failure': 'internal network actual host-port binding absent; independent diagnostic retained',
        'round2Failure': 'test incorrectly compared encrypted DB material with submitted plaintext; production unchanged',
        'finalScenario': 'all 10 checkpoints in native-round3; not a sum across rounds or 10 independent tests',
        'knownSecretComparison': 'native built-in decrypt in container; stdin only; only boolean proof retained',
        'publicCredentialConfirmationSemanticsUnchanged': True,
        'licenceMock': False, 'modelOrPaidCalls': 0, 'nativeAndSessionKeysCreated': 0,
        'unaffectedTestsNotRerun': ['prior Spring/Compose config tests', 'backend compile/package', 'frontend', 'Desktop'],
        'networkPortDiagnostic': 'network-port-diagnostic.json',
        'sourceAndJarProof': 'pre-closure-source-and-jar-proof.json'},
    'formalAcceptance': {'status': 'NOT_RUN', 'packageCompleted': False, 'sharedDeploymentSwitched': False,
        'fullSessionInferenceVerified': False, 'actualFleetAttestationImported': False,
        'remaining': ['valid enterprise licence', 'verified real CNY pricing and native budgets',
                      'current operator-owned fleet/host/PID/direct-ingress observations and worker channels',
                      'normal key issue/delivery and model inference in coordinated Java/Main/Hook/helper deployment',
                      'full normal and failure matrix, old objects/UNKNOWN cleanup and SQL compatibility',
                      'applicable multi-instance and Desktop release gates']},
    'remainingUserOperations': 'Shared deployment is unchanged; this result does not qualify normal enterprise key issue/inference or a full migration.',
    'next': 'Continue independent current-chain implementation gaps; perform qualified normal-chain and coordinated switch acceptance when real deployment inputs exist.',
    'evidenceDirectory': 'management/testing/results/' + stem + '-evidence',
    'record': str(record.relative_to(root)), 'closure': 'PENDING'}
path = root / 'management/testing/results' / (stem + '.json')
assert not path.exists()
path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
shutil.copy2(__file__, out / 'runners' / Path(__file__).name)
print('Created record/report from three observed terminal rounds; updated five allowed documents')
