import { Alert, Button, Form, Input, Space, Typography } from 'antd';
import { useRef, useState } from 'react';
import type { DefaultModelView, ImpactPreview } from '@/api/enterprise/aiTypes';
import { getAiDefaultModel, previewAiImpact, saveAiDefaultModel } from '@/api/enterprise/ai';
import { errorText } from '@/api/enterprise/request';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { aiSessionCurrent, denied, useAiAccess } from './access';
import AiEditorModal from './AiEditorModal';
import ImpactSummary from './ImpactSummary';
import { useAiCommand } from './useAiCommand';

export default function DefaultEditor({
  value,
  onClose,
  onSaved
}: {
  value: DefaultModelView;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const [form] = Form.useForm<{ reason: string }>();
  const [current, setCurrent] = useState(value);
  const [preview, setPreview] = useState<ImpactPreview>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const sessionGeneration = useEnterpriseStore(state => state.generation);
  const generation = useRef(sessionGeneration);
  const sequence = useRef(0);
  const invalidate = useAiAccess();
  const command = useAiCommand<DefaultModelView>(async () => {
    form.resetFields();
    await onSaved();
    onClose();
  });
  const close = () => {
    sequence.current++;
    command.reset();
    form.resetFields();
    onClose();
  };
  const failed = (failure: unknown) => {
    if (denied(failure)) invalidate();
    else if (aiSessionCurrent(generation.current)) setError(errorText(failure));
  };
  const prepare = async () => {
    await form.validateFields();
    const attempt = ++sequence.current;
    setBusy(true);
    setPreview(undefined);
    setError(undefined);
    try {
      const result = await previewAiImpact({
        action: 'DEFAULT_SET',
        targetId: '1',
        expectedVersion: current.version,
        proposed: { modelId: null }
      });
      if (attempt === sequence.current && aiSessionCurrent(generation.current)) setPreview(result);
    } catch (failure) {
      failed(failure);
    } finally {
      if (attempt === sequence.current && aiSessionCurrent(generation.current)) setBusy(false);
    }
  };
  const reread = async () => {
    try {
      const result = await getAiDefaultModel();
      if (!aiSessionCurrent(generation.current)) return;
      setCurrent(result);
      setPreview(undefined);
      command.reset();
      setError('已读取当前默认配置，请重新预览确认。');
    } catch (failure) {
      failed(failure);
    }
  };
  const submit = async () => {
    const values = await form.validateFields();
    if (!aiSessionCurrent(generation.current)) return;
    if (!preview || preview.blockedReasons.length || Date.parse(preview.expiresAt) <= Date.now()) {
      setError('请先取得有效的影响预览。');
      return;
    }
    await command.execute(commandId =>
      saveAiDefaultModel({
        commandId,
        reason: values.reason.trim(),
        expectedVersion: current.version,
        previewId: preview.previewId,
        modelId: null
      })
    );
  };
  return (
    <AiEditorModal
      title="清除企业默认模型"
      pending={command.pending}
      onClose={close}
      footer={
        <Space>
          <Button
            loading={busy}
            disabled={command.busy || !!command.pending}
            onClick={() => void prepare().catch(() => undefined)}
          >
            预览影响
          </Button>
          <Button
            type="primary"
            loading={command.busy}
            disabled={busy || command.conflict || !!command.pending}
            onClick={() => void submit().catch(() => undefined)}
          >
            确认清除默认
          </Button>
        </Space>
      }
    >
      <Typography.Paragraph>
        当前默认：{current.modelId ?? '无'} · 配置版本 {current.version}
      </Typography.Paragraph>
      <Alert
        type="info"
        title="默认不会授予模型权限"
        description="清除后不会自动选择其他模型。设置新默认须等待在线资格接入并通过检查。"
      />
      {command.feedback}
      {error && <Alert type="error" title={error} />}
      {command.conflict && <Button onClick={() => void reread()}>读取当前版本后重新确认</Button>}
      <Form
        form={form}
        layout="vertical"
        disabled={command.busy || !!command.pending}
        onValuesChange={() => {
          sequence.current++;
          setPreview(undefined);
          setBusy(false);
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
