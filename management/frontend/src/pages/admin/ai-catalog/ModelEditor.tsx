import { Alert, Button, Form, Input, InputNumber, Select, Space, Typography } from 'antd';
import { useRef, useState } from 'react';
import type { AiCapabilities, ImpactPreview, ModelView, RevisionFields, RevisionView } from '@/api/enterprise/aiTypes';
import {
  createAiModel,
  createAiRevision,
  disableAiModel,
  getAiModel,
  getAiProvider,
  listAiCredentialVersions,
  listAiProviderConfigs,
  listAiProviders,
  previewAiImpact,
  updateAiModel
} from '@/api/enterprise/ai';
import { EnterpriseError, errorText, type EnterpriseErrorDetails } from '@/api/enterprise/request';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { aiSessionCurrent, denied, useAiAccess } from './access';
import AiEditorModal from './AiEditorModal';
import ImpactSummary from './ImpactSummary';
import { useAiCommand } from './useAiCommand';
import { useAiRead } from './useAiRead';

export type ModelEditMode = 'CREATE' | 'DISPLAY' | 'REVISION' | 'DISABLE';
const titles = { CREATE: '新增模型', DISPLAY: '编辑模型展示信息', REVISION: '新建不可变映射', DISABLE: '停用模型' };
interface Values extends RevisionFields {
  alias: string;
  displayName: string;
  description?: string;
  reason: string;
}
const valuesForErrors = {
  alias: true,
  displayName: true,
  description: true,
  reason: true,
  providerId: true,
  providerConfigVersion: true,
  credentialVersion: true,
  upstreamModel: true,
  upstreamVersionOrAlias: true,
  inputTypes: true,
  contextTokens: true,
  maxOutputTokens: true,
  requiredCapabilities: true
};
export default function ModelEditor({
  mode,
  model,
  revision,
  capabilities,
  onClose,
  onSaved
}: {
  mode: ModelEditMode;
  model?: ModelView;
  revision?: RevisionView;
  capabilities: AiCapabilities;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const [form] = Form.useForm<Values>();
  const [current, setCurrent] = useState(model);
  const [dirty, setDirty] = useState(false);
  const [preview, setPreview] = useState<ImpactPreview>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [providerSearch, setProviderSearch] = useState('');
  const [configPage, setConfigPage] = useState(1);
  const [secretPage, setSecretPage] = useState(1);
  const sessionGeneration = useEnterpriseStore(state => state.generation);
  const generation = useRef(sessionGeneration);
  const invalidate = useAiAccess();
  const sequence = useRef(0);
  const providerId = Form.useWatch('providerId', form);
  const options = useAiRead('revision-providers:' + providerSearch, () =>
    listAiProviders({ search: providerSearch, pageSize: 20 })
  );
  const selected = useAiRead('revision-provider:' + (providerId ?? ''), async () =>
    providerId ? getAiProvider(providerId) : undefined
  );
  const configs = useAiRead(`revision-configs:${providerId ?? ''}:${configPage}`, async () =>
    providerId ? listAiProviderConfigs(providerId, { page: configPage, pageSize: 20 }) : undefined
  );
  const credentials = useAiRead(`revision-credentials:${providerId ?? ''}:${secretPage}`, async () =>
    providerId ? listAiCredentialVersions(providerId, { page: secretPage, pageSize: 20 }) : undefined
  );
  const profile = capabilities.protocolProfiles.find(item => item.id === selected.data?.protocolProfileId);
  const command = useAiCommand<unknown>(async () => {
    form.resetFields();
    await onSaved();
    onClose();
  });
  const failed = (failure: unknown) => {
    if (denied(failure)) {
      form.resetFields();
      invalidate();
      return;
    }
    if (!aiSessionCurrent(generation.current)) return;
    setError(errorText(failure));
    const details =
      failure instanceof EnterpriseError ? (failure.details as EnterpriseErrorDetails | undefined) : undefined;
    if (details?.fieldErrors?.length) {
      const fields = details.fieldErrors.filter(item => item.field in valuesForErrors);
      form.setFields(fields.map(item => ({ name: item.field as keyof Values, errors: [item.message] })));
      if (fields.length) form.scrollToField(fields[0].field, { focus: true });
    }
  };
  const close = () => {
    sequence.current++;
    command.reset();
    form.resetFields();
    onClose();
  };
  const prepare = async () => {
    await form.validateFields();
    if (!current || !aiSessionCurrent(generation.current)) return;
    const attempt = ++sequence.current;
    setBusy(true);
    setError(undefined);
    setPreview(undefined);
    try {
      const value = await previewAiImpact({
        action: 'MODEL_DISABLE',
        targetId: current.id,
        expectedVersion: current.version
      });
      if (attempt === sequence.current && aiSessionCurrent(generation.current)) setPreview(value);
    } catch (failure) {
      failed(failure);
    } finally {
      if (attempt === sequence.current && aiSessionCurrent(generation.current)) setBusy(false);
    }
  };
  const reread = async () => {
    if (!current) return;
    const attempt = ++sequence.current;
    try {
      const value = await getAiModel(current.id);
      if (attempt !== sequence.current || !aiSessionCurrent(generation.current)) return;
      setCurrent(value);
      setPreview(undefined);
      command.reset();
      setError(`已读取当前版本 ${value.version}；保留输入，请核对后重新确认。`);
    } catch (failure) {
      failed(failure);
    }
  };
  const submit = async () => {
    const values = await form.validateFields();
    if (!aiSessionCurrent(generation.current)) return;
    if (
      mode === 'DISABLE' &&
      (!preview || preview.blockedReasons.length || Date.parse(preview.expiresAt) <= Date.now())
    ) {
      setError('请先取得有效的影响预览。');
      return;
    }
    setError(undefined);
    await command.execute(async commandId => {
      const base = { commandId, reason: values.reason.trim() };
      try {
        if (mode === 'CREATE')
          return await createAiModel({
            ...base,
            alias: values.alias,
            displayName: values.displayName,
            description: values.description
          });
        if (!current) throw new Error('模型已经不存在');
        const versioned = { ...base, expectedVersion: current.version };
        if (mode === 'DISPLAY')
          return await updateAiModel(current.id, {
            ...versioned,
            displayName: values.displayName,
            description: values.description
          });
        if (mode === 'DISABLE')
          return await disableAiModel(current.id, { ...versioned, previewId: preview!.previewId });
        return await createAiRevision(current.id, {
          ...versioned,
          baseRevision: revision?.revision,
          providerId: values.providerId ?? null,
          providerConfigVersion: values.providerConfigVersion ?? null,
          credentialVersion: values.credentialVersion ?? null,
          upstreamModel: values.upstreamModel || null,
          upstreamVersionOrAlias: values.upstreamVersionOrAlias || null,
          inputTypes: values.inputTypes ?? [],
          contextTokens: values.contextTokens ?? null,
          maxOutputTokens: values.maxOutputTokens ?? null,
          requiredCapabilities: values.requiredCapabilities ?? []
        });
      } catch (failure) {
        failed(failure);
        throw failure;
      }
    });
  };
  const blocked = command.busy || !!command.pending;
  return (
    <AiEditorModal
      title={titles[mode]}
      dirty={dirty}
      pending={command.pending}
      onClose={close}
      width={720}
      footer={
        <Space wrap>
          <Button onClick={close} disabled={dirty || !!command.pending}>
            关闭
          </Button>
          {mode === 'DISABLE' && (
            <Button loading={busy} disabled={blocked} onClick={() => void prepare().catch(() => undefined)}>
              预览影响
            </Button>
          )}
          <Button
            type="primary"
            danger={mode === 'DISABLE'}
            loading={command.busy}
            disabled={command.conflict || !!command.pending || busy}
            onClick={() => void submit().catch(() => undefined)}
          >
            {mode === 'REVISION' ? '保存为新映射' : '确认保存'}
          </Button>
        </Space>
      }
    >
      {current && (
        <Typography.Paragraph>
          {current.displayName} · ID {current.id} · 当前版本 {current.version}
        </Typography.Paragraph>
      )}
      {mode === 'REVISION' && (
        <Alert
          type="info"
          title="缺字段可保存草稿；保存后不能修改原映射"
          description="继续编辑会创建下一映射版本。草稿不代表检查通过或模型已启用。"
        />
      )}
      {command.feedback}
      {error && <Alert type="error" title={error} />}
      {command.conflict && <Button onClick={() => void reread()}>读取当前版本后重新确认</Button>}
      <Form
        form={form}
        layout="vertical"
        preserve={false}
        disabled={blocked}
        initialValues={{ ...model, ...revision, reason: '' }}
        onValuesChange={changed => {
          sequence.current++;
          setPreview(undefined);
          setBusy(false);
          setDirty(true);
          if ('providerId' in changed) {
            form.setFieldsValue({
              providerConfigVersion: undefined,
              credentialVersion: undefined,
              inputTypes: [],
              requiredCapabilities: []
            });
            setConfigPage(1);
            setSecretPage(1);
          }
        }}
      >
        {mode === 'CREATE' && (
          <Form.Item
            name="alias"
            label="模型别名（创建后不可改）"
            rules={[{ required: true, pattern: /^[a-z][a-z0-9-]{0,63}$/ }]}
          >
            <Input maxLength={64} />
          </Form.Item>
        )}
        {(mode === 'CREATE' || mode === 'DISPLAY') && (
          <>
            <Form.Item name="displayName" label="模型名称" rules={[{ required: true, whitespace: true, max: 80 }]}>
              <Input maxLength={80} />
            </Form.Item>
            <Form.Item name="description" label="说明" rules={[{ max: 500 }]}>
              <Input.TextArea maxLength={500} rows={2} />
            </Form.Item>
          </>
        )}
        {mode === 'REVISION' && (
          <>
            <Form.Item name="providerId" label="Provider" rules={[{ required: true }]}>
              <Select
                virtual={false}
                allowClear
                showSearch
                filterOption={false}
                onSearch={value => setProviderSearch(value.trim().slice(0, 128))}
                options={[
                  ...(selected.data ? [{ value: selected.data.id, label: selected.data.name }] : []),
                  ...(options.data?.items ?? [])
                    .filter(item => item.id !== selected.data?.id)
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
                <Button size="small" disabled={configPage === 1} onClick={() => setConfigPage(value => value - 1)}>
                  配置上一页
                </Button>
                <span>{configPage}</span>
                <Button
                  size="small"
                  disabled={(configs.data?.items.length ?? 0) < 20}
                  onClick={() => setConfigPage(value => value + 1)}
                >
                  配置下一页
                </Button>
              </Space>
            )}
            <Form.Item name="credentialVersion" label="固定凭据版本">
              <Select
                virtual={false}
                allowClear
                options={(credentials.data?.items ?? []).map(item => ({
                  value: item.credentialVersion,
                  label: `凭据版本 ${item.credentialVersion} · ${item.state === 'AVAILABLE' ? '可引用' : item.state}`,
                  disabled: item.state !== 'AVAILABLE'
                }))}
              />
            </Form.Item>
            {providerId && (
              <Space>
                <Button size="small" disabled={secretPage === 1} onClick={() => setSecretPage(value => value - 1)}>
                  凭据上一页
                </Button>
                <span>{secretPage}</span>
                <Button
                  size="small"
                  disabled={(credentials.data?.items.length ?? 0) < 20}
                  onClick={() => setSecretPage(value => value + 1)}
                >
                  凭据下一页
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
          </>
        )}
        <Form.Item name="reason" label="原因" rules={[{ required: true, whitespace: true, max: 500 }]}>
          <Input.TextArea maxLength={500} rows={3} />
        </Form.Item>
      </Form>
      {preview && <ImpactSummary preview={preview} />}
    </AiEditorModal>
  );
}
