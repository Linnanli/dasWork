import NativeAmount from '../ai-overview/NativeAmount';
import { useState } from 'react';
import { Alert, Button, Card, Descriptions, Form, Input, Space, Spin, Table, Typography } from 'antd';
import { getDepartmentUsage } from '@/api/enterprise/departmentUsage';
import { validUsageRange } from '@/api/enterprise/usage';
import type { UsageRange } from '@/api/enterprise/usageTypes';
import { metricText, usageMetrics } from '../ai-overview/usageMetrics';
import { useBudgetRead } from './useBudgetRead';
import type { BudgetFailure } from './budgetObservation';

const sourceReasons: Record<string, string> = {
  NATIVE_USAGE_PAGE_LIMIT: '记录超过当前完整查询容量，请缩小日期范围后重试。',
  NATIVE_USAGE_PAGINATION_CHANGED: '查询期间统计记录发生变化，请重新查询。',
  NATIVE_USAGE_DEADLINE: '完整查询超时，请缩小日期范围后重试。',
  NATIVE_DEPARTMENT_MAPPING_UNVERIFIED: '部门的统计关联尚未核验，请联系企业管理员。',
  DIAGNOSTIC_ISOLATION_UNVERIFIED: '统计范围尚未完成隔离核验，请联系企业管理员。',
  DIAGNOSTIC_ORGANIZATION_CONFLICT: '统计范围的隔离配置不一致，请联系企业管理员。',
  NATIVE_MANAGEMENT_UNAVAILABLE: '原生统计服务尚未接入，请联系企业管理员。',
  NATIVE_SOURCE_UNAVAILABLE: '原生统计服务暂时不可用，请稍后重试。'
};

function initialRange(): UsageRange {
  const endDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date());
  return { startDate: new Date(Date.parse(endDate) - 6 * 86_400_000).toISOString().slice(0, 10), endDate };
}
export default function DepartmentUsage({ departmentId, onClear }: { departmentId: string; onClear: (kind: BudgetFailure) => void }) {
  const [range, setRange] = useState(initialRange), [draft, setDraft] = useState(range), [notice, setNotice] = useState<string>();
  const read = useBudgetRead(`department-usage:${departmentId}:${range.startDate}:${range.endDate}`, () => getDepartmentUsage(departmentId, range), true, onClear);
  const value = read.error ? undefined : read.data, ref = value?.nativeReference;
  const metrics = usageMetrics(ref?.totals);
  const sourceReason = value?.reasonCodes.map(code => sourceReasons[code]).find(Boolean) ?? '暂时无法完整读取部门统计，请稍后重试。';
  return <Card title="部门日期统计" aria-label="部门日期统计">
    <Typography.Paragraph type="secondary">读取所选部门的单个原生 Tag，包含下级记录，不再相加祖先或子部门。日期采用原生标签，上海日界、币种和上报完整性尚未核验；金额仅供参考，不是当前预算消费、人民币费用或余额。</Typography.Paragraph>
    <Form layout="inline" onFinish={() => {
      if (!validUsageRange(draft)) { setNotice('请选择最多 31 天的有效日期范围'); return; }
      setNotice(undefined); setRange({ ...draft });
    }}>
      <Form.Item label="部门统计起始日期"><Input aria-label="部门统计起始日期" type="date" value={draft.startDate} onChange={event => setDraft({ ...draft, startDate: event.target.value })} /></Form.Item>
      <Form.Item label="部门统计结束日期"><Input aria-label="部门统计结束日期" type="date" value={draft.endDate} onChange={event => setDraft({ ...draft, endDate: event.target.value })} /></Form.Item>
      <Button htmlType="submit" type="primary">查询部门日期</Button>
    </Form>
    <Space wrap style={{ marginBlock: 16 }}><Button onClick={() => void read.refresh()}>刷新部门统计</Button><Typography.Text type="secondary">每 60 秒刷新，页面隐藏时暂停。修改统计日期不改变预算周期。</Typography.Text></Space>
    {notice && <Alert type="warning" title={notice} />}
    {read.error && <Alert type="warning" title="部门统计读取失败，旧结果已隐藏" description={read.error} />}
    {read.loading && <Spin tip="正在读取部门统计"><div style={{ height: 40 }} /></Spin>}
    {value?.state === 'UNSUPPORTED' && <Alert type="info" title="当前来源不支持可靠的受权历史过滤" description="部门 Tag 汇总不能同时核对当前人员权限及请求发生时归属，暂不开放整段历史，不使用员工全局消费替代。" />}
    {value?.state === 'UNKNOWN' && <Alert type="warning" title="部门原生统计来源未知" description={sourceReason} />}
    {ref && <>
      <Descriptions size="small" items={[
        { key: 'calls', label: '部门原生记录次数', children: ref.totals.nativeCalls },
        { key: 'success', label: '部门原生调用成功率', children: metricText(metrics.successRate) },
        { key: 'input', label: '部门输入 token', children: ref.totals.inputTokens },
        { key: 'output', label: '部门输出 token', children: ref.totals.outputTokens },
        { key: 'cacheRead', label: '部门缓存读取输入 token', children: ref.totals.cacheReadInputTokens },
        { key: 'cacheWrite', label: '部门缓存创建输入 token', children: ref.totals.cacheCreationInputTokens },
        { key: 'spend', label: '部门原始金额（币种未核验）', children: <NativeAmount value={ref.totals.rawSpend} /> },
        { key: 'mean', label: '部门平均原始金额（币种未核验）', children: metricText(metrics.rawMeanCost) }
      ]} />
      <Table size="small" rowKey="nativeDate" dataSource={ref.days} pagination={false} scroll={{ x: 800 }} locale={{ emptyText: '原生未返回日记录，不能据此认定零使用' }} columns={[
        { title: '原生日期标签', dataIndex: 'nativeDate' }, { title: '原生次数', dataIndex: ['counters', 'nativeCalls'] },
        { title: '原生成功', dataIndex: ['counters', 'successfulCalls'] }, { title: '原生失败', dataIndex: ['counters', 'failedCalls'] },
        { title: '输入 token', dataIndex: ['counters', 'inputTokens'] }, { title: '输出 token', dataIndex: ['counters', 'outputTokens'] },
        { title: '总 token', dataIndex: ['counters', 'totalTokens'] }, { title: '缓存读取输入 token', dataIndex: ['counters', 'cacheReadInputTokens'] },
        { title: '缓存创建输入 token', dataIndex: ['counters', 'cacheCreationInputTokens'] }, { title: '原始金额（币种未核验）', dataIndex: ['counters', 'rawSpend'], render: (value: string) => <NativeAmount value={value} /> }
      ]} />
      <Typography.Paragraph type="secondary">已读取 {ref.pages} 页；分页无原子快照，迟到数据和完整性未知。来源读取时间：{ref.observedAt}</Typography.Paragraph>
    </>}
  </Card>;
}
