from pathlib import Path
import json,shutil,xml.etree.ElementTree as ET
root=Path('/Users/nallylin/Documents/code/dasCowork');stem='litellm-mig12-git-session-20261103'
out=root/'management/testing/results'/(stem+'-evidence')
record_name='litellm-mig12-git-session-development-20261103.md'
rounds=[]
for number,code in [(1,1),(2,1),(3,0)]:
 meta=json.loads((out/f'native-round{number}-meta.json').read_text());assert meta['state']=='FINISHED' and meta['exitCode']==code
 proofs=list((out/f'native-round{number}').rglob('native-session-chain-proof.json'));assert len(proofs)==1
 proof=json.loads(proofs[0].read_text());junit=ET.parse(out/f'native-round{number}-junit.xml').getroot();cases=junit.findall('.//testcase')
 assert len(cases)==1 and bool(cases[0].find('failure') is not None)==bool(code)
 assert proof['desktopClientsClosed'] and proof['appServerProcessesExited'] and not proof['appServerProcessesRemaining']
 preserve=json.loads((out/f'native-round{number}-docker-preservation-check.json').read_text())
 assert preserve['originalIdsImagesStatesAndPortsUnchanged'] and not any(preserve['ownedResourcesRemaining'].values())
 assert json.loads((out/f'native-round{number}-runtime-verification-meta.json').read_text())['exitCode']==0
 rounds.append({'round':number,'terminalExitCodeObserved':code,'elapsedSeconds':meta['elapsedSeconds'],
  'tests':1,'failures':code,'proof':str(proofs[0].relative_to(out)),'checkpoints':proof['checkpoints'],
  'gitSession':proof['gitSession'],'primaryFailure':proof.get('primaryFailure'),'dockerPreservation':preserve})
final=rounds[-1]['gitSession'];assert final['accepted'] and final['originalQueryStages']==['live','renderer-reload','cold-main-restart']
assert final['originalSessionKeyAndBothDeadlinesPreserved'] and final['legacyExecutionWrites']==0
assert len(rounds[-1]['checkpoints'])==11
checks=[json.loads((out/f'checks-round{n}.json').read_text()) for n in (1,2,3)]
assert json.loads((out/'docker-preservation-check.json').read_text())['status']=='PASSED'
report={'schemaVersion':1,'date':'2026-11-03','package':'MIG-12','relatedRequirements':['L11','MIG-03'],
 'increment':'Actual Desktop Git generation and original-query recovery through the current native session chain',
 'currentConclusion':'TEST_ENTRY_DELIVERED_SELECTED_LOCAL_ROUND3_PASSED_FULL_PACKAGE_AND_FORMAL_INCOMPLETE',
 'development':{'status':'DELIVERED_TEST_ENTRY','fixture':'management/frontend/tests/fixtures/native-git-session.ts',
 'scenario':'GIT_COMMIT_MESSAGE','existingSpec':'management/frontend/tests/e2e/desktop-native-session.spec.ts',
 'productionCodeOrConfigurationChanged':False,'productionArtifactsRebuilt':False,
 'newProductionApiTableStateWorkerServiceOrModelClient':False,'gitWritesOnlyInOwnedTemporaryRepository':True,
 'protectedAppServerChanged':False,'sharedSessionKeyDeletionOnGitArchive':False},
 'localAcceptance':{'status':'PASSED_SELECTED_ROUND3_WITH_RETAINED_PRIOR_FAILURES','rounds':rounds,
 'finalScenario':'one E2E test and 11 checkpoints in native-round3; not a sum across rounds or 11 independent tests',
 'checks':checks,'round1Failure':'original query button absent after renderer reload; original direct read succeeded and dialog disappeared; test only waited for account shell',
 'round2Failure':'test expected active conversation auto-selection after cold Main restart, but selection uses sessionStorage and the persisted conversation remained in sidebar',
 'round2Change':'wait for original chat content restoration after Renderer reload; production and assertions unchanged',
 'round3Change':'explicitly click the persisted original chat in sidebar after cold Main restart; production and assertions unchanged',
 'licenceMock':True,'upstream':'existing loopback synthetic server; actual native authentication/Hook/app-server',
 'paidSupplierCalls':0,'costCny':'0.00','currencyAcceptance':'UNVERIFIED',
 'jarSha256':'c101c277e78f2bd408ebced345fd53a518451b748bee933bd14ba00ebb4824c1',
 'nativeImageId':'sha256:8ee75635f962655bb0487b97627b9b33bf8f70750ed199c7ab02869c473c1a53',
 'runtimeBuildVerification':['runtime-build-verification-native-round1.json','runtime-build-verification-native-round2.json','runtime-build-verification-native-round3.json'],
 'dockerFinalIndependentCheck':json.loads((out/'docker-preservation-check.json').read_text()),
 'unaffectedTestsNotRerun':['production backend unit/integration/compile','management application tests/build','full Desktop baseline/build']},
 'formalAcceptance':{'status':'NOT_RUN','packageCompleted':False,'sharedDeploymentSwitched':False,
 'remaining':['valid enterprise licence and qualified deployment','actual CNY pricing and relevant Git budget-denial cases',
 'current-chain Git cancellation/partial-stream/unknown/failure matrix','multi-instance and full native-chain acceptance']},
 'remainingUserOperations':'Shared deployment remains unchanged; formal enterprise Git/inference availability, CNY, complete Git failures and complete migration remain unqualified.',
 'next':'Extend current-chain Git cancellation/unknown/model-unavailable tests; continue independent implementation gaps and qualified formal deployment acceptance.',
 'evidenceDirectory':str(out.relative_to(root)),'record':'docs/specs/'+record_name}
report_path=root/'management/testing/results'/(stem+'.json');assert not report_path.exists();report_path.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
record='''# MIG-12 当前原生会话链的 Git 生成与原结果恢复

日期：2026-11-03。当前结论：**实际桌面 Git 验证入口已交付，第三轮同次选定场景通过；L11 完整故障、MIG-03/MIG-12 整包及正式验收仍未完成。**

## 开发交付与职责

承接[业务审查](litellm-integration-business-logic-review-20261028.md)、[现行范围](litellm-native-current-scope.md)、[实施计划](litellm-a04-implementation-plan.md)与[旧链退出方案](litellm-legacy-exit-plan-20261030.md)。先核对现有 `ManagedGitCommitMessageService`、`TaskService`、提交弹窗及本地提交服务：Git 已走当前会话入口，原结果只读，完成后归档线程，原会话 Key 继续供聊天使用。本批补真实 Java/LiteLLM/Hook/Electron/固定 app-server 同次验证，没有重写已有生产实现。

在[现有原生桌面联验](../../management/frontend/tests/e2e/desktop-native-session.spec.ts)增加独立 `MANAGEMENT_NATIVE_SESSION_SCENARIO=GIT_COMMIT_MESSAGE`，抽取[Git 场景](../../management/frontend/tests/fixtures/native-git-session.ts)。仅在本轮新建、空目录校验并 realpath 限定的临时 workspace 初始化 Git、配置测试身份、禁用 hooks/签名并提交。隔离继承的 Git 环境及全局配置；源码工作区不暂存、不提交。

测试通过实际页面点击空提交信息的提交按钮，进入 preload/Main → 原生 app-server → LiteLLM 原生认证与会话 Hook → 既有合成上游。随后通过既有白名单读原记录，并在实际弹窗显式查询/填入原结果。没有新增生产 API、表、持久化状态、后台任务或模型客户端；原查询、归档、缓存处理与会话 Key 的责任仍归既有服务。

默认 86400 秒时长不变；对比 Java 会话及原生 Key 的原身份、各自原期限、归属及模型，不要求两个到期值相同。对比信息只留在测试内存，不把凭据或 token 摘要写到报告。当前共享 Key 的 `credentialCleanupState=null` 是本批实际观察，不套用旧 L11 每任务 Key 删除为 CONFIRMED 的假设。

## 本机验收与保留失败

[结构化分轮结果](../../management/testing/results/litellm-mig12-git-session-20261103.json)、[原始证据](../../management/testing/results/litellm-mig12-git-session-20261103-evidence/)及各轮源码/构建封存独立保存。三轮均已观察到进程终态；第三轮是 1 项 E2E、11 个检查点，不累计前两轮，也不将检查点视作独立测试。

| 轮次 | 结果 | 范围与改动 |
| --- | --- | --- |
| 第 1 轮 | 1 项失败，进程退出 1 | 实际登录、聊天、Git 生成/提交/归档及首次原结果查询成功；刷新后的直接读取仍成功，但查询按钮未出现且弹窗已关闭。测试只等待账户外壳；源码规定会话/仓库目标变化时关闭旧弹窗。原失败、当轮源码、JUnit、诊断及清理结果完整保留 |
| 第 2 轮 | 1 项失败，进程退出 1 | 补等待原聊天恢复后，刷新原结果查询通过；随后错误假定 Main 冷启动会自动选中旧聊天而失败。实际原聊天仍在侧栏；`App.tsx` 将当前选择存于 sessionStorage，完整退出会清空 |
| 第 3 轮 | 1 项通过，进程退出 0 | 冷启动后通过侧栏显式打开原聊天再继续原查询。生产代码及全部零副作用断言保持，下列选定组在这一轮同次完成 |

第三轮同次观察：

- 实际业务员工登录、授权模型、默认时长的原生会话 Key 与桌面聊天成功；Git 从实际提交弹窗触发，合成上游恰增加 1 次调用，临时仓库 HEAD 改变、提交主题匹配且工作区干净。
- 原生成记录为 `generated`、`archived=true`；后续新增未提交修改，再分别在当前页面、Renderer 刷新、完整 Main 退出重启后查询同一编号。每次原消息匹配，填入前文本框仍为空，用户明确填入后只变更表单；无新增模型调用、暂存或提交，后续修改保持未提交。
- Git 归档、所有原结果读取及重启后，原 Java 会话和原生 Key 的身份与各自原期限均保持；显式选择模型后的实际聊天再增加 1 次合成调用并成功。六张旧执行/任务/代际/绑定/租约/凭据表均无新记录。
- 三轮实际容器内 JAR 均匹配 `c101c277e78f2bd408ebced345fd53a518451b748bee933bd14ba00ebb4824c1`，67 个管理前端构建文件、固定原生镜像、已安装原生端点/策略及挂载测试入口匹配封存。桌面源码和构建与前批已验证构建一致，未重新构建生产产物。

测试类型与选定文件 lint 最终通过。首次 `pnpm test:typecheck` 启动器无编译子进程及输出，明确 SIGTERM 后退出 143，记为未执行编译；随后直接运行现有本机 `tsc -p tests/tsconfig.json` 成功，调整等待条件、冷启动显式选中对话后分别再跑类型/lint成功。启动器终止记录及空日志保留，不算编译失败或通过。

三轮 Desktop 关闭、app-server 进程退出及 Docker 清理均完成；各轮和最终独立核对原 28 个容器、8 个运行实例的身份/镜像/状态/端口保持，本批标签容器/网络/卷无残留。最终核对开批 12208 个普通文件、index/staged/HEAD、受保护 app-server、已应用 SQL、旧证据、最终源码/构建、文档链接和差异；详见报告收口及 SHA256 清单。未重跑未受影响的生产后端、管理应用或完整 Desktop 基线。

## 正式验收、用户限制与下一步

本批采用既有 native-session 测试 Compose、明确模拟企业许可及回环合成供应商/价格，真实执行上述组件的当前入口和认证/Hook；不与前批无许可生产 profile 的启动负向证据拼成正式正常链。没有模型付费调用，费用 CNY0.00 只说明未发生付费；不证明实际人民币定价或生成文本质量。

共享部署未切换，不能据此验收正式员工 Git/推理、全部预算拒绝、取消/部分 SSE/未知/模型不可用故障、多实例或完整新链。旧 L11 的任务 Key/V2 及网络夹具结果继续保留原日期和环境，不转记为本链通过。

下一步在当前新链扩展 Git 取消、未知原结果及模型不可用等缺口，并继续不依赖正式许可的其他实施包开发；有效许可、真实定价及部署材料具备后再验正式链。普通会话/原 Key、未知零自动重发、安全撤销与必要清理的既定规则保持。
'''
p=root/'docs/specs'/record_name;assert not p.exists();p.write_text(record)
p=root/'docs/specs/litellm-native-current-scope.md';s=p.read_text();s=s.replace('更新：2026-11-03（含 ', '更新：2026-11-03（含 MIG-12 当前会话 Git 选定联验、',1)
insert='最新 [MIG-12 当前会话 Git](litellm-mig12-git-session-development-20261103.md)已补实际桌面验证入口：第三轮 1 项同次通过生成/隔离仓库提交、原编号查询、Renderer 刷新及 Main 冷重启零补发/零再提交、原 Key 和各自期限保持及随后聊天。前两轮刷新弹窗、冷启动自动选中假设失败保留；仅调整测试等待及显式选择原聊天，未改生产。模拟许可/合成上游、零付费，完整 Git 故障、共享部署、实际 CNY 和正式验收仍开放。\n\n'
pos=s.index('最新 [MIG-11');s=s[:pos]+insert+s[pos:];s=s.replace('最新 [MIG-11 原生部署实际启动]', '前批 [MIG-11 原生部署实际启动]',1);p.write_text(s)
p=root/'docs/specs/litellm-a04-implementation-plan.md';s=p.read_text()
old='| L11 | Git 生成复用同一新链 | Main Git 生成/读取/归档已接当前会话入口，未提交 Git | 当前 TaskService/真实 app-server 配合隔离模型通过；实际桌面及 LiteLLM 待验 | 许可/CNY/预算待验 |'
new='| L11 | Git 生成复用同一新链 | Main Git 生成/读取/归档已接当前会话入口；已补[当前会话实际 Git 验证](litellm-mig12-git-session-development-20261103.md) | 第三轮实际 Java/LiteLLM/Hook/Electron/固定 app-server 同次通过隔离仓库生成并提交、原编号查询/刷新/Main 重启零补发及原 Key/原期限保持、随后聊天；前两轮失败保留，完整 Git 故障仍待验 | 许可/CNY/完整预算待验 |'
assert old in s;s=s.replace(old,new)
needle='| MIG-12 集成与交付，L23/S05 |';line=next(line for line in s.splitlines() if line.startswith(needle))
new_line=line.replace('；完整新链、更多故障和正式验收继续开放', '；[当前会话 Git](litellm-mig12-git-session-development-20261103.md)第三轮 1 项实际整组选定入口/原查询/刷新/Main 重启通过，原 Key 与期限保持，前两轮失败保留；完整新链、更多故障和正式验收继续开放');assert new_line!=line;s=s.replace(line,new_line)
s+='\n2026-11-03 MIG-12 当前会话 Git 增量：补独立 `GIT_COMMIT_MESSAGE` 实际验证场景，无生产改动；第三轮 1 项、11 检查点同次通过实际提交弹窗生成/临时仓库提交、原结果显式填入、Renderer 刷新和 Main 重启零推理/零再提交、原会话 Key 及两个原期限保持、随后原 Key 聊天。前两轮刷新弹窗、冷启动自动选中假设失败保持，第三轮完成等待与显式选择；测试类型/lint通过。原 28/8 容器及全部工作区修改保持，本批资源清零；模拟许可/合成上游，不证明正式、CNY、完整 Git 故障或整包，见[本批记录](litellm-mig12-git-session-development-20261103.md)。\n';p.write_text(s)
p=root/'management/testing/README.md';s=p.read_text();first=s.index('\n\n')+2
paragraph='2026-11-03 MIG-12 当前会话 Git：[开发及三阶段记录](../../docs/specs/litellm-mig12-git-session-development-20261103.md)、[逐轮结果](results/litellm-mig12-git-session-20261103.json)。既有 `desktop-native-session.spec.ts` 新增独立 `MANAGEMENT_NATIVE_SESSION_SCENARIO=GIT_COMMIT_MESSAGE`（原生 Browser/Health/Session 开启，其余故障/访问/预算/日历/writer 模式关闭，使用已构建产物及本批固定镜像）。第三轮 1 项、11 检查点同次通过实际 Git 生成/隔离仓库提交、原结果显式填入、刷新/Main 重启零补发/零再提交、原 Key 及期限保持和随后聊天；前两轮刷新弹窗/冷启动假设失败及 pnpm 启动器终止保留，类型/lint最终通过。使用明确模拟许可和合成上游，不替代旧证据、不算正式验收或完整故障矩阵；原 28/8 容器保持，本批标签资源无残留。\n\n'
s=s[:first]+paragraph+s[first:];s=s.replace('2026-10-27 当前结论：L11 本机实现', '2026-10-27 当批结论（旧任务 Key/V2 链路）：L11 本机实现',1);p.write_text(s)
shutil.copy2(__file__,out/'runners'/Path(__file__).name)
print(json.dumps({'report':'created','record':record_name,'existingDocumentsUpdated':3,'finalE2ETests':1,'checkpoints':11}))
