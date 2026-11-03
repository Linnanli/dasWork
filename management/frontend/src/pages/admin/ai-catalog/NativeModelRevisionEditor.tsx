import { Alert, Button, Form, Input, InputNumber, Select, Space, Typography } from 'antd';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type {
  AiCapabilities,
  ModelView,
  NativeRevisionFields,
  NativeRevisionResult,
  NativeConfigurationView,
  NativeRevisionView
} from '@/api/enterprise/aiTypes';
import {
  saveAiNativeMapping,
  saveAiNativeConfiguration,
  getAiNativeConfiguration,
  getAiNativePricingSchema,
  getAiModel,
  getAiProvider,
  listAiProviderConfigs,
  listAiProviders
} from '@/api/enterprise/ai';
import { errorText } from '@/api/enterprise/request';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { aiSessionCurrent, denied, useAiAccess } from './access';
import AiEditorModal from './AiEditorModal';
import NativeModelPriceFields, { nativePriceChanges, type PriceValues } from './NativeModelPriceFields';
import { useAiCommand } from './useAiCommand';
import { useAiRead } from './useAiRead';

interface Values extends NativeRevisionFields, PriceValues {
  reason: string;
}

/** Saves business mapping metadata; the server resolves the provider's current native credential name. */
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
  const [outcome, setOutcome] = useState<NativeConfigurationView>();
  const [search, setSearch] = useState('');
  const [configPage, setConfigPage] = useState(1);
  const [readingModel, setReadingModel] = useState(false);
  const generation = useEnterpriseStore(state => state.generation);
  const initialGeneration = useRef(generation);
  const alive = useRef(true);
  const sequence = useRef(0);
  const invalidate = useAiAccess();
  const priceSchema = useAiRead(`native-pricing-schema:${model.id}`, () => getAiNativePricingSchema(model.id));
  const providerId = Form.useWatch('providerId', form);
  const configVersion = Form.useWatch('providerConfigVersion', form);
  const providers = useAiRead(`native-mapping-providers:${search}`, () => listAiProviders({ search, pageSize: 20 }));
  const provider = useAiRead(`native-mapping-provider:${providerId ?? ''}`, async () =>
    providerId ? getAiProvider(providerId) : undefined
  );
  const configs = useAiRead(`native-mapping-configs:${providerId ?? ''}:${configPage}`, async () =>
    providerId ? listAiProviderConfigs(providerId, { page: configPage, pageSize: 20 }) : undefined
  );
  const configuration = configs.data?.items.find(item => item.revision === configVersion);
  const profile = capabilities.protocolProfiles.find(item => item.id === configuration?.protocolProfileId);
  const ready = !!profile && !!provider.data && provider.data.state !== 'ARCHIVED' && !provider.error && !configs.error;
  const isCurrent = () => alive.current && aiSessionCurrent(initialGeneration.current);
  const command = useAiCommand<NativeRevisionResult | NativeConfigurationView>(async value => {
    if ('state' in value && value.state !== 'SAVED') {
      setOutcome(value);
      await onSaved();
      return;
    }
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
  const submit = async (native = true) => {
    const values = await form.validateFields(
      native
        ? undefined
        : [
            'providerId',
            'providerConfigVersion',
            'upstreamModel',
            'upstreamVersionOrAlias',
            'inputTypes',
            'contextTokens',
            'maxOutputTokens',
            'requiredCapabilities',
            'reason'
          ]
    );
    if (!isCurrent() || !ready || readingModel) return;
    setError(undefined);
    await command.execute(async commandId => {
      try {
        const mapping = {
          providerId: values.providerId,
          providerConfigVersion: values.providerConfigVersion,
          upstreamModel: values.upstreamModel || null,
          upstreamVersionOrAlias: values.upstreamVersionOrAlias || null,
          inputTypes: values.inputTypes ?? [],
          requiredCapabilities: values.requiredCapabilities ?? [],
          contextTokens: values.contextTokens ?? null,
          maxOutputTokens: values.maxOutputTokens ?? null
        };
        if (native)
          return await saveAiNativeConfiguration(model.id, {
            contractVersion: 'LITELLM_NATIVE_V1',
            executionBackend: 'LITELLM_DB_API',
            commandId,
            reason: values.reason.trim(),
            expectedVersion: currentModel.version,
            mapping,
            pricing: { currency: 'CNY', changes: nativePriceChanges(values) },
            priceSource: values.priceSource.trim()
          });
        return await saveAiNativeMapping(model.id, {
          contractVersion: 'LITELLM_NATIVE_V1',
          executionBackend: 'LITELLM_DB_API',
          commandId,
          reason: values.reason.trim(),
          expectedVersion: currentModel.version,
          baseRevision: revision?.revision ?? null,
          ...mapping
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
      title={revision ? '编辑 LiteLLM 配置与价格' : '新增 LiteLLM 配置与价格'}
      width={720}
      dirty={dirty}
      pending={command.pending}
      onClose={close}
      footer={
        <Space>
          <Button
            disabled={!ready || blocked || command.conflict || readingModel}
            onClick={() => void submit(false).catch(failure)}
          >
            仅保存业务映射草稿
          </Button>
          <Button
            type="primary"
            loading={command.busy}
            disabled={
              !ready || !priceSchema.data || blocked || command.conflict || readingModel || outcome?.state === 'SENDING'
            }
            onClick={() => void submit().catch(() => undefined)}
          >
            保存原生配置与价格
          </Button>
        </Space>
      }
    >
      <Typography.Paragraph>
        {currentModel.displayName} · 模型版本 {currentModel.version}
      </Typography.Paragraph>
      <Alert
        type="info"
        title="配置保存、基础检查、启用和实际费用分别核对"
        description="使用 Provider 当前原生凭据。完整保存直接写入 LiteLLM，改价沿用同一原生模型；不完整输入可仅保留业务草稿。"
      />
      {command.feedback}
      {error && <Alert type="error" title={error} />}
      {priceSchema.error && <Alert type="error" title={priceSchema.error} />}
      {outcome && (
        <Alert
          type="warning"
          title={`原生保存：${outcome.state} · ${outcome.errorCode ?? '结果待确认'}`}
          description={
            <Space orientation="vertical">
              <span>保存编号：{outcome.commandId}。请先查询原对象；再次保存将作为新的配置修改。</span>
              <Button
                onClick={() => {
                  void getAiNativeConfiguration(model.id, outcome.commandId ?? undefined)
                    .then(value => {
                      if (isCurrent()) setOutcome(value);
                    })
                    .catch(failure);
                }}
              >
                查询本次原生保存
              </Button>
              <Button onClick={() => void reread()}>读取模型版本后重新确认</Button>
            </Space>
          }
        />
      )}
      {command.conflict && (
        <Button loading={readingModel} onClick={() => void reread()}>
          读取当前模型后重新确认
        </Button>
      )}
      {[providers.error, provider.error, configs.error].filter(Boolean).map((value, index) => (
        <Alert type="error" title={value} key={index} />
      ))}
      <Form
        form={form}
        layout="vertical"
        preserve={false}
        disabled={blocked}
        initialValues={{ ...revision, reason: '', priceSource: '' }}
        onValuesChange={changed => {
          setDirty(true);
          if ('providerId' in changed || 'providerConfigVersion' in changed) {
            form.setFieldsValue({
              inputTypes: [],
              requiredCapabilities: [],
              contextTokens: undefined,
              maxOutputTokens: undefined
            });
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
        {priceSchema.data && <NativeModelPriceFields schema={priceSchema.data} />}
        <Form.Item name="reason" label="原因" rules={[{ required: true, whitespace: true, max: 500 }]}>
          <Input.TextArea maxLength={500} rows={3} />
        </Form.Item>
      </Form>
    </AiEditorModal>
  );
}
