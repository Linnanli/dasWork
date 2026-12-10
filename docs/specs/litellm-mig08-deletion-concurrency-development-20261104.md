# MIG-08 实际删除竞态与未知回执增量

日期：2026-11-04。当前结论：独立模型删除组选定实际联验通过；模型/凭据整组未通过，受控 Runtime 的 managed 凭据 DELETE 入口缺口待用户确认后修复。正式及完整新链未验。前批[页面闭环](litellm-mig08-deletion-ui-development-20261101.md)保留 2026-11-01 的启动入口、镜像和验证范围，不覆盖本批发现。

开发交付：新增专用隔离 ASGI 传输夹具、Compose 覆盖和实际浏览器/API 测试。夹具在真实受控入口外暂停明确指定的删除，或让内部实际处理完成后以 503 遮断回执；不替换业务响应、原生处理器、认证或许可。暂停上限 8 秒，未放宽管理接口超时。复用既有部署、独立 PG、OpenSSL 3.6.2 严格 TLS 和原生 API，没有修改生产代码、schema、后台任务、模型客户端或 app-server；新增文件仅用于隔离验收。

本机分轮证据见[结果清单](../../management/testing/results/litellm-mig08-deletion-concurrency-20261104.json)及[原始材料](../../management/testing/results/litellm-mig08-deletion-concurrency-20261104-evidence/README.md)。每轮单 worker、零自动重试，不合并为完整整链通过。

| 轮次与范围 | 同次结果 |
| --- | --- |
| 第 1 轮 `DELETION`，`c92d43ae`，131.89 秒 | 整组失败。模型暂停后配置写入、第二命令被拒绝，原命令重放只读 SENDING；释放 401 毫秒后实际删除 200。凭据竞争检查后释放 252 毫秒，受控入口返回 404，Java 保持 UNKNOWN，测试在预期 DELETED 处失败。后续回执遮断和后来保存未执行，不能记通过 |
| 第 2 轮 `DELETION_MODEL`，`b52ea894`，135.81 秒 | 独立模型组 1 项通过，含三个阶段的检查记录。暂停 373 毫秒，竞争写入及第二命令均为 409 `MODEL_DELETE_PENDING`；原命令重放不再发删除，释放后 DELETED。第二模型实际删除 200、对 Java 遮断为 503；页面和原查询/重放维持 UNKNOWN、NOT_VISIBLE、无确认时间，第二命令及配置改写继续拒绝，凭据删除被当前绑定保护拒绝 |
| 镜像内入口对照，`2ec17395`，禁用网络 | 实际已安装 ProcessIngress 的 managed GET/PATCH 均进入下游标记，managed DELETE 返回 404 `NATIVE_INGRESS_NOT_ALLOWED` 且未进入下游，旧 `c8` DELETE 可进入。此项只证明入口分类，下游是明确标记夹具，不是实际原生删除 |

第二轮最终回读：实际原生模型删除共两次，内部状态均 200、交付给 Java 为 200/503；查询、重放和被拒绝的新命令均未增加发送。原生模型 0、凭据 2、SpendLogs 0；业务保留两个配置与两个映射，一笔 DELETED 和一笔 UNKNOWN，UNKNOWN 模型当前绑定仍保留，旧执行链六表和 operation 均零写入。没有健康推理、供应商或付费模型调用，也没有模拟许可。凭据后来保存与旧成功隔离的本批实际场景未执行；前批通过仍按前批范围保留。

本批测试类型检查、定向 lint、Python 语法、最终格式和本批文件差异检查通过。全局 `git diff --check` 仍退出 2，仅指向前批 `goal_steer/native-round1.log` 两处原始尾空格；初始及最终均存在，该日志摘要保持，未为格式检查改写原证据。运行中核对 JAR、前端文件、固定镜像、已安装 policy 和挂载夹具；源码及 565 份构建产物运行后摘要保持。仅测试及文档变化，不重跑未受影响的 Desktop 全基线或前批普通删除。首次本机入口探针因 macOS 无 Linux `/proc`，在 ProcessControl 构造时拒绝、未进入路由；失败记录保留，随后在固定镜像中验证，没有替换进程身份检查。

当前阻碍的具体证据是[入口及适配源码](../../management/testing/results/litellm-mig08-deletion-concurrency-20261104-evidence/managed-credential-delete-ingress-finding.json)和[镜像内对照](../../management/testing/results/litellm-mig08-deletion-concurrency-20261104-evidence/managed-credential-ingress-probe.json)。`process.py:236` 的 DELETE 正则只接受 `dw-provider-数字-c数字`，当前 Java `NativeCredentialApiAdapter.deleteManaged` 使用 `dw-provider-数字-managed`。GET/PATCH 已支持 managed；实际第 1 轮 404 与该入口缺口一致，原轮未保存原生响应正文，错误分类另由镜像内对照证实。2026-11-01 正向证据使用 `sha256:d28bef…`，本批固定 `sha256:8ee756…` 及受控 policy 入口，不能用旧通过覆盖当前失败。

已按用户要求“新发现业务逻辑错误或必须改变规则时，仅停止相关部分说明证据并等待确认”暂停凭据修复。拟议最小改动仅为 DELETE 名称白名单补 managed，复用既有原生认证、进程保护和 Java 绑定/修改代次保护；未实施、未重建镜像。确认后需补入口拒绝/原生授权/保护回归，以及凭据删除竞态、回执丢失和后来保存的实际联验，不能将本批独立模型通过回填为凭据整组通过。

| 阶段 | 当前结论 |
| --- | --- |
| 开发交付 | 实际验证夹具交付；模型实现无需本批改动；凭据接线缺口未修复，待确认 |
| 本机验收 | 独立模型组通过；模型/凭据整组第 1 轮失败保留，凭据后续暂停 |
| 正式验收 | 未执行；完整链、适用许可、CNY、多实例、部署及发布门禁均未关闭 |
| 剩余阻碍 | 上述凭据入口修复待授权；企业网页搜索范围问题按前批保持；原始无 Key HTTP 400 的助手退出/超时触发仍缺原证 |

本批初始 2809 份已有修改/未跟踪文件均保留；仅现行范围、实施计划和测试入口文档发生预期变化，HEAD 和暂存区不变。两轮及入口对照后原 28 个容器、8 个运行实例的身份、镜像、状态及端口保持，三个本批标签无容器、网络或卷残留。原始材料和原失败不改写，完整摘要与保留检查见结果目录。
