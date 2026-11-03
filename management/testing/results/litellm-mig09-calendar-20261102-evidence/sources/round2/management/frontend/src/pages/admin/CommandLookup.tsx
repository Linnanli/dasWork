import { history } from '@umijs/max';
import { Button, Form, Input, Modal, Typography } from 'antd';
import { useRef, useState } from 'react';
import { queryCommand, type DeliveryReference } from '@/api/enterprise';
import { budgetReceipt, budgetReceiptScope, resolveBudgetReceipt } from '@/api/enterprise/budgetManagement';
import { nativeSubjectResultReference } from '@/api/enterprise/nativeSubjectTypes';
import { errorText } from '@/api/enterprise/request';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { Feedback } from './common';
import DeliveryModal from './DeliveryModal';

export default function CommandLookup() {
  const [open, setOpen] = useState(false);
  const [form] = Form.useForm<{ commandId: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<unknown>();
  const [delivery, setDelivery] = useState<DeliveryReference>();
  const sequence = useRef(0);
  const close = () => {
    sequence.current++;
    setOpen(false);
    form.resetFields();
    setResult(undefined);
    setBusy(false);
  };
  const query = async ({ commandId }: { commandId: string }) => {
    const attempt = ++sequence.current;
    const generation = useEnterpriseStore.getState().generation;
    const current = () => attempt === sequence.current && generation === useEnterpriseStore.getState().generation;
    setBusy(true);
    setError(undefined);
    setResult(undefined);
    try {
      const response = await queryCommand(commandId.trim());
      if (!current()) return;
      if (response.commandId !== commandId.trim()) throw new Error('查询返回的编号不符，请继续查询原编号。');
      const value = await resolveBudgetReceipt(undefined, commandId.trim(), response.result);
      if (current()) setResult(value);
    } catch (failure) {
      if (current()) setError(errorText(failure));
    } finally {
      if (current()) setBusy(false);
    }
  };
  const accepted =
    result &&
    typeof result === 'object' &&
    'operationId' in result &&
    typeof result.operationId === 'string' &&
    'state' in result &&
    result.state === 'ACCEPTED'
      ? (result as { operationId: string })
      : undefined;
  const budgetScope = budgetReceiptScope(result);
  const budgetAccepted = Boolean(budgetScope && result && typeof result === 'object' && 'commandId' in result && typeof result.commandId === 'string' && budgetReceipt(budgetScope, result.commandId, result));
  const budgetResult = Boolean(result && typeof result === 'object' && 'kind' in result && result.kind === 'BUDGET_ADJUST');
  const subjectRef = nativeSubjectResultReference(result);
  const reference =
    result && typeof result === 'object' && 'deliveryId' in result && 'expiresAt' in result
      ? (result as DeliveryReference)
      : undefined;
  const batchItems =
    result && typeof result === 'object' && 'items' in result && Array.isArray(result.items)
      ? (result.items as Array<{ login?: string; deliveryId?: string; expiresAt?: string }>)
      : [];
  return (
    <>
      <Button
        onClick={() => {
          setOpen(true);
          setResult(undefined);
          setError(undefined);
        }}
      >
        查询操作
      </Button>
      <Modal open={open} title="按原操作编号查询结果" onCancel={close} footer={null} destroyOnHidden>
        <Typography.Paragraph>
          返回已记录的业务回执，不返回密码或重置码。异步“已受理”须继续查看当前进度；查询不会执行新的操作。
        </Typography.Paragraph>
        <Feedback error={error} />
        <Form form={form} layout="vertical" onFinish={query}>
          <Form.Item name="commandId" label="原操作编号" rules={[{ required: true, whitespace: true, max: 128 }]}>
            <Input maxLength={128} />
          </Form.Item>
          <Button htmlType="submit" loading={busy}>
            查询原结果
          </Button>
        </Form>
        {result !== undefined && (
          <pre style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>{JSON.stringify(result, null, 2)}</pre>
        )}
        {accepted && (!budgetResult || budgetAccepted) && (
          <Button
            onClick={() => {
              close();
              history.push(budgetAccepted && budgetScope ? '/admin/budgets?operationId=' + encodeURIComponent(accepted.operationId) + '&subjectType=' + budgetScope.subjectType + '&subjectId=' + budgetScope.subjectId : '/admin/models?operationId=' + encodeURIComponent(accepted.operationId));
            }}
          >
            查看当前操作进度
          </Button>
        )}
        {subjectRef && <Button onClick={() => { close(); history.push('/admin/native-subjects?subjectRef=' + encodeURIComponent(subjectRef)); }}>查看当前主体步骤</Button>}
        {reference && (
          <Button
            onClick={() => {
              setOpen(false);
              setResult(undefined);
              setDelivery(reference);
            }}
          >
            单独领取本次凭据
          </Button>
        )}
        {batchItems
          .filter(item => item.deliveryId && item.expiresAt)
          .map(item => (
            <Button
              key={item.deliveryId}
              onClick={() => {
                setOpen(false);
                setDelivery({ deliveryId: item.deliveryId!, expiresAt: item.expiresAt! });
              }}
            >
              单独领取 {item.login || '本账号'} 的凭据
            </Button>
          ))}
      </Modal>
      <DeliveryModal reference={delivery} onClose={() => setDelivery(undefined)} />
    </>
  );
}
