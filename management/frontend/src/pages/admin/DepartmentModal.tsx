import { Alert, Button, Form, Input, Typography } from 'antd';
import { useEffect, useState } from 'react';
import { deleteDepartment, departmentImpact, listDepartments, type Department } from '@/api/enterprise';
import { errorText } from '@/api/enterprise/request';
import { EditModal } from './common';
import { useCommand } from './useCommand';

interface Impact { childCount: number; memberCount: number; historyCount: number; version: number }

/** Delete confirmation only. Creation and editing use the original rich department form. */
export default function DepartmentModal({ department, onClose, onSuccess }: {
  department?: Department; onClose: () => void; onSuccess: () => void | Promise<void>;
}) {
  const [form] = Form.useForm<{ reason: string }>();
  const [dirty, setDirty] = useState(false);
  const [version, setVersion] = useState(department?.version);
  const [impact, setImpact] = useState<Impact>();
  const [impactError, setImpactError] = useState<string>();
  const command = useCommand<Department>(async () => { await onSuccess(); onClose(); });
  useEffect(() => {
    form.resetFields(); command.reset(); setDirty(false); setVersion(department?.version); setImpact(undefined); setImpactError(undefined);
    if (!department) return undefined;
    let alive = true;
    void departmentImpact(department.id).then(result => { if (alive) setImpact(result); }).catch(failure => { if (alive) setImpactError(errorText(failure)); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [department?.id, form]);
  const reread = async () => {
    if (!department) return;
    try {
      const list = await listDepartments(); const value = list.items.find(item => item.id === department.id);
      if (!value) throw new Error('部门已经不存在');
      setImpact(await departmentImpact(value.id)); setVersion(value.version); command.setConflict(false);
      command.setError(`当前版本 ${value.version}，名称 ${value.name}，状态 ${value.status}。已保留原因，请核对后再次删除。`);
    } catch (failure) { command.setError(errorText(failure)); }
  };
  const blocked = !!impact && (impact.childCount > 0 || impact.memberCount > 0 || impact.historyCount > 0);
  const submit = async () => {
    const values = await form.validateFields();
    if (!department || !impact || blocked) return;
    await command.execute(commandId => deleteDepartment(department.id, { commandId, reason: values.reason.trim(), expectedVersion: version }));
  };
  return <EditModal open={!!department} title="删除部门" dirty={dirty || !!command.pending} onCancel={onClose} confirmLoading={command.busy} okButtonProps={{ disabled: !!command.pending || command.conflict || blocked || !impact }} okText="删除部门" onOk={() => void submit().catch(() => undefined)}>
    {department && <Typography.Paragraph>{department.name} · {department.code} · 读取版本 {version}</Typography.Paragraph>}
    {command.feedback}{command.conflict && <Button onClick={() => void reread()}>重新读取当前版本</Button>}
    {impact && <Alert type="info" title="删除影响" description={`子部门 ${impact.childCount} 个，当前成员 ${impact.memberCount} 人，历史关联 ${impact.historyCount} 条。`} />}
    {impactError && <Alert type="error" title={impactError} />}
    {blocked && <Alert type="warning" title="不能删除此部门" description="有子部门或成员时禁止删除；有历史关联时请在原修改弹窗停用并保留引用。" />}
    <Form form={form} layout="vertical" onValuesChange={() => setDirty(true)} disabled={command.busy || !!command.pending} style={{ marginTop: 16 }}>
      <Form.Item name="reason" label="原因" rules={[{ required: true, whitespace: true, max: 500 }]}><Input.TextArea rows={3} maxLength={500} showCount /></Form.Item>
    </Form>
  </EditModal>;
}
