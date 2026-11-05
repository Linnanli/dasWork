# 企业原生网页搜索接入边界（待确认）

发现日期：2026-11-04。本批额外扩展的通用 Electron 网页搜索用例失败；不覆盖前批工具、压缩或其他已通过范围，不改写其结论。

- `desktop-app/src/main/taskExecution/NativeCreation.ts:277` 在企业受控 home 明确写入 `web_search = 'disabled'`。
- `desktop-app/tests/e2e/render-units.e2e.ts:213` 及 `support/authFixtures.ts` 的旧用例依赖全局测试 `CODEX_HOME` 中的 `standalone_web_search`、ChatGPT 地址和伪造测试登录。该 home 不能替代 Main 为企业线程生成的受控 home。
- 本批 `generic-round4` 的该项实际走正常企业登录、Main、真实 app-server 及合成 HTTPS 上游。最后回答收到，但无网页搜索过程组，测试失败；不得改断言为通过或在生产 Main 读取个人配置。

恢复企业内置网页搜索将改变请求能力及其认证来源，需要先确认其属于当前接入范围，再核对固定 app-server 的原生搜索协议、受管授权和外部服务费用边界。仅开启标志或复制个人 ChatGPT 登录并不足以交付受控企业能力。

相关开发停在边界核对，不改 app-server、模型客户端或企业生产配置，不做付费请求。其他 Goal/steer、通用夹具及本机验收继续。
