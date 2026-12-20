import { Alert, Button, Divider, Form, Input, Select, Skeleton, Switch, Table, Typography, message } from 'antd';
import { useMemo, useRef, useState } from 'react';
import {
  createNativeDeployments,
  getNativeAddModelOptions,
  listNativeDeployments,
  testNativeDeployment,
  type NativeBatchResult,
  type NativeConnectionTest,
  type NativeCredential
} from '@/api/enterprise/nativeCatalog';
import AiEditorModal from './AiEditorModal';
import { validated } from './catalogForm';
import NativeAddCredential, { supportsFederation, type CredentialPreset } from './NativeAddCredential';
import NativeAddModelAdvanced from './NativeAddModelAdvanced';
import { useNativeWrite } from './NativeCatalogEditors';
import NativeProviderFields, { authFields, authValues, providerAuth, providerAuthTypes, requiredText } from './NativeProviderFields';
import {
  CUSTOM_MODEL,
  DEFAULT_PROVIDER,
  WILDCARD,
  modelMappings,
  modelModes,
  prepareAddModel,
  providerModels,
  type AddModelValues
} from './nativeAddModel';
import { useAiRead } from './useAiRead';

const required = [{ required: true, message: '请填写此项' }];
const modelRequired = [{
  validator: async (_: unknown, value?: string | string[]) => {
    if (!(Array.isArray(value) ? value.length : value?.trim())) throw new Error('请选择或填写模型');
  }
}];
const anthropicContextHeader = JSON.stringify({ extra_headers: { 'anthropic-beta': 'context-1m-2025-08-07' } }, null, 2);

function PublicNameInput({ value, onChange, source, id }: {
  value?: string;
  onChange?: (value: string) => void;
  source: string;
  id?: string;
}) {
  return <Input id={id} aria-label={`公开模型名 ${source}`} value={value ?? source}
    onChange={event => onChange?.(event.target.value)} />;
}

type Connection = { model: string; report?: NativeConnectionTest };

export default function NativeAddDeployment({ credentials, onClose, onChanged }: {
  credentials: NativeCredential[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const [form] = Form.useForm<AddModelValues>();
  const options = useAiRead('add-model', getNativeAddModelOptions);
  const save = useNativeWrite();
  const connection = useNativeWrite();
  const readBack = useNativeWrite();
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [credentialPreset, setCredentialPreset] = useState<CredentialPreset>();
  const [addedCredential, setAddedCredential] = useState<{ value: string; label: string }>();
  const [testResult, setTestResult] = useState<Connection>();
  const [failed, setFailed] = useState<NativeBatchResult['failure']>();
  const [reconciled, setReconciled] = useState(false);
  const [completed, setCompleted] = useState<ReadonlySet<string>>(() => new Set());
  const pending = useRef<{ key: string; id: string; group: string } | undefined>(undefined);
  const draftIds = useRef(new Map<string, string>());

  const providerId = Form.useWatch('provider', form);
  const model = Form.useWatch('model', form);
  const customModel = Form.useWatch('customModel', form);
  const credential = Form.useWatch('credential', form);
  const authType = Form.useWatch('authType', form);
  const teamOnly = Form.useWatch('teamOnly', form);
  const config = options.data;
  const provider = config?.providers.find(item => item.provider === (providerId ?? DEFAULT_PROVIDER));
  const candidates = useMemo(() => providerId && provider && config ? providerModels(provider, config.models) : [],
    [providerId, provider, config]);
  const mappings = provider ? modelMappings(provider, { model, customModel }) : [];
  const wildcard = Array.isArray(model) && model.includes(WILDCARD);
  const custom = Array.isArray(model) && model.includes(CUSTOM_MODEL) && !wildcard;
  const auth = provider ? providerAuth(provider, authType) : undefined;
  const fields = provider ? authFields(provider, auth) : [];
  const credentialOptions = credentials.map(({ credential: entry }) => ({
    value: entry.name,
    label: entry.displayName ? `${entry.displayName} (${entry.name})` : entry.name
  }));
  if (addedCredential && !credentialOptions.some(item => item.value === addedCredential.value))
    credentialOptions.push(addedCredential);

  const build = async () => {
    const values = await validated(form);
    if (!values || !provider) return [];
    if (auth?.credentialOnly && !values.credential) {
      form.setFields([{ name: 'credential', errors: ['请先创建或选择此认证方式的凭证'] }]);
      return [];
    }
    return prepareAddModel(provider, values, values.credential ? {} : authValues(fields, values.authValues, auth),
      showAdvanced ? values.advanced : undefined);
  };

  const unknown = !reconciled && !!(save.failure?.unknown || failed?.code.includes('UNKNOWN')
    || failed?.code === 'NATIVE_CATALOG_UNCONFIRMED');

  const submit = async () => {
    const drafts = await build();
    if (drafts.length === 0) return;
    const attempts = drafts.map(({ key: choice, input }) => {
      const key = JSON.stringify([providerId, choice, input.model_name, input.litellm_params.model]);
      if (completed.has(key)) return null;
      const requestedId = input.model_info.id;
      if (typeof requestedId === 'string') return { key, id: requestedId, input };
      const id = draftIds.current.get(key) ?? globalThis.crypto.randomUUID();
      draftIds.current.set(key, id);
      return { key, id, input: { ...input, model_info: { ...input.model_info, id } } };
    }).filter(attempt => attempt !== null);
    if (attempts.length === 0) {
      onClose();
      return;
    }
    setFailed(undefined);
    setReconciled(false);
    await save.send(
      async isCurrent => {
        try {
          for (const [index, attempt] of attempts.entries()) {
            if (!isCurrent()) break;
            pending.current = { key: attempt.key, id: attempt.id, group: attempt.input.model_name };
            const { completed: ids, failure } = await createNativeDeployments([attempt.input]);
            if (!isCurrent()) break;
            if (ids.length) setCompleted(previous => new Set(previous).add(attempt.key));
            if (failure) return { ...failure, index: index + 1 };
          }
          return null;
        } finally {
          if (isCurrent()) onChanged();
        }
      },
      failure => {
        if (failure) setFailed(failure);
        else {
          void message.success('部署已添加');
          onClose();
        }
      }
    );
  };

  const check = async () => {
    const [first] = await build();
    if (!first) return;
    setTestResult({ model: first.input.model_name });
    await connection.send(() => testNativeDeployment(first.input), report => {
      setTestResult(previous => previous && { ...previous, report });
    });
  };

  const observe = async () => {
    await readBack.send(listNativeDeployments, ({ items }) => {
      const attempt = pending.current;
      if (attempt && items.some(item => item.id === attempt.id && item.group === attempt.group))
        setCompleted(previous => new Set(previous).add(attempt.key));
      setReconciled(true);
      onChanged();
    });
  };

  const chooseProvider = () => {
    form.setFieldsValue({ model: undefined, authType: undefined, authValues: undefined, customModel: undefined, publicNames: undefined });
  };
  const choosePublicName = (name: string) => {
    if (providerId === DEFAULT_PROVIDER && name.endsWith('-1m')
      && !form.getFieldValue(['advanced', 'litellmExtra'])?.trim()) {
      form.setFieldValue(['advanced', 'litellmExtra'], anthropicContextHeader);
      setShowAdvanced(true);
      return name.slice(0, -3);
    }
    return name;
  };
  const busy = save.busy || connection.busy || readBack.busy;

  return (
    <>
      <AiEditorModal
        title="添加部署"
        width={760}
        onClose={onClose}
        closeLabel="取消"
        confirmLoading={save.busy}
        footer={
          <>
            <Button loading={connection.busy} disabled={!config || save.busy || readBack.busy}
              onClick={() => void check()}>
              测试连接
            </Button>
            <Button type="primary" loading={save.busy} disabled={!config || unknown || connection.busy || readBack.busy}
              onClick={() => void submit()}>
              添加部署
            </Button>
          </>
        }
      >
        {options.loading && <Skeleton active />}
        {options.error && (
          <Alert type="error" showIcon title={options.error}
            action={<Button onClick={() => void options.refresh()}>重新读取供应商</Button>} />
        )}
        {(failed || save.failure) && (
          <Alert showIcon type={unknown ? 'warning' : 'error'}
            title={failed ? `第 ${failed.index} 项停止 · ${failed.message ?? failed.code}` : save.failure?.message}
            description={completed.size ? `已添加 ${completed.size} 项` : undefined}
            action={unknown && <Button loading={readBack.busy} onClick={() => void observe()}>读取网关状态</Button>}
          />
        )}
        {readBack.failure && <Alert showIcon type="error" title={readBack.failure.message} />}
        {reconciled && <Alert showIcon type="info" title={`本批已确认添加 ${completed.size} 项`} />}
        {config && (
          <Form form={form} layout="vertical" disabled={busy} onFinish={() => { if (!unknown) void submit(); }}>
            <Form.Item name="provider" label="供应商" rules={required}>
              <Select aria-label="供应商" showSearch={{ optionFilterProp: 'label' }} placeholder="选择供应商" onChange={chooseProvider}
                options={config.providers.map(item => ({ value: item.provider, label: item.provider_display_name }))
                  .sort((first, second) => first.label.localeCompare(second.label))} />
            </Form.Item>
            <Form.Item name="model" label="LiteLLM 模型名" rules={modelRequired} required>
              {candidates.length ? (
                <Select aria-label="LiteLLM 模型名" mode="multiple" placeholder="选择模型"
                  options={[
                    { value: CUSTOM_MODEL, label: '自定义模型名' },
                    { value: WILDCARD, label: '此供应商的所有模型（通配）' },
                    ...candidates.map(value => ({ value }))
                  ]} />
              ) : (
                <Input aria-label="LiteLLM 模型名" placeholder={provider?.default_model_placeholder ?? '输入上游模型名'} />
              )}
            </Form.Item>
            {custom && (
              <Form.Item name="customModel" label="自定义模型名" rules={requiredText} preserve={false}>
                <Input aria-label="自定义模型名" />
              </Form.Item>
            )}
            {!wildcard && (
              <Form.Item label="模型映射" tooltip="将对外使用的模型名映射到上游模型">
                <Table
                  size="small"
                  rowKey="key"
                  pagination={false}
                  dataSource={mappings}
                  columns={[
                    {
                      title: '公开模型名',
                      render: (_, row) => (
                        <Form.Item name={['publicNames', row.key]} preserve={false} style={{ marginBottom: 0 }}
                          getValueFromEvent={choosePublicName}
                          rules={[{
                            validator: async (_, value?: string) => {
                              if (!(value ?? row.publicName).trim()) throw new Error('请输入公开模型名');
                            }
                          }]}
                        >
                          <PublicNameInput source={row.publicName} />
                        </Form.Item>
                      )
                    },
                    { title: 'LiteLLM 模型名', dataIndex: 'upstream' }
                  ]}
                />
              </Form.Item>
            )}
            <Form.Item name="mode" label="模式" tooltip="选择 LiteLLM 测试该模型时使用的接口">
              <Select aria-label="模式" allowClear options={modelModes} />
            </Form.Item>
            <Typography.Paragraph type="secondary">选择已有凭证，或直接填写供应商认证字段。</Typography.Paragraph>
            <Form.Item name="credential" label="已有凭证">
              <Select allowClear showSearch={{ optionFilterProp: 'label' }} placeholder="选择或搜索已有凭证"
                options={credentialOptions} />
            </Form.Item>
            {!credential && provider && (
              <>
                <Divider plain>或</Divider>
                {auth && (
                  <Form.Item name="authType" label="认证方式" getValueProps={value => ({ value: value ?? auth.value })}>
                    <Select options={providerAuthTypes(provider)} />
                  </Form.Item>
                )}
                {auth?.credentialOnly ? (
                  <Form.Item extra="此认证方式以具名凭证保存，然后关联到模型。">
                    <Button onClick={() => setCredentialPreset({ authType: auth.value })}>新建凭证</Button>
                  </Form.Item>
                ) : (
                  <NativeProviderFields key={provider.provider + ':' + auth?.value} fields={fields} />
                )}
                {supportsFederation(provider) && (
                  <Form.Item>
                    <Button onClick={() => setCredentialPreset({ federation: true })}>使用工作负载身份联合</Button>
                  </Form.Item>
                )}
              </>
            )}
            <Divider plain>其他模型信息设置</Divider>
            <Form.Item name="teamOnly" label="团队专用模型（BYOK）" valuePropName="checked"
              tooltip={config.teamByok ? '将此模型和凭证限定给一个团队' : '此功能需要 LiteLLM Enterprise 许可'}>
              <Switch aria-label="团队专用模型（BYOK）" disabled={!config.teamByok}
                onChange={checked => { if (!checked) form.setFieldValue('teamId', undefined); }} />
            </Form.Item>
            {teamOnly && (
              <Form.Item name="teamId" label="团队" preserve={false}>
                <Select showSearch={{ optionFilterProp: 'label' }} options={config.teams} />
              </Form.Item>
            )}
            <Form.Item name="accessGroups" label="模型访问组">
              <Select mode="tags" options={config.accessGroups.map(value => ({ value }))} />
            </Form.Item>
            <Form.Item>
              <Button type="text" aria-expanded={showAdvanced} onClick={() => setShowAdvanced(!showAdvanced)}>
                {showAdvanced ? '收起高级设置' : '显示高级设置'}
              </Button>
            </Form.Item>
            {showAdvanced && <NativeAddModelAdvanced />}
          </Form>
        )}
      </AiEditorModal>
      {provider && credentialPreset && (
        <NativeAddCredential
          provider={provider}
          preset={credentialPreset}
          onClose={() => setCredentialPreset(undefined)}
          onSaved={(name, displayName) => {
            setAddedCredential({ value: name, label: displayName ? `${displayName} (${name})` : name });
            form.setFields([{ name: 'credential', value: name, errors: [] }]);
            setCredentialPreset(undefined);
            onChanged();
          }}
        />
      )}
      {testResult && (
        <AiEditorModal title="连接测试结果" closeLabel="关闭" onClose={() => setTestResult(undefined)}>
          <Typography.Paragraph>{testResult.model}</Typography.Paragraph>
          {connection.busy ? <Skeleton active /> : (
            <Alert
              showIcon
              type={testResult.report?.success ? 'success' : 'error'}
              title={testResult.report?.message ?? connection.failure?.message}
              description={testResult.report && testResult.report.nativeStatus !== 200
                ? `LiteLLM HTTP ${testResult.report.nativeStatus}` : undefined}
            />
          )}
        </AiEditorModal>
      )}
    </>
  );
}
