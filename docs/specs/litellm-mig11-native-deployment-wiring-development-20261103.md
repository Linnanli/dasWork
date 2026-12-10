# MIG-11 企业后端原生部署接线增量

日期：2026-11-03。当前结论：**接线已交付，本机配置及构建检查通过；实际部署切换、MIG-11 整包和正式验收未完成。**

## 范围和现有缺口

按[业务审查](litellm-integration-business-logic-review-20261028.md)、[现行范围](litellm-native-current-scope.md)、[实施计划](litellm-a04-implementation-plan.md)和[旧链退出方案](litellm-legacy-exit-plan-20261030.md)继续。前批旧准入准备退出已经封存，本批不重复其单元/PG 检查，不移除原结果查询、UNKNOWN 或安全清理。

现有 `compose.enterprise.yml` 只装配业务 PostgreSQL、Redis、独立交付 Redis 和管理前后端，没有向 Java 配置原生管理 API、会话 Key、物理 mTLS Hook 监听器及部署证明文件。新链测试覆盖文件包含模拟许可、合成上游和测试专用入口，不能直接作为生产部署入口。

本批补齐“企业后端连接运维已部署的原生服务”。不安装原生服务、不初始化其数据库、不提供许可，不启动或替换当前共享服务，不生成部署信任事实。新增 YAML/profile/脚本复用已有 Java 负责层，没有新增 API、表、持久化状态、后台任务、Redis 服务或模型客户端。

## 开发交付

- [可选覆盖文件](../../management/compose.enterprise-native.yml)显式启用 `management,enterprise,enterprise-native`，要求实际 origin、服务端证书 pin、管理 master key、mTLS 服务身份和部署文件摘要；只读挂载既有部署目录，关闭自动创建源目录。Java Hook 端口默认只发布到主机回环地址。
- [Spring profile](../../management/backend/ruoyi-admin/src/main/resources/application-enterprise-native.yml)接入既有 `NativeManagementConfiguration`、`NativeCredentialConfiguration`、`GatewayServiceConfiguration` 和 fleet/worker 通道。两个管理通道复用同一套实际管理配置；会话准入固定为 `LITELLM_SESSION_ADMISSION_V1`。
- 原生 Key 交付复用现有独立无持久化交付 Redis 的 DB 1 和加密配置。会话时长使用既有服务端配置，默认 86400 秒；不增加绝对到期或续期逻辑。
- [脚本](../../management/scripts/enterprise-native-compose.sh)通过两个 dotenv 文件调用真实 Docker Compose，不执行环境文件中的 shell 文本；默认仅静默检查配置。原入口不改动。新增[环境示例](../../management/.env.enterprise-native.example)、真实环境文件忽略规则及[操作说明](../../management/docs/enterprise-native-deployment.md)。
- 证书内容/信任、JSON 摘要和关联、服务身份、授权、预算及存量保护继续由既有服务校验。配置检查不重做这些业务判断，也不把空文件或测试证书当作真实部署证明。

## 本机验收与失败记录

原始证据：[目录](../../management/testing/results/litellm-mig11-native-deployment-wiring-20261103-evidence/)。结构化结果：[报告](../../management/testing/results/litellm-mig11-native-deployment-wiring-20261103.json)。

| 轮次 | 观察结果 | 边界 |
| --- | --- | --- |
| Spring 第 1 轮 | 4 项配置测试通过、0 跳过，251 个测试源文件编译，`package` 成功 | 真实 Spring ConfigData 加载 profile；未启动完整业务应用 |
| Spring 第 2 轮 | 测试增加宿主环境/JVM 参数隔离后，同 4 项通过、0 跳过 | 避免运维本机变量替测试补齐“缺失”输入；仅测试改动，不重复生产打包 |
| Compose 第 1 轮 | `$()` 字符串原文比较断言失败，原 runner 和失败记录保留 | `config` 的 JSON 输出将 `$` 转义为 `$$`；未执行 fixture shell 文本 |
| Compose 第 2 轮 | 19 项通过 | 修正输出转义断言；Spring 变量提取正则只覆盖 9 个无数字变量名，随后扩充 |
| Compose 最终轮 | 19 项通过，14 个 Spring 占位变量均存在于实际解析的后端环境 | 包含有效配置、15 个逐项缺参拒绝、缺失环境文件、默认静默及不执行 shell 文本；不累加重复轮次数量 |

Spring 用例覆盖默认入口不启用原生配置、新 profile 的共同管理配置/固定新准入合同/DB 1/证书和部署文件路径、缺失秘密及摘要不补默认值、默认和自定义既有会话时长。这些是配置级测试，不证明完整 Java 容器启动、证书有效、JSON 内容正确或新链成功。

收口预检首次将 Git 缓存中的既有已删除路径及子模块目录误计为新增；原 runner/失败记录保留。修正为与开批相同的“实际存在的普通文件”口径，不恢复或更改这些路径；第二轮把 Git 新文件 `--no-index --check` 的差异返回值 1（无任何空白错误输出）误判失败，原 runner/返回值亦保留；最终检查同时核对返回值和空诊断。最终保留核对结果单独记录。

JAR SHA256：`c101c277e78f2bd408ebced345fd53a518451b748bee933bd14ba00ebb4824c1`。新 profile 资源与源码逐字节一致；前批封存的 11 个生产类与本 JAR/本机编译类逐字节相同。最终 5 个冻结源码条目与测试版本一致。JAR 未独立启动，没有原生、数据库集成、浏览器、Desktop 或 Provider 调用，本批模型/付费调用为 0。

原有 Docker 28 个容器、8 个运行实例的身份、镜像、状态和主机端口保持，无新增残留。工作区以开批 12035 个文件及 index/staged/HEAD 为保留基线；最终内容、链接、差异及保留核对见报告。历史证据及已应用 SQL 不改写，不提交现有修改。

## 用户仍不能完成的操作与下一步

此入口使运维可以传入真实配置并显式装配后端，但当前共享部署没有切换，用户仍不能据本批结果认定正常企业新链已具备正式可用资格。

下一步需要在独立环境提供实际原生部署、有效企业许可、CNY 定价依据、证书和受信部署文件，沿既有 host/PID/入口采集与导入完成当前来源核对，再验证 Java/Main/Hook/helper 协调、新链正常与拒绝/故障矩阵、旧对象/未知结果与 SQL 兼容。当前直属入口证明的单 worker/字面 IPv4 边界保持，多实例不能套用单实例证据。后续不依赖这些外部条件的实施项继续按计划推进。
