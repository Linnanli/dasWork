import { Alert, Button, Card, Descriptions, Form, Input, Space, Spin, Typography } from 'antd';
import { useRef, useState } from 'react';
import { actOnBudgetOperation, getBudgetOperation } from '@/api/enterprise/budgetManagement';
import type { BudgetScope } from '@/api/enterprise/budgetTypes';
import type { OperationView } from '@/api/enterprise/aiTypes';
import { errorText } from '@/api/enterprise/request';
import { denied } from '../ai-catalog/access';
import AiEditorModal from '../ai-catalog/AiEditorModal';
import { useAiRead } from '../ai-catalog/useAiRead';
import { useBudgetCommand } from './useBudgetCommand';

const names: Record<string, string> = { ACCEPTED: '已受理', RUNNING: '处理中', UNKNOWN: '结果不明', RECOVERY_REQUIRED: '待核对原结果', SUCCEEDED: '操作完成', FAILED: '已失败', CANCELLED: '已取消' };
function Recovery({ scope, operation, action, onClose, onAccepted, onDenied }: {
  scope: BudgetScope; operation: OperationView; action: 'RECONCILE' | 'CANCEL'; onClose: () => void; onAccepted: () => void; onDenied: () => void;
}) {
  const [form] = Form.useForm<{ reason: string }>();
  const [error, setError] = useState<string>(), [dirty, setDirty] = useState(false);
  const lock = useRef(false);
  const { state, command, current } = useBudgetCommand(scope, onAccepted, onDenied, operation.id);
  const submit = async () => {
    if (lock.current || state.busy || state.pending || state.conflict || !current()) return;
    lock.current = true;
    try {
      const values = await form.validateFields();
      const latest = await getBudgetOperation(scope, operation.id);
      if (!current()) return;
      if (latest.version !== operation.version || !latest.allowedActions.includes(action)) { setError('原操作状态已变化，请关闭后刷新当前进度并重新确认。'); return; }
      const id = command.current?.begin(); if (!id) return;
      try { command.current?.accept(id, await actOnBudgetOperation(operation.id, action, { commandId: id, expectedVersion: latest.version, reason: values.reason.trim() })); }
      catch (value) { command.current?.fail(id, value); }
    } catch (value) { if (current()) { if (denied(value)) onDenied(); else setError(errorText(value)); } }
    finally { lock.current = false; }
  };
  return <AiEditorModal title={action === 'RECONCILE' ? '只核对原调额结果' : '取消尚未发送的调额'} dirty={dirty} pending={state.pending ? state.commandId : undefined}
    onClose={onClose} closeLabel="关闭" footer={<Button aria-label="确认本次动作" type="primary" loading={state.busy} disabled={state.pending || state.conflict || !!error} onClick={() => void submit()}>确认本次动作</Button>}>
    <Typography.Paragraph>原操作：{operation.id}。本次动作不会重发原上游写入。</Typography.Paragraph>
    {(error || state.error) && <Alert type="warning" title={error ?? state.error} />}
    {state.pending && <Alert type="warning" title="本次动作结果待确认" description={<><Typography.Paragraph copyable>{state.commandId}</Typography.Paragraph><Button aria-label="查询原操作结果" onClick={() => void command.current?.check()} loading={state.busy}>查询原操作结果</Button></>} />}
    <Form form={form} layout="vertical" disabled={state.busy || state.pending || state.conflict} onValuesChange={() => setDirty(true)}>
      <Form.Item name="reason" label="操作原因" rules={[{ required: true, whitespace: true, max: 500 }]}><Input.TextArea maxLength={500} /></Form.Item>
    </Form>
  </AiEditorModal>;
}
export default function BudgetOperation({ scope, id, onClose, onChanged, onDenied }: {
  scope: BudgetScope; id: string; onClose: () => void; onChanged: () => void; onDenied: () => void;
}) {
  const [action, setAction] = useState<{ action: 'RECONCILE' | 'CANCEL'; operation: OperationView }>();
  const read = useAiRead(`budget-operation:${scope.subjectType}:${scope.subjectId}:${id}`, () => getBudgetOperation(scope, id), value => ['ACCEPTED', 'RUNNING', 'UNKNOWN', 'RECOVERY_REQUIRED'].includes(value.state) ? 5000 : 60_000);
  const value = read.data;
  return <Card title="原调额操作进度" extra={<Space wrap><Button onClick={() => { void read.refresh(); onChanged(); }}>刷新原调额进度</Button><Button onClick={onClose}>停止查看进度</Button></Space>}>
    <Alert type="info" title="进度查询不会提交调额" description="写入回执、本地回读与全部执行缓存采用分别核验。不能据此推算精确余额；结果不明时只核对原结果。" />
    {read.loading && <Spin aria-label="读取原调额进度" />}
    {read.error && <Alert type="warning" title="原操作读取失败，当前进度未确认" description={read.error} />}
    {value && <>
      <Descriptions column={{ xs: 1, md: 2 }} items={[
        { key: 'id', label: '原调额操作', children: <Typography.Text copyable>{value.id}</Typography.Text> },
        { key: 'cmd', label: '原提交编号', children: <Typography.Text copyable>{value.originCommandId}</Typography.Text> },
        { key: 'state', label: '操作状态', children: names[value.state] ?? value.state },
        { key: 'phase', label: '当前步骤', children: value.phase },
        { key: 'version', label: '操作版本', children: value.version },
        { key: 'time', label: '读取记录时间', children: value.updatedAt }
      ]} />
      {value.error && <Alert type="warning" title={value.error.message} description={value.error.code} />}
      <Space wrap>{(['RECONCILE', 'CANCEL'] as const).filter(item => value.allowedActions.includes(item)).map(item =>
        <Button key={item} disabled={!!read.error} onClick={() => setAction({ action: item, operation: value })}>{item === 'RECONCILE' ? '只核对原调额结果' : '取消尚未发送的调额'}</Button>)}</Space>
    </>}
    {action && <Recovery scope={scope} operation={action.operation} action={action.action} onClose={() => setAction(undefined)} onDenied={onDenied}
      onAccepted={() => { setAction(undefined); void read.refresh(); onChanged(); }} />}
  </Card>;
}
