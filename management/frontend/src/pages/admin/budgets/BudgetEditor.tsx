import { Alert, Button, Checkbox, Descriptions, Form, Input, Radio, Space, Typography } from 'antd';
import { useEffect, useRef, useState } from 'react';
import { adjustBudget, getBudgetControl, validBudgetLimit, previewBudget, sameBudgetControl, type BudgetControl, type BudgetProposal } from '@/api/enterprise/budgetManagement';
import type { BudgetLayer } from '@/api/enterprise/budgetTypes';
import type { AiAccepted, ImpactPreview } from '@/api/enterprise/aiTypes';
import { errorText } from '@/api/enterprise/request';
import { denied } from '../ai-catalog/access';
import AiEditorModal from '../ai-catalog/AiEditorModal';
import { useBudgetCommand } from './useBudgetCommand';

interface Values { action: 'LIMIT' | 'REMOVE'; maxBudget?: string; reason: string }
export default function BudgetEditor({ control: initial, layer, sourceStale, onClose, onAccepted, onDenied }: {
  control: BudgetControl; layer?: BudgetLayer; sourceStale: boolean; onClose: () => void; onAccepted: (value: AiAccepted) => void; onDenied: () => void;
}) {
  const [form] = Form.useForm<Values>();
  const action = Form.useWatch('action', form) ?? 'LIMIT';
  const [control, setControl] = useState(initial), [preview, setPreview] = useState<ImpactPreview>();
  const [proposal, setProposal] = useState<BudgetProposal>(), [confirmed, setConfirmed] = useState(false);
  const [preparing, setPreparing] = useState(false), [dirty, setDirty] = useState(false), [error, setError] = useState<string>();
  const lock = useRef(false), sequence = useRef(0);
  const { state, command, current } = useBudgetCommand(initial, value => { form.resetFields(); onAccepted(value); }, onDenied);
  useEffect(() => () => { sequence.current++; form.resetFields(); }, [form]);
  const invalidatePreview = () => { sequence.current++; setPreview(undefined); setProposal(undefined); setConfirmed(false); };
  const failure = (value: unknown) => { if (current()) { if (denied(value)) onDenied(); else setError(errorText(value)); } };
  const prepare = async () => {
    if (lock.current || state.busy || state.pending || sourceStale || !current()) return;
    lock.current = true; setPreparing(true); setError(undefined); invalidatePreview();
    const attempt = sequence.current;
    try {
      const values = await form.validateFields();
      const latest = await getBudgetControl(initial);
      if (!current() || attempt !== sequence.current) return;
      command.current?.reset();
      if (!sameBudgetControl(control, latest)) { setControl(latest); setError('预算或组织关联版本已变化。已读取新版本，请重新预览并确认。'); return; }
      const input: BudgetProposal = { expectedVersion: latest.version, action: values.action, maxBudget: values.action === 'REMOVE' ? null : values.maxBudget! };
      const value = await previewBudget(initial, input);
      if (!current() || attempt !== sequence.current) return;
      setProposal(input); setPreview(value);
    } catch (value) { if (attempt === sequence.current) failure(value); }
    finally { lock.current = false; if (current()) setPreparing(false); }
  };
  const submit = async () => {
    if (lock.current || state.busy || state.pending || state.conflict || sourceStale || !current() || !confirmed || !preview || !proposal || preview.blockedReasons.length) return;
    if (Date.parse(preview.expiresAt) <= Date.now()) { invalidatePreview(); setError('预览已过期，请重新预览并确认。'); return; }
    lock.current = true; setPreparing(true);
    const attempt = sequence.current;
    try {
      const values = await form.validateFields();
      if (!current() || attempt !== sequence.current || values.action !== proposal.action ||
          (values.action === 'LIMIT' && values.maxBudget !== proposal.maxBudget)) return;
      const id = command.current?.begin();
      if (!id) return;
      try { command.current?.accept(id, await adjustBudget(initial, { ...proposal, commandId: id, previewId: preview.previewId, reason: values.reason.trim() })); }
      catch (value) { command.current?.fail(id, value); }
    } catch (value) { failure(value); }
    finally { lock.current = false; if (current()) setPreparing(false); }
  };
  const locked = preparing || state.busy || state.pending || sourceStale;
  const currencyVerified = layer?.currency === 'CNY';
  return <AiEditorModal title="调整当前预算上限" width={680} dirty={dirty} pending={state.pending ? state.commandId : undefined} onClose={onClose}
    closeLabel="关闭" footer={<Space wrap>
      <Button aria-label={state.conflict ? '重新读取并预览' : '预览影响'} disabled={locked} loading={preparing} onClick={() => void prepare()}>{state.conflict ? '重新读取并预览' : '预览影响'}</Button>
      <Button aria-label="确认提交调额" type="primary" loading={state.busy} disabled={locked || state.conflict || !preview || !confirmed || !!preview.blockedReasons.length} onClick={() => void submit()}>确认提交调额</Button>
    </Space>}>
    <Alert type={currencyVerified ? 'info' : 'warning'}
      title={currencyVerified ? '当前预算币种为 CNY' : '原生数值，币种未核验'}
      description="此操作只调整预算上限。已用金额和重置时间沿用当前周期。" />
    {sourceStale && <Alert type="warning" title="当前预算来源读取失败，暂停新的调额提交；仍可查询原命令。" />}
    <Descriptions size="small" column={1} items={[
      { key: 'subject', label: '业务对象', children: `${initial.subjectType} · ${initial.subjectId}${layer ? ' · ' + layer.name : ''}` },
      { key: 'old', label: '原生上限数值', children: layer?.limitMode === 'UNLIMITED' ? '不限额（原生返回）' : layer?.nativeValues?.maxBudget ?? layer?.maxBudget ?? '未知' },
      { key: 'spend', label: '原生已用数值', children: layer?.nativeValues?.spend ?? layer?.nativeSpend ?? '未知' },
      { key: 'cycle', label: '原生重置时间', children: layer?.budgetResetAt ?? '未知' },
      { key: 'version', label: '当前版本', children: control.version }
    ]} />
    {(error || state.error) && <Alert type="warning" title={state.error ?? error} />}
    {state.pending && <Alert type="warning" title="提交结果待确认，只查询原编号" description={<>
      <Typography.Paragraph copyable>{state.commandId}</Typography.Paragraph>
      <Button aria-label="查询原操作结果" loading={state.busy} onClick={() => void command.current?.check()}>查询原操作结果</Button>
    </>} />}
    <Form form={form} layout="vertical" initialValues={{ action: 'LIMIT' }} disabled={locked}
      onValuesChange={() => { setDirty(true); invalidatePreview(); }}>
      <Form.Item name="action" label="上限动作" rules={[{ required: true }]}>
        <Radio.Group options={[{ value: 'LIMIT', label: '设置上限（含零预算）' }, ...(initial.subjectType === 'ENTERPRISE' ? [] : [{ value: 'REMOVE', label: '移除此层上限' }])]} />
      </Form.Item>
      {action === 'LIMIT' && <Form.Item name="maxBudget" label="新上限（原生数值）" extra="0 表示零预算；移除此层上限需明确选择移除，其他层仍会约束。零预算的请求限制遵循原生行为。" rules={[{ required: true, message: '请输入非负上限' },
        { validator: (_, value: unknown) => typeof value === 'string' && validBudgetLimit(value) ? Promise.resolve() : Promise.reject(new Error('请输入最多 20 位整数、18 位小数的非负普通十进制字符串。')) }]}>
        <Input inputMode="decimal" maxLength={39} autoComplete="off" />
      </Form.Item>}
      <Form.Item name="reason" label="操作原因" rules={[{ required: true, whitespace: true, max: 500 }]}><Input.TextArea maxLength={500} /></Form.Item>
    </Form>
    {preview && <section aria-label="调额影响预览">
      <Typography.Paragraph>预览到期：{preview.expiresAt}。新意图：{proposal?.action === 'REMOVE' ? '明确移除此层上限，其他层限制继续适用' : proposal?.maxBudget}。</Typography.Paragraph>
      <Alert type="warning" title="降低上限可能立即阻断后续请求" description="允许将上限调至低于当前已用数值。预览不能推算精确余额；已阻断任务不会自动恢复。" />
      {preview.blockedReasons.length > 0 && <Alert type="error" title="当前存在未完成操作，请查看原操作进度" description={preview.blockedReasons.join('、')} />}
      <Checkbox checked={confirmed} disabled={locked || !!preview.blockedReasons.length} onChange={event => setConfirmed(event.target.checked)}>我已核对业务对象、上限动作及当前来源限制</Checkbox>
    </section>}
  </AiEditorModal>;
}
