# LiteLLM 原生目标运行时构建

此目录构建独立的 `LITELLM_NATIVE_RUNTIME_V1` 镜像，来源固定为 `246c0e126b6ef09654af058a9f0cb966ad78c18d`。安装 core 1.106.0、enterprise 0.1.76、extras 0.4.108 的实际 wheel，使用原 `uv.lock`、Cargo.lock 与 release/extension-module 配置编译 Rust 桥；不以旧镜像包元数据加 PYTHONPATH 覆盖作为目标运行环境。

`runtime-lock.json` 固定上游基础镜像、UV 镜像、Python/Rust 版本、额外依赖组及源文件内容身份。源码从干净参考工作树导出；默认显式应用 [cost-replay-v1](cost-replay-v1/README.md)，并记录独立补丁身份。构建脚本不修改固定 reference、授权校验、原开发表镜像或既有部署。

当前提供本产品所需的原生 Proxy 后端。Python 额外依赖组选用固定提交 Dockerfile 的组合；保留该提交已有 Dashboard 静态资源，不另构建 UI，也不附带独立 liteadmin-agent 应用。产品管理界面由 `management/frontend` 提供。基础版本号不能替代此 profile、补丁与最终镜像摘要。

## 构建和校验

```sh
bash management/litellm-runtime/build-image.sh
# 可选未打本地补丁的目标环境对照，使用另一个标签。
bash management/litellm-runtime/build-image.sh --baseline
# 可选显式全天分时日期规则；保留成本回放，另用独立标签。
bash management/litellm-runtime/build-image.sh --off-peak-dates

docker run --rm --network none --entrypoint python \
  daswork/litellm-native-runtime:246c0e12-cost-replay-v1 \
  /app/daswork/verify-runtime.py

cd management/backend
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dtest=NativeV1SourceContractIT -Dsurefire.failIfNoSpecifiedTests=false \
  -Dit.test=NativeV1SourceContractIT -Ddaswork.native.source=true \
  -Ddaswork.native.target-runtime=true -Ddaswork.native.cost-replay-patch=true verify
```

构建需要可获取固定的基础镜像、Wolfi 系统包、冻结 Python 依赖、Cargo 依赖和 Prisma 引擎。 Wolfi 的通用 rust 包会升级，当前索引只有 1.98.1/1.99.0，因此编译器改从官方 1.98.0 发布清单提取 rustc、cargo、rust-std 的 Linux x86_64/aarch64 组件，按固定 SHA256 校验后安装到 /opt/rust。在 Python 依赖安装前检查实际 rustc 版本。运行时层不包含该编译工具链。Cargo 使用 `--locked`，Python 使用 `uv sync --frozen --no-editable`；源锁文件内容改变会使校验失败。Maturin 的锁定含义见[官方构建配置](https://www.maturin.rs/config)。构建后校验实际安装版本、冻结依赖清单、包导入路径、所选补丁全部文件的内容哈希、Linux ELF Rust 桥及必要导出、原目录内容、schema 和离线 Prisma 引擎，并将事实保存为镜像内 `/app/daswork/runtime-manifest.json`。重复校验要求当前事实与该清单一致；单纯设置版本标签不通过此检查。

依赖清单项在生成事实时即使用 JSON 数组，并在写入或比对前检查 JSON 往返类型稳定性，避免 Python 元组保存后变成数组而误报内容漂移。完整清单仍严格相等比对；失败时仅显示差异字段、标量值或嵌套内容摘要，不忽略包版本、Rust 桥和目录等差异。

固定上游 uv cache-keys 未包含 Python Router 文件；最终 core wheel 构建前仅清理本 profile 的 litellm 包缓存，避免基线与补丁版复用错误 wheel。Cargo 与其他包缓存继续保留，安装后仍严格核对所选补丁全部文件的内容哈希。

日期扩展的规则、原生/Java 职责和独立构建方式见 [off-peak-dates-v1](off-peak-dates-v1/README.md)。它不自动推断节假日，不改变金额公式或企业许可检查；默认成本回放 profile 保持原身份。

真实 HTTP 测试通过显式 profile 选镜像，保留无授权 Organization 403；该模式没有授权替身和 Provider 推理。源码覆盖开发夹具仍由 `management/testing/native-source-contract` 独立维护，默认不进入此 profile，不因新目标镜像尚未构建而静默回退。

## 验收边界

本目录中有构建脚本或运行校验器，不表示镜像已经成功构建或通过接口测试。以当次构建结果、实际镜像内容摘要、镜像内清单和真实 HTTP/PG 测试报告为准。精确依赖/编译桥验证不授予有效企业授权，也不证明人民币价格来源、历史完整有效费用冻结、实际服务进程集合采用或业务模型可激活；这些仍独立验收。尚未创建本 profile 的发布/部署配置，不升级现有部署。
