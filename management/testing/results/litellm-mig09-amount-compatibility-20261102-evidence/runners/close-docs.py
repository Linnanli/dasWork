from pathlib import Path
import json
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig09-amount-compatibility-20261102-evidence'
meta=json.loads((out/'browser-round3-meta.json').read_text());assert meta.get('state')=='FINISHED' and meta['exitCode']==0
proofs=list((out/'browser-round3').rglob('actual-native-daily-writer-proof.json'));assert len(proofs)==1
proof=json.loads(proofs[0].read_text());assert proof['accepted'] and proof['amountDisplay']['tooltipVerified']
link='[金额兼容增量](litellm-mig09-amount-compatibility-development-20261102.md)'
# Runtime status stays in the implementation plan; contracts link to evidence without claiming formal completion.
p=root/'docs/specs/litellm-integration-business-logic-review-20261028.md';s=p.read_text();a='**当前状态：金额方案已确认，待实现、待本机和正式验收；本轮只同步设计文档。** 原八轮失败、封存结果及各批已通过范围保持原日期和结论，不将确认设计记作故障已修复。';b=f'**当前状态：只读金额兼容及统一展示已实现，选定本机实际 writer → 原生 API → Java → 页面同次通过；正式验收未执行。** 三阶段范围及证据见{link}，完整状态由实施计划维护。原每日八轮失败保持，不把本次选定路径扩展为完整 writer、CNY、上海日聚合或多实例通过。';assert a in s;s=s.replace(a,b);p.write_text(s)
p=root/'docs/specs/litellm-a04-t01-contract-checklist.md';s=p.read_text().replace('### 4.8 原生统计金额只读兼容（2026-11-02 已确认，待实现）','### 4.8 原生统计金额只读兼容（2026-11-02 已确认）');s=s.replace('有效数字上限沿用 38，指数与展开长度须有明确有限上限并覆盖原生合法浮点输出和本次 21 位小数。','原生输入有效数字上限沿用 38，指数与展开长度须有明确有限上限并覆盖原生合法浮点输出和本次 21 位小数。现实现复用严格 JSON 后，金额解析文本最多 128 字符、scale 为 -308 至 324、整数位最多 309；先核对再展开。既有最多 10000 条记录的精确合计可超过输入的 38 位有效数字，输出最多 313 位整数、324 位小数（共 638 字符），不能因合计有效数字变多而截断或舍入。');s=s.replace('本次只更新设计，均未新增通过结论。',f'实际开发、本机和正式结论见{link}；单次选定通过不改变未验项。');p.write_text(s)
p=root/'docs/specs/litellm-management-frontend-design.md';s=p.read_text().replace('### 5.1 原生统计金额展示（2026-11-02 已确认，待实现）','### 5.1 原生统计金额展示（2026-11-02 已确认）');s=s.replace('输入为 Java 返回的未舍入十进制字符串，原值及数据状态继续保留；',f'输入为 Java 返回的未舍入十进制字符串，原值及数据状态继续保留；实现及选定本机验证见{link}。');p.write_text(s)
p=root/'docs/specs/litellm-enterprise-budget-design.md';s=p.read_text().replace('本次设计尚未实现或验收。',f'只读适配和展示的选定本机结果见{link}，不构成新增预算写入或正式验收结论。');p.write_text(s)
p=root/'docs/specs/litellm-native-current-scope.md';s=p.read_text().replace('统计金额只读兼容及统一展示方案已确认、待实现','统计金额只读兼容及统一展示已实现、选定本机同次联验通过')
start=s.index('最新[每日 writer/私有统计入口]');end=s.index('\n\n',start)
s=s[:start]+f'最新{link}：原生金额直接十进制读取、保留原值，前端统一 8 位 HALF_UP 与原值提示；选定实际 app-server/writer → 原生 API → Java → 页面同次通过。前批[每日 writer/私有统计入口](litellm-mig09-day-boundary-development-20261102.md)八轮失败保持；本轮解除其金额解析导致的概览 UNKNOWN，并同次核对原生日标签与日志上海日期 2/1。使用受控时钟、合成上游/价格和模拟许可，上海日聚合、真实 CNY、完整 writer、多实例及正式验收仍未完成。完整状态以实施计划为准。'+s[end:]
s=s.replace('实施及验收尚未完成。',f'只读适配和展示已交付，选定本机结果见{link}，正式验收未执行。');p.write_text(s)
p=root/'docs/specs/litellm-a04-implementation-plan.md';s=p.read_text();lines=s.splitlines()
for i,line in enumerate(lines):
 if line.startswith('2026-11-02 MIG-09 金额兼容与统一展示（当前设计增量）：'):
  lines[i]=f'2026-11-02 MIG-09 金额兼容与统一展示（当前实现增量）：按[T01 只读金额合同](litellm-a04-t01-contract-checklist.md#native-statistics-amount)复用现有原生十进制解析器，组织/部门/日志金额保留原值与有界校验；前端统一最多 8 位 HALF_UP、小额非零与原值提示，修正固定 18 位校验、排序、合计及均值。**开发已交付；本机 37 项单元、22 项 PG、33 项前端及类型/lint/构建通过，当前同一构建的实际 app-server/writer → 原生 API → Java → 页面 1 项同次通过；正式未验。** 详见{link}。前八轮失败保留；未新增 API/表/任务或统计落库，预算写入、原生 CSV、Key 原期限和权限保护保持。真实 CNY、完整 writer、上海日聚合及多实例继续开放。'
 if line.startswith('2026-11-02 MIG-09 每日 writer 与私有统计入口（前批实际范围）：'):
  lines[i]=line.replace('兼容读取与统一展示仍待实现及验收',f'兼容读取和统一展示由后续{link}交付并完成选定本机同次验证')
 if '相关金额方案已由用户确认' in line:
  lines[i]=lines[i].replace('相关金额方案已由用户确认，按[T01 金额合同](litellm-a04-t01-contract-checklist.md#native-statistics-amount)待实现和验收；本次只更新设计，原失败不改写',f'后续{link}已实现只读兼容并完成选定同次联验，原失败不改写')
 lines[i]=lines[i].replace('2026-11-02 金额兼容方案已确认，读取与统一显示待实现',f'2026-11-02 金额兼容与统一显示已接通，选定本机同次结果见{link}')
p.write_text('\n'.join(lines)+'\n')
p=root/'docs/specs/litellm-a04-feature-api-mapping.md';s=p.read_text();s=s.replace('组织聚合及部门单 Tag 日期读取已接，数值校验仍含 18 位小数限制；每日 writer 第八轮实际组织金额被拒绝后概览 UNKNOWN，部门该轮 OBSERVED','组织聚合及部门单 Tag 日期读取复用原生十进制解析，兼容科学计数及尾数；原金额字符串和必要精确合计保留')
s=s.replace('已确认、待实现和验收，预算写入及 CSV 不变',f'已实现并完成选定本机联验，见{link}；预算写入及 CSV 不变')
s=s.replace('现有均值按六位小数显示，分组排序固定填充 18 位；各处金额尚未统一格式','统一金额组件已覆盖概览/部门/日志/分组及图表，均值最终按 8 位展示，排序和合计支持不同小数位')
s=s.replace('已确认、待实现及验收 |',f'选定本机联验通过，见{link}，正式未验 |');p.write_text(s)
p=root/'management/testing/README.md';s=p.read_text();start=s.index('2026-11-02 金额设计补充（纯文档）：');end=s.index('\n\n',start)
s=s[:start]+'2026-11-02 MIG-09 金额兼容及统一展示：[开发及三阶段记录](../../docs/specs/litellm-mig09-amount-compatibility-development-20261102.md)、[分轮证据](results/litellm-mig09-amount-compatibility-20261102.json)。37 项后端单元、22 项 PostgreSQL 集成、33 项前端单元及类型/lint/构建通过；当前同一构建的 DAILY_WRITER 实际 app-server → writer → 原生 API → Java → 页面 1 项通过，核对原值与 8 位显示及原值提示。后端首轮沙箱错误、pnpm 卡住、测试类型/构建引用问题、实际首轮环境超时及第二轮定位器失败与前八轮实际失败各自保留；不累加重复检查，不计入正式验收。受控时钟、合成上游/价格、模拟许可及 0 付费调用边界保持；CSV 仅复用既有原文保持单元回归，未新增实际导出联验。'+s[end:]
s=s.replace('但生产修正和新增实际联验仍待交付，原八轮失败保持','后续金额兼容批已交付并完成选定本机同次联验，原八轮失败保持');p.write_text(s)
p=root/'docs/specs/litellm-mig09-day-boundary-development-20261102.md';s=p.read_text();needle='日期：2026-11-02。';s=s.replace(needle,'历史范围说明：本文保留原八轮失败及当时停点，不改写原结果。金额方案后已获确认，后续'+link+'另轮完成选定实际 writer/API/Java/页面同次验证；当前总体状态以实施计划为准。\n\n'+needle,1).replace('当前结论：测试增量','本批当时结论：测试增量',1);p.write_text(s)
p=root/'docs/specs/litellm-integration-architecture.md';s=p.read_text().replace('本次为已确认设计，运行时尚待实现与验收。',f'只读数据流已接线，选定本机同次验证见{link}；正式验收未执行。');p.write_text(s)
p=root/'docs/specs/litellm-management-frontend-design.md';s=p.read_text().replace('本次只更新设计，现有实现及历史测试尚未按本节迁移；',f'实现已按本节迁移，选定本机结果见{link}，历史测试保留原范围；');p.write_text(s)
p=root/'docs/specs/litellm-a04-t01-contract-checklist.md';s=p.read_text().replace('替代本批原六位金额展示规则，待实现及验收；',f'替代本批原六位金额展示规则，选定本机结果见{link}，正式未验；');p.write_text(s)
p=root/'docs/specs/litellm-a04-implementation-plan.md';s=p.read_text().replace('按[T01 金额合同](litellm-a04-t01-contract-checklist.md#native-statistics-amount)落实只读十进制解析及统一展示、复验已有实际失败路径；',f'已按[T01 金额合同](litellm-a04-t01-contract-checklist.md#native-statistics-amount)实现只读十进制解析及统一展示，选定实际复验见{link}；');p.write_text(s)
print('updated current statuses without rewriting old result artifacts')

p=root/'docs/specs/litellm-a04-implementation-plan.md';s=p.read_text();start=s.index('更新：2026-11-02。');end=s.index('\n\n',start)
s=s[:start]+f'更新：2026-11-02。业务规则以[审查已确认决定](litellm-integration-business-logic-review-20261028.md)为准；架构/合同入口见[当前范围](litellm-native-current-scope.md)。当前结论：代码已分批接通，新链整体及正式验收未完成。最新{link}已实现原生金额只读兼容、统一最多 8 位显示及原值提示；第三轮同一构建的选定实际 app-server/writer → 原生 API → Java → 页面通过。该批第一轮环境超时、第二轮定位器失败，以及前批[每日 writer](litellm-mig09-day-boundary-development-20261102.md)八轮失败各自保留，不回写通过。可靠受权历史、完整 writer、真实 CNY、上海日聚合、多实例和其他实施包剩余项继续开放；各批独立保留，不拼成完整整链。'+s[end:];p.write_text(s)
