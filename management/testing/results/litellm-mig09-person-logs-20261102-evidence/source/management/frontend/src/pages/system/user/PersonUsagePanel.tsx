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

/** Reuses the enterprise-admin log contract; scoped history is not inferred from current membership. */
export default function PersonUsagePanel({ personId, onUnavailable }: { personId: string; onUnavailable: (status: 403 | 404) => void }) {
  const identity = useEnterpriseStore(state => state.identity);
  const [range, setRange] = useState(initialRange);
  if (identity?.role !== 'ENTERPRISE_ADMIN') return <Alert type="info" title="当前来源不支持可靠的受权人员历史过滤"
    description="当前状态：UNSUPPORTED。当前人员管理范围不能授权读取其全部历史；不使用员工全局消费或当前主部门替代。" />;
  return <section aria-label="人员历史日志">
    <Typography.Paragraph>查询此员工的原生日志参考，可按历史部门、模型及状态筛选。日志条数不是完整调用次数，不与当前预算或企业日聚合相加。</Typography.Paragraph>
    <Form layout="inline">
      <Form.Item label="人员日志起始日期"><Input aria-label="人员日志起始日期" type="date" value={range.startDate} onChange={event => setRange({ ...range, startDate: event.target.value })} /></Form.Item>
      <Form.Item label="人员日志结束日期"><Input aria-label="人员日志结束日期" type="date" value={range.endDate} onChange={event => setRange({ ...range, endDate: event.target.value })} /></Form.Item>
    </Form>
    {validUsageRange(range) ? <AiAccessContext.Provider value={() => onUnavailable(403)}>
      <NativeLogs range={range} employeeId={personId} />
    </AiAccessContext.Provider> : <Alert type="warning" title="请选择最多 31 天的有效日期范围" />}
  </section>;
}
