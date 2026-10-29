import { Alert, Button, Form, Input, Space, Typography } from 'antd';
import { useEffect, useRef, useState } from 'react';
import type { AiAccepted, ImpactPreview, NativeModelCheckFacts } from '@/api/enterprise/aiTypes';
import { activateAiNativeModel, getAiModel, previewAiImpact, rollbackAiNativeModel } from '@/api/enterprise/ai';
import { errorText } from '@/api/enterprise/request';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { aiSessionCurrent, denied, useAiAccess } from './access';
import AiEditorModal from './AiEditorModal';
import ImpactSummary from './ImpactSummary';
import { useAiCommand } from './useAiCommand';

/** A functional report selects the candidate; the server's current qualification decides whether activation is allowed. */
export default function NativeModelActivationEditor({
  check,
  expectedVersion,
  rollback = false,
  onClose,
  onOperation
}: {
  check: NativeModelCheckFacts;
  expectedVersion: string;
  rollback?: boolean;
  onClose: () => void;
  onOperation: (operationId: string) => void;
}) {
  const [form] = Form.useForm<{ reason: string }>();
  const [preview, setPreview] = useState<ImpactPreview>();
  const [modelVersion, setModelVersion] = useState(expectedVersion);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const sessionGeneration = useEnterpriseStore(state => state.generation);
  const generation = useRef(sessionGeneration);
  const sequence = useRef(0);
  const invalidate = useAiAccess();
  useEffect(
    () => () => {
      sequence.current++;
    },
    []
  );
  const command = useAiCommand<AiAccepted>(value => onOperation(value.operationId));
  const close = () => {
    sequence.current++;
    command.reset();
    form.resetFields();
    onClose();
  };
  const prepare = async () => {
    await form.validateFields();
    const attempt = ++sequence.current;
    setBusy(true);
    setPreview(undefined);
    setError(undefined);
    try {
      const current = await getAiModel(check.modelId);
      if (attempt !== sequence.current || !aiSessionCurrent(generation.current)) return;
      const result = await previewAiImpact({
        action: 'MODEL_ACTIVATE',
        targetId: check.modelId,
        expectedVersion: current.version,
        proposed: {
          revision: check.modelRevision,
          priceRevision: check.priceRevision,
          checkId: check.checkId,
          ...(rollback ? { rollback: true as const } : {})
        }
      });
      if (attempt === sequence.current && aiSessionCurrent(generation.current)) {
        setModelVersion(current.version);
        setPreview(result);
        command.setConflict(false);
      }
    } catch (failure) {
      if (denied(failure)) invalidate();
      else if (attempt === sequence.current && aiSessionCurrent(generation.current)) setError(errorText(failure));
    } finally {
      if (attempt === sequence.current && aiSessionCurrent(generation.current)) setBusy(false);
    }
  };
  const submit = async () => {
    const values = await form.validateFields();
    if (!aiSessionCurrent(generation.current) || busy || command.pending || command.busy) return;
    if (!preview || preview.blockedReasons.length || Date.parse(preview.expiresAt) <= Date.now()) {
      setError('请重新预览并核对全部阻断原因。');
      return;
    }
    const payload = {
      contractVersion: 'LITELLM_NATIVE_V1',
      executionBackend: 'LITELLM_DB_API',
      reason: values.reason.trim(),
      expectedVersion: modelVersion,
      modelRevision: check.modelRevision,
      priceRevision: check.priceRevision,
      checkId: check.checkId,
      previewId: preview.previewId
    } as const;
    const execute = rollback ? rollbackAiNativeModel : activateAiNativeModel;
    await command.execute(commandId => execute(check.modelId, { ...payload, commandId }));
  };
  return (
    <AiEditorModal
      title={rollback ? '回退模型版本' : '启用或切换模型'}
      pending={command.pending}
      onClose={close}
      footer={
        <Space>
          <Button
            loading={busy}
            disabled={command.busy || !!command.pending}
            onClick={() => void prepare().catch(() => undefined)}
          >
            {rollback ? '预览回退' : '预览激活'}
          </Button>
          <Button
            type="primary"
            loading={command.busy}
            disabled={busy || command.conflict || !!command.pending || !preview || !!preview.blockedReasons.length}
            onClick={() => void submit().catch(() => undefined)}
          >
            {rollback ? '确认回退' : '确认激活'}
          </Button>
        </Space>
      }
    >
      <Typography.Paragraph>
        映射 {check.modelRevision} / 价格 {check.priceRevision} · 原检查 {check.checkId}
      </Typography.Paragraph>
      <Alert
        type="info"
        title={rollback ? '回退前重新核对当前业务资格' : '激活前重新核对业务资格'}
        description={
          rollback
            ? '仅可回退到曾成功激活的版本。请选择该版本在当前配置下重新完成的检查；服务端会再次核对凭据、价格和资格。受理后查看原操作结果，进行中的请求保留原身份。'
            : '功能检查通过只是前提。服务端还会核对原生费用、资源采用及当前资格；受理后在原操作中查看最终结果。激活不会自动设置默认模型或授予权限。'
        }
      />
      {command.feedback}
      {error && <Alert type="error" title={error} />}
      <Form
        form={form}
        layout="vertical"
        disabled={busy || command.busy || !!command.pending}
        onValuesChange={() => {
          sequence.current++;
          setPreview(undefined);
          setBusy(false);
        }}
      >
        <Form.Item
          name="reason"
          label={rollback ? '回退原因' : '激活原因'}
          rules={[{ required: true, whitespace: true, max: 500 }]}
        >
          <Input.TextArea maxLength={500} rows={3} />
        </Form.Item>
      </Form>
      {preview && <ImpactSummary preview={preview} />}
    </AiEditorModal>
  );
}
