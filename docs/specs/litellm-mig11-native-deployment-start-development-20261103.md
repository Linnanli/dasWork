# MIG-11 原生部署实际启动增量

日期：2026-11-03。当前结论：**隔离启动验证入口已交付，第三轮同次选定场景通过；共享部署切换、MIG-11 整包和正式验收未完成。**

## 范围与交付

按[业务审查](litellm-integration-business-logic-review-20261028.md)、[现行范围](litellm-native-current-scope.md)、[实施计划](litellm-a04-implementation-plan.md)及[旧链退出方案](litellm-legacy-exit-plan-20261030.md)继续，承接[前批部署接线](litellm-mig11-native-deployment-wiring-development-20261103.md)。前批只完成配置/构建检查，本批补实际启动和选定通道验证；没有修改已确认业务规则、生产源码、Compose、profile 或 JAR。

新增可显式运行的[隔离验证脚本](../../management/testing/native-deployment-smoke.py)。它复用真实 `enterprise-native-compose.sh` 和两份生产 Compose，以额外测试覆盖指定唯一项目、带本批标签的网络/卷、回环随机端口、全新 PG/Redis 和证书。原生 schema 仅在本轮全新测试数据库中初始化，不执行生产迁移。生产已有数据库与已应用 SQL 不改写，不切换共享部署。

脚本要求本机已有的原生/JRE 镜像及各自完整镜像 ID，关闭拉取/构建。后端用精确 JRE 镜像直接启动只读挂载的现有 JAR，未验证 Dockerfile 重新构建；JAR profile 与当前源码逐字节相同。原生使用当前镜像实际 policy factory/ENTRYPOINT、HTTPS 和 `LITELLM_SESSION_ADMISSION_V1`，没有换成假服务器或模拟许可。

测试使用一日有效 CA、双向证书及独立 Java bundle；原生仅挂载自身所需证书/配置，无法读取 Java 控制端私钥及环境文件。fleet/trust/route/channel 文件是本轮独立声明的测试配置，引用实际镜像/容器 ID；未导入 host/PID/入口采集观察，不能作为完整部署证明或模型资格。测试网络为独立普通 bridge，不声称阻断外网；模型列表为空，Provider 地址为测试域名，不启用模型或发送推理。

新增文件仅为测试入口、记录和报告，没有新增生产 API、表、状态、后台任务、服务或模型客户端。必要的测试覆盖用于在不替换现有部署的条件下核实真实装配，已有负责层继续执行证书、摘要、身份及会话检查。

## 本机验收与分轮失败

原始证据：[目录](../../management/testing/results/litellm-mig11-native-deployment-start-20261103-evidence/)。结构化结果：[报告](../../management/testing/results/litellm-mig11-native-deployment-start-20261103.json)。三轮均已观察到进程终态，不拼接各轮结果。

| 轮次 | 观察结果 | 原因及边界 |
| --- | --- | --- |
| 第 1 轮 | 失败，仅完成独立配置解析 | 本机 Docker 的 internal 网络没有实际发布主机端口，脚本读取空端口数组失败；原脚本、失败及日志保留。随后独立 Redis 探针确认 internal 与普通 bridge 的差异，探针资源清理完成 |
| 第 2 轮 | 失败，实际原生及 Java profile 已启动 | 测试把原生加密落库值与提交明文直接比较；既有原生实现及集成测试均明确其加密保存，属于本批测试断言错误。原失败保留，未修改生产加密或凭据合同 |
| 第 3 轮 | 同次选定场景通过，10 个检查点，进程退出 0 | 修正为原生容器内用其自带解密函数比对，只输出布尔结果；此轮独立完成下列全部检查，不累加前轮数量 |

第三轮同次观察：

- 生产 Compose 入口实际解析到 `management,enterprise,enterprise-native`，固定原生服务及完整 JAR 均启动并响应；当前 JAR SHA256 为 `c101c277e78f2bd408ebced345fd53a518451b748bee933bd14ba00ebb4824c1`。
- Java 公共初始化、Web 登录、Provider 创建及原生凭据保存/现状查询实际成功；原生数据库保存密文，容器内解密与本轮提交值一致。公共元数据仍为 `PRESENT`、`submittedValueConfirmed=false`，测试没有改变公开确认语义，也不输出明文或密文。
- 物理 mTLS 已登记 worker 的未知 Key 返回 403 `SESSION_KEY_NOT_ACTIVE`；同 CA 未登记客户端返回 401 `SERVICE_IDENTITY_UNTRUSTED`。普通 HTTP 返回 403 `SERVICE_CHANNEL_REQUIRED`，无客户端证书在 TLS 阶段拒绝。
- 实际原生容器使用自身配置的证书、CA、Java 服务端 pin、`MtlsControlClient` 和当前 `SessionAdmission`，未知会话检查拒绝；它是负向通道验证，未执行模型推理或正常 Key 准入。
- 没有许可环境注入或许可 mock；有效输入的 `/organization/new` 返回真实 403 企业许可拒绝。原生 Key 和 Java 会话 Key 均为 0，模型及付费调用为 0。

本轮使用的镜像、运行中容器身份/入口/端口、各检查结果及清理保留在同一目录。三轮各自退出后均保持原有 28 个容器、8 个运行实例的身份、镜像、状态及主机端口。三轮清理命令均成功；第一轮仅记录容器残留数，第二、三轮另记录网络/卷，最终独立核对全部本批标签资源无残留。

文档收口脚本首次因第一轮旧格式缺少网络残留字段而在写文档前报错，原脚本及错误保留；修正为逐轮按实际存在的字段核对，并以最终独立检查补齐当前残留核对，不向原轮次填造字段。

未重跑前批未受影响的 Spring/Compose 配置测试、后端编译或前端/Desktop 测试。最终核对脚本语法、源文件/JAR 摘要、文档链接、差异、开批 12108 个文件及 index/staged/HEAD；旧证据、SQL、桌面及 app-server 保留结果见结构化报告和封存清单。

## 用户仍不能完成的操作、阻碍与下一步

本批解决“只有配置检查，没有实际启动证据”的缺口。当前共享企业服务未切换，不能由本批结果认定员工正常登录发 Key、启用模型、正式推理、预算/CNY 或迁移整体可用；10 个检查点也不等于 10 项独立测试或完整新链通过。

正式环境仍缺有效企业许可、真实 CNY 定价/预算验收、实际部署输入与当前 host/PID/入口采集导入，以及 Java/Main/Hook/helper 完整正常和故障矩阵。已有合成模型/模拟许可的旧批次不能替代。本期不增设许可替代能力、不重置累计付费上限，必要未知结果查询、安全撤销/清理及 SQL 兼容继续保留。

下一步优先核对其余实施包在当前新链下的入口与故障缺口，继续不依赖正式许可的已授权开发；实际部署材料具备后，在独立环境完成正常会话、授权预算及协调切换验收。当前单 worker/字面 IPv4 证明边界保持，多实例另验。
