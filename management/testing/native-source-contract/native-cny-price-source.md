# 独立人民币价格依据

`NativeCnyPriceSource` 为诊断前置检查提供部署配置来源。它绑定已经登记的模型、映射及价格版本、完整原生成本摘要和保留的供应商依据，再与声明进程实际加载的价格比较。计算费用仍由 LiteLLM 负责；这里不计算金额，不做汇率转换。

## 配置与审核责任

由配置部署的人员核对实际供应商报价，包括输入、输出、缓存及所有其他适用费用、计费单位、分时日期和有效期。确认原生完整费率后，生成下列 JSON，并在 Java 服务的独立部署配置中固定其原始文件 SHA-256。不能从 Web 价格请求直接生成并自动信任该文件；摘要证明内容与部署审核一致，不自动证明供应商报价正确。

```json
{
  "schemaVersion": 1,
  "kind": "DASWORK_NATIVE_CNY_PRICE_SOURCE_V1",
  "enterpriseId": "<当前业务库 enterprise_ai_desktop_identity.public_id>",
  "revision": "review-1",
  "issuedAt": "<审核时间，ISO instant>",
  "validUntil": "<依据到期时间，ISO instant>",
  "prices": [{
    "modelId": "<模型编号>",
    "modelRevision": "<映射版本>",
    "priceRevision": "<价格版本>",
    "configDigest": "<原映射摘要，64 位小写十六进制>",
    "effectiveCostDigest": "<原完整成本摘要，64 位小写十六进制>",
    "pricingDigest": "<NativeCostSchema.pricingDigest 对完整原生价格的摘要>",
    "sourceDigests": ["<已保留 SourceView.digest，64 位小写十六进制>"],
    "currency": "CNY",
    "coverage": "ALL_APPLICABLE_NATIVE_COST_FIELDS"
  }]
}
```

这是格式说明，含占位符，不能直接作为有效配置。依据文档须先于审核时间保存；`sourceDigests` 必须与该价格的全部保留依据完全一致。价格须使用当前固定原生成本目录，实际加载的完整价格也须匹配。一个文件可包含 1–256 个唯一的模型/映射/价格组合。

配置项为：

```properties
enterprise.ai.native-cny-price.source-path=/absolute/path/to/review.json
enterprise.ai.native-cny-price.source-sha256=<上述文件原始字节的 SHA-256>
```

两项都为空时来源未配置，人民币阻断保留；只配一项、文件摘要不符、非法 JSON 或字段无效时拒绝启动。文件必须为绝对路径的普通文件，末级不能为符号链接，最大 1 MiB。配置不通过 Renderer、公开 API 或价格表单写入。

文档在启动时读取并固定，替换文件不会更新当前进程的信任状态。修改、撤回依据或变更 pin 后须重启服务；有效期每次检查和提交时都会重新校验。此实现没有热撤销接口。

## 与原检查及资格的关联

V016 在原检查受理事务中保存完整成本期望、该审核条目及声明进程的价格保持事实。签 Key 或提交报告后不能补造来源；旧检查没有保存这些事实时须重新检查。生产 COST 判定只读取原检查、原报告与当前本地来源，不在业务锁内调用网关。

资格判定再次核对相同审核文件 pin、条目、实例、模型/映射/价格与完整价格摘要及有效期。更换审核文件（即使价格相同）或到期后，旧检查不能沿用该来源。通过后仅解决对应的币种/价格保持历史占位缺口；其他价格缺口、完整服务范围、原生费用及报告要求仍独立判定。费用仍由 LiteLLM 计算，供应商最终结算不能由该审核替代。

## 判定范围

只有逐声明进程的实际价格核对成功，且实例、原映射、价格、完整成本和保留依据全部匹配时，才移除 `NATIVE_CNY_SOURCE_UNVERIFIED`。受理检查的原事务再次核对同一来源，实例、原版本、保留依据、有效期或部署 pin 变化即拒绝。未加载原生价格时不能仅凭该文件通过。

审核有效期还必须覆盖该次诊断 Key 的完整期限；检查不能使用比人民币依据更晚的到期时间。相同命令回放仍返回原回执，不借此延长诊断或审核有效期。

该来源不替代价格版本保持、全部服务范围或供应商最终收费验证，也不直接授予 `COST`/`SERVING_FLEET` 生产资格。管理通道的旧成本采样仍保持 `currencyEvidence=UNVERIFIED`，因为该采样自身并非本部署审核来源。当前仓库未配置真实供应商审核文件；单元及隔离数据库测试使用明确的合成依据。

## 定向验证

在 `management/backend` 执行：

```sh
./mvnw -B -ntp -Pdev,gen -pl ruoyi-admin -am \
  -Dtest=NativeCnyPriceSourceTest,NativeModelDiagnosticPreflightServiceTest,NativeModelCheckCommandServiceTest \
  -Dsurefire.failIfNoSpecifiedTests=false test

./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dtest=NativeCnyPriceSourceTest -Dsurefire.failIfNoSpecifiedTests=false \
  -Dit.test=NativeModelRegistrationIT#pinnedCnyReviewMatchesRealStoredCatalogVersionsWithoutPromotingTheManagementSample \
  -Dfailsafe.failIfNoSpecifiedTests=false verify
```

数据库用例使用 Testcontainers 的隔离 PostgreSQL，原生网关为明确适配器夹具。它验证业务库实际保存的引用形状，不宣称真实供应商收费、完整服务部署或企业预算通过。
