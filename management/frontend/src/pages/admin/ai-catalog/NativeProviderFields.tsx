import { Button, Form, Input, InputNumber, Select, Space, Upload } from 'antd';
import { useRef } from 'react';
import type { NativeAddModelProvider, NativeProviderField } from '@/api/enterprise/nativeCatalog';
import { filled } from './nativeAddModel';

export const requiredText = [{ required: true, whitespace: true, message: '请填写此项' }];

interface AuthType {
  value: string;
  label: string;
  fields: string[];
  required?: string[];
  fixed?: Record<string, string>;
  credentialOnly?: boolean;
}
const authTypes: Record<string, AuthType[]> = {
  GITHUB_COPILOT: [
    { value: 'shared_device_login', label: '共享设备登录', fields: ['api_base', 'api_key'] },
    {
      value: 'per_user_oauth',
      label: '每用户 GitHub OAuth',
      fields: ['github_copilot_auth_type', 'github_copilot_host'],
      fixed: { github_copilot_auth_type: 'per_user_oauth' },
      credentialOnly: true
    }
  ],
  MICROSOFT_365_COPILOT: [
    {
      value: 'oauth_token_exchange',
      label: 'OAuth 令牌交换（代表用户）',
      fields: ['token_exchange_endpoint', 'token_exchange_profile', 'client_id', 'client_secret',
        'token_exchange_scope', 'token_exchange_audience'],
      required: ['token_exchange_endpoint', 'client_id', 'client_secret'],
      credentialOnly: true
    },
    { value: 'static_token', label: '静态委托令牌', fields: ['api_key'], required: ['api_key'] }
  ]
};

export function providerAuthTypes(provider: NativeAddModelProvider) {
  return authTypes[provider.provider] ?? [];
}

export function providerAuth(provider: NativeAddModelProvider, value?: string) {
  const types = providerAuthTypes(provider);
  return types.find(type => type.value === value) ?? types[0];
}

export function authFields(provider: NativeAddModelProvider, auth?: AuthType) {
  if (!auth) return provider.credential_fields;
  return provider.credential_fields
    .filter(field => auth.fields.includes(field.key) && !(field.key in (auth.fixed ?? {})))
    .map(field => auth.required?.includes(field.key) ? { ...field, required: true } : field);
}

export function authValues(fields: Array<Pick<NativeProviderField, 'key'>>, values: Record<string, unknown> = {}, auth?: AuthType) {
  return {
    ...filled(Object.fromEntries(fields.map(({ key }) => [key, values[key]]))),
    ...auth?.fixed
  };
}

export type ProviderField = Omit<NativeProviderField, 'field_type'> & {
  field_type?: NativeProviderField['field_type'] | 'integer';
};

function JsonCredentialInput({ id, label, required, value, onChange }: {
  id?: string;
  label: string;
  required?: boolean;
  value?: string;
  onChange?: (value: string) => void;
}) {
  return (
    <Space orientation="vertical" style={{ width: '100%' }}>
      <Input.TextArea id={id} aria-label={label} aria-required={required} value={value} rows={4}
        onChange={event => onChange?.(event.target.value)} />
      <Upload accept=".json,application/json" showUploadList={false} beforeUpload={async file => {
        onChange?.(await file.text());
        return Upload.LIST_IGNORE;
      }}>
        <Button>上传 JSON 文件</Button>
      </Upload>
    </Space>
  );
}

export default function NativeProviderFields({ fields, name = 'authValues' }: {
  fields: ProviderField[];
  name?: string;
}) {
  const form = Form.useFormInstance();
  const inferredVersion = useRef<string | null>(null);
  const hasVersion = fields.some(({ key }) => key === 'api_version');
  const inferVersion = (base: string) => {
    const query = base.includes('?') ? new URLSearchParams(base.split('?')[1].split('#')[0]) : undefined;
    const value = query?.get('api_version') ?? query?.get('api-version') ?? null;
    const version = [name, 'api_version'];
    if (value || form.getFieldValue(version) === inferredVersion.current) form.setFieldValue(version, value ?? '');
    inferredVersion.current = value;
  };
  return fields.map(field => {
    const placeholder = field.placeholder ?? undefined;
    const accessibility = { 'aria-label': field.label, 'aria-required': field.required };
    let control;
    switch (field.field_type) {
      case 'select':
        control = <Select {...accessibility} allowClear options={field.options?.map(value => ({ value }))} placeholder={placeholder} />;
        break;
      case 'password':
        control = <Input.Password {...accessibility} placeholder={placeholder} autoComplete="new-password" />;
        break;
      case 'textarea':
        control = <Input.TextArea {...accessibility} placeholder={placeholder} rows={4} />;
        break;
      case 'upload':
        control = <JsonCredentialInput label={field.label} required={field.required} />;
        break;
      case 'integer':
        control = <InputNumber {...accessibility} min={1} max={3600} precision={0} style={{ width: '100%' }} />;
        break;
      default:
        control = <Input {...accessibility} placeholder={placeholder} onChange={hasVersion && field.key === 'api_base'
          ? event => inferVersion(event.target.value) : undefined} />;
    }
    return (
      <Form.Item
        key={field.key}
        label={field.label}
        tooltip={field.tooltip ?? undefined}
        name={[name, field.key]}
        initialValue={field.default_value ?? undefined}
        preserve={false}
        rules={field.required ? [{ required: true, message: '请填写此项' }] : undefined}
      >
        {control}
      </Form.Item>
    );
  });
}
