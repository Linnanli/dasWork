import { Alert, Button, Card, Descriptions, Space, Spin } from 'antd';
import { useState } from 'react';
import { getTaskRequest, getTaskTrace, listTaskGenerations, listTaskRequests } from '@/api/enterprise/taskTraces';
import type { TaskGenerationTrace, TaskRequestTrace } from '@/api/enterprise/taskTraceTypes';
import AiTable from '../ai-catalog/AiTable';
import { useAiRead } from '../ai-catalog/useAiRead';
import TaskRequestNativeLog from './TaskRequestNativeLog';

const states: Record<string, string> = {
  READY: '就绪', RUNNING: '运行中', STOPPING: '停止中', CLOSED: '已闭合', PREPARED: '已准备',
  HELD: '等待确认', CONFIRMED: '已确认', SEND_CLAIMED: '已占用发送', UNKNOWN: '结果未知',
  UPSTREAM_FINISHED: '网关传输已结束', EXPIRED: '已到期', CANCELLED: '已取消', REJECTED: '已拒绝'
};
const label = (value: string) => states[value] ?? value;
function RequestFacts({ taskId, requestId, generation }: { taskId: string; requestId: string; generation?: string }) {
  const [showNativeLog, setShowNativeLog] = useState(false);
  const read = useAiRead(`request-trace:${taskId}:${generation ?? ''}:${requestId}`, () => getTaskRequest(taskId, requestId, generation));
  const value = read.error ? undefined : read.data;
  return <Space orientation="vertical" style={{ width: '100%' }}><Card size="small" title="原请求准入事实" extra={<Space>
    <Button onClick={() => void read.refresh()}>刷新原请求</Button>
    <Button disabled={!value} onClick={() => setShowNativeLog(true)}>查回原生日志</Button>
  </Space>}>
    {read.loading && <Spin />}{read.error && <Alert type="error" title={read.error} />}
    {value && <Descriptions column={{ xs: 1, md: 2 }} items={[
      { key: 'id', label: '准入请求编号', children: value.requestId },
      { key: 'logical', label: '逻辑请求参考', children: value.logicalRequestId },
      { key: 'state', label: '准入状态 / 版本', children: `${label(value.state)} / ${value.version}` },
      { key: 'generation', label: '任务代次', children: value.generation },
      { key: 'thread', label: '原线程 / turn', children: `${value.threadId} / ${value.turnId}` },
      { key: 'credential', label: '业务凭据编号', children: value.businessCredentialId },
      { key: 'binding', label: '绑定 / 租约', children: `${value.bindingId} / ${value.leaseId}` },
      { key: 'issued', label: '准入创建时间', children: value.issuedAt },
      { key: 'expires', label: '确认期限', children: value.confirmationExpiresAt },
      { key: 'confirmed', label: '确认时间', children: value.confirmedAt ?? '尚无记录' },
      { key: 'sent', label: '发送占用时间', children: value.sendClaimedAt ?? '尚无记录' },
      { key: 'native', label: '原生日志关联', children: 'UNLINKED · 可单独查回，未持久化关联' },
      { key: 'result', label: '业务完成结果', children: '尚未接入' }
    ]} />}
  </Card>{showNativeLog && value && <TaskRequestNativeLog key={requestId} original={value} />}</Space>;
}
export default function TaskBusinessFacts({ taskId, generation }: { taskId: string; generation?: string }) {
  const [genPage, setGenPage] = useState(1), [genSize, setGenSize] = useState<20 | 50 | 100>(20);
  const [requestPage, setRequestPage] = useState(1), [requestSize, setRequestSize] = useState<20 | 50 | 100>(20);
  const [selected, setSelected] = useState<string>();
  const task = useAiRead(`task-trace:${taskId}`, () => getTaskTrace(taskId));
  const generations = useAiRead(`task-generations:${taskId}:${genPage}:${genSize}`, () => listTaskGenerations(taskId, { page: genPage, pageSize: genSize }));
  const requests = useAiRead(`task-requests:${taskId}:${generation ?? ''}:${requestPage}:${requestSize}`, () => listTaskRequests(taskId, { generation, page: requestPage, pageSize: requestSize }));
  const value = task.error ? undefined : task.data;
  return <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
    <Card title="受管任务事实" extra={<Button onClick={() => void task.refresh()}>刷新任务事实</Button>}>
      <Alert type="info" title="已有业务记录，采集完整性未知" description="准入确认、发送占用和网关传输结束均不代表模型成功或业务完成。原生日志未核验关联时显示 UNLINKED，工具时间线和业务结果尚未接入。" />
      {task.loading && <Spin />}{task.error && <Alert type="error" title={task.error} />}
      {value && <Descriptions column={{ xs: 1, md: 2 }} items={[
        { key: 'id', label: '任务编号', children: value.taskId },
        { key: 'subject', label: '业务主体', children: `${value.subjectType} / ${value.subjectId}` },
        { key: 'state', label: '受管状态 / 版本', children: `${label(value.state)} / ${value.version}` },
        { key: 'created', label: '任务创建时间', children: value.createdAt },
        { key: 'generation', label: '当前代次指针', children: value.currentGeneration ?? '尚无指针记录' },
        { key: 'thread', label: '当前线程指针', children: value.currentThreadId ?? '尚无指针记录' },
        { key: 'asOf', label: '事实读取时间', children: value.asOf },
        { key: 'coverage', label: '采集水位', children: '未知' }
      ]} />}
    </Card>
    <Card title="原任务代次" extra={<Button onClick={() => void generations.refresh()}>刷新任务代次</Button>}>
      {generations.error && <Alert type="error" title={generations.error} />}
      <AiTable<TaskGenerationTrace> data={generations.error ? undefined : generations.data} rowKey="generation" page={genPage} pageSize={genSize} loading={generations.loading}
        onPage={(page, size) => { setGenPage(page); setGenSize(size as 20 | 50 | 100); }} columns={[
          { title: '代次', dataIndex: 'generation' }, { title: '代次状态', dataIndex: 'state', render: label },
          { title: '线程', dataIndex: 'threadId', render: id => id ?? '尚无记录' },
          { title: 'turn', dataIndex: 'turnId', render: id => id ?? '尚无记录' },
          { title: '业务模型 / 版本', render: (_, row) => `${row.modelId} / ${row.modelRevision}` },
          { title: '策略版本', dataIndex: 'policyEpoch' }, { title: '创建时间', dataIndex: 'createdAt' },
          { title: '时钟状态', dataIndex: 'clockState', render: state => state ?? '尚无记录' },
          { title: '闭合时间', dataIndex: 'closedAt', render: time => time ?? '尚无记录' }
        ]} />
    </Card>
    <Card title="原请求准入记录" extra={<Button onClick={() => void requests.refresh()}>刷新请求记录</Button>}>
      {requests.error && <Alert type="error" title={requests.error} />}
      <AiTable<TaskRequestTrace> data={requests.error ? undefined : requests.data} rowKey="requestId" page={requestPage} pageSize={requestSize} loading={requests.loading}
        onPage={(page, size) => { setRequestPage(page); setRequestSize(size as 20 | 50 | 100); setSelected(undefined); }} columns={[
          { title: '准入请求编号', dataIndex: 'requestId', render: (id: string) => <Button type="link" onClick={() => setSelected(id)}>{id}</Button> },
          { title: '代次', dataIndex: 'generation' }, { title: '准入状态', dataIndex: 'state', render: label },
          { title: '逻辑请求参考', dataIndex: 'logicalRequestId' },
          { title: '原生关联', render: () => 'UNLINKED' },
          { title: '发送占用时间', dataIndex: 'sendClaimedAt', render: time => time ?? '尚无记录' }
        ]} />
    </Card>
    {selected && !requests.error && <RequestFacts key={selected} taskId={taskId} requestId={selected} generation={generation} />}
  </Space>;
}
