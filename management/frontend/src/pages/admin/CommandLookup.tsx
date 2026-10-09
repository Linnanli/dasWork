import { Button, Form, Input, Modal, Typography } from 'antd';
import { useState } from 'react';
import { queryCommand, type DeliveryReference } from '@/api/enterprise';
import { errorText } from '@/api/enterprise/request';
import DeliveryModal from './DeliveryModal';
import { Feedback } from './common';

export default function CommandLookup() {
  const [open, setOpen] = useState(false);
  const [form] = Form.useForm<{ commandId: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<unknown>();
  const [delivery, setDelivery] = useState<DeliveryReference>();
  const query = async ({ commandId }: { commandId: string }) => {
    setBusy(true); setError(undefined); setResult(undefined);
    try { setResult((await queryCommand(commandId.trim())).result); }
    catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  };
  const reference = result && typeof result === 'object' && 'deliveryId' in result && 'expiresAt' in result ? result as DeliveryReference : undefined;
  const batchItems = result && typeof result === 'object' && 'items' in result && Array.isArray(result.items) ? result.items as Array<{ login?: string; deliveryId?: string; expiresAt?: string }> : [];
  return <><Button onClick={() => { setOpen(true); setResult(undefined); setError(undefined); }}>查询操作</Button>
    <Modal open={open} title="按原操作编号查询结果" onCancel={() => { setOpen(false); form.resetFields(); setResult(undefined); }} footer={null} destroyOnHidden>
      <Typography.Paragraph>仅返回已完成业务结果，不返回密码或重置码。查询不会执行新的操作。</Typography.Paragraph>
      <Feedback error={error} />
      <Form form={form} layout="vertical" onFinish={query}><Form.Item name="commandId" label="原操作编号" rules={[{ required: true, whitespace: true, max: 128 }]}><Input maxLength={128} /></Form.Item><Button htmlType="submit" loading={busy}>查询原结果</Button></Form>
      {result !== undefined && <pre style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>{JSON.stringify(result, null, 2)}</pre>}
      {reference && <Button onClick={() => { setOpen(false); setResult(undefined); setDelivery(reference); }}>单独领取本次凭据</Button>}
      {batchItems.filter(item => item.deliveryId && item.expiresAt).map(item => <Button key={item.deliveryId} onClick={() => { setOpen(false); setDelivery({ deliveryId: item.deliveryId!, expiresAt: item.expiresAt! }); }}>单独领取 {item.login || '本账号'} 的凭据</Button>)}
    </Modal>
    <DeliveryModal reference={delivery} onClose={() => setDelivery(undefined)} />
  </>;
}
