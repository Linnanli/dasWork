import { Alert, Button, Form, Input, Space, Typography } from 'antd';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { AiAccepted, ImpactPreview, OperationView, ProviderView } from '@/api/enterprise/aiTypes';
import { queryCommand } from '@/api/enterprise';
import {
  getAiCapabilities,
  getAiOperation,
  getAiProvider,
  previewAiImpact,
  replaceAiNativeCredentials,
  resubmitAiNativeCredentials
} from '@/api/enterprise/ai';
import { errorText } from '@/api/enterprise/request';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { aiSessionCurrent, denied, useAiAccess } from './access';
import AiEditorModal from './AiEditorModal';
import ImpactSummary from './ImpactSummary';
import { nativeCommandInitial, nativeCredentialCommand } from './nativeCredentialCommand';
import { useAiRead } from './useAiRead';

export const canResubmitNativeCredential = (operation: OperationView) =>
  operation.executionBackend === 'LITELLM_DB_API' &&
  operation.kind === 'CREDENTIAL_REPLACE' &&
  operation.state === 'RUNNING' &&
  operation.phase === 'WAITING_FOR_SECRET' &&
  !!operation.originCommandId &&
  operation.allowedActions.includes('RESUBMIT_SECRET');
type Target = { provider: ProviderView; operation?: never } | { provider?: never; operation: OperationView };
interface Values {
  apiKey: string;
  reason: string;
}

/** Per-dialog input ownership. Sending clears the form; only public command metadata survives an uncertain response. */
export default function NativeCredentialEditor({
  provider,
  operation,
  onClose,
  onAccepted
}: Target & {
  onClose: () => void;
  onAccepted: (receipt: AiAccepted) => void;
}) {
  const [form] = Form.useForm<Values>();
  const [currentProvider, setProvider] = useState(provider);
  const [currentOperation, setOperation] = useState(operation);
  const [preview, setPreview] = useState<ImpactPreview>();
  const [error, setError] = useState<string>();
  const [preparing, setPreparing] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [accessLost, setAccessLost] = useState(false);
  const [commandState, setCommandState] = useState(nativeCommandInitial);
  const generation = useEnterpriseStore(state => state.generation);
  const identity = useEnterpriseStore(state => state.identity);
  const initialGeneration = useRef(generation);
  const alive = useRef(true),
    sequence = useRef(0),
    submitting = useRef(false);
  const invalidate = useAiAccess();
  const current = () => alive.current && aiSessionCurrent(initialGeneration.current) && !accessLost;
  const accepted = useEffectEvent((receipt: AiAccepted) => {
    form.resetFields();
    setDirty(false);
    onClose();
    onAccepted(receipt);
  });
  const loseAccess = useEffectEvent(() => {
    sequence.current++;
    form.resetFields();
    setDirty(false);
    setPreview(undefined);
    setPreparing(false);
    setCommandState(nativeCommandInitial);
    setAccessLost(true);
    invalidate();
  });
  const command = useRef<ReturnType<typeof nativeCredentialCommand> | undefined>(undefined);
  const targetId = provider?.id ?? operation!.targetId;
  const capabilities = useAiRead('native-credential-input-capabilities', getAiCapabilities);
  const native = capabilities.data?.nativeCredentials;
  const nativeContract =
    native?.contractVersion === 'LITELLM_NATIVE_V1' && native.executionBackend === 'LITELLM_DB_API';
  const ready =
    !capabilities.error &&
    !!nativeContract &&
    (currentOperation
      ? native!.resubmitConfigured && canResubmitNativeCredential(currentOperation)
      : native!.writeConfigured &&
        !!currentProvider &&
        currentProvider.state !== 'ARCHIVED' &&
        native!.protocolProfiles.includes(currentProvider.protocolProfileId));
  const pendingId = commandState.busy || commandState.pending ? commandState.commandId : undefined;
  const locked = preparing || commandState.busy || commandState.pending || commandState.conflict || accessLost;
  const clearInput = () => {
    sequence.current++;
    form.resetFields();
    setDirty(false);
    setPreview(undefined);
  };
  useEffect(() => {
    alive.current = true;
    command.current = nativeCredentialCommand({
      targetId,
      operationId: operation?.id,
      current: () => alive.current && aiSessionCurrent(initialGeneration.current),
      nextId: () => crypto.randomUUID(),
      query: queryCommand,
      changed: setCommandState,
      accepted: value => accepted(value),
      denied: () => loseAccess()
    });
    return () => {
      alive.current = false;
      sequence.current++;
      command.current?.stop();
      form.resetFields();
    };
  }, [form, targetId, operation?.id]);
  useEffect(() => {
    if (
      generation !== initialGeneration.current ||
      identity?.role !== 'ENTERPRISE_ADMIN' ||
      identity?.purpose !== 'NORMAL' ||
      identity?.state !== 'ACTIVE'
    ) {
      command.current?.stop();
      loseAccess();
    }
  }, [generation, identity?.role, identity?.purpose, identity?.state]);
  const failure = (value: unknown) => {
    if (!current()) return;
    if (denied(value)) {
      command.current?.stop();
      loseAccess();
    } else setError(errorText(value));
  };
  const reread = async () => {
    if (commandState.pending || commandState.busy || submitting.current) return;
    clearInput();
    command.current?.reset();
    setError(undefined);
    setPreparing(true);
    const attempt = sequence.current;
    try {
      const value = currentOperation
        ? await getAiOperation(currentOperation.id)
        : await getAiProvider(currentProvider!.id);
      if (!current() || sequence.current !== attempt) return;
      if (currentOperation) setOperation(value as OperationView);
      else setProvider(value as ProviderView);
      setError('已重新读取。请重新输入完整 API Key，并核对后确认。');
      await capabilities.refresh();
    } catch (value) {
      if (sequence.current === attempt) failure(value);
    } finally {
      if (current() && sequence.current === attempt) setPreparing(false);
    }
  };
  const prepare = async () => {
    if (!currentProvider || !ready || locked || submitting.current) return;
    const attempt = ++sequence.current;
    setPreparing(true);
    setError(undefined);
    setPreview(undefined);
    try {
      const value = await previewAiImpact({
        action: 'CREDENTIAL_REPLACE',
        targetId: currentProvider.id,
        expectedVersion: currentProvider.version,
        proposed: {
          credentialVersion: currentProvider.credentialSummary.credentialVersion ?? undefined,
          fields: [{ name: 'apiKey', action: 'REPLACE' }]
        }
      });
      if (current() && sequence.current === attempt) setPreview(value);
    } catch (value) {
      if (sequence.current === attempt) failure(value);
    } finally {
      if (current() && sequence.current === attempt) setPreparing(false);
    }
  };
  const submit = async () => {
    if (submitting.current || !current() || !ready || locked) return;
    submitting.current = true;
    setPreparing(true);
    setError(undefined);
    const attempt = sequence.current;
    try {
      if (currentOperation) {
        const latest = await getAiOperation(currentOperation.id);
        if (!current() || sequence.current !== attempt) return;
        if (
          latest.id !== currentOperation.id ||
          !canResubmitNativeCredential(latest) ||
          latest.version !== currentOperation.version ||
          latest.originCommandId !== currentOperation.originCommandId ||
          latest.targetId !== currentOperation.targetId
        ) {
          clearInput();
          setOperation(latest);
          setError('原操作已变化，输入已清除。请核对当前进度后重新确认。');
          return;
        }
      } else if (!preview || preview.blockedReasons.length || Date.parse(preview.expiresAt) <= Date.now()) {
        setError('请先取得有效的影响预览。');
        return;
      }
      const values = await form.validateFields();
      if (!current() || sequence.current !== attempt) {
        values.apiKey = '';
        return;
      }
      const commandId = command.current?.begin();
      if (!commandId) {
        values.apiKey = '';
        return;
      }
      const base = {
        contractVersion: 'LITELLM_NATIVE_V1' as const,
        executionBackend: 'LITELLM_DB_API' as const,
        commandId,
        reason: values.reason.trim(),
        fields: [{ name: 'apiKey' as const, action: 'REPLACE' as const, value: values.apiKey }]
      };
      let request: Promise<AiAccepted>;
      try {
        request = currentOperation
          ? resubmitAiNativeCredentials(currentOperation.id, {
              ...base,
              originCommandId: currentOperation.originCommandId!,
              expectedVersion: currentOperation.version
            })
          : replaceAiNativeCredentials(currentProvider!.id, {
              ...base,
              expectedVersion: currentProvider!.version,
              baseCredentialVersion: currentProvider!.credentialSummary.credentialVersion,
              previewId: preview!.previewId
            });
      } catch (value) {
        command.current?.fail(commandId, value);
        return;
      } finally {
        // The API synchronously serialized the transport body. No input is retained for a replay.
        values.apiKey = '';
        base.fields[0].value = '';
        form.resetFields();
        setDirty(false);
        setPreview(undefined);
      }
      try {
        command.current?.accept(commandId, await request);
      } catch (value) {
        command.current?.fail(commandId, value);
      }
    } catch (value) {
      if (!(value && typeof value === 'object' && 'errorFields' in value)) failure(value);
    } finally {
      submitting.current = false;
      if (current()) setPreparing(false);
    }
  };
  return (
    <AiEditorModal
      closeLabel="关闭"
      title={currentOperation ? '同值重输 LiteLLM 凭据' : '新建 LiteLLM 凭据版本'}
      dirty={dirty}
      pending={pendingId}
      onClose={() => {
        clearInput();
        command.current?.stop();
        onClose();
      }}
      footer={
        <Space wrap>
          {!accessLost && !currentOperation && (
            <Button loading={preparing} disabled={!ready || locked} onClick={() => void prepare()}>
              预览影响
            </Button>
          )}
          {!accessLost && (
            <Button
              type="primary"
              loading={preparing || commandState.busy}
              disabled={!ready || locked}
              onClick={() => void submit()}
            >
              确认提交凭据
            </Button>
          )}
        </Space>
      }
    >
      <Alert
        type="info"
        title={currentOperation ? '请输入与原命令完全相同的 API Key' : '请输入完整的新 API Key'}
        description="输入中的空格原样提交。发送后清空输入；结果不明时仅查询原命令。写入受理后仍需核验模型采用情况。"
      />
      {accessLost && <Alert type="error" title="会话或权限已失效，输入已清除" />}
      {!accessLost && (
        <>
          {!ready && (
            <Alert
              type="warning"
              title="当前不能提交原生凭据"
              description="请核对管理通道、内容验证配置、协议及原操作状态。"
            />
          )}
          {capabilities.error && <Alert type="error" title={capabilities.error} />}
          <Typography.Paragraph>
            {currentProvider
              ? `${currentProvider.name} · 版本 ${currentProvider.version}`
              : `原操作 ${currentOperation!.id} · 版本 ${currentOperation!.version}`}
          </Typography.Paragraph>
          {commandState.commandId && (
            <Typography.Paragraph>
              命令编号：<Typography.Text copyable>{commandState.commandId}</Typography.Text>
            </Typography.Paragraph>
          )}
          {(error || commandState.error) && <Alert type="error" title={error ?? commandState.error} />}
          {commandState.pending && (
            <Button loading={commandState.busy} onClick={() => void command.current?.check()}>
              查询原操作结果
            </Button>
          )}
          {commandState.conflict && <Button onClick={() => void reread()}>读取当前版本并清除输入</Button>}
          <Form
            form={form}
            layout="vertical"
            preserve={false}
            disabled={!ready || locked}
            onValuesChange={() => {
              sequence.current++;
              setDirty(true);
              setPreview(undefined);
              setError(undefined);
            }}
          >
            <Form.Item
              name="apiKey"
              label={currentOperation ? '原 API Key' : '新 API Key'}
              rules={[{ required: true, max: 8192 }]}
            >
              <Input.Password autoComplete="off" maxLength={8192} />
            </Form.Item>
            <Form.Item name="reason" label="原因" rules={[{ required: true, whitespace: true, max: 500 }]}>
              <Input.TextArea maxLength={500} rows={3} />
            </Form.Item>
          </Form>
          {preview && <ImpactSummary preview={preview} />}
        </>
      )}
    </AiEditorModal>
  );
}
