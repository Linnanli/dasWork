# MIG-12 当前单元基线与图片读取测试（2026-11-04）

当前结论：**本轮完整单元集合按既有稳定性流程同批完成，3825 项通过、3 项按原 opt-in 条件跳过；326 个文件通过、3 个文件跳过。** 它是同一输入下 unit 项目与七个真实 Git 文件顺序执行的一批，不是默认 `npm test` 的一次调用，也不与旧轮次或既有发布检查拼成整链通过。生产代码未改，正式验收未执行。

## 开发交付

接续[一次性 Git 工作流](git-one-shot-workflow-development-20261103.md)中未收口的完整单元集合。原 2026-11-03 两轮分别存在历史回放、Git 文件读取、图片保存及长 Goal 观测失败；原日志、日期和结果保留。

图片保存测试原来在点击后固定等待 20 毫秒就断言保存调用。将真实 `FileReader.readAsDataURL` 延后 100 毫秒，已实际复现同类“保存调用次数为 0”失败。它证明固定等待不能覆盖异步读取，没有原轮次的读取事件时间线，不能据此追认所有历史失败的唯一根因。

测试现改为显式放行真实 FileReader 读取，保留原 MIME、完整 data URI 和文件名断言，并补充读取完成前不得保存的检查，再在原单项测试时限内等待实际保存调用。生产图片转换/保存逻辑未改。

复用已有 `run-app-unit-stability.mjs`，增加 `--check`、`--repetitions` 和 `--help`，可只执行尚未收口的完整单元阶段一次，避免先重复 50 次回放、10 次 App 文件检查。无参数时的 50/10/3 轮配置、全部测试选择、fork 配置及七个 Git 文件列表保持；增加的命令进度便于区分仍在运行和已结束。没有增加生产接口、状态或依赖，没有修改业务规则。

## 本机验收

在 `desktop-app` 下执行：

```sh
node scripts/run-app-unit-stability.mjs --check=full-unit --repetitions=1
```

| 检查 | 本批结果 |
| --- | --- |
| 修复前受控复现 | 真实读取延后 100ms，原固定 20ms 断言失败；1 项失败、11 项未选中，原件保留 |
| 受影响历史用例定向检查 | 回放、图片、长 Goal 和两项 Git 读取共 5 项通过；其余 164 项未选中，不计通过 |
| 完整单元批次第 1 轮 | unit 项目 3732 项通过、3 项原 opt-in 跳过；七个真实 Git 文件 93 项全部通过；合计 3825 通过、3 跳过，退出 0，333.38 秒 |
| 输入身份 | 2775 份源码、脚本、配置及 client 构建输入运行前后无变化 |
| 最终静态检查 | 改动文件 lint 零错误、零警告；渲染端 `typecheck:web`、脚本语法通过；帮助、非法阶段和非法轮数行为符合预期 |

沿用原稳定性入口的 unit 两个 fork worker、每个 Git 文件单独一个 worker；没有提高单项超时、增加重试或扩大跳过范围。本轮完整批次包括了上方五个原失败用例，结果不是用定向通过代替完整批次。三项跳过仍为真实 Runtime 迁移、安装压力和真实归档 smoke，未转记通过。

结果见[机器报告](../../management/testing/results/litellm-mig12-baseline-stability-20261104.json)及[证据索引](../../management/testing/results/litellm-mig12-baseline-stability-20261104-evidence/README.md)。原 2026-11-03 两轮完整集合仍为失败；本轮一次通过不证明默认并发模式或三轮稳定性全部通过。未重复未受影响的 release/reference/verifier 检查，未宣称本轮完整 `npm test` 或完整 Desktop 发布基线通过。

## 正式验收及剩余阻碍

本批只调整测试和验证入口，没有重建产品、修改 app-server、切换部署或调用付费模型。已有暂存、未暂存、未跟踪内容保留；本批修改文件的原件及文档更新前版本已归档，Git HEAD/索引和其他原有文件另作核对。

本机完整单元集合取得上述独立通过记录；正式验收未执行。[双对话 Stop](litellm-native-stop-isolation-development-20261104.md)的实际失败与待确认修复保持，不能由单元通过推定已修复。[生产镜像构建](litellm-mig11-production-build-development-20261104.md)仍未通过，预算 failed/systemError、managed 凭据 DELETE 和企业 web_search 继续按原要求等待确认。实际许可/CNY、部署/缓存、完整新链和适用发布门禁仍开放，整体目标未完成。
