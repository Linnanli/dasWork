# 当前完整单元基线证据（2026-11-04）

本轮 3825 通过、3 项原 opt-in 跳过；同一输入下按既有稳定性入口执行 unit 项目和七个真实 Git 文件，退出 0。没有运行默认完整 `npm test`，也没有重跑既有发布检查。详见[开发记录](../../../../docs/specs/litellm-mig12-baseline-stability-development-20261104.md)和[机器报告](../litellm-mig12-baseline-stability-20261104.json)。

- `image-save-delayed-read-before-fix*`：保留原固定 20ms 等待，仅将真实 FileReader 延后 100ms 的源码、命令及实际失败。证明该等待存在竞态，不追认旧轮次的唯一根因。
- `targeted-failures-after-fix.json`、对应 `.log`、`targeted-checks-meta.json`：5 个原失败用例通过，164 项未选中；另含 CLI 语法、帮助及非法输入检查。
- `static-checks-meta.json`：首次静态检查通过，但有 4 个格式警告，原日志保留。`static-checks-final-meta.json` 与对应 `*-final.log` 是格式修正后零警告 lint、脚本语法及渲染端类型检查。
- `full-unit-meta.json`、`full-unit.log`、`full-unit-summary.json`：单批八条执行命令、终态、各段真实计数与边界；不是把不同轮次拼成完整集合。
- `full-unit-inputs-before.json`、`full-unit-inputs-after.json`：2775 份运行输入无变化。metadata 中执行条件保持不变指同次运行及既有 runner 参数；本批图片测试保留原值断言并增加读取前零保存断言，具体见源码差异。
- `runner-review.json`：原有目标、全部测试参数、默认轮数与 fork 配置保持；`before/` 留存改动前原件。
- `historical-evidence-references.json`：原 2026-11-03 两轮失败日志及原版本记录的摘要，原文件没有重写。
- `documentation-before/`、`final-state-snapshot/`：现行文档更新前与本批最终版本。
- `worktree-before.json`、`worktree-preservation-final.json`：原有文件、原件归档及 Git HEAD/索引核对；没有 reset、clean 或提交。
- `evidence-sha256.json`：本批封存文件及副本摘要，不要求未来现行文档始终保持该轮字节。

本轮零 Docker 操作、零产品重建、零模型和付费调用。三项真实 Runtime opt-in 跳过保持，不据此宣称 Stop 实际链、生产构建、许可/CNY、全部发布门禁或整个 LiteLLM 接入完成。
