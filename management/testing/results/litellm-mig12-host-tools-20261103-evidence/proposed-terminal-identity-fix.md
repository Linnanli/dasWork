# 宿主终端归属解析修复提案（待确认，未实施）

2026-11-03，MIG-03/12 HOST_TOOLS 第三轮。实际证据见同目录 `native-round3-business-gap.json`、第三轮 proof/JUnit/运行元数据；第一轮失败完整保留。

## 问题和影响

正常工作区按钮创建的终端使用原生 thread 作为会话标识，工作区正确，action 实际执行一次并以 0 退出。模型经实际 app-server 发出 `daswork_app.read_thread_terminal`，Main 成功处理，但结果精确为 `{"terminalAttached":false}`，没有返回当前任务输出。新聊天的界面元数据使用原生 thread，而活跃发送控制器仍使用初始会话编号；Main 的 thread 映射和 owner 绑定落在初始编号，读取只查该分组，漏掉已记录于原生编号下的同任务终端。三轮均失败；第一轮由测试直接创建，第二轮鼠标打开按钮被账户入口遮挡，第三轮通过正常按钮的键盘激活创建终端，排除了仅由测试指定编号造成的影响。遮挡另见 `native-round2-ui-pointer-gap.json`，未修复。

## 最小修复边界

在 Main 现有 `TerminalSessionManager` 统一同一受信原生 thread 的原始会话编号和原生编号的终端归属解析，复用既有映射、会话记录及运行 owner；读取、活动终端选择与已有 attach/关闭行为保持一致。候选终端必须属于当前原生 thread 且窗口 owner 匹配；不能改成全局“最近终端”，不能仅凭 Renderer 自报 thread 编号放宽权限。没有匹配终端仍返回精确的无终端结果。

不增加跨层接口、持久化状态、表、后台任务或模型客户端，不修改 app-server，不自动创建终端、重跑 action、发送推理、替换 Key 或延长期限。实现前需确认；具体局部实现由现有数据结构和回归验证约束。

## 验收

补原始/原生两种标识及相反先后顺序的同 owner 回归，同时验证其他 thread、其他窗口、无运行 owner、owner 关闭及无终端不能读取。确认后重建 Desktop，完整 lint/typecheck/test；重新封存源码和运行构建，再独立实际 HOST_TOOLS 联验。要求读取当前输出、ANSI 清理、无审批误入、刷新/冷重启零重放、恢复后无终端及显式普通续聊、原 Key/各自期限保持。原失败不覆盖，新轮不得拼接为旧轮通过。
