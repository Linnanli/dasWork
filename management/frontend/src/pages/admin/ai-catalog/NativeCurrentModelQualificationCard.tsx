import { Alert, Button, Card, Form, Input, Space, Typography } from 'antd';
import { useState } from 'react';
import type { NativeConfigurationView, NativeCurrentModelActivationView } from '@/api/enterprise/aiTypes';
import {
  enableAiNativeCurrentModel,
  getAiNativeCurrentModelActivation,
  getAiNativeCurrentModelQualification
} from '@/api/enterprise/ai';
import { useAiCommand } from './useAiCommand';
import { useAiRead } from './useAiRead';

/** An explicit enable uses current server facts; receipt reads never repeat the command. */
export default function NativeCurrentModelQualificationCard({
  modelId,
  modelVersion,
  configuration,
  onChanged
}: {
  modelId: string;
  modelVersion: string;
  configuration?: NativeConfigurationView;
  onChanged: () => Promise<void>;
}) {
  const [form] = Form.useForm<{ reason: string }>();
  const [queryForm] = Form.useForm<{ commandId: string }>();
  const [originalId, setOriginalId] = useState<string>();
  const [reading, setReading] = useState(false);
  const [querying, setQuerying] = useState(false);
  const result = useAiRead(`native-current-qualification:${modelId}:${modelVersion}`, () =>
    getAiNativeCurrentModelQualification(modelId)
  );
  const activation = useAiRead(`native-current-enable:${modelId}:${originalId ?? ''}`, () =>
    originalId ? getAiNativeCurrentModelActivation(modelId, originalId) : Promise.resolve(undefined)
  );
  const command = useAiCommand<NativeCurrentModelActivationView>(
    value => {
      if (value.commandId === originalId) void activation.refresh();
      else setOriginalId(value.commandId);
      queryForm.setFieldValue('commandId', value.commandId);
      void onChanged();
    },
    {
      read: commandId => getAiNativeCurrentModelActivation(modelId, commandId),
      retryOriginal: false
    }
  );
  const value = !result.error && !reading ? result.data : undefined;
  const receipt = !activation.error && !command.busy && !command.pending && !querying ? activation.data : undefined;
  const ready =
    value?.state === 'CONFIGURATION_READY' &&
    value.modelVersion === modelVersion &&
    value.modelId === modelId &&
    value.blockedReasons.length === 0 &&
    !!value.configurationCommandId &&
    configuration?.state === 'SAVED' &&
    configuration.current &&
    configuration.readState === 'MATCHED' &&
    configuration.commandId === value.configurationCommandId;
  const waiting =
    !!command.pending ||
    receipt?.state === 'VERIFYING' ||
    (!!originalId && (activation.loading || !!activation.error || !activation.data));
  return (
    <Card size="small" title="当前配置资格" data-testid="native-current-qualification">
      <Typography.Paragraph type="secondary">
        核对当前保存配置、基础检查和人民币价格依据。查询不会发起模型调用或自动启用。启用不设置默认模型，也不授予员工权限；原生授权和预算仍分别生效。
      </Typography.Paragraph>
      {result.error && <Alert type="error" title={result.error} description="本次查询失败，旧资格结果已隐藏。" />}
      {value && (
        <>
          <Typography.Paragraph>
            {value.state === 'CONFIGURATION_READY'
              ? '当前配置条件已满足'
              : value.state === 'SUPERSEDED'
                ? '核对期间配置或凭据已变化，请重新查询'
                : '当前配置条件尚未满足'}
          </Typography.Paragraph>
          <Typography.Paragraph>
            人民币价格依据：{value.priceEvidence === 'REVIEWED_CNY' ? '当前费率匹配独立审核依据' : '尚未核验'}
          </Typography.Paragraph>
          <Typography.Paragraph>费率核对时间：{value.observedAt ?? '尚无确认结果'}</Typography.Paragraph>
          {value.blockedReasons.length > 0 && (
            <Alert type="warning" title="待处理条件" description={value.blockedReasons.join('、')} />
          )}
        </>
      )}
      <Button
        aria-label="查询当前配置资格"
        loading={result.loading || reading}
        aria-busy={result.loading || reading}
        disabled={reading}
        onClick={async () => {
          setReading(true);
          try {
            await Promise.all([result.refresh(), onChanged()]);
            command.setConflict(false);
          } finally {
            setReading(false);
          }
        }}
      >
        查询当前配置资格
      </Button>
      <Form
        name={`native-current-enable-${modelId}`}
        form={form}
        layout="vertical"
        onFinish={values => {
          if (
            !ready ||
            !value.configurationCommandId ||
            reading ||
            querying ||
            command.busy ||
            waiting ||
            command.conflict
          )
            return;
          const selected = value.configurationCommandId;
          void command.execute(commandId =>
            enableAiNativeCurrentModel(modelId, {
              contractVersion: 'LITELLM_NATIVE_V1',
              executionBackend: 'LITELLM_DB_API',
              commandId,
              reason: values.reason.trim(),
              expectedVersion: value.modelVersion,
              configurationCommandId: selected
            })
          );
        }}
      >
        <Form.Item name="reason" label="启用原因" rules={[{ required: true, whitespace: true, max: 500 }]}>
          <Input.TextArea maxLength={500} rows={2} disabled={command.busy || waiting} />
        </Form.Item>
        <Button
          type="primary"
          htmlType="submit"
          aria-label="启用当前配置"
          aria-busy={command.busy}
          loading={command.busy}
          disabled={!ready || reading || querying || waiting || command.conflict}
        >
          启用当前配置
        </Button>
      </Form>
      {command.conflict && <Alert type="warning" title="配置或版本已变化，请查询当前配置资格并重新确认后再提交。" />}
      {command.feedback}
      {receipt && (
        <Alert
          type={receipt.state === 'CONFIRMED' && receipt.current ? 'success' : 'warning'}
          title={
            receipt.state === 'CONFIRMED'
              ? receipt.current
                ? '原启用已确认，仍为当前绑定'
                : '原启用已确认，当前绑定已变化'
              : receipt.state === 'VERIFYING'
                ? '原启用仍待核对'
                : '原启用未确认'
          }
          description={`原命令 ${receipt.commandId} · 配置 ${receipt.configurationCommandId}${receipt.errorCode ? ' · ' + receipt.errorCode : ''}。此回执不代替实时资格、员工授权或预算。`}
        />
      )}
      {activation.error && (
        <Alert
          type="error"
          title={activation.error}
          description="原结果查询失败，旧启用回执已隐藏。请保留编号继续查询。"
        />
      )}
      <Form
        name={`native-current-enable-query-${modelId}`}
        form={queryForm}
        layout="vertical"
        onFinish={async values => {
          if (command.busy || command.pending || querying) return;
          const selected = values.commandId.trim();
          setQuerying(true);
          try {
            if (selected === originalId) await activation.refresh();
            else setOriginalId(selected);
          } finally {
            setQuerying(false);
          }
        }}
      >
        <Form.Item
          name="commandId"
          label="原启用命令编号"
          rules={[
            {
              required: true,
              pattern: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
              message: '请输入原命令 UUID'
            }
          ]}
        >
          <Input disabled={command.busy || !!command.pending} />
        </Form.Item>
        <Space>
          <Button
            htmlType="submit"
            aria-label="查询原启用结果"
            aria-busy={querying || (!!originalId && activation.loading)}
            loading={querying || (!!originalId && activation.loading)}
            disabled={command.busy || !!command.pending || querying}
          >
            查询原启用结果
          </Button>
          <Typography.Text type="secondary">刷新页面后可用原编号查回，不会重发。</Typography.Text>
        </Space>
      </Form>
    </Card>
  );
}
