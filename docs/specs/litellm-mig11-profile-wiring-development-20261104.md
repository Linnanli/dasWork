# LiteLLM 生产 profile 网关身份接线

日期：2026-11-04。用户已明确允许补齐配置并联验，接续[前批正常会话三轮记录](litellm-mig11-profile-session-development-20261104.md)。当前结论：配置修复已交付，定向配置验证及后端打包通过；最新第 4 轮生产 profile 正常聊天、注销及原 Key 清理的 8 个检查点同次通过，运行中构建及原资源保持核对通过。前三轮阻碍/失败保留；正式验收未执行。

## 开发交付

生产 `enterprise-native` profile 将既有 `enterprise.ai.native-credential.gateway-service-id` 接到必填 `ENTERPRISE_NATIVE_GATEWAY_SERVICE_ID`，Compose 使用 `:?` 拒绝缺值或空值。环境示例和部署说明要求显式填写注册身份的 `id`，不能填完整注册项或 `gateway-id`，也不从多身份列表中自动选择首项。

`GatewayCredentialOwnership` 的配置格式、注册身份及 LIVE 校验保持原实现。本次未修改生产 Java 逻辑、表、接口或状态；只是补齐已有配置的部署传递。生产 profile 测试和独立启动夹具同时接入该输入，避免新增必填值使原测试入口失效。正常聊天测试仍从生产 profile 读取该配置，未通过测试 JSON 覆盖。

## 本机验收

独立记录见[机器结果](../../management/testing/results/litellm-native-profile-wiring-20261104.json)和[证据索引](../../management/testing/results/litellm-native-profile-wiring-20261104-evidence/README.md)。

- 6 项 Spring 配置测试同次通过，含未配置身份选择时拒绝读取、已注册列表不能替代显式选择、明确选择非首项，以及原配置合同。
- 4 项实际 Compose 配置检查通过：非首项选择正确传入、默认静默检查、缺值拒绝、空值拒绝。生产 profile 的 15 个必需环境占位符均在后端环境中有接线；未启动容器或输出解析后的完整配置。
- 离线后端打包通过，耗时 66.64 秒。新 JAR 内 profile 与源码逐字节一致，889 个生产类与打包前逐字节相同。新 JAR SHA256 为 `93c734289a7b83feed18accee74c0df3f5d8a9ad41ed5d6c1579f4f256e66615`，profile SHA256 为 `57b5f12518d857c03cc2709cba78f56d25ad5fa00755df42d238dea91fa12131`。
- 管理端测试 TypeScript 检查、修改夹具的定向 lint、启动脚本语法检查通过。未重复未受影响的 Desktop 完整基线；其前批失败和定向复测保持原范围。

历史第 1 次实际联验启动尝试停在第一条 `docker ps -a` 只读资源采集，尚未启动 Playwright、创建本轮容器、登录或发送聊天。独立 Docker 查询 20 秒超时，当前 context 为 `desktop-linux`。已按命令及父子关系核实，只结束本轮 Python runner 和对应只读 Docker CLI；没有重启 Docker、停止共享容器或执行共享部署切换。Docker API 不可用，因此不能声称已完成本轮原容器身份、端口和状态的事后核对。该结果属于启动前外部阻碍，不是新的聊天失败。

保留原启动脚本和阻碍证据；后续 runner 给只读资源基线采集增加 30 秒上限，防止无限等待。当前源码/构建静态封存共 1915 个源码及装配文件、569 个产物，包含实际使用的 AI-free client CJS/ESM、包描述及协议 manifest；该封存采于受阻尝试退出后，不冒充一次已启动的运行中构建核验。

2026-11-04 后续接续：第 2 次启动实际使用上述有界 runner，仍在第一条 Docker 只读查询 30 秒超时，退出 2，未启动 Playwright 或创建容器；[独立阻碍记录](../../management/testing/results/litellm-native-profile-wiring-20261104-evidence/native_profile/native-round2-preflight-blocked.json)。另一次只读探测在 25 秒超时，不算本轮聊天执行。569 个构建产物保持原封存；独立 Stop 测试入口及本机检查已推进，见[接续记录](litellm-native-stop-isolation-development-20261104.md)。

因果边界澄清：gateway-service-id 缺失是确定的配置遗漏，原失败阶段与该路径一致；原轮次没有捕获具体后端抛出点。本批第 4 轮已验证修复后正常聊天和注销成功；原失败未捕获具体后端抛出点，仍不能将该遗漏追认为所有旧失败的唯一根因。

2026-11-04 Docker 可访问性复核：默认受限环境访问同一 `desktop-linux` socket 报权限不足；获准环境 `docker ps -a` 在 0.24 秒成功，28 个容器、8 个运行，context 和 endpoint 相同且没有 Docker 环境覆盖。此前获准查询确实发生超时，但历史根因未证明，不能继续将其当作当前不可用结论。见[复核记录](../../management/testing/results/litellm-native-profile-wiring-20261104-evidence/docker-access-recheck-20261104.json)。

第 3 轮越过 Docker 预检查并创建专属容器，服务启动阶段发生 Docker 操作超时，测试体尚未进入登录/聊天，退出 1、431.02 秒。原生服务只完成数据库同步并持续 health starting，后端处于 created；不判定聊天失败或 TLS 失败。原 28/8 容器身份、状态和端口保持，专属资源清理完成。

第 4 轮仅增加 owned `NATIVE_PROFILE` 启动阶段标记、75 秒一次性无局部变量堆栈及分段脱敏日志采集，未调整业务规则、TLS 或超时。堆栈捕获 Pydantic schema 构建，随后原生服务正常启动；本机同时存在较高负载，但不足以认定第 3 轮超时唯一原因。

第 4 轮最终退出 0，542.80 秒；1 项实际测试及 8 检查点同次通过，包含员工/预算主体、Provider 与模型受权、Desktop 登录原 Key、原生回复、生产 profile 配置路径、页面注销及原 Key CONFIRMED 清理。聊天 Bearer/200，注销新增模型调用 0，旧执行表零写入；客户端及 app-server 均退出。运行中 JAR、67 个前端文件、固定原生镜像与挂载夹具均匹配本轮运行前封存的 1916 份源码/装配输入和 569 个构建产物。原有 28 个容器（8 个运行）的身份、镜像、状态和端口保持，专属容器/卷/网络均为空。原第 1/2 轮预检查超时和第 3 轮启动失败完整保留，没有拼接轮次。

## 正式验收及剩余阻碍

正式验收未执行。本批选定生产 profile 正常聊天/注销本机验收已由第 4 轮完成，不能替代共享部署切换、真实许可/CNY 或完整迁移验收。继续固定 OpenSSL 3、严格 TLS、固定原生镜像和本地合成上游，禁止付费调用。

此前生产接线待确认项已解除。managed 凭据 DELETE、企业 web_search 范围、预算 failed/systemError 收口三项仍等待用户确认，未实施相关规则改动。正式许可/真实 CNY、生产 Dockerfile、当前签名 host/PID/入口、共享部署切换、完整新链及旧存量退出仍未验收。前批 Goal/steer、压缩、Git、终端、MCP 的通过和失败各保留原日期及边界；历史首聊天 HTTP 400 的旧助手具体触发仍缺证，不能由本次配置修复追认。
