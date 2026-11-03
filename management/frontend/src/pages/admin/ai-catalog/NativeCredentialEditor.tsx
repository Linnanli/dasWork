import { Alert, Button, Form, Input, Space, Typography } from 'antd';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { CurrentNativeCredential, ProviderView, SavedNativeCredential } from '@/api/enterprise/aiTypes';
import { getAiCapabilities, getAiNativeCredential, saveAiNativeCredential } from '@/api/enterprise/ai';
import { EnterpriseError, errorText } from '@/api/enterprise/request';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { aiSessionCurrent, denied, useAiAccess } from './access';
import AiEditorModal from './AiEditorModal';
import { useAiRead } from './useAiRead';

interface Values { apiKey: string; reason: string }

/** Input lives only in this dialog. Queries never retry a write or certify the submitted secret. */
export default function NativeCredentialEditor({ provider, onClose, onSaved }: {
  provider: ProviderView;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form] = Form.useForm<Values>();
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [accessLost, setAccessLost] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState<SavedNativeCredential>();
  const [observed, setObserved] = useState<CurrentNativeCredential>();
  const generation = useEnterpriseStore(state => state.generation);
  const identity = useEnterpriseStore(state => state.identity);
  const initialGeneration = useRef(generation);
  const alive = useRef(true), submitting = useRef(false);
  const invalidate = useAiAccess();
  const current = () => alive.current && aiSessionCurrent(initialGeneration.current) && !accessLost;
  const capabilities = useAiRead('native-credential-input-capabilities', getAiCapabilities);
  const native = capabilities.data?.nativeCredentials;
  const ready = !capabilities.error && native?.contractVersion === 'LITELLM_NATIVE_V1' &&
    native.executionBackend === 'LITELLM_DB_API' && native.writeConfigured && provider.state !== 'ARCHIVED' &&
    native.protocolProfiles.includes(provider.protocolProfileId);
  const loseAccess = useEffectEvent(() => {
    form.resetFields(); setDirty(false); setSaved(undefined); setObserved(undefined); setAccessLost(true); invalidate();
  });
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; form.resetFields(); };
  }, [form]);
  useEffect(() => {
    if (generation !== initialGeneration.current || identity?.role !== 'ENTERPRISE_ADMIN' ||
      identity?.purpose !== 'NORMAL' || identity?.state !== 'ACTIVE') loseAccess();
  }, [generation, identity?.role, identity?.purpose, identity?.state]);
  const failure = (value: unknown) => {
    if (!current()) return;
    if (denied(value)) loseAccess();
    else setError(errorText(value));
  };
  const inspect = async () => {
    if (!current() || reading || submitting.current) return;
    setReading(true);
    try {
      const value = await getAiNativeCredential(provider.id);
      if (current()) setObserved(value);
    } catch (value) { failure(value); }
    finally { if (current()) setReading(false); }
  };
  const submit = async () => {
    if (!current() || !ready || submitting.current || reading) return;
    submitting.current = true;
    try {
      const values = await form.validateFields();
      if (!current()) return;
      setBusy(true); setError(undefined); setSaved(undefined); setObserved(undefined);
      // Clear visible inputs before awaiting I/O; no retained payload or retry callback is installed.
      const request = saveAiNativeCredential(provider.id, {
        contractVersion: 'LITELLM_NATIVE_V1', executionBackend: 'LITELLM_DB_API', reason: values.reason, apiKey: values.apiKey
      });
      values.apiKey = ''; form.resetFields(); setDirty(false);
      try {
        const receipt = await request;
        if (!current()) return;
        setSaved(receipt); setUncertain(false); onSaved();
      } catch (value) {
        if (!current()) return;
        setUncertain(!(value instanceof EnterpriseError) ||
          (value.code !== 'NATIVE_CREDENTIAL_REJECTED' && (!value.status || value.status >= 500)));
        failure(value);
      }
    } catch (value) {
      if (!value || typeof value !== 'object' || !('errorFields' in value)) failure(value);
    } finally { submitting.current = false; if (current()) setBusy(false); }
  };
  return (
    <AiEditorModal title="保存 LiteLLM 凭据" onClose={onClose} dirty={dirty} closeLabel="关闭"
      closable={!busy} maskClosable={!busy} keyboard={!busy}
      footer={<Space>
        <Button onClick={() => void inspect()} disabled={busy || reading || accessLost}>查询当前凭据</Button>
        <Button type="primary" loading={busy} disabled={!ready || reading || accessLost} onClick={() => void submit()}>
          {uncertain ? '重新输入后覆盖保存' : '保存凭据'}
        </Button>
      </Space>}>
      <Space orientation="vertical" style={{ width: '100%' }}>
        <Alert type="info" title="保存会覆盖同一原生凭据"
          description="允许管理员覆盖保存。保存成功不代表模型已可调用，模型恢复仍需检查。" />
        {!ready && <Alert type="warning" title="当前不能保存凭据" description={capabilities.error ?? native?.blockedReasons.join('、')} />}
        {accessLost && <Alert type="error" title="权限已变化，输入已清除" />}
        {uncertain && <Alert type="warning" title="保存结果待确认"
          description="不会自动重发。查询仅显示当前服务进程中的对象和字段，不能证明本次输入已保存；主动再次保存是新的覆盖修改。" />}
        {error && <Alert type="error" title={error} />}
        {saved && <Alert type="success" title="凭据已保存" description={`原生保存回执时间：${saved.acknowledgedAt}`} />}
        {observed && <Alert type="info" title={observed.presence === 'PRESENT' ? '当前进程发现凭据' : '当前进程未发现凭据'}
          description="这次查询不能确认本次输入值，也不能证明其他进程已采用。" />}
        <Typography.Text type="secondary">{observed?.nativeCredentialName ?? saved?.nativeCredentialName}</Typography.Text>
        <Form form={form} layout="vertical" onValuesChange={() => setDirty(true)} autoComplete="off" disabled={busy || reading || accessLost}>
          <Form.Item name="apiKey" label="新 API Key" rules={[{ required: true }, { max: 8192 }]}>
            <Input.Password autoComplete="new-password" visibilityToggle={false} />
          </Form.Item>
          <Form.Item name="reason" label="原因" rules={[{ required: true }, { max: 500 }]}><Input.TextArea /></Form.Item>
        </Form>
      </Space>
    </AiEditorModal>
  );
}
