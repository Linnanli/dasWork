# LiteLLM 运行时构建

## 社区版 1.109.1

新部署使用单实例社区 Proxy、原生 CLI 和 `litellm/daswork_enterprise`。在仓库根目录执行 `./deployments/daswork/daswork init` 和 `./deployments/daswork/daswork build litellm`。构建程序需要 Git、Docker、Python 3.9 以上和 uv，CI 固定使用 uv 0.10.9。授权版 1.109.1 使用固定摘要的官方镜像做行为对照，部署变体、许可和验收准备见[单机部署](../../deployments/daswork/README.md#启动)。

开发构建读取当前工作区的三个 Proxy 接入文件和项目包。发布时从干净提交运行 `./deployments/daswork/daswork build --release litellm`，构建器从该提交的 Git 对象提取相同输入。两条路径共用固定社区基线、原生契约文件、已锁定的依赖和同一 Dockerfile。仓库根目录、上游企业包和本地构建产物均不进入构建上下文。[构建程序](build-community-v109-image.py) · [镜像定义](community-v109.Dockerfile)

发布构建按 Docker 返回的完整镜像 ID 扫描每一层，禁网核对 Proxy、项目包、Rust 桥、Prisma 及许可状态。配置目录的 `litellm-image-audit.json` 记录镜像 ID、源输入指纹、平台和逐层结果，`build.json` 按服务记录构建提交和镜像 ID。交付时填入已验收的 `DASWORK_NATIVE_EXPECTED_IMAGE_ID` 并运行 `daswork up --release`。同一源码指纹可能产生不同镜像 ID，每个交付镜像单独验收。[执行计划](../../docs/specs/litellm-enterprise-license-free-execution-plan-20261127.md) · [CI 工作流](../../.github/workflows/litellm-community.yml)

## 存量回切和历史验证

以下命令适用于旧 1.106.0 策略镜像及其数据。已部署的早期洁净室候选沿用归档镜像、逐层扫描器和先前记录的源码身份。旧构建入口及当时的测试命令见[历史计划](../../docs/specs/litellm-enterprise-clean-room-implementation-plan.md)。带旧日期规则、待结算费用或旧会话的部署，须先在副本上排空并演练回切。[存量切换步骤](../../deployments/daswork/README.md#旧存量盘点)

### 固定参考运行时

此目录构建独立的 `LITELLM_NATIVE_RUNTIME_V1` 镜像，来源固定为 `246c0e126b6ef09654af058a9f0cb966ad78c18d`。安装 core 1.106.0、enterprise 0.1.76、extras 0.4.108 的实际 wheel，使用原 `uv.lock`、Cargo.lock 与 release/extension-module 配置编译 Rust 桥；不以旧镜像包元数据加 PYTHONPATH 覆盖作为目标运行环境。

`runtime-lock.json` 固定上游基础镜像、UV 镜像、Python/Rust 版本、额外依赖组及源文件内容身份。源码从干净参考工作树导出。默认应用 [off-peak-dates-v1](off-peak-dates-v1/README.md) 日期计价与 Router 费率重载补丁，并记录补丁身份。构建脚本不修改固定 reference、授权校验、原开发表镜像或既有部署。

当前提供本产品所需的原生 Proxy 后端。Python 额外依赖组选用固定提交 Dockerfile 的组合；保留该提交已有 Dashboard 静态资源，不另构建 UI，也不附带独立 liteadmin-agent 应用。产品管理界面由 `management/frontend` 提供。基础版本号不能替代此 profile、补丁与最终镜像摘要。

```sh
bash management/litellm-runtime/build-image.sh

docker run --rm --network none --entrypoint python \
  daswork/litellm-native-runtime:246c0e12-off-peak-dates-v1 \
  /app/daswork/verify-runtime.py

cd management/backend
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dtest=NativeV1SourceContractIT -Dsurefire.failIfNoSpecifiedTests=false \
  -Dit.test=NativeV1SourceContractIT -Ddaswork.native.source=true \
  -Ddaswork.native.target-runtime=true -Ddaswork.native.cost-replay-patch=true verify
```

无补丁镜像由[测试入口](../testing/native-source-contract/README.md#空目录启动后的成本回放补丁)显式构建。

构建需要固定的基础镜像、Wolfi 系统包、冻结 Python 依赖、Cargo 依赖和 Prisma 引擎。编译阶段从官方 1.98.0 发布清单提取 rustc、cargo、rust-std 的 Linux x86_64/aarch64 组件，按固定 SHA256 校验后安装到 `/opt/rust`。Cargo 使用 `--locked`，Python 使用 `uv sync --frozen --no-editable`，Builder 校验固定源码输入及 Python 依赖一致性。最终 Runtime 层核对实际安装版本、包导入路径、三个补丁文件、Linux ELF Rust 桥、价格目录、schema 和离线 Prisma 引擎，只生成一份 `/app/daswork/runtime-manifest.json`。产品派生镜像用 `--require-patch` 核对所选父镜像的实际内容和清单，并要求产品补丁已应用。

依赖清单项在生成事实时即使用 JSON 数组，并在写入或比对前检查 JSON 往返类型稳定性，避免 Python 元组保存后变成数组而误报内容漂移。完整清单仍严格相等比对；失败时仅显示差异字段、标量值或嵌套内容摘要，不忽略包版本、Rust 桥和目录等差异。

固定上游 uv cache-keys 未包含 Python Router 文件；最终 core wheel 构建前仅清理本 profile 的 litellm 包缓存，避免基线与补丁版复用错误 wheel。Cargo 与其他包缓存继续保留，安装后仍严格核对所选补丁全部文件的内容哈希。

日期扩展和 Router 费率重载见[日期补丁说明](off-peak-dates-v1/README.md)。

真实 HTTP 测试通过显式 profile 选镜像，保留无授权 Organization 403；该模式没有授权替身和 Provider 推理。源码覆盖开发夹具仍由 `management/testing/native-source-contract` 独立维护，默认不进入此 profile，不因新目标镜像尚未构建而静默回退。

### 构建可选的 Tag 预算候选

```sh
bash management/litellm-runtime/build-image.sh --tag-budget
docker build --pull=false \
  --build-arg NATIVE_RUNTIME=daswork/litellm-native-runtime:246c0e12-off-peak-dates-tag-budget-v1 \
  -t daswork/litellm-native-policy:246c0e12-off-peak-dates-tag-budget-v1 \
  management/litellm-runtime/native-policy-v1
docker run --rm --network none --entrypoint python \
  daswork/litellm-native-policy:246c0e12-off-peak-dates-tag-budget-v1 \
  /app/daswork/verify-runtime.py --require-patch --expected-tag-budget daswork-native-tag-budget-recovery-v1
```

该选项在固定源码和日期补丁之上打包 10 个 Tag 预算模块。原生进程用待写表恢复未确认的费用及周期发布，部署维护用该表的版本注释记录初始化状态。镜像构建逐一核对实际安装文件及随附 SQL。部署时用 `DASWORK_NATIVE_IMAGE` 显式选择上述策略镜像。存量库的部署与回滚见[维护说明](../../deployments/daswork/README.md#tag-预算补丁的存量切换)。

## 验收边界

以当次构建结果、实际镜像内容摘要、镜像内清单和真实 HTTP/PostgreSQL 测试报告验收。企业授权、人民币价格来源、历史费用冻结、实际部署采用和模型启用独立验收。[开发部署说明](../../deployments/daswork/README.md)
