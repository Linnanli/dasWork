# LiteLLM 生产镜像 enterprise-native 业务联验（2026-11-05）

当前结论：本批只补测试入口，使用前批原生产 Dockerfile 已完整构建的两份实际镜像，在独占 enterprise-native 环境下完成一次正常桌面聊天、注销和原 Key 清理；第 1 轮同次完整退出 0。生产业务代码、TLS、原生执行和权限规则未改。该结论不覆盖新发现的 Native 取消预占问题、正式拓扑、许可、供应商计费或全包完成。

## 开发交付

`NativeProfileDeployment` 新增显式 `MANAGEMENT_NATIVE_PRODUCTION_IMAGES=true` 入口，只允许独立 `NATIVE_PROFILE` 场景并要求两个不可变本机 image ID。复用原生产 Compose、原 enterprise-native overlay 及既有独占测试环境；末尾测试 overlay 只移除测试构建并指定两份镜像。启动禁用重建和拉取，正常清理保留外部构建的验证镜像。未新增业务 API、持久化状态、模型客户端或账本；默认 profile 测试仍使用原测试产物路径。

本轮测试类型检查、定向 oxlint 均退出 0，Python 运行脚本语法和差异检查通过；没有 Desktop 生产代码或协议改动，不重复完整 Desktop 基线。原有源码和暂存区先封存，前批 600 份证据逐一核对 SHA 后继续工作。

## 实际镜像与运行条件

| 输入 | 本轮实际值 |
| --- | --- |
| 后端生产镜像 | `sha256:04eef48257d443c17a452ecbdae880f375e67302da8e7af43406caa2a0cddc6c` |
| 前端生产镜像 | `sha256:809ca757b0eafe22efc8aac180fb1801e7c68b5f420fc73ba1cb94d4551cd4fc` |
| 镜像内后端 jar SHA256 | `cd08794cee96c88535ec6febf702394a89b3514239389b2e1dba46de2988848c` |
| 固定 Native 镜像 | `sha256:8ee75635f962655bb0487b97627b9b33bf8f70750ed199c7ab02869c473c1a53` |
| app-server | `codex-cli 0.158.0-alpha.2.1`，实际二进制 SHA256 `2499f139b9ef437f3733d41cd1bf35ceee40eb26e9b7d38e04fd27ab9364720e`，与 manifest 核对 |
| 安全及费用条件 | OpenSSL 3.6.2 严格 TLS、临时证书和独占数据库/卷，模拟企业许可、本地合成上游，零付费调用 |

镜像完整构建及普通企业配置启动属于[前批独立证据](litellm-shared-quota-concurrency-development-20261105.md)，本轮没有重新构建镜像，也没有把两次运行拼成同次全链。当前实际 jar 和 68 个前端文件在初次启动及合成价格步骤重启后均与前批镜像封存产物匹配；未以宿主 jar/dist 作为预期产物。两次核对中的后端容器不同，使用的镜像和 jar 相同。

## 本机验收

标签 `6d8fa204`，单 worker、零重试，实际进程 244.94 秒退出 0，JUnit 一项通过。原生产 `compose.enterprise.yml` 加 `compose.enterprise-native.yml` 实际生效，Spring profiles 为 `management,enterprise,enterprise-native`；原生网关配置来自生产 profile，未由 `SPRING_APPLICATION_JSON` 注入替代。合成价格测试仍明确限于测试来源。

同次完成实际员工激活、原生预算主体、Provider 启用、模型资格/授权、桌面登录及原生 Key 就绪。只发出一份会话 Key，默认时长 86400 秒，实测剩余 86397.57039 秒；桌面聊天由锁定 app-server 返回 completed 和预期文本，Bearer/HTTP 200，六张旧执行链表均断言零行。上游合成调用共 2 次，分别为显式健康检查和实际聊天。

随后从正常账户菜单注销，原 Key 清理状态 CONFIRMED，Native Key 数为 0，原桌面会话已撤销，注销新增推理数为 0。Desktop 客户端及本轮 app-server 进程均退出。专属容器、网络和卷均为空，原 28 个容器、8 个运行容器的身份、镜像、状态与端口保持。

原始入口为[逐轮元数据](../../management/testing/results/litellm-production-native-images-20261105-evidence/native_profile/native-round1-meta.json)、[初次产物核对](../../management/testing/results/litellm-production-native-images-20261105-evidence/native_profile/runtime-build-verification-native-round1.json)、[价格重启后核对](../../management/testing/results/litellm-production-native-images-20261105-evidence/native_profile/runtime-build-verification-native-round1-after-price-restart.json)及同目录日志、JUnit、proof 和资源快照。证据和源码封存均保留在[本批目录](../../management/testing/results/litellm-production-native-images-20261105-evidence/)。

## 正式验收与未闭合事项

- 本轮是正常聊天和注销的单节点隔离验收，不覆盖这两份镜像的完整预算/故障/并发矩阵或正式拓扑。前批双 Native 的正常/失败段通过和取消段失败保持各自原范围，新取消预占修复仍等待单独授权；旧 failed/systemError 关闭问题不重开。
- 实际成功轮次仍记录四次助手 `COMMAND_EXITED`，随后聊天有 Bearer 并返回 200。这不证明旧首聊天 HTTP 400 的原现场具体触发，也不追认旧失败根因。
- managed 凭据 DELETE 无新增修复授权，统计完整人员/历史来源、完整 writer 和上海日界、真实存量 Key/UNKNOWN/CSV 排空仍开放，保留旧读取和必要清理。
- 真实企业许可、供应商 CNY/适用费项、正式部署及发布门禁未验；没有付费调用、共享切换、提交、发布或重启用户应用。
