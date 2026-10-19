import { Alert, Button, Form, Input, Space, Typography } from 'antd';
import { useRef, useState } from 'react';
import type { ImpactPreview, ModelView } from '@/api/enterprise/aiTypes';
import {
  createAiModel,
  disableAiModel,
  getAiModel,
  previewAiImpact,
  updateAiModel
} from '@/api/enterprise/ai';
import { EnterpriseError, errorText, type EnterpriseErrorDetails } from '@/api/enterprise/request';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { aiSessionCurrent, denied, useAiAccess } from './access';
import AiEditorModal from './AiEditorModal';
import ImpactSummary from './ImpactSummary';
import { useAiCommand } from './useAiCommand';

export type ModelEditMode = 'CREATE' | 'DISPLAY' | 'DISABLE';
const titles = { CREATE: '新增模型', DISPLAY: '编辑模型展示信息', DISABLE: '停用模型' };
interface Values {
  alias: string;
  displayName: string;
  description?: string;
  reason: string;
}
const valuesForErrors = {
  alias: true,
  displayName: true,
  description: true,
  reason: true
};
export default function ModelEditor({
  mode,
  model,
  onClose,
  onSaved
}: {
  mode: ModelEditMode;
  model?: ModelView;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const [form] = Form.useForm<Values>();
  const [current, setCurrent] = useState(model);
  const [dirty, setDirty] = useState(false);
  const [preview, setPreview] = useState<ImpactPreview>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const sessionGeneration = useEnterpriseStore(state => state.generation);
  const generation = useRef(sessionGeneration);
  const invalidate = useAiAccess();
  const sequence = useRef(0);
  const command = useAiCommand<unknown>(async () => {
    form.resetFields();
    await onSaved();
    onClose();
  });
  const failed = (failure: unknown) => {
    if (denied(failure)) {
      form.resetFields();
      invalidate();
      return;
    }
    if (!aiSessionCurrent(generation.current)) return;
    setError(errorText(failure));
    const details =
      failure instanceof EnterpriseError ? (failure.details as EnterpriseErrorDetails | undefined) : undefined;
    if (details?.fieldErrors?.length) {
      const fields = details.fieldErrors.filter(item => item.field in valuesForErrors);
      form.setFields(fields.map(item => ({ name: item.field as keyof Values, errors: [item.message] })));
      if (fields.length) form.scrollToField(fields[0].field, { focus: true });
    }
  };
  const close = () => {
    sequence.current++;
    command.reset();
    form.resetFields();
    onClose();
  };
  const prepare = async () => {
    await form.validateFields();
    if (!current || !aiSessionCurrent(generation.current)) return;
    const attempt = ++sequence.current;
    setBusy(true);
    setError(undefined);
    setPreview(undefined);
    try {
      const value = await previewAiImpact({
        action: 'MODEL_DISABLE',
        targetId: current.id,
        expectedVersion: current.version
      });
      if (attempt === sequence.current && aiSessionCurrent(generation.current)) setPreview(value);
    } catch (failure) {
      failed(failure);
    } finally {
      if (attempt === sequence.current && aiSessionCurrent(generation.current)) setBusy(false);
    }
  };
  const reread = async () => {
    if (!current) return;
    const attempt = ++sequence.current;
    try {
      const value = await getAiModel(current.id);
      if (attempt !== sequence.current || !aiSessionCurrent(generation.current)) return;
      setCurrent(value);
      setPreview(undefined);
      command.reset();
      setError(`已读取当前版本 ${value.version}；保留输入，请核对后重新确认。`);
    } catch (failure) {
      failed(failure);
    }
  };
  const submit = async () => {
    const values = await form.validateFields();
    if (!aiSessionCurrent(generation.current)) return;
    if (
      mode === 'DISABLE' &&
      (!preview || preview.blockedReasons.length || Date.parse(preview.expiresAt) <= Date.now())
    ) {
      setError('请先取得有效的影响预览。');
      return;
    }
    setError(undefined);
    await command.execute(async commandId => {
      const base = { commandId, reason: values.reason.trim() };
      try {
        if (mode === 'CREATE')
          return await createAiModel({
            ...base,
            alias: values.alias,
            displayName: values.displayName,
            description: values.description
          });
        if (!current) throw new Error('模型已经不存在');
        const versioned = { ...base, expectedVersion: current.version };
        if (mode === 'DISPLAY')
          return await updateAiModel(current.id, {
            ...versioned,
            displayName: values.displayName,
            description: values.description
          });
        return await disableAiModel(current.id, { ...versioned, previewId: preview!.previewId });
      } catch (failure) {
        failed(failure);
        throw failure;
      }
    });
  };
  const blocked = command.busy || !!command.pending;
  return (
    <AiEditorModal
      title={titles[mode]}
      dirty={dirty}
      pending={command.pending}
      onClose={close}
      width={720}
      footer={
        <Space wrap>
          <Button onClick={close} disabled={dirty || !!command.pending}>
            关闭
          </Button>
          {mode === 'DISABLE' && (
            <Button loading={busy} disabled={blocked} onClick={() => void prepare().catch(() => undefined)}>
              预览影响
            </Button>
          )}
          <Button
            type="primary"
            danger={mode === 'DISABLE'}
            loading={command.busy}
            disabled={command.conflict || !!command.pending || busy}
            onClick={() => void submit().catch(() => undefined)}
          >
            确认保存
          </Button>
        </Space>
      }
    >
      {current && (
        <Typography.Paragraph>
          {current.displayName} · ID {current.id} · 当前版本 {current.version}
        </Typography.Paragraph>
      )}
      {command.feedback}
      {error && <Alert type="error" title={error} />}
      {command.conflict && <Button onClick={() => void reread()}>读取当前版本后重新确认</Button>}
      <Form
        form={form}
        layout="vertical"
        preserve={false}
        disabled={blocked}
        initialValues={{ ...model, reason: '' }}
        onValuesChange={() => {
          sequence.current++;
          setPreview(undefined);
          setBusy(false);
          setDirty(true);
        }}
      >
        {mode === 'CREATE' && (
          <Form.Item
            name="alias"
            label="模型别名（创建后不可改）"
            rules={[{ required: true, pattern: /^[a-z][a-z0-9-]{0,63}$/ }]}
          >
            <Input maxLength={64} />
          </Form.Item>
        )}
        {(mode === 'CREATE' || mode === 'DISPLAY') && (
          <>
            <Form.Item name="displayName" label="模型名称" rules={[{ required: true, whitespace: true, max: 80 }]}>
              <Input maxLength={80} />
            </Form.Item>
            <Form.Item name="description" label="说明" rules={[{ max: 500 }]}>
              <Input.TextArea maxLength={500} rows={2} />
            </Form.Item>
          </>
        )}
        <Form.Item name="reason" label="原因" rules={[{ required: true, whitespace: true, max: 500 }]}>
          <Input.TextArea maxLength={500} rows={3} />
        </Form.Item>
      </Form>
      {preview && <ImpactSummary preview={preview} />}
    </AiEditorModal>
  );
}
