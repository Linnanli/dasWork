import { Alert, Button, Form, Input, Typography } from 'antd';
import { useEffect, useState } from 'react';
import { deletePeople, getPerson, type Person } from '@/api/enterprise';
import { errorText } from '@/api/enterprise/request';
import { EditModal } from '@/pages/admin/common';
import { useCommand } from '@/pages/admin/useCommand';

/** Keeps the template multi-selection action and reviews current object versions before deleting. */
export default function EnterpriseDeleteModal({ ids, onClose, onSuccess }: { ids?: Array<string | number>; onClose: () => void; onSuccess: () => void }) {
  const [form] = Form.useForm<{ confirmation: string; reason: string }>();
  const [people, setPeople] = useState<Person[]>([]);
  const [loading, setLoading] = useState(false);
  const command = useCommand<{ count: number }>(() => { onSuccess(); onClose(); });
  const read = async (targets: Array<string | number>) => {
    setLoading(true);
    try { setPeople(await Promise.all(targets.map(id => getPerson(String(id))))); command.setConflict(false); }
    catch (failure) { command.setError(errorText(failure)); setPeople([]); }
    finally { setLoading(false); }
  };
  useEffect(() => {
    form.resetFields(); command.reset(); setPeople([]);
    if (ids?.length) void read(ids);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids]);
  const accounts = people.map(person => person.login).join(',');
  const submit = async () => {
    const values = await form.validateFields();
    await command.execute(commandId => deletePeople({ commandId, reason: values.reason.trim(), items: people.map(person => ({ id: person.id, expectedVersion: person.version, confirmationLogin: person.login })) }));
  };
  return <EditModal open={!!ids} title="删除选中用户" dirty={form.isFieldsTouched() || !!command.pending} onCancel={onClose} confirmLoading={loading || command.busy} okText="确认删除" okButtonProps={{ disabled: loading || !people.length || !!command.pending || command.conflict || people.some(person => person.lastAvailableEnterpriseAdmin) }} onOk={() => void submit().catch(() => undefined)}>
    <Alert type="warning" title="删除后不能登录，账号不再复用" description="保留历史记录；本次选择中任一人员版本冲突或违反最后一位管理员保护，均不删除本次选择。" />
    {command.feedback}
    {command.conflict && <Button onClick={() => ids && void read(ids)}>重新读取当前版本</Button>}
    <Typography.Paragraph style={{ marginTop: 16 }}>{people.map(person => `${person.login}（${person.name}，版本 ${person.version}）`).join('；')}</Typography.Paragraph>
    {people.some(person => person.lastAvailableEnterpriseAdmin) && <Alert type="error" title="包含最后一位可用企业管理员，请重新选择" />}
    <Form form={form} layout="vertical" disabled={command.busy || !!command.pending}>
      <Form.Item name="confirmation" label="输入以上账号，使用英文逗号分隔" rules={[{ required: true }, { validator: (_, value) => value === accounts ? Promise.resolve() : Promise.reject(new Error('账号与本次选择不一致')) }]}><Input placeholder={accounts} /></Form.Item>
      <Form.Item name="reason" label="原因" rules={[{ required: true, whitespace: true, max: 500 }]}><Input.TextArea maxLength={500} rows={3} /></Form.Item>
    </Form>
  </EditModal>;
}
