# LiteLLM 原生 API 合同与历史探针

## 现行社区版合同

集成测试使用 1.114.2 社区镜像、原生 CLI 和隔离的 PostgreSQL。测试核对实际镜像 ID、项目扩展和许可状态。测试覆盖原生管理 API、组织与 Key 权限、用量、日志耗时、管理页面所用 HTTP 定价接口及关闭历史通道后的桌面 V3。

`NativeV1SourceContractIT` 在网关内部 HTTPS 接口验证 Skills Hub。测试检查 `/ui/skills/` 返回的 HTML 和静态资源引用，再上传和更新 ZIP、查询版本、发布和下架、检查私有授权、删除并校验下载内容。只有嵌套 Skill 的 Codex 插件样例应返回 422。加上根目录 `SKILL.md` 后，下载包应保留插件清单、Skill、MCP 和 hooks 文件。此测试不执行包内命令，也不开放桌面端分发入口。

先提供本机社区镜像标签，然后在 `management/backend` 执行。没有付费供应商调用。

```sh
native_image=daswork/litellm-community:1.114.2
native_image_id=$(docker image inspect --format '{{.Id}}' "$native_image")
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dtest=NoUnitTestsSelected -Dsurefire.failIfNoSpecifiedTests=false \
  -Dit.test=NativeV1SourceContractIT,NativeV1EnterpriseDevelopmentIT,NativeManagementPublicHttpIT \
  -Ddaswork.native.source=true -Ddaswork.native.team-access=true -Ddaswork.native.public-http=true \
  -Ddaswork.native.image="$native_image" -Ddaswork.native.expected-image-id="$native_image_id" verify
```

管理端字段清单可从仓库根目录离线核对并生成。[定价清单命令](../../../deployments/daswork/images/litellm-community/README.md#社区版-11142)

## 2026-12-22 社区版升级验证

从仓库提交 `43c7ca519` 构建了 `linux/amd64` 镜像 `daswork/litellm-community:1.114.2`，逐层审计通过。本次镜像 ID 为 `sha256:04b0896122b270bfee8ee62ec2f029bdd68ec000f98a3b581d00da7a7e787050`。其他构建应核对各自的镜像 ID。镜像加载自研 `daswork_enterprise`、原生代理、管理页面和 Rust 桥，未安装上游企业包，未设置 `LITELLM_LICENSE`。

- **旧库升级** 使用 1.109.1 写入合成组织、预算、团队、Key、审计和用量，备份后恢复到独立的 PostgreSQL 17。启动新版后 Prisma 迁移由 225 条变为 278 条，未完成 0 条。组织预算 323、团队、原 Key 及其部门标签与元数据均保留。旧 Key 仍能访问模型列表。新旧两轮管理检查中，三个 Key 审计快照的字段列表新增 `key_id`，其余比较结果一致，未发现明文凭据。
- **用量** 另有一项 `20261210013000_restore_daily_team_spend_key` 延迟迁移由网关心跳触发。仅在隔离环境把稳定等待时间从 3600 秒缩短到 180 秒。迁移前后同一条团队用量的费用均为 12.34，输入 4400 个 token、输出 123 个 token，请求数为 2。正式切换须先查看[数据保留提醒](../../../deployments/daswork/README.md#启动)。
- **Skills Hub** 用 Chrome 登录临时网关，读取真实目录、详情、版本并下载 ZIP。根目录 `SKILL.md`、`.codex-plugin/plugin.json`、`.mcp.json`、`hooks/hooks.json` 和子目录 `skills/example/SKILL.md` 均与样本逐字节一致。没有根目录 `SKILL.md` 的多文件样本得到 HTTP 422。此结果仅说明能保存和取回文件，未安装插件或执行 MCP、hooks。
- **界面边界** 社区版缺少上游企业目录 `/user/available_users`，隔离环境也未取得外部最新版本信息。可选静态配置不存在时，界面按同源方式连接网关。上述行为未阻断本次登录、目录、详情、版本和下载检查。
- **回归** 54 项部署与 Compose 测试、2 项自研审计测试、64 项 Java 单元测试、14 项 Java 集成测试、91 项上游 Skills Hub 前端测试均通过。管理前端类型检查通过，定价清单的 194 个字段与固定源码一致。
- **[托管 MCP 联调](../managed-mcp/README.md)** 使用本地合成供应商和 Codex 0.162.0 验证模型发现、Responses 流式调用、跨账号隔离、凭据刷新、工具访问、撤销和会话恢复。推理入口对管理页面、Skills Hub 和 Claude Code 市场接口均返回 404。未连接生产库、商业许可证或付费模型。

## 1.106.0 历史记录

复盘旧源码覆盖镜像、模拟许可和原成本观察时，使用记录对应的旧快照和镜像。[2026-10 至 11 月历史记录](https://github.com/Linnanli/dasWork/blob/e6fedbf91e79a8418070b4a8133cee3fba2a60bf/management/testing/native-source-contract/README.md#11060-历史记录) · [当时的价格回放探针](https://github.com/Linnanli/dasWork/blob/e6fedbf91e79a8418070b4a8133cee3fba2a60bf/management/testing/native-source-contract/check-cost-replay.py)

### 显式全天日期

当前社区版管理接口拒绝保存显式全天日期费率。1.106.0 日期补丁与无补丁对照见 [2026-10-22 原始说明](https://github.com/Linnanli/dasWork/blob/e6fedbf91e79a8418070b4a8133cee3fba2a60bf/management/testing/native-source-contract/README.md#显式全天日期)。

## Responses 配对投影校验

运行 `python3 verify-paired-projection.py EXPECTED.json PROJECTION.json`。预期文件按探针场景名提供两侧固定运行身份、按请求顺序排列的样本和两侧日报预期。每个样本声明 HTTP `status`、`content_type`、已核验的原版响应头 `reference_headers` 与主费用和附属费用的总行数 `fee_rows`。投影保留每个场景的 `<场景>-reference` 和 `<场景>-after`，包括实际发送顺序、终态、用量、主费用与附属费用，以及名为 `daily` 的实际日报和查询结果。实库结果以明确的范围和主体为键，包含金额和计数。每个场景分别声明日报预期，允许零调用时断言计数为零。

响应头默认逐字段比较。合同例外在相应样本的 `header_exceptions` 中列出原版值、候选值、原因及 `accepted: true`，用 `null` 表示该头应缺席。日报合同差异在场景 `daily.exceptions` 中按范围和主体说明。历史证据复核可加 `--audit`，输出明确声明的未解决差异。历史场景若缺日报，填 `daily: null` 并记录缺口。正式验收使用默认模式，要求每组日报齐备，所有差异均已处理或有合同依据。
