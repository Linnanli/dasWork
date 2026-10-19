import { Alert, Button, Form, Input, InputNumber, Select, Space, Typography } from 'antd';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type {
  AiCapabilities,
  ModelView,
  NativeRevisionFields,
  NativeRevisionResult,
  NativeRevisionView
} from '@/api/enterprise/aiTypes';
import {
  createAiNativeRevision,
  getAiModel,
  getAiProvider,
  listAiNativeCredentialVersions,
  listAiProviderConfigs,
  listAiProviders
} from '@/api/enterprise/ai';
import { errorText } from '@/api/enterprise/request';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { aiSessionCurrent, denied, useAiAccess } from './access';
import AiEditorModal from './AiEditorModal';
import { useAiCommand } from './useAiCommand';
import { useAiRead } from './useAiRead';

interface Values extends NativeRevisionFields {
  reason: string;
}

/** Native candidate metadata only. The original credential ACK is a source reference, never serving-adoption authority. */
export default function NativeModelRevisionEditor({
  model,
  revision,
  capabilities,
  onClose,
  onSaved
}: {
  model: ModelView;
  revision?: NativeRevisionView;
  capabilities: AiCapabilities;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const [form] = Form.useForm<Values>();
  const [currentModel, setCurrentModel] = useState(model);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string>();
  const [search, setSearch] = useState('');
  const [configPage, setConfigPage] = useState(1);
  const [credentialPage, setCredentialPage] = useState(1);
  const [readingModel, setReadingModel] = useState(false);
  const generation = useEnterpriseStore(state => state.generation);
  const initialGeneration = useRef(generation);
  const alive = useRef(true);
  const sequence = useRef(0);
  const invalidate = useAiAccess();
  const providerId = Form.useWatch('providerId', form);
  const configVersion = Form.useWatch('providerConfigVersion', form);
  const credentialVersion = Form.useWatch('credentialVersion', form);
  const providers = useAiRead(`native-mapping-providers:${search}`, () => listAiProviders({ search, pageSize: 20 }));
  const provider = useAiRead(`native-mapping-provider:${providerId ?? ''}`, async () =>
    providerId ? getAiProvider(providerId) : undefined
  );
  const configs = useAiRead(`native-mapping-configs:${providerId ?? ''}:${configPage}`, async () =>
    providerId ? listAiProviderConfigs(providerId, { page: configPage, pageSize: 20 }) : undefined
  );
  const credentials = useAiRead(`native-mapping-credentials:${providerId ?? ''}:${credentialPage}`, async () =>
    providerId ? listAiNativeCredentialVersions(providerId, { page: credentialPage, pageSize: 20 }) : undefined
  );
  const configuration = configs.data?.items.find(item => item.revision === configVersion);
  const profile = capabilities.protocolProfiles.find(item => item.id === configuration?.protocolProfileId);
  const sources = (credentials.data?.items ?? []).filter(item => item.providerConfigVersion === configVersion);
  const usable = (item: (typeof sources)[number]) =>
    item.writeAcknowledged &&
    item.sendState === 'SEND_CLAIMED' &&
    !item.cancelRequested &&
    item.operationState !== 'FAILED' &&
    item.operationState !== 'CANCELLED' &&
    item.state !== 'CLEANUP_REQUIRED';
  const source = sources.find(item => item.credentialVersion === credentialVersion && usable(item));
  const ready =
    !!profile &&
    !!source &&
    !!provider.data &&
    provider.data.state !== 'ARCHIVED' &&
    !provider.error &&
    !configs.error &&
    !credentials.error;
  const isCurrent = () => alive.current && aiSessionCurrent(initialGeneration.current);
  const command = useAiCommand<NativeRevisionResult>(async () => {
    form.resetFields();
    await onSaved();
    onClose();
  });
  const close = () => {
    sequence.current++;
    form.resetFields();
    command.reset();
    onClose();
  };
  const closeForSession = useEffectEvent(() => {
    form.resetFields();
    command.reset();
    onClose();
  });
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      sequence.current++;
      form.resetFields();
    };
  }, [form]);
  useEffect(() => {
    if (generation !== initialGeneration.current) {
      closeForSession();
    }
  }, [generation]);
  const failure = (value: unknown) => {
    if (!isCurrent()) return;
    if (denied(value)) {
      form.resetFields();
      invalidate();
    } else setError(errorText(value));
  };
  const reread = async () => {
    const attempt = ++sequence.current;
    setReadingModel(true);
    try {
      const value = await getAiModel(model.id);
      if (!isCurrent() || attempt !== sequence.current) return;
      setCurrentModel(value);
      command.reset();
      setError(`已读取模型版本 ${value.version}，请核对保留的输入后重新确认。`);
    } catch (value) {
      if (attempt === sequence.current) failure(value);
    } finally {
      if (isCurrent() && attempt === sequence.current) setReadingModel(false);
    }
  };
  const submit = async () => {
    const values = await form.validateFields();
    if (!isCurrent() || !ready || readingModel) return;
    setError(undefined);
    await command.execute(async commandId => {
      try {
        return await createAiNativeRevision(model.id, {
          contractVersion: 'LITELLM_NATIVE_V1',
          executionBackend: 'LITELLM_DB_API',
          commandId,
          reason: values.reason.trim(),
          expectedVersion: currentModel.version,
          baseRevision: revision?.revision ?? null,
          providerId: values.providerId,
          providerConfigVersion: values.providerConfigVersion,
          credentialVersion: values.credentialVersion,
          upstreamModel: values.upstreamModel || null,
          upstreamVersionOrAlias: values.upstreamVersionOrAlias || null,
          inputTypes: values.inputTypes ?? [],
          requiredCapabilities: values.requiredCapabilities ?? [],
          contextTokens: values.contextTokens ?? null,
          maxOutputTokens: values.maxOutputTokens ?? null
        });
      } catch (value) {
        failure(value);
        throw value;
      }
    });
  };
  const blocked = command.busy || !!command.pending;
  return (
    <AiEditorModal
      title="新建 LiteLLM 映射"
      width={720}
      dirty={dirty}
      pending={command.pending}
      onClose={close}
      footer={
        <Button
          type="primary"
          loading={command.busy}
          disabled={!ready || blocked || command.conflict || readingModel}
          onClick={() => void submit().catch(() => undefined)}
        >
          保存为原生映射草稿
        </Button>
      }
    >
      <Typography.Paragraph>
        {currentModel.displayName} · 模型版本 {currentModel.version}
      </Typography.Paragraph>
      <Alert
        type="info"
        title="保存映射草稿不会注册或启用模型"
        description="请选择同一配置下有原写入回执的 LiteLLM 凭据。回执不代表实际采用；上游模型等字段缺失时保留为草稿。"
      />
      {command.feedback}
      {error && <Alert type="error" title={error} />}
      {command.conflict && (
        <Button loading={readingModel} onClick={() => void reread()}>
          读取当前模型后重新确认
        </Button>
      )}
      {[providers.error, provider.error, configs.error, credentials.error].filter(Boolean).map((value, index) => (
        <Alert type="error" title={value} key={index} />
      ))}
      <Form
        form={form}
        layout="vertical"
        preserve={false}
        disabled={blocked}
        initialValues={{ ...revision, reason: '' }}
        onValuesChange={changed => {
          setDirty(true);
          if ('providerId' in changed || 'providerConfigVersion' in changed) {
            form.setFieldsValue({
              credentialVersion: undefined,
              inputTypes: [],
              requiredCapabilities: [],
              contextTokens: undefined,
              maxOutputTokens: undefined
            });
            setCredentialPage(1);
          }
          if ('providerId' in changed) {
            form.setFieldValue('providerConfigVersion', undefined);
            setConfigPage(1);
          }
        }}
      >
        <Form.Item name="providerId" label="Provider" rules={[{ required: true }]}>
          <Select
            virtual={false}
            showSearch
            filterOption={false}
            allowClear
            onSearch={value => setSearch(value.trim().slice(0, 128))}
            options={[
              ...(provider.data
                ? [{ value: provider.data.id, label: provider.data.name, disabled: provider.data.state === 'ARCHIVED' }]
                : []),
              ...(providers.data?.items ?? [])
                .filter(item => item.id !== provider.data?.id)
                .map(item => ({ value: item.id, label: item.name, disabled: item.state === 'ARCHIVED' }))
            ]}
          />
        </Form.Item>
        <Form.Item name="providerConfigVersion" label="固定 Provider 配置版本" rules={[{ required: true }]}>
          <Select
            virtual={false}
            allowClear
            options={(configs.data?.items ?? []).map(item => ({
              value: item.revision,
              label: `配置 ${item.revision} · ${item.endpoint}`
            }))}
          />
        </Form.Item>
        {providerId && (
          <Space>
            <Button
              size="small"
              disabled={blocked || configPage === 1}
              onClick={() => setConfigPage(value => value - 1)}
            >
              配置上一页
            </Button>
            <span>{configPage}</span>
            <Button
              size="small"
              disabled={blocked || (configs.data?.items.length ?? 0) < 20}
              onClick={() => setConfigPage(value => value + 1)}
            >
              配置下一页
            </Button>
          </Space>
        )}
        <Form.Item name="credentialVersion" label="固定 LiteLLM 凭据版本" rules={[{ required: true }]}>
          <Select
            virtual={false}
            allowClear
            options={sources.map(item => ({
              value: item.credentialVersion,
              label: `凭据 ${item.credentialVersion} · ${usable(item) ? '已收到回执，采用待核验' : '来源尚未确认或已关闭'}`,
              disabled: !usable(item)
            }))}
          />
        </Form.Item>
        {providerId && (
          <Space wrap>
            <Button
              size="small"
              disabled={blocked || credentialPage === 1}
              onClick={() => setCredentialPage(value => value - 1)}
            >
              原生凭据上一页
            </Button>
            <span>{credentialPage}</span>
            <Button
              size="small"
              disabled={blocked || (credentials.data?.items.length ?? 0) < 20}
              onClick={() => setCredentialPage(value => value + 1)}
            >
              原生凭据下一页
            </Button>
            <Button size="small" disabled={blocked || credentials.loading} onClick={() => void credentials.refresh()}>
              刷新原生凭据来源
            </Button>
          </Space>
        )}
        {configVersion && !credentials.loading && !credentials.error && !sources.length && (
          <Alert
            type="info"
            title="本页没有此配置的原生凭据记录"
            description="可翻页核对；旧卷凭据不能作为原生来源。"
          />
        )}
        <Form.Item name="upstreamModel" label="上游模型标识" rules={[{ max: 256 }]}>
          <Input maxLength={256} />
        </Form.Item>
        <Form.Item name="upstreamVersionOrAlias" label="上游版本或别名" rules={[{ max: 256 }]}>
          <Input maxLength={256} />
        </Form.Item>
        <Form.Item name="inputTypes" label="输入类型">
          <Select
            virtual={false}
            mode="multiple"
            options={(profile?.inputTypes ?? []).map(value => ({ value, label: value }))}
          />
        </Form.Item>
        <Form.Item name="contextTokens" label="上下文 token 上限">
          <InputNumber min={1} max={profile?.maxContextTokens ?? 2147483647} precision={0} />
        </Form.Item>
        <Form.Item
          name="maxOutputTokens"
          label="最大输出 token"
          dependencies={['contextTokens']}
          rules={[
            {
              validator: async (_, value) => {
                if (value && form.getFieldValue('contextTokens') && value > form.getFieldValue('contextTokens'))
                  throw new Error('输出上限不能超过上下文上限');
              }
            }
          ]}
        >
          <InputNumber min={1} max={profile?.maxOutputTokens ?? 2147483647} precision={0} />
        </Form.Item>
        <Form.Item name="requiredCapabilities" label="需要的能力">
          <Select
            virtual={false}
            mode="multiple"
            options={(profile?.capabilities ?? []).map(value => ({ value, label: value }))}
          />
        </Form.Item>
        <Form.Item name="reason" label="原因" rules={[{ required: true, whitespace: true, max: 500 }]}>
          <Input.TextArea maxLength={500} rows={3} />
        </Form.Item>
      </Form>
    </AiEditorModal>
  );
}
