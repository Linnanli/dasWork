import { history, useLocation } from '@umijs/max';
import { Alert, Button, Card, Form, Input, Result, Typography } from 'antd';
import { useState } from 'react';
import { validNativeLogBusinessId } from '@/api/enterprise/nativeLogs';
import { validUsageRange } from '@/api/enterprise/usage';
import type { UsageRange } from '@/api/enterprise/usageTypes';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { AiAccessContext } from '../ai-catalog/access';
import NativeLogs, { canReadNativeLogs } from '../ai-overview/NativeLogs';

function initialRange(): UsageRange {
  const endDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date());
  return { startDate: new Date(Date.parse(endDate) - 6 * 86_400_000).toISOString().slice(0, 10), endDate };
}

function LogHistory({ employeeId }: { employeeId?: string }) {
  const [range, setRange] = useState(initialRange), [denied, setDenied] = useState(false);
  const role = useEnterpriseStore(state => state.identity?.role);
  if (denied) return <Result status="403" title="历史日志查看权限已失效" subTitle="旧日志已清除，请重新登录或联系企业管理员。" />;
  return <main aria-label="受权历史日志">
    <Typography.Title level={2}>历史日志</Typography.Title>
    <Alert type="info" title={role === 'DEPARTMENT_ADMIN' ? '仅显示发生时直属部门在当前管理授权内的日志' : '仅显示当前企业范围的历史日志'}
      description="可按员工编号查询已调离人员的受权历史，无需打开其当前人员详情。当前主部门不授权全部历史；缺少可靠归属的记录不展示，空结果不表示未使用。此处不提供人员完整统计或当前人员资料。" />
    <Card title="日志日期" style={{ marginBlock: 16 }}>
      <Form layout="inline">
        <Form.Item label="历史日志起始日期"><Input aria-label="历史日志起始日期" type="date" value={range.startDate} onChange={event => setRange({ ...range, startDate: event.target.value })} /></Form.Item>
        <Form.Item label="历史日志结束日期"><Input aria-label="历史日志结束日期" type="date" value={range.endDate} onChange={event => setRange({ ...range, endDate: event.target.value })} /></Form.Item>
      </Form>
      {employeeId && <Button style={{ marginTop: 12 }} onClick={() => history.replace('/admin/native-logs')}>取消固定员工筛选</Button>}
    </Card>
    {validUsageRange(range) ? <AiAccessContext.Provider value={() => setDenied(true)}>
      <NativeLogs range={range} employeeId={employeeId} />
    </AiAccessContext.Provider> : <Alert type="warning" title="请选择最多 31 天的有效日期范围" />}
  </main>;
}

export default function NativeLogHistoryPage() {
  const location = useLocation(), generation = useEnterpriseStore(state => state.generation);
  const identity = useEnterpriseStore(state => state.identity);
  if (!canReadNativeLogs(identity)) return <Result status="403" title="无历史日志查看权限" />;
  const params = new URLSearchParams(location.search), employeeId = params.get('employeeId') ?? undefined;
  if ([...params.keys()].some(key => key !== 'employeeId') || params.getAll('employeeId').length > 1 || employeeId !== undefined && !validNativeLogBusinessId(employeeId))
    return <Result status="warning" title="历史日志查询链接无效" extra={<Button onClick={() => history.replace('/admin/native-logs')}>重新选择筛选</Button>} />;
  return <LogHistory key={`${generation}:${identity?.id}:${identity?.version}:${identity?.role}:${identity?.purpose}:${identity?.state}:${location.search}`} employeeId={employeeId} />;
}
