import { Alert, Button, Form, Input, Modal, Radio, Select, Space, Typography } from 'antd';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { AiAccepted, AiCapabilities, ImpactPreview, ImpactRequest, ProviderView } from '@/api/enterprise/aiTypes';
import {
  createAiProvider,
  deleteAiCredentials,
  deleteAiProvider,
  disableAiProvider,
  getAiProvider,
  previewAiImpact,
  replaceAiCredentials,
  updateAiProvider
} from '@/api/enterprise/ai';
import { EnterpriseError, errorText } from '@/api/enterprise/request';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { keepModalTabFocus } from '../modalFocus';
import ImpactSummary from './ImpactSummary';
import { useAiCommand } from './useAiCommand';

export type ProviderEditMode = 'CREATE' | 'CONFIG' | 'REPLACE' | 'DELETE_CREDENTIAL' | 'DISABLE' | 'ARCHIVE';
const titles: Record<ProviderEditMode, string> = {
  CREATE: '新建 Provider',
  CONFIG: '编辑 Provider 配置',
  REPLACE: '替换凭据',
  DELETE_CREDENTIAL: '删除凭据',
  DISABLE: '停用 Provider',
  ARCHIVE: '删除 Provider（保留历史）'
};
interface Values {
  name: string;
  description?: string;
  protocolProfileId: string;
  endpoint: string;
  reason: string;
  credentials?: Record<string, { action?: 'KEEP' | 'REPLACE'; value?: string }>;
  deletion?: 'FIELDS' | 'ALL';
  fieldNames?: string[];
}

/** Mounted per edit. Secrets live in this form and its pending request closure only; every exit clears both. */
export default function ProviderEditor({
  mode,
  provider,
  capabilities,
  onClose,
  onSaved,
  onAccepted
}: {
  mode: ProviderEditMode;
  provider?: ProviderView;
  capabilities: AiCapabilities;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
  onAccepted: (accepted: AiAccepted) => void;
}) {
  const [form] = Form.useForm<Values>();
  const [current, setCurrent] = useState(provider);
  const [preview, setPreview] = useState<ImpactPreview>();
  const [previewError, setPreviewError] = useState<string>();
  const [previewBusy, setPreviewBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [accessLost, setAccessLost] = useState(false);
  const [commandId, setCommandId] = useState<string>();
  const alive = useRef(true);
  const generation = useEnterpriseStore(state => state.generation);
  const identity = useEnterpriseStore(state => state.identity);
  const initialGeneration = useRef(generation);
  const sequence = useRef(0);
  const isCurrent = () => {
    const session = useEnterpriseStore.getState();
    return (
      alive.current &&
      session.generation === initialGeneration.current &&
      !!session.token &&
      session.identity?.role === 'ENTERPRISE_ADMIN' &&
      session.identity.purpose === 'NORMAL' &&
      session.identity.state === 'ACTIVE'
    );
  };
  const command = useAiCommand<unknown>(async result => {
    if (!isCurrent()) return;
    form.resetFields();
    setDirty(false);
    setPreview(undefined);
    if (result && typeof result === 'object' && 'operationId' in result) onAccepted(result as AiAccepted);
    await onSaved();
    onClose();
  });
  const clear = () => {
    sequence.current++;
    command.reset();
    form.resetFields();
    setPreview(undefined);
    setPreviewBusy(false);
    setDirty(false);
    setDiscard(false);
  };
  const clearOnExit = useEffectEvent(clear);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      clearOnExit();
    };
  }, []);
  useEffect(() => {
    if (
      generation !== initialGeneration.current ||
      identity?.role !== 'ENTERPRISE_ADMIN' ||
      identity.purpose !== 'NORMAL' ||
      identity.state !== 'ACTIVE'
    ) {
      clearOnExit();
      setAccessLost(true);
    }
  }, [generation, identity?.role, identity?.purpose, identity?.state]);
  const close = () => {
    clear();
    onClose();
  };
  const requestClose = () => {
    if (dirty || command.pending) setDiscard(true);
    else close();
  };
  const fields =
    capabilities.protocolProfiles.find(profile => profile.id === current?.protocolProfileId)?.credentialFields ?? [];
  const changes = (values: Values) =>
    fields.map(({ name }) => {
      const input = values.credentials?.[name];
      const replacing = input?.action === 'REPLACE' && input.value !== undefined && input.value !== '';
      return replacing
        ? { field: name, action: 'REPLACE' as const, value: input.value }
        : { field: name, action: 'KEEP' as const };
    });
  const impact = (values: Values): ImpactRequest | undefined => {
    if (!current) return undefined;
    const base = { targetId: current.id, expectedVersion: current.version };
    if (
      mode === 'CONFIG' &&
      (values.endpoint !== current.endpoint || values.protocolProfileId !== current.protocolProfileId)
    )
      return {
        ...base,
        action: 'PROVIDER_CONFIG',
        proposed: { protocolProfileId: values.protocolProfileId, endpoint: values.endpoint }
      };
    if (mode === 'REPLACE')
      return {
        ...base,
        action: 'CREDENTIAL_REPLACE',
        proposed: {
          credentialVersion: current.credentialSummary.credentialVersion ?? undefined,
          fields: changes(values).map(field => ({ name: field.field, action: field.action }))
        }
      };
    if (mode === 'DELETE_CREDENTIAL')
      return {
        ...base,
        action: 'CREDENTIAL_DELETE',
        proposed: {
          credentialVersion: current.credentialSummary.credentialVersion ?? undefined,
          ...(values.deletion === 'ALL' ? { scope: 'ALL' } : { fieldNames: values.fieldNames ?? [] })
        }
      };
    if (mode === 'DISABLE' || mode === 'ARCHIVE')
      return { ...base, action: mode === 'DISABLE' ? 'PROVIDER_DISABLE' : 'PROVIDER_DELETE' };
    return undefined;
  };
  const authorizationFailure = (failure: unknown) => {
    if (failure instanceof EnterpriseError && (failure.status === 401 || failure.status === 403)) {
      clear();
      setAccessLost(true);
    }
  };
  const prepare = async () => {
    const values = await form.validateFields();
    if (!isCurrent() || accessLost) return;
    const request = impact(values);
    if (!request) return;
    const attempt = ++sequence.current;
    setPreview(undefined);
    setPreviewError(undefined);
    setPreviewBusy(true);
    try {
      const result = await previewAiImpact(request);
      if (isCurrent() && sequence.current === attempt) setPreview(result);
    } catch (failure) {
      authorizationFailure(failure);
      if (isCurrent() && sequence.current === attempt) setPreviewError(errorText(failure));
    } finally {
      if (isCurrent() && sequence.current === attempt) setPreviewBusy(false);
    }
  };
  const reread = async () => {
    if (!current) return;
    const attempt = ++sequence.current;
    try {
      const result = await getAiProvider(current.id);
      if (!isCurrent() || sequence.current !== attempt) return;
      setCurrent(result);
      setPreview(undefined);
      command.reset();
      command.setError(
        `已读取当前版本 ${result.version}，地址 ${result.endpoint}，凭据版本 ${result.credentialSummary.credentialVersion ?? '未配置'}。保留了表单输入，请重新核对和预览。`
      );
    } catch (failure) {
      authorizationFailure(failure);
      if (isCurrent() && sequence.current === attempt) command.setError(errorText(failure));
    }
  };
  const submit = async () => {
    const values = await form.validateFields();
    if (accessLost || !isCurrent()) return;
    const request = impact(values);
    if (request && (!preview || preview.blockedReasons.length > 0 || Date.parse(preview.expiresAt) <= Date.now())) {
      setPreviewError('请先取得当前输入的有效影响预览。');
      return;
    }
    await command.execute(async identifier => {
      setCommandId(identifier);
      const base = { commandId: identifier, reason: values.reason.trim() };
      try {
        if (mode === 'CREATE')
          return await createAiProvider({
            ...base,
            name: values.name,
            description: values.description,
            protocolProfileId: values.protocolProfileId,
            endpoint: values.endpoint
          });
        if (!current) throw new Error('Provider 已不存在');
        const versioned = { ...base, expectedVersion: current.version };
        if (mode === 'CONFIG')
          return await updateAiProvider(current.id, {
            ...versioned,
            name: values.name,
            description: values.description,
            protocolProfileId: values.protocolProfileId,
            endpoint: values.endpoint,
            previewId: preview?.previewId
          });
        if (mode === 'REPLACE')
          return await replaceAiCredentials(current.id, {
            ...versioned,
            baseCredentialVersion: current.credentialSummary.credentialVersion,
            fields: changes(values),
            previewId: preview!.previewId
          });
        const confirmed = { ...versioned, previewId: preview!.previewId };
        if (mode === 'DELETE_CREDENTIAL') {
          if (!current.credentialSummary.credentialVersion) throw new Error('当前没有可删除的凭据版本');
          return await deleteAiCredentials(current.id, {
            ...confirmed,
            credentialVersion: current.credentialSummary.credentialVersion,
            ...(values.deletion === 'ALL' ? { scope: 'ALL' as const } : { fieldNames: values.fieldNames ?? [] })
          });
        }
        return mode === 'DISABLE'
          ? await disableAiProvider(current.id, confirmed)
          : await deleteAiProvider(current.id, confirmed);
      } catch (failure) {
        authorizationFailure(failure);
        throw failure;
      }
    });
  };
  const editing = mode === 'CREATE' || mode === 'CONFIG';
  return (
    <Modal
      open
      focusable={{ trap: true }}
      wrapProps={{ onKeyDown: keepModalTabFocus }}
      title={titles[mode]}
      destroyOnHidden
      onCancel={requestClose}
      footer={
        discard ? (
          <Space>
            <Button onClick={() => setDiscard(false)}>继续编辑</Button>
            <Button danger onClick={close}>
              放弃并清除输入
            </Button>
          </Space>
        ) : (
          <Space wrap>
            <Button onClick={requestClose}>关闭</Button>
            {!accessLost && mode !== 'CREATE' && (
              <Button
                loading={previewBusy}
                disabled={command.busy || !!command.pending}
                onClick={() => void prepare().catch(() => undefined)}
              >
                预览影响
              </Button>
            )}
            {!accessLost && (
              <Button
                type="primary"
                danger={mode === 'DELETE_CREDENTIAL' || mode === 'ARCHIVE'}
                loading={command.busy}
                disabled={command.conflict || !!command.pending || previewBusy}
                onClick={() => void submit().catch(() => undefined)}
              >
                确认保存
              </Button>
            )}
          </Space>
        )
      }
    >
      {discard && (
        <Alert
          type="warning"
          title="放弃本次输入"
          description={`关闭后清除凭据输入和重传内容。${commandId ? `本次操作编号 ${commandId}；结果不明时请记录编号，关闭后通过顶部“查询操作”找回。` : '尚未提交的输入不会保存。'}`}
        />
      )}
      {accessLost && <Alert type="error" title="会话或权限已失效，输入已清除" />}
      <div hidden={discard || accessLost}>
        {current && (
          <Typography.Paragraph>
            {current.name} · 当前版本 {current.version} · 当前凭据版本{' '}
            {current.credentialSummary.credentialVersion ?? '未配置'}
          </Typography.Paragraph>
        )}
        {mode === 'REPLACE' && (
          <Alert
            type="info"
            title="先保存新凭据版本，再为依赖模型新建映射、检查并发布"
            description="已保存的值不回显。空输入保持原值；删除字段请使用独立删除操作。"
          />
        )}
        {commandId && (
          <Typography.Paragraph>
            本次操作编号：<Typography.Text copyable>{commandId}</Typography.Text>
          </Typography.Paragraph>
        )}
        {command.feedback}
        {command.conflict && <Button onClick={() => void reread()}>读取当前版本后重新确认</Button>}
        {previewError && <Alert type="error" title={previewError} />}
        <Form
          form={form}
          layout="vertical"
          preserve={false}
          disabled={accessLost || command.busy || !!command.pending}
          initialValues={{ ...provider, reason: '', deletion: 'FIELDS' }}
          onValuesChange={() => {
            sequence.current++;
            setPreview(undefined);
            setPreviewError(undefined);
            setPreviewBusy(false);
            setDirty(true);
          }}
        >
          {editing && (
            <>
              <Form.Item name="name" label="名称" rules={[{ required: true, whitespace: true, max: 80 }]}>
                <Input maxLength={80} />
              </Form.Item>
              <Form.Item name="description" label="说明" rules={[{ max: 500 }]}>
                <Input.TextArea maxLength={500} rows={2} />
              </Form.Item>
              <Form.Item name="protocolProfileId" label="协议" rules={[{ required: true }]}>
                <Select
                  virtual={false}
                  options={capabilities.protocolProfiles.map(profile => ({
                    value: profile.id,
                    label: profile.label
                  }))}
                />
              </Form.Item>
              <Form.Item name="endpoint" label="服务地址" rules={[{ required: true, whitespace: true, max: 2048 }]}>
                <Input maxLength={2048} placeholder="https://..." />
              </Form.Item>
            </>
          )}
          {mode === 'REPLACE' &&
            fields.map(field => (
              <div key={field.name}>
                <Form.Item
                  name={['credentials', field.name, 'action']}
                  label={field.name === 'apiKey' ? 'API Key 操作' : field.name + ' 操作'}
                  initialValue="KEEP"
                >
                  <Radio.Group
                    options={[
                      { value: 'KEEP', label: '保持' },
                      { value: 'REPLACE', label: '替换' }
                    ]}
                  />
                </Form.Item>
                <Form.Item
                  noStyle
                  shouldUpdate={(before, after) =>
                    before.credentials?.[field.name]?.action !== after.credentials?.[field.name]?.action
                  }
                >
                  {({ getFieldValue }) =>
                    getFieldValue(['credentials', field.name, 'action']) === 'REPLACE' && (
                      <Form.Item
                        name={['credentials', field.name, 'value']}
                        label={field.name === 'apiKey' ? '新 API Key' : '新 ' + field.name}
                        preserve={false}
                      >
                        <Input.Password autoComplete="off" maxLength={16384} />
                      </Form.Item>
                    )
                  }
                </Form.Item>
              </div>
            ))}
          {mode === 'DELETE_CREDENTIAL' && (
            <>
              <Form.Item name="deletion" label="删除范围">
                <Radio.Group
                  options={[
                    { value: 'FIELDS', label: '指定字段' },
                    { value: 'ALL', label: '整个凭据版本' }
                  ]}
                />
              </Form.Item>
              <Form.Item noStyle shouldUpdate={(before, after) => before.deletion !== after.deletion}>
                {({ getFieldValue }) =>
                  getFieldValue('deletion') !== 'ALL' && (
                    <Form.Item name="fieldNames" label="删除字段" rules={[{ required: true, type: 'array', min: 1 }]}>
                      <Select
                        virtual={false}
                        mode="multiple"
                        options={(current?.credentialSummary.fieldNames ?? []).map(name => ({
                          value: name,
                          label: name
                        }))}
                      />
                    </Form.Item>
                  )
                }
              </Form.Item>
            </>
          )}
          <Form.Item name="reason" label="原因" rules={[{ required: true, whitespace: true, max: 500 }]}>
            <Input.TextArea maxLength={500} rows={3} />
          </Form.Item>
        </Form>
        {preview && <ImpactSummary preview={preview} />}
      </div>
    </Modal>
  );
}
