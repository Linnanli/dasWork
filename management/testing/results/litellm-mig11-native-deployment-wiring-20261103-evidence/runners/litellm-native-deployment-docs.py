from pathlib import Path
root=Path('/Users/nallylin/Documents/code/dasCowork');record='litellm-mig11-native-deployment-wiring-development-20261103.md'
p=root/'management/README.md';v=p.read_text();needle='# DasWork 企业管理项目\n\n';assert v.startswith(needle);v=v.replace(needle,needle+'2026-11-03 新增可选的[企业后端原生接入入口](docs/enterprise-native-deployment.md)：显式 profile/Compose 覆盖接通既有管理 API、会话 Key、Hook mTLS 和部署证明文件配置。交付及本机配置验收见[本批记录](../docs/specs/'+record+')；未启动或切换共享部署，不能据此宣称原生服务、正式许可/CNY 或整链验收完成。\n\n',1);p.write_text(v)
p=root/'docs/specs/litellm-native-current-scope.md';v=p.read_text().replace('更新：2026-11-03（含 MIG-11 旧准入准备退出增量；','更新：2026-11-03（含 MIG-11 可选原生部署接线及旧准入准备退出增量；',1);needle='\n\n';pos=v.find(needle,v.find('更新：'));assert pos>0;v=v[:pos]+ '\n\n本批 [MIG-11 企业后端原生部署接线]('+record+')交付可选 Spring profile 和 Compose 入口，连接运维已部署服务，复用既有校验、交付 Redis 与部署文件合同。4 项 Spring 配置测试及最终 19 项 Compose 检查通过；未启动服务或执行共享切换，实际许可/CNY、部署证明内容、完整新链及正式验收仍开放。'+v[pos:];p.write_text(v)
p=root/'docs/specs/litellm-legacy-exit-plan-20261030.md';v=p.read_text();pos=v.find('\n\n')+2;v=v[:pos]+'2026-11-03 部署接线进度：[本批]('+record+')新增企业后端的可选原生 profile/Compose 入口，固定新会话准入合同并传入现有 mTLS、管理凭据及受信部署文件配置。本机只完成配置和构建核对，未启停共享部署；不证明存量退出、SQL 依赖解除或协调切换完成，原结果查询、UNKNOWN 和安全清理继续保留。\n\n'+v[pos:];p.write_text(v)
p=root/'docs/specs/litellm-a04-implementation-plan.md';v=p.read_text();marker='| MIG-11 协调切换和旧依赖退出 |';rows=v.splitlines();found=0
for i,line in enumerate(rows):
 if line.startswith(marker):
  parts=line.split('|');assert len(parts)>=6;parts[3]=' 新增可选企业后端原生 profile/Compose 接线，见[部署接线增量]('+record+')，只完成配置验收、未切换实际部署；'+parts[3].lstrip();rows[i]='|'.join(parts);found+=1
assert found==1;v='\n'.join(rows)+'\n';v+='\n2026-11-03 MIG-11 可选原生部署接线：已交付企业后端 profile、覆盖文件、环境示例及静默检查入口。Spring 首轮 4 项及打包通过，测试隔离宿主环境后第二轮 4 项通过；Compose 首轮转义断言失败保留，第二轮通过后补齐数字变量名覆盖，最终 19 项/14 个 Spring 变量通过，不累加重复数量。未启动原生或企业服务、未调用模型；正式许可/CNY、实际部署及完整协调切换仍待验，见[本批记录]('+record+')。\n';p.write_text(v)
print('Updated 4 current entry documents')
