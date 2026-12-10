import { history, useLocation } from '@umijs/max';
import { Alert, Button, Card, Form, Input, Result, Space } from 'antd';
import { useState } from 'react';
import { listTaskKeys } from '@/api/enterprise/taskKeys';
import type { TaskKeySummary } from '@/api/enterprise/taskKeyTypes';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { AiAccessContext } from '../ai-catalog/access';
import AiTable from '../ai-catalog/AiTable';
import { useAiRead } from '../ai-catalog/useAiRead';
import TaskKeyDetail, { keyLabel } from './TaskKeyDetail';
import TaskBusinessFacts from './TaskBusinessFacts';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function SelectedTask({ taskId, generation, credentialId, page, size }: {
  taskId: string; generation?: string; credentialId?: string; page: number; size: 20 | 50 | 100;
}) {
  const read = useAiRead(`task-keys:${taskId}:${generation ?? ''}:${page}:${size}`, () =>
    listTaskKeys(taskId, { generation, page, pageSize: size }));
  const value = read.error ? undefined : read.data;
  const navigate = (params: Record<string, string>) => history.push('/admin/traces?' + new URLSearchParams({ taskId, ...(generation ? { generation } : {}), ...params }));
  return <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
    <TaskBusinessFacts taskId={taskId} generation={generation} />
    <Card title="所选任务的凭据记录" extra={<Button onClick={() => void read.refresh()}>刷新凭据列表</Button>}>
      {read.error && <Alert type="error" title={read.error} />}
      <AiTable<TaskKeySummary> data={value} rowKey="businessCredentialId" loading={read.loading} page={page} pageSize={size}
        onPage={(next, pageSize) => navigate({ page: String(next), pageSize: String(pageSize) })} columns={[
          { title: '业务凭据编号', dataIndex: 'businessCredentialId', render: (id: string) => <Button type="link" onClick={() => navigate({ credentialId: id, page: String(page), pageSize: String(size) })}>{id}</Button> },
          { title: '代次', dataIndex: 'generation' },
          { title: '业务记录创建时间', dataIndex: 'createdAt' },
          { title: '签发回执到期时间（历史）', dataIndex: 'nativeExpiresAt', render: time => time ?? '尚无记录' },
          { title: '业务状态', dataIndex: 'state' },
          { title: '业务撤权时间', dataIndex: 'businessRevokedAt', render: time => time ?? '尚无记录' },
          { title: '原生清理状态', dataIndex: 'nativeCleanupState', render: keyLabel }
        ]} />
    </Card>
    {credentialId && !read.error && <TaskKeyDetail taskId={taskId} credentialId={credentialId} generation={generation} />}
  </Space>;
}
function TaskKeysContent() {
  const location = useLocation(), parameters = new URLSearchParams(location.search);
  const taskId = (parameters.get('taskId') ?? '').toLowerCase(), generation = parameters.get('generation') ?? undefined;
  const credentialId = parameters.get('credentialId')?.toLowerCase();
  const page = Math.min(10000, Math.max(1, Math.floor(Number(parameters.get('page')) || 1)));
  const size = ([20, 50, 100].includes(Number(parameters.get('pageSize'))) ? Number(parameters.get('pageSize')) : 20) as 20 | 50 | 100;
  const valid = uuid.test(taskId) && (!generation || /^[1-9][0-9]{0,18}$/.test(generation)) && (!credentialId || uuid.test(credentialId));
  return <main style={{ padding: 24 }}>
    <Card title="任务追踪与凭据" style={{ marginBottom: 16 }}>
      <Alert type="info" title="按业务任务查询只读记录" description="从已有任务取得业务任务编号。展示已有任务、代次、准入和凭据事实，可单独查回原请求日志；工具时间线和业务完成结果尚未接入。" />
      <Form key={location.search} layout="inline" initialValues={{ taskId, generation }} style={{ marginTop: 16 }}
        onFinish={(values: { taskId: string; generation?: string }) => history.push('/admin/traces?' + new URLSearchParams({ taskId: values.taskId.trim(), ...(values.generation?.trim() ? { generation: values.generation.trim() } : {}) }))}>
        <Form.Item name="taskId" label="业务任务编号" rules={[{ required: true }, { pattern: uuid, message: '请输入有效业务任务编号' }]}><Input style={{ width: 340 }} /></Form.Item>
        <Form.Item name="generation" label="代次" rules={[{ pattern: /^[1-9][0-9]{0,18}$/, message: '请输入正整数代次' }]}><Input style={{ width: 130 }} placeholder="全部代次" /></Form.Item>
        <Form.Item><Button htmlType="submit" type="primary">查询任务凭据</Button></Form.Item>
      </Form>
    </Card>
    {taskId && !valid && <Alert type="error" title="任务、代次或凭据参数无效" />}
    {valid && <SelectedTask key={`${taskId}:${generation ?? ''}`} taskId={taskId} generation={generation} credentialId={credentialId} page={page} size={size} />}
  </main>;
}
function AccessBoundary() {
  const [lost, setLost] = useState(false);
  return <AiAccessContext.Provider value={() => setLost(true)}>{lost
    ? <Result status="403" title="任务凭据查询权限已失效" subTitle="旧凭据事实已清除，请重新登录或联系企业管理员。" />
    : <TaskKeysContent />}</AiAccessContext.Provider>;
}
export default function TaskKeysPage() {
  const identity = useEnterpriseStore(state => state.identity), generation = useEnterpriseStore(state => state.generation);
  if (identity?.role !== 'ENTERPRISE_ADMIN' || identity.purpose !== 'NORMAL' || identity.state !== 'ACTIVE') return <Result status="403" title="无任务凭据查询权限" />;
  return <AccessBoundary key={JSON.stringify([generation, identity.id, identity.version, identity.role, identity.purpose, identity.state])} />;
}
