import { Alert, Button, Form, Input, Space, Typography } from 'antd';
import { useEffect, useRef, useState } from 'react';
import type { AiAccepted, ImpactPreview, ModelView, RevisionView } from '@/api/enterprise/aiTypes';
import { getAiModel, getAiRevision, previewAiImpact, retireAiRevision } from '@/api/enterprise/ai';
import { errorText } from '@/api/enterprise/request';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { aiSessionCurrent, denied, useAiAccess } from './access';
import AiEditorModal from './AiEditorModal';
import ImpactSummary from './ImpactSummary';
import { useAiCommand } from './useAiCommand';

export default function RetirementEditor({
  model,
  revision,
  onClose,
  onAccepted
}: {
  model: ModelView;
  revision: RevisionView;
  onClose: () => void;
  onAccepted: (accepted: AiAccepted) => void;
}) {
  const [form] = Form.useForm<{ reason: string }>();
  const [current, setCurrent] = useState(model);
  const [mapping, setMapping] = useState(revision);
  const [preview, setPreview] = useState<ImpactPreview>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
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
  const command = useAiCommand<AiAccepted>(accepted => {
    form.resetFields();
    onClose();
    onAccepted(accepted);
  });
  const close = () => {
    sequence.current++;
    command.reset();
    form.resetFields();
    onClose();
  };
  const failed = (failure: unknown, attempt: number) => {
    if (attempt !== sequence.current || !aiSessionCurrent(generation.current)) return;
    if (denied(failure)) invalidate();
    else setError(errorText(failure));
  };
  const prepare = async () => {
    await form.validateFields();
    const attempt = ++sequence.current;
    setBusy(true);
    setPreview(undefined);
    setError(undefined);
    try {
      const result = await previewAiImpact({
        action: 'REVISION_RETIRE',
        targetId: current.id,
        expectedVersion: current.version,
        proposed: { revision: mapping.revision }
      });
      if (attempt === sequence.current && aiSessionCurrent(generation.current)) setPreview(result);
    } catch (failure) {
      failed(failure, attempt);
    } finally {
      if (attempt === sequence.current && aiSessionCurrent(generation.current)) setBusy(false);
    }
  };
  const reread = async () => {
    const attempt = ++sequence.current;
    setBusy(true);
    setPreview(undefined);
    try {
      const [latest, fixedMapping] = await Promise.all([
        getAiModel(current.id),
        getAiRevision(current.id, mapping.revision)
      ]);
      if (attempt !== sequence.current || !aiSessionCurrent(generation.current)) return;
      setCurrent(latest);
      setMapping(fixedMapping);
      command.reset();
      setError(fixedMapping.retiredAt ? '此映射已退役。' : '已读取当前版本，请重新预览确认。');
    } catch (failure) {
      failed(failure, attempt);
    } finally {
      if (attempt === sequence.current && aiSessionCurrent(generation.current)) setBusy(false);
    }
  };
  const submit = async () => {
    const values = await form.validateFields();
    if (!aiSessionCurrent(generation.current)) return;
    if (mapping.retiredAt || !preview || preview.blockedReasons.length || Date.parse(preview.expiresAt) <= Date.now()) {
      setError('请先取得有效且没有阻塞项的影响预览。');
      return;
    }
    await command.execute(commandId =>
      retireAiRevision(current.id, mapping.revision, {
        commandId,
        reason: values.reason.trim(),
        expectedVersion: current.version,
        previewId: preview.previewId
      })
    );
  };
  return (
    <AiEditorModal
      title="退役映射"
      dirty={dirty}
      pending={command.pending}
      onClose={close}
      footer={
        <Space>
          <Button
            loading={busy}
            disabled={command.busy || !!command.pending || !!mapping.retiredAt}
            onClick={() => void prepare().catch(() => undefined)}
          >
            预览影响
          </Button>
          <Button
            danger
            type="primary"
            loading={command.busy}
            disabled={
              busy ||
              command.conflict ||
              !!command.pending ||
              !!mapping.retiredAt ||
              !preview ||
              !!preview.blockedReasons.length
            }
            onClick={() => void submit().catch(() => undefined)}
          >
            确认退役
          </Button>
        </Space>
      }
    >
      <Typography.Paragraph>
        模型 {current.displayName} · 映射 {mapping.revision} · 模型版本 {current.version}
      </Typography.Paragraph>
      <Alert
        type="info"
        title="退役后保留历史，映射不能再启用"
        description="只有已结清全部依赖的映射才可退役。已启用的活动映射、在途任务、待核对费用、未确认清理的凭据和部署资源都会阻止提交。"
      />
      {command.feedback}
      {error && <Alert type="error" title={error} />}
      {command.conflict && (
        <Button loading={busy} onClick={() => void reread()}>
          读取当前版本后重新确认
        </Button>
      )}
      <Form
        form={form}
        layout="vertical"
        disabled={busy || command.busy || !!command.pending}
        onValuesChange={() => {
          sequence.current++;
          setPreview(undefined);
          setBusy(false);
          setDirty(true);
        }}
      >
        <Form.Item name="reason" label="原因" rules={[{ required: true, whitespace: true, max: 500 }]}>
          <Input.TextArea maxLength={500} rows={3} />
        </Form.Item>
      </Form>
      {preview && <ImpactSummary preview={preview} />}
    </AiEditorModal>
  );
}
