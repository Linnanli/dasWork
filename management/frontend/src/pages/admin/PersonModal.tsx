import { Alert, Button, Checkbox, Form, Input, Select, Space, Typography } from 'antd';
import { useEffect, useState } from 'react';
import {
  changePersonStatus, deletePerson, unlockPerson, getPerson, issueCredential, updatePersonRole,
  type Department, type DeliveryReference, type ManagementScope, type Person
} from '@/api/enterprise';
import { errorText } from '@/api/enterprise/request';
import type { EnterpriseRole } from '@/stores/enterpriseStore';
import EnterpriseUserEditor from '@/pages/system/user/components/EnterpriseUserEditor';
import { EditModal, roleLabels } from './common';
import { useCommand } from './useCommand';

export type PersonAction = 'CREATE' | 'BASIC' | 'ROLE' | 'DISABLE' | 'ENABLE' | 'CREDENTIAL' | 'DELETE' | 'UNLOCK';
interface PersonValues { role: EnterpriseRole; reason: string; confirmationLogin: string }
const titles: Record<PersonAction, string> = { CREATE: '新建员工', BASIC: '编辑基础资料', ROLE: '编辑角色与管理范围', DISABLE: '禁用账号', ENABLE: '重新启用账号', CREDENTIAL: '生成恢复凭据', DELETE: '删除用户', UNLOCK: '解锁登录限制' };

export default function PersonModal({ action, person, departments, selectedDepartment, onClose, onSuccess }: {
  action?: PersonAction; person?: Person; departments: Department[]; selectedDepartment?: string; onClose: () => void;
  onSuccess: (result: Person | (Person & DeliveryReference) | DeliveryReference | object) => void | Promise<void>;
}) {
  const [form] = Form.useForm<PersonValues>();
  const [dirty, setDirty] = useState(false);
  const [version, setVersion] = useState(person?.version);
  const [current, setCurrent] = useState(person);
  const [scopes, setScopes] = useState<ManagementScope[]>([]);
  const role = Form.useWatch('role', form);
  const command = useCommand<Person | DeliveryReference | object>(async result => { await onSuccess(result); onClose(); });
  useEffect(() => {
    form.resetFields(); command.reset(); setDirty(false); setVersion(person?.version); setCurrent(person);
    setScopes(person?.managementScopes || []);
    form.setFieldsValue({ role: person?.role || 'EMPLOYEE', reason: '', confirmationLogin: '' });
    // Form drafts are cleared each time an action opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [action, person?.id, form, selectedDepartment]);
  const reread = async () => {
    if (!person) return;
    try {
      const next = await getPerson(person.id); setCurrent(next); setVersion(next.version); command.setConflict(false);
      form.setFieldValue('confirmationLogin', '');
      command.setError(`已读取版本 ${next.version}；当前账号状态 ${next.state}、主部门 ${next.departmentName}、角色 ${roleLabels[next.role]}。本次输入已保留，请核对后再次提交。`);
    } catch (failure) { command.setError(errorText(failure)); }
  };
  const submit = async () => {
    const values = await form.validateFields();
    if (!action) return;
    if (action === 'ROLE' && values.role === 'DEPARTMENT_ADMIN' && !scopes.length) { command.setError('部门管理员必须显式选择管理范围'); return; }
    await command.execute(commandId => {
      const common = { commandId, reason: values.reason.trim(), expectedVersion: version };
      if (!person) throw new Error('人员记录不可用');
      if (action === 'DELETE') return deletePerson(person.id, { ...common, confirmationLogin: values.confirmationLogin });
      if (action === 'UNLOCK') return unlockPerson(person.id, common);
      if (action === 'ROLE') return updatePersonRole(person.id, { ...common, role: values.role, managementScopes: values.role === 'DEPARTMENT_ADMIN' ? scopes : [] });
      if (action === 'CREDENTIAL') return issueCredential(person.id, { ...common, kind: current?.state === 'PENDING' ? 'INITIAL' : 'RESET' });
      return changePersonStatus(person.id, { ...common, state: action === 'DISABLE' ? 'DISABLED' : 'ACTIVE', confirmationLogin: values.confirmationLogin });
    });
  };
  const updateScopes = (ids: string[]) => { setScopes(ids.map(id => scopes.find(scope => scope.departmentId === id) || { departmentId: id, includeChildren: true })); setDirty(true); };
  if (action === 'BASIC' || action === 'CREATE') return <EnterpriseUserEditor open id={action === 'BASIC' ? person?.id : undefined} departmentId={selectedDepartment} onClose={onClose} onSuccess={onSuccess} />;
  return <EditModal open={!!action} title={action && titles[action]} width={720} dirty={dirty || !!command.pending} onCancel={() => { form.resetFields(); onClose(); }} confirmLoading={command.busy} okText={action === 'DISABLE' ? '禁用账号' : action === 'ENABLE' ? '重新启用' : '保存'} okButtonProps={{ disabled: !!command.pending || command.conflict }} onOk={() => void submit().catch(() => undefined)}>
    {person && <Typography.Paragraph>{person.name} · {person.login} · 读取版本 {version}</Typography.Paragraph>}
    {command.feedback}
    {command.conflict && <Button onClick={() => void reread()}>显式重新读取当前版本</Button>}
    <Form form={form} layout="vertical" onValuesChange={() => setDirty(true)} disabled={command.busy || !!command.pending} autoComplete="off">
      {action === 'ROLE' && <>
        {current?.lastAvailableEnterpriseAdmin && <Alert type="warning" title="最后一位可用企业管理员不能降级" />}
        <Form.Item name="role" label="角色" rules={[{ required: true }]}><Select options={Object.entries(roleLabels).map(([value, label]) => ({ value, label, disabled: current?.lastAvailableEnterpriseAdmin && value !== 'ENTERPRISE_ADMIN' }))} /></Form.Item>
        {role === 'DEPARTMENT_ADMIN' && <>
          <Typography.Paragraph>管理范围独立于主部门，调岗后保持不变。</Typography.Paragraph>
          <Select mode="multiple" style={{ width: '100%' }} placeholder="显式选择管理部门" value={scopes.map(scope => scope.departmentId)} onChange={updateScopes} options={departments.map(dept => ({ value: dept.id, label: `${dept.name} (${dept.code})` }))} />
          {scopes.map(scope => <div key={scope.departmentId}><Checkbox checked={scope.includeChildren} onChange={event => { setScopes(items => items.map(item => item.departmentId === scope.departmentId ? { ...item, includeChildren: event.target.checked } : item)); setDirty(true); }}>包含 {departments.find(dept => dept.id === scope.departmentId)?.name || scope.departmentId} 的下级部门</Checkbox></div>)}
        </>}
      </>}
      {(action === 'DISABLE' || action === 'ENABLE' || action === 'DELETE') && <>
        <Alert type="warning" showIcon title={action === 'DELETE' ? '删除后不能登录，历史保留' : action === 'DISABLE' ? '旧会话立即失效，新授权立即拒绝' : '恢复此前资格，不恢复旧会话或旧任务'} description="任务停止服务尚未接入，当前不能报告在途数量或已停止。历史记录与未知费用保持原样。" />
        <Form.Item name="confirmationLogin" label={`准确输入账号 ${person?.login} 确认`} rules={[{ required: true }, { validator: async (_, value) => { if (value !== person?.login) throw new Error('确认账号不匹配'); } }]}><Input autoComplete="off" /></Form.Item>
      </>}
      {action === 'DELETE' && <Alert type="warning" title="逻辑删除后不能登录，账号和工号仍不能复用；保留历史与审计记录。" />}
      {action === 'UNLOCK' && <Alert type="info" title="只清除该账号的登录失败等待，不启用停用账号，也不修改密码或来源限速。" />}
      {action === 'CREDENTIAL' && <Alert type="warning" showIcon title={current?.state === 'PENDING' ? '生成新的初始密码，72 小时有效' : '生成一次性重置码，30 分钟有效'} description="旧凭据失效并撤销旧会话。禁用资格不会因密码恢复而启用。凭据生成后仅可单独领取一次。" />}
      <Form.Item name="reason" label="原因" rules={[{ required: true, whitespace: true, max: 500 }]} style={{ marginTop: 16 }}><Input.TextArea rows={3} maxLength={500} showCount /></Form.Item>
    </Form>
    {command.pending && <Space><Typography.Text type="secondary">结果待确认期间不能重新提交或生成另一份凭据。</Typography.Text></Space>}
  </EditModal>;
}
