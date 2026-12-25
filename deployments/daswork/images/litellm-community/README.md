# LiteLLM 运行时构建

## 社区版 1.114.2

上游 [v1.114.2](https://github.com/BerriAI/litellm/releases/tag/v1.114.2) 的提交为 `262abf4f94f480c68fa062ce63c3765d0ed68903`。仓库内的基线提交 `6ea05df540989c837c841330504544ec6f499253` 在 `litellm/` 下保留了该标签的完整文件树。构建时先核对两个官方 wheel 的接口源码和 Prisma 基线，再应用项目改动。合并时请保留基线提交，CI 需要完整的 Git 历史才能读取它。

新部署使用单实例社区 Proxy、原生 CLI 和 `litellm/daswork_enterprise`。在仓库根目录执行 `./deployments/daswork/daswork init` 和 `./deployments/daswork/daswork build litellm`。构建程序需要 Git、tar、Docker、Python 3.9 以上、uv、Node.js 24.14.1 以上和 npm 11.10.0 以上。CI 使用 uv 0.10.9，Node.js 版本跟随上游的 `.nvmrc`。授权版 1.109.1 使用固定摘要的官方镜像做行为对照，部署变体、许可和验收准备见[单机部署](../../README.md#启动)。

两个镜像都使用固定社区版的 `pyproject.toml`、`uv.lock` 和 Prisma 结构。企业镜像只覆盖 Proxy 入口、Key 管理和审计三个接入文件，市场业务由 [daswork_enterprise](../../../../litellm/daswork_enterprise/) 提供。构建器将[停用表迁移](../../../../litellm/daswork_enterprise/migrations/20261225000000_daswork_market_revocation/migration.sql)加入 `litellm_proxy_extras/migrations/`，并从[企业依赖清单](../../../../litellm/daswork_enterprise/requirements.txt)安装带哈希的 Pillow，用于重编码图标与截图。开发构建读取当前工作区。发布时从干净提交运行 `./deployments/daswork/daswork build --release litellm`，构建器从该提交的 Git 对象提取相同输入。两条路径共用固定社区基线、原生契约文件、已锁定的依赖和同一 Dockerfile。仓库根目录、上游企业包和本地构建产物均不进入构建上下文。[构建程序](build-community-v114-image.py) · [镜像定义](community-v114.Dockerfile)

如果 Docker 访问 PyPI 超时，可给构建脚本传入 `--wheelhouse /绝对路径`。仅使用存放受信安装包的专用目录，准备与所选构建锁文件匹配的 Linux amd64、Python 3.13 依赖，以及构建依赖（包括 `setuptools`、`wheel`、`uv_build`）。BuildKit 只读挂载该目录，uv 关闭索引并继续校验运行依赖的哈希。基础镜像、LiteLLM 官方安装包、Node 和 Prisma 仍需联网或已缓存。

1.114.2 的 Python 安装包不再包含上游管理界面。构建器从固定 Git 树导出 Dashboard，在临时目录按 `package-lock.json` 安装依赖并运行原生 Next.js 构建，需要访问 npm 和构建所用字体。仅静态输出随网关镜像交付。镜像审计检查首页、Skills Hub 页面和脚本。管理页面及 Skills Hub 接口仅供网关内网使用，推理入口不转发它们。见[接口测试](../../../../management/testing/native-source-contract/README.md#现行社区版合同)。

发布构建按 Docker 返回的完整镜像 ID 扫描每一层，禁网核对 Proxy、项目包、Rust 桥、Prisma、许可状态和定价目录。两种镜像都检查四处 Prisma 结构一致、原生插件模型无企业字段。市场路由和停用表脚本只随企业镜像交付，同时检查图片解码器可用。配置目录的 `litellm-image-audit.json` 记录镜像 ID、源输入指纹、平台和逐层结果，`build.json` 按服务记录构建提交和镜像 ID。交付时填入已验收的 `DASWORK_NATIVE_EXPECTED_IMAGE_ID` 并运行 `daswork up --release`。同一源码指纹可能产生不同镜像 ID，每个交付镜像单独验收。[执行计划](../../../../docs/specs/litellm-enterprise-license-free-execution-plan-20261127.md) · [CI 工作流](../../../../.github/workflows/litellm-community.yml)

从仓库根目录可单独运行下列检查。`image_id` 取本机 `docker image inspect` 返回的完整 `sha256:…`。

```sh
python3 deployments/daswork/images/litellm-community/verify-community-v114-image.py "$image_id"
python3 deployments/daswork/images/litellm-community/generate-community-v114-pricing-schema.py --check
```

校验器默认核对 DasWork 社区镜像。用 `--runtime community-v114-base` 校验不含项目扩展的对照镜像。定价清单与镜像构建共用固定 Git 源码，变更后以 `--write` 重新生成 Java 资源。

## 运行时职责

本目录负责构建和核验社区镜像，并从同一固定源码生成管理端定价字段清单。组织路由、Key 标签及管理审计实现随 `litellm/daswork_enterprise` 打包。Compose 定义、TLS、进程启动和 Prisma 历史预检由 `deployments/daswork` 管理。[单机部署](../../README.md)

开发期的 1.106.0 构建、策略入口、日期费率和待结算预算补丁已退役。需要追溯时，可查看清理前的提交 `6ca8550506a031ee51ead3277f653894ab901409` 和当时的[参考运行时记录](../../../../docs/specs/litellm-enterprise-clean-room-implementation-plan.md)。
