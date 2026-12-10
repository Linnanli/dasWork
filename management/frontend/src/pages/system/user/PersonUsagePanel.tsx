import { Alert, Form, Input, Typography } from 'antd';
import { useState } from 'react';
import { validUsageRange } from '@/api/enterprise/usage';
import type { UsageRange } from '@/api/enterprise/usageTypes';
import { AiAccessContext } from '@/pages/admin/ai-catalog/access';
import NativeLogs from '@/pages/admin/ai-overview/NativeLogs';
import { useEnterpriseStore } from '@/stores/enterpriseStore';

function initialRange(): UsageRange {
  const endDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date());
  return { startDate: new Date(Date.parse(endDate) - 6 * 86_400_000).toISOString().slice(0, 10), endDate };
}

/** The server scopes recorded departments independently of this person's current membership. */
export default function PersonUsagePanel({ personId, onUnavailable }: { personId: string; onUnavailable: (status: 403 | 404) => void }) {
  const identity = useEnterpriseStore(state => state.identity);
  const [range, setRange] = useState(initialRange);
  if (!identity || !['ENTERPRISE_ADMIN', 'DEPARTMENT_ADMIN'].includes(identity.role)) return null;
  return <section aria-label="人员历史日志">
    <Typography.Paragraph>查询此员工的原生日志参考，可按历史部门、模型及状态筛选。日志条数不是完整调用次数，不与当前预算或企业日聚合相加。</Typography.Paragraph>
    {identity.role === 'DEPARTMENT_ADMIN' && <Alert type="info" title="仅显示发生时直属部门在当前管理授权内的日志"
      description="当前员工主部门不能授权读取其全部历史；缺少可靠部门标识的记录不展示，空结果不表示未使用。部门日聚合及人员完整统计仍未接入。" />}
    <Form layout="inline">
      <Form.Item label="人员日志起始日期"><Input aria-label="人员日志起始日期" type="date" value={range.startDate} onChange={event => setRange({ ...range, startDate: event.target.value })} /></Form.Item>
      <Form.Item label="人员日志结束日期"><Input aria-label="人员日志结束日期" type="date" value={range.endDate} onChange={event => setRange({ ...range, endDate: event.target.value })} /></Form.Item>
    </Form>
    {validUsageRange(range) ? <AiAccessContext.Provider value={() => onUnavailable(403)}>
      <NativeLogs range={range} employeeId={personId} />
    </AiAccessContext.Provider> : <Alert type="warning" title="请选择最多 31 天的有效日期范围" />}
  </section>;
}
