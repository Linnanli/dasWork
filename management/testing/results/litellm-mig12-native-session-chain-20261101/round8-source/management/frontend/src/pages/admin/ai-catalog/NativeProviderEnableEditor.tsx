import { Alert, Button, Form, Input, Pagination, Select, Space, Typography } from 'antd';
import { useState } from 'react';
import type { ProviderView } from '@/api/enterprise/aiTypes';
import { enableAiNativeProvider, getAiNativeConfiguration, listAiModels } from '@/api/enterprise/ai';
import AiEditorModal from './AiEditorModal';
import { useAiCommand } from './useAiCommand';
import { useAiRead } from './useAiRead';

/** Business state only: a checked model proves current configuration, but receives no implicit activation. */
export default function NativeProviderEnableEditor({
  provider,
  onClose,
  onSaved
}: {
  provider: ProviderView;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [form] = Form.useForm<{ modelId: string; reason: string }>();
  const [page, setPage] = useState(1);
  const [dirty, setDirty] = useState(false);
  const modelId = Form.useWatch('modelId', form);
  const models = useAiRead(`provider-enable-models:${provider.id}:${page}`, () =>
    listAiModels({ providerId: provider.id, page, pageSize: 20 })
  );
  const configuration = useAiRead(`provider-enable-configuration:${modelId ?? ''}`, () =>
    modelId ? getAiNativeConfiguration(modelId) : Promise.resolve(undefined)
  );
  const command = useAiCommand(async () => {
    await onSaved();
    form.resetFields();
    onClose();
  });
  const close = () => {
    command.reset();
    form.resetFields();
    onClose();
  };
  const selected = configuration.data;
  const ready =
    !!selected &&
    selected.modelId === modelId &&
    selected.current &&
    selected.state === 'SAVED' &&
    selected.readState === 'MATCHED' &&
    !!selected.commandId &&
    !!selected.modelVersion &&
    !configuration.error;
  const submit = async () => {
    const values = await form.validateFields();
    if (!ready || !selected?.modelVersion || !selected.commandId || command.busy || command.pending) return;
    const payload = {
      contractVersion: 'LITELLM_NATIVE_V1',
      executionBackend: 'LITELLM_DB_API',
      expectedVersion: provider.version,
      reason: values.reason.trim(),
      modelId: values.modelId,
      modelExpectedVersion: selected.modelVersion,
      configurationCommandId: selected.commandId
    } as const;
    await command.execute(commandId => enableAiNativeProvider(provider.id, { ...payload, commandId }));
  };
  return (
    <AiEditorModal
      title="启用 Provider"
      closeLabel="关闭"
      dirty={dirty}
      pending={command.pending}
      onClose={close}
      footer={
        <Button
          type="primary"
          loading={command.busy}
          disabled={!ready || command.conflict || !!command.pending}
          onClick={() => void submit().catch(() => undefined)}
        >
          确认启用 Provider
        </Button>
      }
    >
      <Typography.Paragraph>
        {provider.name} · 当前版本 {provider.version}
      </Typography.Paragraph>
      <Alert
        type="info"
        title="核对一个当前模型后启用 Provider"
        description="服务端将核对所选模型的当前配置、基础检查和人民币价格依据。模型仍需分别明确启用；不会自动恢复旧模型或设置默认模型。"
      />
      {command.feedback}
      {command.conflict && <Alert type="warning" title="版本已变化，请关闭后重新读取当前 Provider 和模型配置。" />}
      {(models.error || configuration.error) && <Alert type="error" title={models.error ?? configuration.error} />}
      <Form
        form={form}
        layout="vertical"
        preserve={false}
        disabled={command.busy || !!command.pending}
        onValuesChange={() => setDirty(true)}
      >
        <Form.Item name="modelId" label="核对模型" rules={[{ required: true }]}>
          <Select
            virtual={false}
            loading={models.loading}
            options={models.data?.items.map(model => ({ value: model.id, label: model.displayName }))}
          />
        </Form.Item>
        <Space>
          <Pagination
            simple
            current={page}
            pageSize={20}
            total={models.data?.total ?? page * 20 + (models.data?.items.length === 20 ? 1 : 0)}
            onChange={setPage}
            disabled={command.busy || !!command.pending}
          />
        </Space>
        {modelId && !configuration.loading && !ready && (
          <Alert type="warning" title="所选模型尚无已确认的当前配置，请先完成模型配置。" />
        )}
        <Form.Item name="reason" label="启用原因" rules={[{ required: true, whitespace: true, max: 500 }]}>
          <Input.TextArea maxLength={500} rows={3} />
        </Form.Item>
      </Form>
    </AiEditorModal>
  );
}
