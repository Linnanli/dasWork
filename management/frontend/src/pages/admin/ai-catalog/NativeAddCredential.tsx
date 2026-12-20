import { Alert, Button, Form, Input, Select, Typography } from 'antd';
import { useState } from 'react';
import { saveNativeCredential, type NativeAddModelProvider } from '@/api/enterprise/nativeCatalog';
import AiEditorModal from './AiEditorModal';
import { validated } from './catalogForm';
import { useNativeWrite } from './NativeCatalogEditors';
import NativeProviderFields, {
  authFields,
  authValues,
  providerAuth,
  providerAuthTypes,
  requiredText,
  type ProviderField
} from './NativeProviderFields';

export type CredentialPreset = { authType: string } | { federation: true };

const openaiFields: ProviderField[] = [
  { key: 'openai_identity_provider_id', label: 'Identity Provider ID' },
  { key: 'openai_service_account_id', label: 'Service Account ID' },
  { key: 'openai_identity_token_file', label: 'Identity Token File', placeholder: '/var/run/secrets/kubernetes.io/serviceaccount/token' }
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
    fields: [{ key: 'anthropic_identity_token', label: 'Identity Token Reference', placeholder: 'oidc/env/ANTHROPIC_IDENTITY_TOKEN', required: true }]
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
      { key: 'anthropic_keycloak_auth_method', label: 'Client Authentication Method', field_type: 'select',
        options: ['client_secret_basic', 'client_secret_post'] },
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
  authMethod?: 'api_key' | 'federation';
  authType?: string;
  identitySource?: string;
  authValues?: Record<string, unknown>;
  federationValues?: Record<string, unknown>;
};

export default function NativeAddCredential({ provider, preset, onClose, onSaved }: {
  provider: NativeAddModelProvider;
  preset: CredentialPreset;
  onClose: () => void;
  onSaved: (name: string, displayName: string | null) => void;
}) {
  const [form] = Form.useForm<CredentialValues>();
  const write = useNativeWrite();
  const [validation, setValidation] = useState<string>();
  const [initial] = useState<Partial<CredentialValues>>(() => ({
    authMethod: 'federation' in preset ? 'federation' : 'api_key',
    authType: 'authType' in preset ? preset.authType : undefined,
    identitySource: identitySources[0].value
  }));
  const federated = (Form.useWatch('authMethod', form) ?? initial.authMethod) === 'federation';
  const auth = providerAuth(provider, Form.useWatch('authType', form) ?? initial.authType);
  const sourceValue = Form.useWatch('identitySource', form);
  const source = identitySources.find(item => item.value === sourceValue) ?? identitySources[0];
  const anthropic = federated && provider.provider.toLowerCase() === 'anthropic';
  const fields = authFields(provider, auth).filter(field => !(federated && field.key === 'api_key'));
  const identityFields = anthropic ? [...anthropicFields, ...source.fields] : openaiFields;

  const submit = async () => {
    const values = await validated(form);
    if (!values) return;
    const federationValues = federated ? authValues(identityFields, values.federationValues) : {};
    if (anthropic && source.value === 'environment' && !Object.keys(federationValues).length) {
      setValidation('请至少填写一个身份 ID，或选择其他身份来源。');
      return;
    }
    const tokenReference = federationValues.anthropic_identity_token;
    if (typeof tokenReference === 'string' && (!tokenReference.startsWith('oidc/') || tokenReference.startsWith('oidc/env_path/'))) {
      setValidation('请输入 LiteLLM 支持的 oidc/ 身份令牌引用。');
      return;
    }
    if (federated && !anthropic && typeof values.authValues?.api_base === 'string' && values.authValues.api_base) {
      const base = values.authValues.api_base;
      const url = URL.canParse(base) ? new URL(base) : null;
      if (url?.protocol !== 'https:' || !(url.hostname === 'api.openai.com' || url.hostname.endsWith('.api.openai.com'))) {
        setValidation('工作负载身份联合只能用于 OpenAI 官方 API 地址。');
        return;
      }
    }
    const name = values.name.trim();
    const displayName = values.displayName?.trim() || null;
    setValidation(undefined);
    await write.send(
      () => saveNativeCredential(undefined, {
        credential_name: name,
        display_name: displayName,
        credential_info: { custom_llm_provider: provider.provider },
        credential_values: {
          ...authValues(fields, values.authValues, auth),
          ...federationValues,
          ...(anthropic && source.fixed && { anthropic_identity_source: source.value })
        }
      }),
      () => onSaved(name, displayName)
    );
  };

  return (
    <AiEditorModal
      title="新建凭证"
      width={600}
      onClose={onClose}
      closeLabel="取消"
      confirmLoading={write.busy}
      footer={<Button type="primary" loading={write.busy} onClick={() => void submit()}>保存凭证</Button>}
    >
      {(validation || write.failure) && <Alert showIcon type="error" title={validation ?? write.failure?.message} />}
      <Form form={form} layout="vertical" initialValues={initial} disabled={write.busy}>
        <Form.Item label="凭证名称" name="name" rules={requiredText}><Input /></Form.Item>
        <Form.Item label="显示名称" name="displayName"><Input /></Form.Item>
        <Form.Item label="供应商"><Input value={provider.provider_display_name} disabled /></Form.Item>
        {supportsFederation(provider) && (
          <Form.Item label="认证方式" name="authMethod">
            <Select options={[
              { value: 'api_key', label: 'API Key' },
              { value: 'federation', label: '工作负载身份联合' }
            ]} />
          </Form.Item>
        )}
        {auth && (
          <Form.Item label="认证方式" name="authType">
            <Select options={providerAuthTypes(provider)} />
          </Form.Item>
        )}
        <NativeProviderFields key={auth?.value} fields={fields} />
        {anthropic && (
          <Form.Item label="身份来源" name="identitySource">
            <Select options={identitySources.map(({ value, label }) => ({ value, label }))} />
          </Form.Item>
        )}
        {federated && <NativeProviderFields fields={identityFields} name="federationValues" />}
        {anthropic && source.value === 'internal_issuer' && (
          <Typography.Text type="secondary">保存凭证后可在 LiteLLM 查看签发者的公钥配置。</Typography.Text>
        )}
      </Form>
    </AiEditorModal>
  );
}
