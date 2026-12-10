# LiteLLM 人员来源与生产构建接续（2026-11-05）

当前结论：固定原生镜像的路由、schema 和 SQL 能力核对通过，但 User 来源缺发生时组织/部门归属，完整人员统计仍未接入。前端 Dockerfile 已增加原生 pnpm 缓存，中断后离线补查通过；真实完整构建复用缓存后仍因外部下载失败，没有生产镜像，产物/隔离启动/正式验收未验。原失败与每轮输入保留，业务代码、统计口径、TLS 和共享部署未改。

本批接续[writer 分支实测](litellm-writer-branches-development-20261105.md)，不重做 MIG-01 或重复原生执行 12 组。用户本轮答复“暂不修复，仅保留证据”：预算关闭逻辑不改，依赖该修复的第二节点拒绝及双方恢复暂停；managed 凭据 DELETE 未获新增修复授权，相关实现继续暂停。

## 开发交付

新增独立[原生能力探针](../../management/testing/results/litellm-person-source-20261105-evidence/runners/native-capability-probe.py)，在固定镜像内注册实际路由、读取 schema、调用原生 SQL 生成器，且核对安装源码与当前固定源码的摘要。探针使用无网络容器，不调用 HTTP、数据库或模型。

LiteLLM 实际镜像仍为 `sha256:8ee75635f962655bb0487b97627b9b33bf8f70750ed199c7ab02869c473c1a53`。六份原生路由/范围/SQL/仓储源码及已安装 process 白名单均已核对；Java 当前用量、日志服务和字段合同有独立[来源摘要及行证据](../../management/testing/results/litellm-person-source-20261105-evidence/source-provenance.json)。没有增加生产读取白名单、全局 User 查询、接口、表或采集任务。

## 本机来源核对

[实际探针结果](../../management/testing/results/litellm-person-source-20261105-evidence/native-api-scope.json)退出 0，耗时 27.61 秒，只证明以下能力边界：

| 来源 | 实际能力与限制 |
| --- | --- |
| `/user/daily/activity/aggregated` | 有原生路由，可按 `user_id` 等过滤；无组织、Team、Tag 范围参数。 |
| `/user/daily/activity/aggregated/users` | 有原生分页，底层按整个 User 日表聚合，可加 User 过滤；没有发生时组织/部门过滤。输出只有 User、金额、token 和请求计数，无日期、缓存 token 或耗时。 |
| Organization/Tag 的 `aggregated/users` | 两条候选路由均未注册，不能假定能按企业或部门取得人员分页。 |
| User 日表 | 有 User、日期、模型、token、金额等；没有组织、Team、Tag 的发生时归属字段。当前人员映射或当前主部门不能补出全部历史授权。 |
| 现有受权日志 | Java 在业务分页前按日志自身 Organization、原直属 Team/Tag 及当前有效管理授权过滤，查询前后复核会话/范围。仍有日志完整性、非原子分页等限制，不能自动变成完整人员用量或余额。 |
| 上海日界 | 本次原生日期 helper 只核对范围参数，未重新聚合历史日期；前批实际 writer 已证明 UTC 开始日期归属。保留原生日期参考，不能改标签冒充上海自然日。 |

现有历史日志入口及人员固定筛选保持原交付范围。缺少可信来源的完整人员聚合、全部历史、上海自然日指标继续显示未接入／未知；本批不改变业务口径，不把日志子集补算为完整统计。

## 生产构建下载条件

默认 Docker registry 元数据预检仍失败，33.70 秒后连接超时；这是远端下载检查，不是 daemon 不可访问或应用故障。宿主解析与单次 HTTPS DNS 查询结果不同；单进程 `curl --resolve` 保留原官方主机名和严格 TLS 后，认证端返回 405、registry 返回 401，均为预期未授权/方法状态。该对照不能证明唯一网络根因，没有修改全局 DNS、Docker 代理或 TLS。

通过官方 Docker Hub 匿名公开拉取接口取得四份原始镜像 index，再与 ECR 分发核对：Maven、JRE、Node、Nginx 的 index 原字节及全部平台 manifest 摘要一致。匿名拉取 token 仅留在进程内存及标准输入配置中，未保存或输出，没有读取个人登录。

[本轮独立构建脚本](../../management/testing/results/litellm-person-source-20261105-evidence/runners/production-build-verified-distribution.py)使用原 Dockerfile、原上下文、原锁文件及 Maven/pnpm 命令。只通过 Docker 原生 `--build-context` 将四个 FROM 名称指向摘要锁定的相同内容分发；没有改写 Dockerfile 或系统镜像源。9 份部署输入与 2026-11-04 封存完全一致，另记录 2,051 份 Git 可见上下文文件摘要；后者不冒充所有 Docker 上下文内容清单。

各完整构建均保留原定 1200 秒期限、独立新标签，未覆盖已有镜像；按实际源码、基础镜像版本和轮次分别解释：

| 轮次 | 后端 | 前端 |
| --- | --- | --- |
| 第 2 轮：当前分发摘要、原 Dockerfile | 1112.48 秒退出 1。JRE 层预期 42,139,920 字节，只读到 8,178,488 字节后 EOF；Maven 已进入依赖解析，但随镜像层失败取消，没有完成编译或打包。 | 1200.03 秒达到该轮原期限，客户端终止，仍在 Node/Nginx 基础层下载，没有进入 pnpm 或应用编译。 |
| 第 3 轮：核验后的本机缓存版本、原 Dockerfile | 219.02 秒退出 1。越过 JRE 层后，在 common-core 依赖解析失败，三个公开 JAR 的 Maven Central 握手被终止；没有编译通过。 | 424.08 秒退出 1。基础层缓存可用，进入原冻结锁安装；`d3-array@2.12.1` 下载在 TLS 建立前重置，未进入应用编译。 |
| 第 4 轮：同第 3 轮缓存版本、前端缓存修正 | 未重复后端。 | 1200.03 秒达到原期限，最后记录下载 792/1694 个依赖，未进入应用编译，无正常退出码。缓存保留供后续独立轮次复用。 |
| 第 5 轮：与第 4 轮同源码/基础摘要、热缓存 | 未重复后端。 | 1200.03 秒达到原期限；实际复用 792 个包，另下载 531 个包，未进入应用编译。 |
| 第 6 轮：与第 5 轮同源码/基础摘要、热缓存 | 未重复后端。 | 226.91 秒退出 1。实际复用 1323 个包，最后记录另下载 32 个；`@svgr/hast-util-to-babel-ast@6.5.1` Socket timeout，未进入应用编译。 |

第 2 轮见[原始目录](../../management/testing/results/litellm-person-source-20261105-evidence/production-build-verified-distribution/)，第 3 轮[后端](../../management/testing/results/litellm-person-source-20261105-evidence/production-backend-verified-cache/)和[前端](../../management/testing/results/litellm-person-source-20261105-evidence/production-frontend-verified-cache/)独立保存。原有 28 个容器的身份、状态、镜像、端口及 9 份输入均保持至这些轮次结束。第 3 轮明确使用已存在的 Node/Nginx/JRE 版本，向官方原 registry 按摘要取回 manifest 并与分发核对原字节；不能写成与第 2 轮当前浮动标签版本相同。

[宿主单层下载对照](../../management/testing/results/litellm-person-source-20261105-evidence/strict-host-layer-diagnostic.json)在严格 TLS 下返回 200，但 60 秒只下载 373,763/20,136,069 字节后超时，临时文件已删除。不能由此确定唯一网络根因。本机 Maven 缓存有上述三个 JAR，但默认 endpoint 及[Sonatype 规范 HTTPS endpoint](https://central.sonatype.org/consume/) 的[远端 SHA-512 核对](../../management/testing/results/litellm-person-source-20261105-evidence/public-maven-cache-verification.json)全部 curl 56；没有将未完成本批远端核验的本地文件写入构建缓存，没有复制 Maven 设置、凭据或个人登录。

## 前端原生缓存修正

原 Dockerfile 的 pnpm 安装无独立 store，失败的 RUN 层不能供下一轮复用其新下载文件。本批只把同一条安装命令增加项目专用 `daswork-management-pnpm-10` BuildKit cache mount，并显式指定 `/pnpm/store`。原 pnpm 10.34.5、冻结锁、源地址、安装脚本、应用构建及 Nginx 产物步骤均保持；没有新增重试或延长期限。必要性是减少当前反复网络失败造成的重复下载，复用依赖原生缓存即可，不需要新增下载服务、采集链或生产状态。缓存只供互信的本项目构建，不得由不受信构建写入后复用；原生机制参考 [pnpm 10 Docker 文档](https://pnpm.io/10.x/docker)、[Docker 缓存文档](https://docs.docker.com/build/cache/optimize/)。

第 4 轮[输入及日志](../../management/testing/results/litellm-person-source-20261105-evidence/production-frontend-pnpm-cache/)单独记录仅 `management/frontend/Dockerfile` 一项摘要变化；其余八份关键输入不变。初始元数据错误沿用了 `dockerfilesModified=false`，实际 SHA 和变化清单正确；[原件及更正](../../management/testing/results/litellm-person-source-20261105-evidence/production-frontend-pnpm-cache/input-flag-correction.json)保留，更正后值为 true，不冒称原输入通过。

另以仓库锁定的 `is-number@7.0.0` 完整性值做独立缓存验证，各次保留：

1. [原受控失败探针](../../management/testing/results/litellm-person-source-20261105-evidence/pnpm-cache-failure-probe/result.json)180.03 秒超时。小包下载/安装已完成，但尚未输出主动失败标记或退出 83，不能算预定受控失败流程通过。
2. [整轮禁网补查](../../management/testing/results/litellm-person-source-20261105-evidence/pnpm-cache-offline-after-interruption/result.json)75.66 秒退出 1。pnpm 工具初始化重新执行后 DNS 不可用，尚未进入缓存安装步骤，不能由此判断缓存丢失。
3. [限定安装/执行步骤禁网的补查](../../management/testing/results/litellm-person-source-20261105-evidence/pnpm-cache-offline-steps/result.json)7.47 秒退出 0。保留同一包、锁定完整性值和原缓存 ID，安装 `RUN --network=none` 且 `--offline`，日志为复用 1、下载 0；下一条无 store mount 的禁网 RUN 成功加载包并验证输入。pnpm 工具初始化仍为原同版本步骤，不能把整个构建解析/初始化称为完全无网络。

只有第 3 次补查通过其选定范围，未追认第 1 次主动退出 83，也不拼成整组同次通过。测试镜像核对归属后已删除；BuildKit 的独占测试 cache ID 保留一份公开小包，不清理其他构建缓存。该验证只证明中断后的离线缓存复用和安装产物，不替代完整应用依赖、编译或镜像启动。第 5、6 轮源码及锁文件与第 4 轮完全相同，只复用已保留的真实依赖缓存；每轮独立输出，不拼成整链通过。


## 正式验收及保留边界

正式验收未执行，零付费调用；本批没有运行 Desktop/app-server 推理或共享部署切换。原生来源探针原有 28 个容器（8 个运行）身份、镜像、状态和端口保持，无自有容器、网络或卷残留；上述第 2–4 轮保留检查通过；第 5、6 轮亦通过容器及当前源码输入保留检查。

生产镜像仍未构建通过；镜像内 JAR/dist 与隔离启动未验，不能用现有宿主 JAR/dist 或测试镜像替代。原生能力探针、缓存定向补查与完整构建分开结论；未重复未受影响的 Desktop、Java 或前端应用基线。完整人员聚合、全部受权历史、完整 writer、多 Native 预算拒绝/恢复、真实企业许可、CNY 适用费项、正式拓扑及发布门禁继续开放。旧 Key、UNKNOWN、CSV 与真实存量未证明排空，继续保留旧读取和必要清理。

## Git 与已有资源保留

开始快照包含 26,908 份既有文件。中途文件核对没有缺失，变化仅为本批三份现行进度文档及前端 Dockerfile；新增开发记录、探针和日志另存独立目录，没有覆盖旧测试输出。

暂存区不能记为全程不变：本批 09:17 UTC 观测到相比开始新增 3,467 个暂存路径、4 个已有路径的暂存版本变化，未见路径移除。执行记录没有暂存、提交、重置或 checkout，变化来源未确定；未将索引改回。前后索引、完整差异和这四份原暂存内容另存[观测与保留目录](../../management/testing/results/litellm-person-source-20261105-evidence/index-change-observation/)。早期“暂存区未变”只对应早期检查点；最终按观测后的索引再次核对，不伪称开始摘要一致。

原证据目录：[litellm-person-source-20261105-evidence](../../management/testing/results/litellm-person-source-20261105-evidence/)。历史失败及原日期保留，不将独立轮次拼接为整链通过；整体 Goal 未完成。
