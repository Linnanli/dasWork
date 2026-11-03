import { Alert, Button, Card, Checkbox, Form, Input, Space, Typography } from 'antd';
import { useState } from 'react';
import {
  deleteNativeCredential,
  deleteNativeModel,
  getNativeCredentialDeletion,
  getNativeModelDeletion,
  type NativeDeletionView
} from '@/api/enterprise/nativeDeletion';
import { useAiCommand } from './useAiCommand';
import { useAiRead } from './useAiRead';

type Target =
  | { kind: 'MODEL'; id: string; version: string; enabled: boolean }
  | { kind: 'CREDENTIAL'; id: string; version: string };
const titles = { MODEL: '删除模型配置', CREDENTIAL: '删除供应商凭据' };
const status = {
  NOT_REQUESTED: '尚未提交删除',
  SENDING: '删除已受理，结果待核对',
  UNKNOWN: '删除结果未知，请查询原结果',
  FAILED: '原删除确定未发送，可重新核对后明确提交',
  DELETED: '原删除已确认，历史记录保留'
};
const pending = (value?: NativeDeletionView) => value?.state === 'SENDING' || value?.state === 'UNKNOWN';

/** One explicit confirmation; dedicated reads never resend a deletion or infer current state from history. */
export default function NativeDeletionCard({ target, onChanged }: { target: Target; onChanged: () => Promise<void> }) {
  const label = titles[target.kind];
  const [form] = Form.useForm<{ reason: string }>();
  const [queryForm] = Form.useForm<{ commandId: string }>();
  const [originalId, setOriginalId] = useState<string>();
  const [reading, setReading] = useState(false);
  const [querying, setQuerying] = useState(false);
  const [confirmation, setConfirmation] = useState<string>();
  const read = (commandId?: string): Promise<NativeDeletionView> =>
    target.kind === 'MODEL'
      ? getNativeModelDeletion(target.id, commandId)
      : getNativeCredentialDeletion(target.id, commandId);
  const latest = useAiRead(`native-delete-current:${target.kind}:${target.id}:${target.version}`, () => read());
  const original = useAiRead(`native-delete-original:${target.kind}:${target.id}:${originalId ?? ''}`, () =>
    originalId ? read(originalId) : Promise.resolve(undefined)
  );
  const command = useAiCommand<NativeDeletionView>(
    value => {
      if (value.commandId === originalId) void original.refresh();
      else setOriginalId(value.commandId ?? undefined);
      queryForm.setFieldValue('commandId', value.commandId);
      void latest.refresh();
      void onChanged();
    },
    { read: commandId => read(commandId), retryOriginal: false }
  );
  const current = !latest.error && !reading ? latest.data : undefined;
  const receipt =
    !original.error && !querying && !command.busy && !command.pending
      ? originalId
        ? original.data
        : current
      : undefined;
  const currentVersion = current && ('modelVersion' in current ? current.modelVersion : current.providerVersion);
  const allowed =
    !!current &&
    currentVersion === target.version &&
    (current.state === 'NOT_REQUESTED' ||
      current.state === 'FAILED' ||
      (target.kind === 'CREDENTIAL' &&
        'currentTarget' in current &&
        !current.currentTarget &&
        current.state === 'DELETED')) &&
    (target.kind !== 'MODEL' || !target.enabled);
  const waiting = command.busy || !!command.pending || reading || querying;
  const snapshot = current
    ? `${currentVersion}:${'credentialGeneration' in current ? current.credentialGeneration : target.kind === 'MODEL' && target.enabled}:${current.commandId}:${current.state}`
    : undefined;
  const refresh = async () => {
    if (waiting) return;
    setReading(true);
    setConfirmation(undefined);
    try {
      await Promise.all([latest.refresh(), onChanged()]);
      command.setConflict(false);
    } finally {
      setReading(false);
    }
  };
  return (
    <Card
      size="small"
      title={label}
      data-testid={`native-delete-${target.kind.toLowerCase()}`}
      style={{ marginTop: 16 }}
    >
      <Typography.Paragraph type="secondary">
        {target.kind === 'MODEL'
          ? '先停用模型，再手动删除 LiteLLM 模型配置。共享凭据与业务历史保留。'
          : '当前所有模型绑定（含停用模型）必须解除。仅改映射未确认保存时，旧部署的凭据仍受保护。删除不会注销供应商平台的 API Key。'}
      </Typography.Paragraph>
      {latest.error && (
        <Alert type="error" title={latest.error} description="当前删除状态查询失败，不能提交；请重新核对。" />
      )}
      {target.kind === 'MODEL' && target.enabled && <Alert type="warning" title="请先停用模型，再核对删除状态" />}
      {current && (
        <Typography.Paragraph>
          当前状态：
          {'currentTarget' in current && !current.currentTarget
            ? '当前凭据已变化，原删除记录仅作历史'
            : status[current.state]}
        </Typography.Paragraph>
      )}
      <Button
        aria-label="核对当前删除状态"
        aria-busy={reading || latest.loading}
        onClick={() => void refresh()}
        disabled={waiting}
        loading={reading || latest.loading}
      >
        核对当前删除状态
      </Button>
      <Form
        form={form}
        name={`native-delete-${target.kind}-${target.id}`}
        layout="vertical"
        onFinish={values => {
          if (!allowed || waiting || command.conflict || !confirmation || confirmation !== snapshot || !current) return;
          const expectedVersion = currentVersion!;
          const generation = 'credentialGeneration' in current ? current.credentialGeneration : undefined;
          setConfirmation(undefined);
          void command.execute(commandId => {
            const input = {
              contractVersion: 'LITELLM_NATIVE_V1',
              executionBackend: 'LITELLM_DB_API',
              commandId,
              reason: values.reason.trim(),
              expectedVersion,
              confirmed: true
            } as const;
            return target.kind === 'MODEL'
              ? deleteNativeModel(target.id, input)
              : deleteNativeCredential(target.id, { ...input, expectedCredentialGeneration: generation! });
          });
        }}
      >
        <Form.Item name="reason" label="删除原因" rules={[{ required: true, whitespace: true, max: 500 }]}>
          <Input.TextArea maxLength={500} rows={2} disabled={waiting || pending(current)} />
        </Form.Item>
        <Form.Item required>
          <Checkbox
            checked={!!confirmation && confirmation === snapshot}
            disabled={!allowed || waiting || command.conflict}
            onChange={event => setConfirmation(event.target.checked ? snapshot : undefined)}
          >
            我确认{label}，保留历史记录
          </Checkbox>
        </Form.Item>
        <Button
          danger
          aria-label={`确认${label}`}
          aria-busy={command.busy}
          htmlType="submit"
          loading={command.busy}
          disabled={!allowed || waiting || command.conflict || !confirmation || confirmation !== snapshot}
        >
          确认{label}
        </Button>
      </Form>
      {command.conflict && <Alert type="warning" title="目标、版本或绑定条件已变化，请核对当前删除状态并重新确认。" />}
      {command.feedback}
      {receipt && (
        <Alert
          type={receipt.state === 'DELETED' ? 'success' : 'info'}
          title={status[receipt.state]}
          description={
            <>
              {receipt.commandId && <div>原删除命令：{receipt.commandId}</div>}
              <div>
                原生确认：{receipt.acknowledgedAt ?? '尚未取得'} · 最近查询：{receipt.observedAt ?? '尚无观察'}
              </div>
              {'currentTarget' in receipt && !receipt.currentTarget && (
                <div>当前凭据已变化，此记录仅表示原删除结果。</div>
              )}
              {receipt.errorCode && <div>检查点：{receipt.errorCode}</div>}
              <div>查询仅反映所达服务进程；未取得原发送确认时，查无对象仍不能认定删除成功。</div>
            </>
          }
        />
      )}
      {original.error && (
        <Alert type="error" title={original.error} description="原删除查询失败，旧结果已隐藏；请保留原编号继续查询。" />
      )}
      <Form
        form={queryForm}
        name={`native-delete-query-${target.kind}-${target.id}`}
        layout="vertical"
        onFinish={async values => {
          if (waiting) return;
          setQuerying(true);
          try {
            const selected = values.commandId.trim();
            if (selected === originalId) await original.refresh();
            else setOriginalId(selected);
            await Promise.all([latest.refresh(), onChanged()]);
          } finally {
            setQuerying(false);
          }
        }}
      >
        <Form.Item
          name="commandId"
          label="原删除命令编号"
          rules={[
            {
              required: true,
              pattern: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
              message: '请输入原命令 UUID'
            }
          ]}
        >
          <Input disabled={waiting} />
        </Form.Item>
        <Space wrap>
          <Button
            aria-label="查询原删除结果"
            aria-busy={querying}
            htmlType="submit"
            disabled={waiting}
            loading={querying}
          >
            查询原删除结果
          </Button>
          <Typography.Text type="secondary">刷新页面后可用原编号查回，查询不会重发删除。</Typography.Text>
        </Space>
      </Form>
    </Card>
  );
}
