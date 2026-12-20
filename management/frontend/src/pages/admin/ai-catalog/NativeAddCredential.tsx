import { Alert, Button, Form, Input, Select, Typography } from 'antd';
import { useState } from 'react';
import {
  getNativeAddModelOptions,
  saveNativeCredential,
  type NativeAddModelProvider,
  type NativeCredential,
  type NativeDeployment
} from '@/api/enterprise/nativeCatalog';
import AiEditorModal from './AiEditorModal';
import { validated } from './catalogForm';
import { CatalogProviderSelect } from './CatalogProviderFields';
import { useNativeWrite } from './NativeCatalogEditors';
import NativeProviderFields, {
  authFields,
  authValues,
  providerAuth,
  providerAuthTypes,
  requiredText,
  type ProviderField
} from './NativeProviderFields';
import { useAiRead } from './useAiRead';

export type CredentialPreset = { authType: string } | { federation: true };

const openaiFields: ProviderField[] = [
  { key: 'openai_identity_provider_id', label: 'Identity Provider ID' },
  { key: 'openai_service_account_id', label: 'Service Account ID' },
  {
    key: 'openai_identity_token_file',
    label: 'Identity Token File',
    placeholder: '/var/run/secrets/kubernetes.io/serviceaccount/token'
  }
];
const anthropicFields: ProviderField[] = [
  { key: 'anthropic_federation_rule_id', label: 'Federation Rule ID', placeholder: 'fdrl_…' },
  { key: 'anthropic_organization_id', label: 'Organization ID' },
  { key: 'anthropic_service_account_id', label: 'Service Account ID', placeholder: 'svac_…' },
  { key: 'anthropic_federation_workspace_id', label: 'Workspace ID', placeholder: 'wrkspc_…' }
];

const identitySources: Array<{ value: string; label: string; fields: ProviderField[]; fixed?: boolean }> = [
  {
    value: 'token_file',
    label: '身份令牌文件',
    fields: [{ key: 'anthropic_identity_token_file', label: 'Identity Token File', required: true }]
  },
  {
    value: 'secret_reference',
    label: '身份令牌引用',
    fields: [
      {
        key: 'anthropic_identity_token',
        label: 'Identity Token Reference',
        placeholder: 'oidc/env/ANTHROPIC_IDENTITY_TOKEN',
        required: true
      }
    ]
  },
  {
    value: 'internal_issuer',
    label: 'LiteLLM 内部签发',
    fixed: true,
    fields: [
      { key: 'anthropic_issuer_url', label: 'Issuer URL', required: true },
      { key: 'anthropic_issuer_subject', label: 'Subject', required: true },
      { key: 'anthropic_issuer_audience', label: 'Audience' },
      { key: 'anthropic_issuer_ttl_seconds', label: 'Token Lifetime (seconds)', field_type: 'integer' },
      { key: 'anthropic_issuer_signing_key_ref', label: 'Signing Key Reference', required: true }
    ]
  },
  {
    value: 'keycloak',
    label: 'Keycloak 客户端凭证',
    fixed: true,
    fields: [
      { key: 'anthropic_keycloak_token_url', label: 'Keycloak Token URL', required: true },
      { key: 'anthropic_keycloak_client_id', label: 'Keycloak Client ID', required: true },
      { key: 'anthropic_keycloak_client_secret_ref', label: 'Client Secret Reference', required: true },
      {
        key: 'anthropic_keycloak_auth_method',
        label: 'Client Authentication Method',
        field_type: 'select',
        options: ['client_secret_basic', 'client_secret_post']
      },
      { key: 'anthropic_keycloak_scope', label: 'Scope' }
    ]
  },
  { value: 'environment', label: '代理环境变量', fields: [] }
];

export function supportsFederation(provider: NativeAddModelProvider) {
  return ['anthropic', 'openai'].includes(provider.provider.toLowerCase());
}

type CredentialValues = {
  name: string;
  displayName?: string;
  provider?: string;
  reason?: string;
  clear?: string[];
  authMethod?: 'api_key' | 'federation';
  authType?: string;
  identitySource?: string;
  authValues?: Record<string, unknown>;
  federationValues?: Record<string, unknown>;
};

type Standalone = {
  entry?: NativeCredential;
  deployment?: NativeDeployment;
  onClose: () => void;
  onChanged: () => void;
};

export function NativeCredentialEditor({ entry, deployment, onClose, onChanged }: Standalone) {
  const options = useAiRead('native-credential-providers', getNativeAddModelOptions);
  if (!options.data)
    return (
      <AiEditorModal title={entry ? '编辑凭证' : '添加凭证'} closeLabel="关闭" onClose={onClose}>
        {options.error ? (
          <Alert
            type="error"
            title={options.error}
            action={<Button onClick={() => void options.refresh()}>重新读取供应商</Button>}
          />
        ) : (
          '正在读取供应商'
        )}
      </AiEditorModal>
    );
  return (
    <NativeAddCredential
      providers={options.data.providers}
      entry={entry}
      deployment={deployment}
      onClose={onClose}
      onSaved={() => {
        onChanged();
        onClose();
      }}
      onRefresh={onChanged}
    />
  );
}

const directFields: ProviderField[] = [
  { key: 'api_base', label: '服务地址', placeholder: 'https://' },
  { key: 'api_key', label: '上游 API Key', field_type: 'password' }
];

export default function NativeAddCredential({
  provider: fixed,
  providers = [],
  preset,
  entry,
  deployment,
  onClose,
  onSaved,
  onRefresh
}: {
  provider?: NativeAddModelProvider;
  providers?: NativeAddModelProvider[];
  preset?: CredentialPreset;
  entry?: NativeCredential;
  deployment?: NativeDeployment;
  onClose: () => void;
  onSaved: (name: string, displayName: string | null) => void;
  onRefresh?: () => void;
}) {
  const [form] = Form.useForm<CredentialValues>();
  const write = useNativeWrite();
  const [validation, setValidation] = useState<string>();
  const [dirty, setDirty] = useState(false);
  const record = entry?.credential;
  const saved =
    providers.find(item => item.provider === record?.provider || item.provider_display_name === record?.provider) ??
    providers.find(item => item.litellm_provider === record?.provider);
  const [initial] = useState<Partial<CredentialValues>>(() => ({
    name: record?.name,
    displayName: record?.displayName ?? undefined,
    provider: saved?.provider ?? record?.provider ?? undefined,
    authMethod:
      (preset && 'federation' in preset) || record?.fields.some(key => /^(openai_|anthropic_)/.test(key))
        ? 'federation'
        : 'api_key',
    authType:
      preset && 'authType' in preset
        ? preset.authType
        : saved && providerAuthTypes(saved).find(type => type.fields.some(key => record?.fields.includes(key)))?.value,
    identitySource:
      identitySources.find(item => item.fields.some(field => record?.fields.includes(field.key)))?.value ??
      identitySources[0].value
  }));
  const providerId = Form.useWatch('provider', form);
  const provider = fixed ?? providers.find(item => item.provider === providerId);
  const changedProvider = !!record && providerId !== initial.provider;
  const method = Form.useWatch('authMethod', form);
  const federated = !!provider && supportsFederation(provider) && (method ?? initial.authMethod) === 'federation';
  const authType = Form.useWatch('authType', form);
  const auth = provider
    ? providerAuth(provider, authType ?? (changedProvider ? undefined : initial.authType))
    : undefined;
  const sourceValue = Form.useWatch('identitySource', form);
  const source = identitySources.find(item => item.value === sourceValue) ?? identitySources[0];
  const anthropic = federated && provider?.provider.toLowerCase() === 'anthropic';
  const changedAuth =
    !!record &&
    ((method ?? initial.authMethod) !== initial.authMethod ||
      (authType ?? initial.authType) !== initial.authType ||
      (anthropic && (sourceValue ?? initial.identitySource) !== initial.identitySource));
  const raw = provider ? authFields(provider, auth) : directFields;
  const editable = (fields: ProviderField[]) =>
    record && !changedProvider && !changedAuth
      ? fields.map(field => ({ ...field, required: false, default_value: undefined, placeholder: '留空保留原值' }))
      : fields;
  const fields = editable(
    raw
      .filter(field => !(federated && field.key === 'api_key'))
      .map(field => {
        const translated =
          !fixed && provider?.provider === 'OpenAI_Compatible' && directFields.find(item => item.key === field.key);
        return translated ? { ...field, label: translated.label } : field;
      })
  );
  const identityFields = editable(anthropic ? [...anthropicFields, ...source.fields] : openaiFields);
  const switchProvider = (value?: string) => {
    const restore = value === initial.provider;
    form.setFieldsValue({
      authValues: undefined,
      authType: restore ? initial.authType : undefined,
      authMethod: restore ? initial.authMethod : 'api_key',
      federationValues: undefined,
      identitySource: restore ? initial.identitySource : identitySources[0].value,
      clear: undefined
    });
    setValidation(undefined);
  };

  const submit = async () => {
    const values = await validated(form);
    if (!values) return;
    const federationValues = federated ? authValues(identityFields, values.federationValues) : {};
    if (!entry && anthropic && source.value === 'environment' && !Object.keys(federationValues).length) {
      setValidation('请至少填写一个身份 ID，或选择其他身份来源。');
      return;
    }
    const tokenReference = federationValues.anthropic_identity_token;
    if (
      typeof tokenReference === 'string' &&
      (!tokenReference.startsWith('oidc/') || tokenReference.startsWith('oidc/env_path/'))
    ) {
      setValidation('请输入 LiteLLM 支持的 oidc/ 身份令牌引用。');
      return;
    }
    if (federated && !anthropic && typeof values.authValues?.api_base === 'string' && values.authValues.api_base) {
      const base = values.authValues.api_base;
      const url = URL.canParse(base) ? new URL(base) : null;
      if (
        url?.protocol !== 'https:' ||
        !(url.hostname === 'api.openai.com' || url.hostname.endsWith('.api.openai.com'))
      ) {
        setValidation('工作负载身份联合只能用于 OpenAI 官方 API 地址。');
        return;
      }
    }
    const name = values.name.trim();
    const displayName = values.displayName?.trim() || null;
    setValidation(undefined);
    const changes = {
      ...authValues(fields, values.authValues, entry && !changedAuth && !changedProvider ? undefined : auth),
      ...federationValues,
      ...(anthropic &&
        source.fixed &&
        (!entry || form.isFieldTouched('identitySource')) && { anthropic_identity_source: source.value })
    };
    if (values.clear?.some(key => Object.hasOwn(changes, key))) {
      setValidation('同一字段不能同时填写和清除。');
      return;
    }
    const clear = new Set(values.clear);
    if (record && (changedProvider || changedAuth)) {
      const active = new Set([...fields, ...(federated ? identityFields : [])].map(field => field.key));
      if (anthropic && source.fixed) active.add('anthropic_identity_source');
      for (const key of record.fields) {
        if (!Object.hasOwn(changes, key) && (changedProvider || !active.has(key))) clear.add(key);
      }
    }
    await write.send(
      () =>
        saveNativeCredential(
          record?.name,
          {
            credential_name: record ? undefined : name,
            display_name: displayName,
            model_id: deployment?.id,
            credential_info:
              provider && (!entry || changedProvider) ? { custom_llm_provider: provider.provider } : undefined,
            credential_values: deployment || (entry && !Object.keys(changes).length) ? undefined : changes,
            credential_values_to_delete: clear.size ? [...clear] : undefined
          },
          values.reason?.trim()
        ),
      () => onSaved(name, displayName)
    );
  };

  return (
    <AiEditorModal
      title={fixed ? '新建凭证' : entry ? '编辑凭证' : '添加凭证'}
      width={600}
      onClose={onClose}
      closeLabel={fixed ? '取消' : '关闭'}
      dirty={!fixed && dirty && !write.failure?.unknown}
      confirmLoading={write.busy}
      footer={
        !write.failure?.unknown && (
          <Button type="primary" loading={write.busy} onClick={() => void submit()}>
            {fixed ? '保存凭证' : '保存'}
          </Button>
        )
      }
    >
      {(validation || write.failure) && (
        <Alert
          showIcon
          type="error"
          title={validation ?? write.failure?.message}
          action={write.failure?.unknown && onRefresh && <Button onClick={onRefresh}>读取网关状态</Button>}
        />
      )}
      {write.failure?.unknown ? (
        <Typography.Paragraph>凭证名称 {form.getFieldValue('name')}</Typography.Paragraph>
      ) : (
        <Form
          form={form}
          layout="vertical"
          initialValues={initial}
          disabled={write.busy}
          onValuesChange={() => setDirty(true)}
        >
          {deployment && <Typography.Paragraph>使用部署 {deployment.group} 的上游认证</Typography.Paragraph>}
          {entry && (
            <Alert
              type="info"
              title={`已配置字段 ${entry.credential.fields.join('、') || '无'}${changedProvider || changedAuth ? '' : '，留空保留原值'}`}
              description={
                entry.deployments.length ? '关联部署（含已暂停） ' + entry.deployments.join('、') : '暂无关联部署'
              }
            />
          )}
          <Form.Item label="凭证名称" name="name" rules={requiredText}>
            <Input disabled={!!entry} />
          </Form.Item>
          <Form.Item label="显示名称" name="displayName">
            <Input maxLength={128} />
          </Form.Item>
          {fixed ? (
            <Form.Item label="供应商">
              <Input value={fixed.provider_display_name} disabled />
            </Form.Item>
          ) : (
            <Form.Item label="供应商" name="provider">
              <CatalogProviderSelect providers={providers} credential onChange={switchProvider} />
            </Form.Item>
          )}
          {!deployment && (
            <>
              {provider && supportsFederation(provider) && (
                <Form.Item label="认证方式" name="authMethod">
                  <Select
                    options={[
                      { value: 'api_key', label: 'API Key' },
                      { value: 'federation', label: '工作负载身份联合' }
                    ]}
                  />
                </Form.Item>
              )}
              {auth && provider && (
                <Form.Item label="认证方式" name="authType" getValueProps={value => ({ value: value ?? auth.value })}>
                  <Select options={providerAuthTypes(provider)} />
                </Form.Item>
              )}
              <NativeProviderFields key={provider?.provider + ':' + auth?.value} fields={fields} />
              {anthropic && (
                <Form.Item label="身份来源" name="identitySource">
                  <Select options={identitySources.map(({ value, label }) => ({ value, label }))} />
                </Form.Item>
              )}
              {federated && <NativeProviderFields fields={identityFields} name="federationValues" />}
              {anthropic && source.value === 'internal_issuer' && (
                <Typography.Text type="secondary">保存凭证后可在 LiteLLM 查看签发者的公钥配置。</Typography.Text>
              )}
              {record && (changedProvider || changedAuth) && (
                <Alert
                  type="warning"
                  showIcon
                  title={
                    changedProvider
                      ? '切换供应商后将移除未重新填写的旧认证字段'
                      : '切换认证方式后将移除不适用的旧认证字段'
                  }
                />
              )}
              {record && !changedProvider && (
                <Form.Item name="clear" preserve={false} label="清除字段">
                  <Select mode="multiple" options={record.fields.map(value => ({ value }))} />
                </Form.Item>
              )}
            </>
          )}
          {!fixed && (
            <Form.Item name="reason" label="原因" rules={[{ required: true, whitespace: true, max: 500 }]}>
              <Input.TextArea rows={2} maxLength={500} />
            </Form.Item>
          )}
        </Form>
      )}
    </AiEditorModal>
  );
}
