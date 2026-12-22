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

## 1.106.0 历史记录

复盘旧源码覆盖镜像、模拟许可和原成本观察时，使用记录对应的旧快照和镜像。[2026-10 至 11 月历史记录](https://github.com/Linnanli/dasWork/blob/e6fedbf91e79a8418070b4a8133cee3fba2a60bf/management/testing/native-source-contract/README.md#11060-历史记录) · [当时的价格回放探针](https://github.com/Linnanli/dasWork/blob/e6fedbf91e79a8418070b4a8133cee3fba2a60bf/management/testing/native-source-contract/check-cost-replay.py)

### 显式全天日期

当前社区版管理接口拒绝保存显式全天日期费率。1.106.0 日期补丁与无补丁对照见 [2026-10-22 原始说明](https://github.com/Linnanli/dasWork/blob/e6fedbf91e79a8418070b4a8133cee3fba2a60bf/management/testing/native-source-contract/README.md#显式全天日期)。

## Responses 配对投影校验

运行 `python3 verify-paired-projection.py EXPECTED.json PROJECTION.json`。预期文件按探针场景名提供两侧固定运行身份、按请求顺序排列的样本和两侧日报预期。每个样本声明 HTTP `status`、`content_type`、已核验的原版响应头 `reference_headers` 与主费用和附属费用的总行数 `fee_rows`。投影保留每个场景的 `<场景>-reference` 和 `<场景>-after`，包括实际发送顺序、终态、用量、主费用与附属费用，以及名为 `daily` 的实际日报和查询结果。实库结果以明确的范围和主体为键，包含金额和计数。每个场景分别声明日报预期，允许零调用时断言计数为零。

响应头默认逐字段比较。合同例外在相应样本的 `header_exceptions` 中列出原版值、候选值、原因及 `accepted: true`，用 `null` 表示该头应缺席。日报合同差异在场景 `daily.exceptions` 中按范围和主体说明。历史证据复核可加 `--audit`，输出明确声明的未解决差异。历史场景若缺日报，填 `daily: null` 并记录缺口。正式验收使用默认模式，要求每组日报齐备，所有差异均已处理或有合同依据。
