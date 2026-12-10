import { Alert, Button, Descriptions, Form, Input, Pagination, Radio, Select, Typography } from 'antd';
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { listDepartments, listPeople, queryCommand } from '@/api/enterprise';
import { actOnNativeSubject, createNativeSubject, getNativeSubject, listNativeSubjects } from '@/api/enterprise/nativeSubjects';
import { isNativeSubjectReceipt, matchesNativePlan, validBudgetLimit } from '@/api/enterprise/nativeSubjectTypes';
import type { NativeSubject, NativeSubjectAction, NativeSubjectMapping, NativeSubjectPlan, NativeSubjectReceipt, NativeSubjectView } from '@/api/enterprise/nativeSubjectTypes';
import { errorText } from '@/api/enterprise/request';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { aiSessionCurrent, denied, useAiAccess } from '../ai-catalog/access';
import AiEditorModal from '../ai-catalog/AiEditorModal';
import { useAiRead } from '../ai-catalog/useAiRead';
import { nativeSubjectCommand, subjectCommandInitial } from './subjectCommand';

type Target = { kind: 'PLAN' } | { kind: NativeSubjectAction; view: NativeSubjectView };
interface Values { subject: NativeSubject; subjectId: string; initialBudgetAction: 'LIMIT' | 'REMOVE'; initialLimit?: string; reason: string }
const fingerprint = (view: NativeSubjectView) => JSON.stringify(view);
const titles = { PLAN: '创建初始化计划', PROVISION: '初始化或推进未发送步骤', RECONCILE: '只核对原结果' };

export default function SubjectEditor({ target, onClose, onAccepted, onLocated }: {
  target: Target; onClose: () => void;
  onAccepted: (value: NativeSubjectMapping | NativeSubjectReceipt) => void;
  onLocated: (id: string) => void;
}) {
  const [form] = Form.useForm<Values>();
  const subject = Form.useWatch('subject', form) ?? 'ORGANIZATION';
  const budgetAction = Form.useWatch('initialBudgetAction', form) ?? 'LIMIT';
  const [view, setView] = useState(target.kind === 'PLAN' ? undefined : target.view);
  const [search, setSearch] = useState(''), [page, setPage] = useState(1);
  const [state, setState] = useState(subjectCommandInitial);
  const [preparing, setPreparing] = useState(false), [dirty, setDirty] = useState(false), [rereadRequired, setRereadRequired] = useState(false);
  const [error, setError] = useState<string>();
  const alive = useRef(true), submitting = useRef(false), sequence = useRef(0);
  const token = useEnterpriseStore(state => state.token), generation = useEnterpriseStore(state => state.generation), identity = useEnterpriseStore(state => state.identity);
  const origin = useRef({ token, generation, identityKey: JSON.stringify([identity?.id, identity?.version, identity?.role, identity?.purpose, identity?.state]) });
  const current = useCallback(() => {
    const session = useEnterpriseStore.getState();
    const value = session.identity;
    return alive.current && session.token === origin.current.token && aiSessionCurrent(origin.current.generation) && JSON.stringify([value?.id, value?.version, value?.role, value?.purpose, value?.state]) === origin.current.identityKey;
  }, []);
  const invalidate = useAiAccess();
  const input = useRef<Pick<NativeSubjectPlan, 'subject' | 'subjectId' | 'initialLimit'> | undefined>(undefined);
  const expectedVersion = useRef<string | undefined>(undefined);
  const accepted = useEffectEvent((value: NativeSubjectMapping | NativeSubjectReceipt) => { form.resetFields(); onAccepted(value); });
  const loseAccess = useEffectEvent(() => { form.resetFields(); sequence.current++; invalidate(); });
  const command = useRef<ReturnType<typeof nativeSubjectCommand<NativeSubjectMapping | NativeSubjectReceipt>> | undefined>(undefined);
  const departments = useAiRead('native-plan-departments', listDepartments);
  const people = useAiRead(`native-plan-people:${search}:${page}`, () => listPeople({ page, pageSize: 20, search }));
  useEffect(() => {
    alive.current = true;
    command.current = nativeSubjectCommand<NativeSubjectMapping | NativeSubjectReceipt>({
      current, nextId: () => crypto.randomUUID(), query: queryCommand, changed: setState,
      valid: (id, value): value is NativeSubjectMapping | NativeSubjectReceipt => target.kind === 'PLAN'
        ? !!input.current && matchesNativePlan(value, input.current)
        : isNativeSubjectReceipt(value) && value.commandId === id && value.subjectRef === target.view.subject.id && value.action === target.kind && value.expectedVersion === expectedVersion.current,
      accepted: value => accepted(value), denied: () => loseAccess()
    });
    return () => { alive.current = false; sequence.current++; command.current?.stop(); form.resetFields(); };
  }, [form, target, current]);
  const failed = (failure: unknown) => { if (!current()) return; if (denied(failure)) loseAccess(); else setError(errorText(failure)); };
  const locked = preparing || state.busy || state.pending || state.conflict || rereadRequired;
  const readCurrent = async () => {
    if (!current() || preparing || state.busy || state.pending || submitting.current) return;
    const attempt = ++sequence.current;
    setPreparing(true); setError(undefined);
    try {
      if (target.kind === 'PLAN') {
        if (!input.current) return;
        const result = await listNativeSubjects({ page: 1, pageSize: 20, subject: input.current.subject, subjectId: input.current.subjectId });
        if (!current() || sequence.current !== attempt) return;
        if (result.items.length !== 1) { setError('尚未查到该业务主体计划，请保留原命令编号继续核对。'); return; }
        onLocated(result.items[0].subject.id); return;
      }
      const latest = await getNativeSubject(target.view.subject.id);
      if (!current() || sequence.current !== attempt) return;
      setView(latest); form.resetFields(); setDirty(false); setRereadRequired(false); command.current?.reset();
      setError('已读取当前步骤并清除输入。请核对后重新填写原因、确认新动作。');
    } catch (failure) { if (sequence.current === attempt) failed(failure); }
    finally { if (current() && sequence.current === attempt) setPreparing(false); }
  };
  const submit = async () => {
    if (!current() || locked || submitting.current) return;
    submitting.current = true; setError(undefined);
    const attempt = sequence.current;
    try {
      const values = await form.validateFields();
      if (!current() || sequence.current !== attempt) return;
      setPreparing(true);
      if (target.kind === 'PLAN' && values.subject !== 'ORGANIZATION') {
        const organization = await listNativeSubjects({ page: 1, pageSize: 20, subject: 'ORGANIZATION', subjectId: '1' });
        if (!current() || sequence.current !== attempt) return;
        if (organization.items.length !== 1 || organization.items[0].subject.state !== 'VERIFIED') {
          setError('请先完成企业 Organization 的初始化关联核对；它仍不代表正式预算执行资格。'); return;
        }
      }
      if (target.kind !== 'PLAN') {
        const latest = await getNativeSubject(target.view.subject.id);
        if (!current() || sequence.current !== attempt) return;
        if (!view || fingerprint(latest) !== fingerprint(view)) {
          setRereadRequired(true); setError('当前主体或步骤已变化。请重新读取并清除输入，再核对新动作。'); return;
        }
        if (latest.subject.state === 'VERIFIED' || target.kind === 'PROVISION' && !latest.steps.some(step => step.state === 'NOT_STARTED') || target.kind === 'RECONCILE' && !latest.steps.some(step => ['SEND_CLAIMED', 'UNKNOWN'].includes(step.state))) {
          setRereadRequired(true); setError('当前没有可执行的该类初始化步骤，请重新读取。'); return;
        }
        expectedVersion.current = latest.subject.version;
      } else input.current = { subject: values.subject, subjectId: values.subject === 'ORGANIZATION' ? '1' : values.subjectId, initialLimit: values.initialBudgetAction === 'LIMIT' ? values.initialLimit! : null };
      const id = command.current?.begin(); if (!id) return;
      try {
        const base = { contractVersion: 'LITELLM_NATIVE_V1' as const, executionBackend: 'LITELLM_DB_API' as const, commandId: id, reason: values.reason.trim() };
        const result = target.kind === 'PLAN'
          ? await createNativeSubject({ ...base, ...input.current!, initialBudgetAction: values.initialBudgetAction })
          : await actOnNativeSubject(target.view.subject.id, target.kind, { ...base, expectedVersion: expectedVersion.current! });
        command.current?.accept(id, result);
      } catch (failure) { command.current?.fail(id, failure); }
    } catch (failure) { if (!(failure && typeof failure === 'object' && 'errorFields' in failure)) failed(failure); }
    finally { submitting.current = false; if (current()) setPreparing(false); }
  };
  return <AiEditorModal title={titles[target.kind]} closeLabel="关闭" dirty={dirty} pending={state.pending || state.busy ? state.commandId : undefined}
    onClose={() => { sequence.current++; command.current?.stop(); form.resetFields(); onClose(); }} footer={
      <Button type="primary" aria-label={target.kind === 'PLAN' ? '确认创建计划' : '确认本次动作'} disabled={locked} loading={preparing || state.busy} onClick={() => void submit()}>{target.kind === 'PLAN' ? '确认创建计划' : '确认本次动作'}</Button>
    }>
    <Alert type="info" title={target.kind === 'PLAN' ? '只保存原初始化意图，创建计划不会调用原生写接口' : target.kind === 'RECONCILE' ? '仅核对原已发送步骤，不启动任何尚未发送步骤' : '明确推进原计划；已占用发送的步骤只核对，不会重新发送'}
      description="初始化关联、当前预算、缓存生效及正式执行资格分别核验。结果不明时保留原编号，只查询原结果。" />
    {view && <Descriptions size="small" column={1} items={[
      { key: 'identity', label: '业务主体', children: `${view.subject.subject} · ${view.subject.subjectId}` },
      { key: 'version', label: '本次核对版本', children: view.subject.version },
      { key: 'steps', label: '原步骤', children: view.steps.map(step => `${step.action}: ${step.state} (v${step.version})`).join('；') }
    ]} />}
    {state.commandId && <Typography.Paragraph>原命令编号：<Typography.Text copyable>{state.commandId}</Typography.Text></Typography.Paragraph>}
    {(error || state.error) && <Alert type="warning" title={error || state.error} />}
    {state.pending && <Button aria-label="查询原命令结果" loading={state.busy} onClick={() => void command.current?.check()}>查询原命令结果</Button>}
    {(state.conflict || rereadRequired) && <Button aria-label={target.kind === 'PLAN' ? '查看已有计划' : '读取当前记录并清除输入'} loading={preparing} onClick={() => void readCurrent()}>{target.kind === 'PLAN' ? '查看已有计划' : '读取当前记录并清除输入'}</Button>}
    <Form form={form} layout="vertical" preserve={false} disabled={locked} initialValues={{ subject: 'ORGANIZATION', subjectId: '1', initialBudgetAction: 'LIMIT' }}
      onValuesChange={changed => {
        sequence.current++; setDirty(true); setError(undefined);
        if (changed.subject) { form.setFieldsValue({ subjectId: changed.subject === 'ORGANIZATION' ? '1' : undefined, initialBudgetAction: changed.subject === 'USER' ? 'REMOVE' : 'LIMIT', initialLimit: undefined }); setSearch(''); setPage(1); }
        if (changed.initialBudgetAction === 'REMOVE') form.setFieldValue('initialLimit', undefined);
      }}>
      {target.kind === 'PLAN' && <>
        <Form.Item name="subject" label="业务主体类型" rules={[{ required: true }]}><Radio.Group options={[{ value: 'ORGANIZATION', label: '企业' }, { value: 'DEPARTMENT', label: '部门' }, { value: 'USER', label: '员工' }]} /></Form.Item>
        {subject === 'DEPARTMENT' && <>
          {departments.error && <Alert type="warning" title={departments.error} />}
          <Form.Item name="subjectId" label="业务部门" rules={[{ required: true }]}><Select virtual={false} aria-label="业务部门" showSearch optionFilterProp="label" loading={departments.loading}
            options={departments.data?.items.map(item => ({ value: item.id, label: `${item.name} · ${item.code}`, disabled: item.status !== 'ACTIVE' }))} /></Form.Item>
        </>}
        {subject === 'USER' && <>
          {people.error && <Alert type="warning" title={people.error} />}
          <Form.Item label="搜索员工"><Input.Search aria-label="搜索初始化员工" maxLength={80} enterButton="搜索" onSearch={value => { setSearch(value.trim()); setPage(1); form.setFieldValue('subjectId', undefined); }} /></Form.Item>
          <Form.Item name="subjectId" label="业务员工" rules={[{ required: true }]}><Select virtual={false} aria-label="业务员工" loading={people.loading}
            options={people.data?.items.map(item => ({ value: item.id, label: `${item.name} · ${item.login}`, disabled: item.state === 'DISABLED' }))} /></Form.Item>
          <Pagination size="small" current={page} pageSize={20} showSizeChanger={false} total={people.data?.total ?? 0} onChange={value => { setPage(value); form.setFieldValue('subjectId', undefined); }} />
          <Alert type="info" title="员工首次只建立月度周期，额度后续通过调整工作流设置" />
        </>}
        <Form.Item name="initialBudgetAction" label="原初始化上限意图" rules={[{ required: true }]}><Radio.Group options={[
          ...(subject !== 'USER' ? [{ value: 'LIMIT', label: '设置额度（含零预算）' }] : []), ...(subject !== 'ORGANIZATION' ? [{ value: 'REMOVE', label: '不限额意图（明确移除）' }] : [])
        ]} /></Form.Item>
        {budgetAction === 'LIMIT' && <Form.Item name="initialLimit" label="初始化额度声明（目标 CNY，原生费用币种仍待核验）" extra="0 表示零预算，不等于不限额或账号停用；请求限制遵循原生行为。" rules={[{ required: true }, { validator: (_, value) => typeof value === 'string' && validBudgetLimit(value) ? Promise.resolve() : Promise.reject(new Error('请输入非负普通十进制，最多20位整数、18位小数')) }]}>
          <Input inputMode="decimal" maxLength={39} autoComplete="off" /></Form.Item>}
      </>}
      <Form.Item name="reason" label="原因" rules={[{ required: true, whitespace: true, max: 500 }]}><Input.TextArea maxLength={500} rows={3} /></Form.Item>
    </Form>
  </AiEditorModal>;
}
