# 原生 Router 成本回放集成补丁 v1

基线为 `246c0e126b6ef09654af058a9f0cb966ad78c18d`（core 1.106.0 / enterprise 0.1.76）。补丁只调整 `litellm/router.py` 的活跃 Router 登记位置；参考 Git 工作树、企业授权代码和定价公式均不修改。基础版本号不能单独标识补丁运行时，必须同时记录 `daswork-router-cost-replay-v1`、源/补丁 SHA256 和镜像内容身份。

## 原因与修改

固定源码 `ProxyConfig` 对空 `model_list` 不传 Router 参数。`Router.__init__` 仅在 `model_list is not None` 分支登记 `_live_routers`，因此空目录启动后通过数据库增加的部署虽然仍在服务列表中，却未参加目录重载回放。重载替换全局成本表，原 deployment UUID 的成本条目丢失。重启已有数据库模型时可以重建价格，但不能据此证明首次空目录启动安全。

补丁把同一条 WeakSet 登记移到列表初始化分支之后。回放仍只读取当前存活 Router 的现有部署；删除部署、discard 或对象释放不能恢复陈旧成本。保持上游价格继承和成本计算逻辑。

`manifest.json` 固定源文件、补丁和结果文件 SHA256。`apply-patches.py` 只接受精确匹配的导出快照，拒绝 Git 工作树、源漂移和补丁内容漂移，重复应用同一补丁只确认结果，不重新修改。生产使用仍须有完整目标依赖、Rust 扩展、人民币完整费用来源和全服务集合资格；本目录及隔离开发镜像不代表这些条件已满足，也不自动修改既有部署。

## 隔离验证

```sh
# 默认仍构建未打补丁的固定源码合同镜像。
bash management/testing/native-source-contract/build-image.sh
# 显式构建另一个标签；不覆盖上面的镜像。
bash management/testing/native-source-contract/build-image.sh --runtime-cost-replay

docker run --rm --network none --entrypoint python \
  daswork/litellm-native-source-contract:246c0e12-cost-replay-v1 \
  /test-fixture/check-cost-replay.py --expect patched \
  --schema /test-fixture/pricing-schema.json \
  --manifest /test-fixture/runtime-patch-manifest.json

cd management/backend
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dtest=NativeModelCostApiAdapterTest,NativeModelApiAdapterTest \
  -Dsurefire.failIfNoSpecifiedTests=false -Dit.test=NativeV1SourceContractIT \
  -Ddaswork.native.source=true -Ddaswork.native.cost-replay-patch=true verify
```

离线探针覆盖省略、显式空列表、初始已有部署三种构造，比较完整已识别价格字段（含实际继承的 flex/priority 费率），验证删除及 discard 后不被回放。HTTP 合同通过真实 PostgreSQL、HTTPS 和原模型部署，要求补丁模式下重载、重启、再次重载均保留两个原价格摘要，原生删除后重载不得复活成本项。整个测试保留无授权 Organization 403，不启用授权替身，不发送 Provider 推理。

未打补丁的基线必须保留原缺口证据；不能把“缺失时拒绝资格”的测试通过标成冻结通过。补丁模式也只证明测试中的本地成本回放，`currencyEvidence`、`freezeState` 和全服务采用不因此变为 VERIFIED。
