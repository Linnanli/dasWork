# 待用户确认：Git 发送前取消的原结果查询

第二轮实际原生场景在 `turn/start` 被暂停、尚未交给真实 app-server 时，通过现有页面取消；连接实际关闭，暂停包没有转发，本地清理状态断言 `CLEARED` 已通过。随后同一原编号读取抛出 `thread not loaded`。尚未执行终态通知边界，本轮失败，不据此前检查点宣称整组通过。

位置：`desktop-app/src/main/taskExecution/TaskService.ts` 的 `readGitCommitMessage`（约 1007–1013 行）。当前只检查 thread/layout 存在即读原生历史，直到读后才判断是否有已确认的 `nativeTurnId`。尚无确认 turn 的记录不能匹配可信完整结果，提前查询却可能读到不存在的原生 turn。

建议只调整这个只读分支：完成既有认证、归属和仓库绑定校验后，缺少已确认 `nativeTurnId` 时返回已有持久状态，保持 `cancel-requested` 或 `unknown`、无正文及 `archived=null`；已有确认 turn ID 时继续原生历史核验。不得标成功、重发推理、暂存或提交，不吞掉其他历史读取错误。共享 Key、权限和两个原期限保持。

确认后补取消与 UNKNOWN 单测、归属拒绝及既有完整历史读取检查，再重跑本组实际边界、查询/刷新/重启和 Git 零副作用。当前未修改生产源码或业务规则。
