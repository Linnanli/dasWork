import NativeAmount from './NativeAmount';
import { Alert, Button, Form, Input, Select, Space, Table, Typography } from 'antd';
import { useEffect, useRef, useState } from 'react';
import { getNativeLogs, NATIVE_LOG_REQUEST_ID_MAX_LENGTH } from '@/api/enterprise/nativeLogs';
import type { NativeLogQuery, NativeLogRow, NativeLogView } from '@/api/enterprise/nativeLogTypes';
import type { UsageRange } from '@/api/enterprise/usageTypes';
import { errorText } from '@/api/enterprise/request';
import { useEnterpriseStore, type EnterpriseIdentity } from '@/stores/enterpriseStore';
import { denied, useAiAccess } from '../ai-catalog/access';
import NativeLogDeployments, { OrganizationLogDays } from './NativeLogDeployments';

export const canReadNativeLogs = (identity?: EnterpriseIdentity) => !!identity &&
  ['ENTERPRISE_ADMIN', 'DEPARTMENT_ADMIN'].includes(identity.role) && identity.purpose === 'NORMAL' && identity.state === 'ACTIVE';

/** Scope changes discard the whole query, including requests still in flight. */
export default function NativeLogs({ range, employeeId }: { range: UsageRange; employeeId?: string }) {
  const generation = useEnterpriseStore(s => s.generation);
  return <NativeLogsContent key={`${generation}:${employeeId ?? ''}:${range.startDate}:${range.endDate}`} range={range} employeeId={employeeId} />;
}

/** Manual independent reads; a personnel detail always queries that exact employee. */
function NativeLogsContent({ range, employeeId }: { range: UsageRange; employeeId?: string }) {
  const generation = useEnterpriseStore(s => s.generation), loseAccess = useAiAccess();
  const [filters, setFilters] = useState({ employeeId: '', departmentId: '', modelId: '', requestId: '' });
  const [status, setStatus] = useState<'success' | 'failure' | undefined>();
  const [view, setView] = useState<NativeLogView>(), [query, setQuery] = useState<NativeLogQuery>();
  const [busy, setBusy] = useState(false), [error, setError] = useState<string>();
  const alive = useRef(true), sequence = useRef(0);
  useEffect(() => { alive.current = true;return () => { alive.current = false;sequence.current++; }; }, []);
  const current = (n: number) => {
    const session = useEnterpriseStore.getState();
    return alive.current && sequence.current === n && session.generation === generation && !!session.token &&
      canReadNativeLogs(session.identity);
  };
  const run = async (next: NativeLogQuery) => {
    const n = ++sequence.current;setBusy(true);setError(undefined);setView(undefined);setQuery(next);
    try { const result = await getNativeLogs(next);if (current(n)) setView(result); }
    catch (failure) { if (!current(n)) return;setError(errorText(failure));if (denied(failure)) loseAccess(); }
    finally { if (current(n)) setBusy(false); }
  };
  const edit = () => { sequence.current++;setView(undefined);setError(undefined);setQuery(undefined);setBusy(false); };
  const unknown = (v: string | null) => v ?? '未知';
  return <section aria-label="独立原生日志">
    <Typography.Paragraph type="secondary">按上方日期范围查询，日期采用上海时间。记录为空不能证明未执行或零费用；原生成功不代表业务完成，金额币种与记录完整性尚未核验。</Typography.Paragraph>
    {employeeId && <Typography.Paragraph>当前员工编号：{employeeId}。历史部门按日志发生时归属筛选，不随当前主部门搬移。</Typography.Paragraph>}
    <Form layout="inline" onFinish={() => void run({ ...range, employeeId: employeeId ?? (filters.employeeId || null), departmentId: filters.departmentId || null,
      modelId: filters.modelId || null, requestId: filters.requestId || null, status: status ?? null, page: 1, pageSize: 20 })}>
      {([['employeeId', '员工编号'], ['departmentId', '部门编号'], ['modelId', '模型编号'], ['requestId', '请求或调用号']] as const).map(([field, label]) =>
        <Form.Item key={field} label={label}><Input aria-label={'日志' + label} value={field === 'employeeId' && employeeId ? employeeId : filters[field]} disabled={field === 'employeeId' && !!employeeId} maxLength={field === 'requestId' ? NATIVE_LOG_REQUEST_ID_MAX_LENGTH : 19}
          onChange={e => { edit();setFilters({ ...filters, [field]: e.target.value }); }} style={{ width: 180 }} /></Form.Item>)}
      <Form.Item label="原生状态"><Select aria-label="日志原生状态" allowClear value={status} style={{ width: 120 }}
        options={[{ value: 'success', label: '原生成功' }, { value: 'failure', label: '原生失败' }]} onChange={value => { edit();setStatus(value); }} /></Form.Item>
      <Button type="primary" htmlType="submit" loading={busy}>查询原生日志</Button>
    </Form>
    {error && <Alert type="warning" title="日志读取失败，旧结果已隐藏" description={error} />}
    {view && <>
      <Typography.Paragraph>匹配的已核验日志 {view.total} 条；核对时间 {view.observedAt}。分页查询期间数据仍可能变化。</Typography.Paragraph>
      {view.organizationDays && <OrganizationLogDays days={view.organizationDays} />}
      <Table<NativeLogRow> rowKey="nativeRequestId" dataSource={view.rows} scroll={{ x: 1200 }} pagination={false}
        locale={{ emptyText: '未查询到已核验日志，不能证明未执行或零费用' }} columns={[
          { title: '请求号', dataIndex: 'nativeRequestId' }, { title: '调用号', dataIndex: 'nativeCallId', render: unknown },
          { title: '模型', dataIndex: 'model', render: unknown }, { title: '原生部署编号', dataIndex: 'deploymentId', render: unknown }, { title: '原生状态', dataIndex: 'status' },
          { title: '错误分类', dataIndex: 'errorCategory', render: unknown }, { title: '开始时间', dataIndex: 'startedAt' },
          { title: '结束时间', dataIndex: 'endedAt', render: unknown }, { title: '网关耗时(ms)', dataIndex: 'durationMs', render: unknown },
          { title: '输入 token', dataIndex: 'inputTokens', render: unknown }, { title: '输出 token', dataIndex: 'outputTokens', render: unknown },
          { title: '总 token', dataIndex: 'totalTokens', render: unknown }, { title: '原始金额（币种未核验）', dataIndex: 'rawAmount', render: (value: string | null) => <NativeAmount value={value} /> }
        ]} />
      <Space><Button disabled={!query || query.page <= 1 || busy} onClick={() => query && void run({ ...query, page: query.page - 1 })}>上一页日志</Button>
        <span>{view.totalPages === 0 ? '暂无日志分页' : `第 ${query?.page} 页 / ${view.totalPages} 页`}</span>
        <Button disabled={!query || query.page >= view.totalPages || busy} onClick={() => query && void run({ ...query, page: query.page + 1 })}>下一页日志</Button></Space>
      <Typography.Paragraph type="secondary">首 token 耗时未知：尚未核验流式来源。部门筛选使用记录时的部门及祖先归属。</Typography.Paragraph>
      <NativeLogDeployments reference={view.deployments} />
    </>}
  </section>;
}
