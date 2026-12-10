# Docker 4GiB 后的启动、登录和祖先预算续验（2026-11-06）

当前结论：已按用户授权将 Docker VM 内存设为 4096MiB 并重启，实际 engine 可用约 3.82GiB，CPU 仍为 8。相同输入下，最小 Java、两个真实 Main 登录以及随后原双 Native 用例中的启动、登录、助手和双方预备请求均已通过。原祖先预算用例仍失败：未在原 45 秒内观察到双方预占提交门到达事实，peer 出现发送请求失败；祖先竞争、叶子隔离和双方恢复不能计为通过。没有产品修复、测试侧业务适配或多实例部署方案变更。

## 本机结果与范围

| 独立标识 | 本轮结果 |
| --- | --- |
| `ce0d131c` | Docker 环境变更：仅新增 `MemoryMiB=4096`，其余设置核对保持；原 28 个容器、48 个卷名保留。10 个已停 HiMarket／旧 k3d 容器自动重启策略改为 `no`。 |
| `2d5ee0f1` | 最小 Java 退出 0／55.22 秒；31.258 秒返回 200，原 120 秒期限保持。原 JAR、319 个依赖和 1317 个应用文件一致。 |
| `e70021b0` | 单 Native、两个真实 Main 登录隔离退出 0／215.76 秒；登录响应 1167／1726ms，双方 READY、两把 Key 和 86400 秒时长断言通过；无推理。 |
| `633427e7` | 原 30 秒稳定窗口负载 51.43／40.56／32.62，门槛 16 未满足；退出 2，未启动 Playwright 或 Docker 资源变更。 |
| `b5cf4c14` | 后续新资源观察后，以新标识通过原稳定窗口（4.66／3.91／4.28）。原双 Native／共享 Redis 用例驱动退出 1／613.75 秒；JUnit 一个失败、零跳过。完整产物核对退出 0，1916 个源码和 569 个产物保持。 |

最后一轮初始 Java 日志记录进程启动 31.091 秒，重建后 67.907 秒，均通过原就绪检查；真实 Main 登录响应 2685／1014ms。双方助手探测在原 3 秒外层／2 秒握手规则内成功，两个员工均有已完成的预备 turn，不借用独立登录轮来补认这些事实。不同直属 Team／叶子 Tag 与共同两级祖先的三层绑定已到达原检查点。

## 失败事实及证据边界

失败位于原 `native-multi-reservation-race.ts:54`：等待双方 `arrived` 事实 45000ms 后仍为 false。peer 的原线程先出现 `stream disconnected before completion: error sending request`，其助手探测成功、无启动失败；保留的竞争路由完成事件只有 primary 的 HTTP 200。不能把该 peer 终态当作预算拒绝，也没有“双请求同时经过原生预占管线”的证据，不能据此认定 LiteLLM 原子预算实现有 bug。

当前网关在请求处理结束的 `finally` 中才写事件；缺少一条完成事件不能证明连接或处理函数从未进入。现有夹具在停止时删除自己的 TLS／fault 临时目录，原用例也仅在两个轮询均成功后保存 `arrivals`，因此本轮未保留完整的双方 arrived／released／pipeline 原件。不重建、不借用另一轮补齐。详见[同轮失败限定](../../management/testing/results/litellm-ancestor-docker4g-stable-20261106-evidence/race-failure-qualification.json)。

失败后的 finally 已恢复原预算最大值、Key 摘要保持；这只证明清理不变量，不能替代恢复后双方原 Key／thread 的成功业务请求。叶子隔离及双方恢复断言尚未执行通过。

## 环境观察、保留及下一步

关闭自动重启策略时，Docker 意外拉起 8 个已停 HiMarket 容器；保留检查拦住后续操作，已将这 8 个精确停回，再执行 Docker 停止、内存设置及启动。没有隐去该异常。最终 28 个原容器全部停止、48 个卷名保持，10 个自动启动策略维持 `no`，所有本轮专属容器／网络／卷及 Electron／app-server 子进程已清理。[环境原件](../../management/testing/results/litellm-docker-4g-restart-20261106-evidence/README.md)记录变更及恢复检查。[Docker 资源设置说明](https://docs.docker.com/desktop/settings-and-maintenance/settings/)说明该额度属于 VM；4GiB 是本次环境值，不是性能保证。

宿主压力仍波动：登录隔离清理后的约 45.22 秒、零运行容器窗口，逻辑换入约 11.222GiB／换出 9.581GiB；后续窗口负载曾回落，原双 Native 轮又最高约 193.04。一次同轮 guest 样本可用约 0.92GiB、未见 OOM，同时有少量 guest 换出；不排除 guest 压力，也不把宿主逻辑换页等同物理磁盘吞吐。降低内存与重启是组合干预，不能唯一归因于内存额度，亦不能将“所有资源问题已解决”列为结论。

运行前实际 workspace 二进制与 manifest 均为 `0.158.0-alpha.2.1`，SHA 核对通过。暂存基线、3349 个相关输入、本轮入口私有 config.toml 的原字节及 0600 模式保持；未复制个人登录。先前封存证据只读。运行前 TypeScript、用例发现和 Python 语法检查通过，未与 Java／Native 启动并发执行编译；没有产品代码改动，不重跑未受影响的完整基线。

下一步先缩小到既有 Main／app-server → 原严格 TLS 入口的发送失败，关键阶段及时保留脱敏传输错误、网关生命周期及双方原始提交门事实；先得到可验证原因或新的环境条件，再启动原祖先完整场景。保持原转发、断言、期限和零重试，不改成另一种部署方案来绕过失败。

- 开发：完成本轮环境变更、诊断和证据核对，没有产品／原测试规则修改。
- 本机：Java 与登录本轮通过；原祖先预算完整场景未通过，当前阻碍推进到 peer 发送失败／双方提交门未到齐，唯一原因未证。
- 正式：企业许可、实际 CNY、生产故障矩阵、旧系统退出和发布门禁仍未完成。
- 授权边界：Tag writer 仅证据和提案；取消释放及 managed DELETE 不实施；多实例部署优化仍留在 [Issue #8](https://github.com/Linnanli/dasWork/issues/8)。

原件：[最小 Java](../../management/testing/results/litellm-java-docker4g-20261106-evidence/README.md)、[登录隔离](../../management/testing/results/litellm-login-docker4g-20261106-evidence/README.md)、[未启动轮](../../management/testing/results/litellm-ancestor-docker4g-20261106-evidence/README.md)、[原双 Native 独立轮](../../management/testing/results/litellm-ancestor-docker4g-stable-20261106-evidence/README.md)。各轮独立解释，不拼接成整链通过。
