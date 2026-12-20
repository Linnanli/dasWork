import { Alert, Button, Collapse, Form, Input, InputNumber, Select, Space, Typography } from 'antd';
import { useRef, useState } from 'react';
import { getCatalogPricingSchema, listCatalogProviders } from '@/api/enterprise/modelCredentialCatalog';
import {
  cancelNativeRename,
  deleteNativeCredential,
  deleteNativeDeployment,
  editNativeDeployment,
  saveNativeCredential,
  setNativeRouting,
  type NativeCredential,
  type NativeDeployment,
  type NativeDeploymentInput
} from '@/api/enterprise/nativeCatalog';
import { EnterpriseError, errorText, isUnknownResult } from '@/api/enterprise/request';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { aiSessionCurrent, denied, useAiAccess } from './access';
import AiEditorModal from './AiEditorModal';
import { validated } from './catalogForm';
import { CatalogProviderSelect } from './CatalogProviderFields';
import NativeModelPriceFields, { nativePriceChanges, type PriceValues } from './NativeModelPriceFields';
import { useAiRead } from './useAiRead';

const reasonRules = [{ required: true, whitespace: true, max: 500 }];
const omitted = <T,>(value: T | undefined | '') => (value === '' ? undefined : value);

export function useNativeWrite() {
  const active = useRef(false);
  const generation = useEnterpriseStore(state => state.generation);
  const invalidate = useAiAccess();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{ message: string; unknown: boolean }>();
  const send = async <T,>(work: (isCurrent: () => boolean) => Promise<T>, complete: (value: T) => void) => {
    const isCurrent = () => aiSessionCurrent(generation);
    if (active.current || !isCurrent()) return;
    active.current = true;
    setBusy(true);
    setFailure(undefined);
    try {
      const result = await work(isCurrent);
      if (isCurrent()) complete(result);
    } catch (error) {
      if (!isCurrent()) return;
      if (denied(error)) invalidate();
      else
        setFailure({
          message: errorText(error),
          unknown:
            !(error instanceof EnterpriseError && error.code === 'NATIVE_REQUEST_NOT_SENT') && isUnknownResult(error)
        });
    } finally {
      active.current = false;
      if (isCurrent()) setBusy(false);
    }
  };
  return { busy, failure, send };
}

function WriteFeedback({
  failure,
  refresh
}: {
  failure: ReturnType<typeof useNativeWrite>['failure'];
  refresh: () => void;
}) {
  if (!failure) return null;
  return (
    <Alert
      type={failure.unknown ? 'warning' : 'error'}
      showIcon
      title={failure.message}
      action={failure.unknown && <Button onClick={refresh}>读取网关状态</Button>}
    />
  );
}

type Dialog = { onClose: () => void; onChanged: () => void };
type DeploymentFields = PriceValues & {
  group?: string;
  upstream?: string;
  endpoint?: string;
  credential?: string;
  apiKey?: string;
  mode?: string;
  inputTokens?: number;
  outputTokens?: number;
  responsesUpstream?: 'CHAT_COMPLETIONS' | 'PROVIDER';
  reason: string;
};

export function NativeDeploymentEditor({
  deployment,
  credentials,
  onClose,
  onChanged
}: Dialog & {
  deployment: NativeDeployment;
  credentials: NativeCredential[];
}) {
  const [form] = Form.useForm<DeploymentFields>();
  const schema = useAiRead('native-model-price-fields', getCatalogPricingSchema);
  const write = useNativeWrite();
  const [dirty, setDirty] = useState(false);
  const [inputError, setInputError] = useState<string>();
  const submit = async () => {
    const values = await validated(form);
    if (!values) return;
    let payload: NativeDeploymentInput;
    try {
      payload = deploymentInput(values, deployment);
      setInputError(undefined);
    } catch (error) {
      setInputError(errorText(error));
      return;
    }
    await write.send(async () => {
      try {
        await editNativeDeployment(deployment.id, payload, values.reason.trim());
      } finally {
        onChanged();
      }
    }, onClose);
  };
  const unknown = !!write.failure?.unknown;
  return (
    <AiEditorModal
      title="编辑部署"
      width={780}
      onClose={onClose}
      dirty={dirty && !unknown}
      closeLabel="关闭"
      confirmLoading={write.busy}
      footer={!unknown && (
        <Button type="primary" loading={write.busy} onClick={() => void submit()}>
          保存
        </Button>
      )}
    >
      <WriteFeedback failure={write.failure} refresh={onChanged} />
      {unknown ? (
        <Typography.Paragraph copyable={{ text: deployment.id }}>部署 ID {deployment.id}</Typography.Paragraph>
      ) : (
        <Form
          form={form}
          layout="vertical"
          initialValues={{
            group: deployment.group,
            upstream: deployment.upstream,
            endpoint: deployment.endpoint,
            credential: deployment.credential,
            mode: deployment.mode,
            inputTokens: deployment.inputTokens,
            outputTokens: deployment.outputTokens,
            responsesUpstream: deployment.useChatCompletions == null
              ? undefined
              : deployment.useChatCompletions ? 'CHAT_COMPLETIONS' : 'PROVIDER'
          }}
          disabled={write.busy}
          onValuesChange={() => setDirty(true)}
        >
          {inputError && <Alert type="error" title={inputError} />}
          <Form.Item name="group" label="模型组名" rules={[{ required: true, whitespace: true }]}>
            <Input placeholder="LiteLLM model_name" />
          </Form.Item>
          <Form.Item name="upstream" label="上游模型" rules={[{ whitespace: true }]}>
            <Input placeholder="例如 openai/模型标识" />
          </Form.Item>
          <Form.Item name="credential" label="具名凭证">
            <Select allowClear showSearch={{ optionFilterProp: 'label' }} placeholder="选择网关凭证"
              options={credentials.map(({ credential }) => ({
                value: credential.name,
                label: credential.displayName ? `${credential.displayName} · ${credential.name}` : credential.name
              }))} />
          </Form.Item>
          <Form.Item name="endpoint" label="服务地址"><Input placeholder="https://" /></Form.Item>
          <Form.Item name="apiKey" label="上游 API Key" preserve={false}>
            <Input.Password autoComplete="new-password" placeholder="留空保留现有配置" />
          </Form.Item>
          <Form.Item name="mode" label="模式">
            <Select allowClear options={['responses', 'chat', 'embedding'].map(value => ({ value }))} />
          </Form.Item>
          <Form.Item name="responsesUpstream" label="Responses 上游接口">
            <Select placeholder="由 LiteLLM 选择" options={[
              { label: '使用上游 Chat Completions', value: 'CHAT_COMPLETIONS' },
              { label: '使用供应商原生行为', value: 'PROVIDER' }
            ]} />
          </Form.Item>
          <Space wrap>
            <Form.Item name="inputTokens" label="最大输入 token"><InputNumber min={1} precision={0} /></Form.Item>
            <Form.Item name="outputTokens" label="最大输出 token"><InputNumber min={1} precision={0} /></Form.Item>
          </Space>
          {schema.data && (
            <Collapse items={[{ key: 'price', label: '部署价格', children: <NativeModelPriceFields schema={schema.data} /> }]} />
          )}
          <Form.Item name="reason" label="原因" rules={reasonRules}>
            <Input.TextArea rows={2} maxLength={500} />
          </Form.Item>
        </Form>
      )}
    </AiEditorModal>
  );
}

function deploymentInput(draft: DeploymentFields, current: NativeDeployment): NativeDeploymentInput {
  const alternatives =
    (draft.credential ?? null) === (current.credential ?? null) ? undefined : (draft.credential ?? null);
  const bridge = draft.responsesUpstream == null ? undefined : draft.responsesUpstream === 'CHAT_COMPLETIONS';
  return {
    model_name: draft.group !== current.group ? omitted(draft.group?.trim()) : undefined,
    litellm_params: {
      model: draft.upstream !== current.upstream ? omitted(draft.upstream?.trim()) : undefined,
      litellm_credential_name: alternatives,
      api_base: draft.endpoint !== current.endpoint ? omitted(draft.endpoint?.trim()) : undefined,
      api_key: omitted(draft.apiKey),
      use_chat_completions_api: bridge !== current.useChatCompletions ? bridge : undefined
    },
    model_info: {
      mode: draft.mode !== current.mode ? omitted(draft.mode) : undefined,
      max_input_tokens: draft.inputTokens !== current.inputTokens ? draft.inputTokens : undefined,
      max_output_tokens: draft.outputTokens !== current.outputTokens ? draft.outputTokens : undefined
    },
    price_edit: { currency: 'CNY', changes: nativePriceChanges(draft) }
  };
}

type CredentialFields = {
  name?: string;
  displayName?: string;
  provider?: string;
  endpoint?: string;
  apiKey?: string;
  clear?: string[];
  reason: string;
};

export function NativeCredentialEditor({
  entry,
  deployment,
  onClose,
  onChanged
}: Dialog & {
  entry?: NativeCredential;
  deployment?: NativeDeployment;
}) {
  const [form] = Form.useForm<CredentialFields>();
  const providers = useAiRead('native-credential-providers', listCatalogProviders);
  const write = useNativeWrite();
  const [dirty, setDirty] = useState(false);
  const [requested, setRequested] = useState<string>();
  const record = entry?.credential;
  const submit = async () => {
    const values = await validated(form);
    if (!values) return;
    const provider = providers.data?.find(item => item.id === values.provider || item.nativeName === values.provider);
    const name = record?.name ?? values.name?.trim();
    setRequested(name);
    await write.send(
      () =>
        saveNativeCredential(
          record?.name,
          {
            credential_name: record ? undefined : name,
            display_name: values.displayName?.trim() || null,
            model_id: deployment?.id,
            credential_info: provider ? { custom_llm_provider: provider.nativeName } : undefined,
            credential_values: deployment
              ? undefined
              : { api_key: omitted(values.apiKey), api_base: omitted(values.endpoint?.trim()) },
            credential_values_to_delete: values.clear
          },
          values.reason.trim()
        ),
      () => {
        onChanged();
        onClose();
      }
    );
  };
  const providerId = providers.data?.find(item => item.nativeName === record?.provider)?.id ?? record?.provider;
  return (
    <AiEditorModal
      title={entry ? '编辑凭证' : '添加凭证'}
      onClose={onClose}
      closeLabel="关闭"
      dirty={dirty && !write.failure?.unknown}
      confirmLoading={write.busy}
      footer={
        !write.failure?.unknown && (
          <Button type="primary" loading={write.busy} onClick={() => void submit()}>
            保存
          </Button>
        )
      }
    >
      <WriteFeedback failure={write.failure} refresh={onChanged} />
      {write.failure?.unknown ? (
        <Typography.Paragraph>凭证名称 {requested}</Typography.Paragraph>
      ) : (
        <Form
          form={form}
          layout="vertical"
          disabled={write.busy}
          initialValues={{ name: record?.name, displayName: record?.displayName, provider: providerId }}
          onValuesChange={() => setDirty(true)}
        >
          {deployment && <Typography.Paragraph>使用部署 {deployment.group} 的上游认证</Typography.Paragraph>}
          <Form.Item name="name" label="凭证名称" rules={[{ required: true, whitespace: true }]}>
            <Input disabled={!!entry} />
          </Form.Item>
          <Form.Item name="displayName" label="显示名称">
            <Input maxLength={128} />
          </Form.Item>
          <Form.Item name="provider" label="供应商">
            <CatalogProviderSelect
              providers={providers.data}
              loading={providers.loading}
              error={providers.error}
              onReload={() => void providers.refresh()}
            />
          </Form.Item>
          {!deployment && (
            <>
              <Form.Item name="endpoint" label="服务地址">
                <Input placeholder="https://" />
              </Form.Item>
              <Form.Item name="apiKey" label="上游 API Key" preserve={false}>
                <Input.Password autoComplete="new-password" placeholder={entry ? '留空保留已保存的 Key' : undefined} />
              </Form.Item>
              {entry && (
                <Form.Item name="clear" label="清除字段">
                  <Select
                    mode="multiple"
                    options={record?.fields
                      .filter(value => ['api_key', 'api_base'].includes(value))
                      .map(value => ({ value, label: value === 'api_key' ? '上游 API Key' : '服务地址' }))}
                  />
                </Form.Item>
              )}
            </>
          )}
          <Form.Item name="reason" label="原因" rules={reasonRules}>
            <Input.TextArea rows={2} maxLength={500} />
          </Form.Item>
        </Form>
      )}
    </AiEditorModal>
  );
}

export type NativeAction =
  | { type: 'deleteDeployment' | 'routing'; deployment: NativeDeployment }
  | { type: 'cancelRename'; deployment: NativeDeployment; destination: string }
  | { type: 'deleteCredential'; name: string };

export function NativeCatalogAction({ action, onClose, onChanged }: Dialog & { action: NativeAction }) {
  const [form] = Form.useForm<{ reason: string }>();
  const write = useNativeWrite();
  const label =
    action.type === 'routing'
      ? action.deployment.paused
        ? '恢复部署'
        : '暂停部署'
      : action.type === 'deleteCredential'
        ? '删除凭证'
        : action.type === 'cancelRename'
          ? '取消改名'
          : '删除部署';
  const submit = async () => {
    const values = await validated(form);
    if (!values) return;
    const reason = values.reason.trim();
    await write.send(
      () => {
        if (action.type === 'deleteCredential') return deleteNativeCredential(action.name, reason);
        if (action.type === 'deleteDeployment') return deleteNativeDeployment(action.deployment.id, reason);
        if (action.type === 'cancelRename') return cancelNativeRename(action.deployment.id, action.destination, reason);
        return setNativeRouting(action.deployment.id, !action.deployment.paused, reason);
      },
      () => {
        onChanged();
        onClose();
      }
    );
  };
  return (
    <AiEditorModal
      title={label}
      onClose={onClose}
      closeLabel="关闭"
      confirmLoading={write.busy}
      footer={
        !write.failure?.unknown && (
          <Button type="primary" danger={action.type !== 'routing'} loading={write.busy} onClick={() => void submit()}>
            {label}
          </Button>
        )
      }
    >
      <Typography.Paragraph>
        {action.type === 'deleteCredential' ? action.name : `${action.deployment.group} · ${action.deployment.id}`}
      </Typography.Paragraph>
      <WriteFeedback failure={write.failure} refresh={onChanged} />
      {!write.failure?.unknown && (
        <Form form={form} layout="vertical" disabled={write.busy}>
          <Form.Item name="reason" label="原因" rules={reasonRules}>
            <Input.TextArea rows={2} maxLength={500} />
          </Form.Item>
        </Form>
      )}
    </AiEditorModal>
  );
}
