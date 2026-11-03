import { Alert, Button, Card, Form, Input, Space, Typography } from 'antd';
import { useState } from 'react';
import type { NativeConfigurationView, NativeModelHealthView } from '@/api/enterprise/aiTypes';
import { checkAiNativeModelHealth, getAiNativeModelHealth } from '@/api/enterprise/ai';
import { useAiCommand } from './useAiCommand';
import { useAiRead } from './useAiRead';

const labels: Record<NativeModelHealthView['state'], string> = {
  NOT_CHECKED: '尚未检查',
  SENDING: '原检查发送结果尚未确认',
  PASSED: '当前端点基础检查通过',
  FAILED: '当前端点基础检查失败',
  UNVERIFIED: '原检查结果无法确认',
  REJECTED: '原检查未发送',
  SUPERSEDED: '配置或凭据已变化，原检查不再适用'
};

/** Polls only original business receipts. A new provider call always needs an explicit administrator submit. */
export default function NativeModelHealthCard({
  modelId,
  modelVersion,
  configuration
}: {
  modelId: string;
  modelVersion: string;
  configuration?: NativeConfigurationView;
}) {
  const [form] = Form.useForm<{ reason: string }>();
  const [originalId, setOriginalId] = useState<string>();
  const [reading, setReading] = useState(false);
  const result = useAiRead(`native-model-health:${modelId}:${modelVersion}:${originalId ?? ''}`, () =>
    getAiNativeModelHealth(modelId, originalId)
  );
  const command = useAiCommand<NativeModelHealthView>(async value => {
    setOriginalId(value.commandId ?? undefined);
    await result.refresh();
  });
  const value = !result.error && !command.busy && !command.pending && !reading ? result.data : undefined;
  const ready = configuration?.state === 'SAVED' && configuration.current && !!configuration.commandId;
  return (
    <Card size="small" title="当前端点基础检查" data-testid="native-model-health">
      <Typography.Paragraph type="secondary">
        提交检查会通过 LiteLLM
        调用当前供应商，可能产生费用。查询结果和刷新页面不会重复调用。检查只说明本次端点可用性，费用、授权、预算及启用状态分别核对。
      </Typography.Paragraph>
      {result.error && <Alert type="error" title={result.error} description="本次查询失败，旧检查结果已隐藏。" />}
      {value && (
        <>
          <Typography.Paragraph>{labels[value.state]}</Typography.Paragraph>
          <Typography.Paragraph>检查时间：{value.observedAt ?? '尚无确认结果'}</Typography.Paragraph>
          {value.commandId && <Typography.Paragraph>检查编号：{value.commandId}</Typography.Paragraph>}
          {value.errorCode && <Typography.Paragraph>原因：{value.errorCode}</Typography.Paragraph>}
          {['SENDING', 'UNVERIFIED'].includes(value.state) && (
            <Alert type="warning" title="先查询原检查。再次提交属于新的检查，可能再次产生费用；不会自动重发原命令。" />
          )}
        </>
      )}
      {!ready && <Alert type="info" title="请先保存并确认当前原生配置，再提交基础检查。" />}
      <Form
        name={`native-model-health-${modelId}`}
        form={form}
        layout="vertical"
        onFinish={values => {
          if (!ready || !configuration.commandId) return;
          const selected = configuration.commandId;
          void command.execute(commandId =>
            checkAiNativeModelHealth(modelId, {
              contractVersion: 'LITELLM_NATIVE_V1',
              executionBackend: 'LITELLM_DB_API',
              commandId,
              reason: values.reason,
              expectedVersion: modelVersion,
              configurationCommandId: selected
            })
          );
        }}
      >
        <Form.Item name="reason" label="检查原因" rules={[{ required: true, whitespace: true, max: 500 }]}>
          <Input maxLength={500} />
        </Form.Item>
        <Space>
          <Button type="primary" htmlType="submit" loading={command.busy} disabled={!ready || !!command.pending}>
            检查当前端点
          </Button>
          <Button
            loading={result.loading || reading}
            aria-busy={result.loading || reading}
            disabled={command.busy || reading}
            onClick={async () => {
              setReading(true);
              try {
                await result.refresh();
              } finally {
                setReading(false);
              }
            }}
          >
            查询基础检查结果
          </Button>
        </Space>
      </Form>
      {command.feedback}
    </Card>
  );
}
