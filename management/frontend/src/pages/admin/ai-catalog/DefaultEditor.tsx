import { Alert, Button, Form, Input, Pagination, Radio, Select, Space, Typography } from 'antd';
import { useEffect, useRef, useState } from 'react';
import type { DefaultModelView, ImpactPreview } from '@/api/enterprise/aiTypes';
import { getAiDefaultModel, listAiModels, previewAiImpact, saveAiDefaultModel } from '@/api/enterprise/ai';
import { errorText } from '@/api/enterprise/request';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { aiSessionCurrent, denied, useAiAccess } from './access';
import AiEditorModal from './AiEditorModal';
import ImpactSummary from './ImpactSummary';
import { useAiCommand } from './useAiCommand';
import { useAiRead } from './useAiRead';

interface DefaultFields {
  action: 'SET' | 'CLEAR';
  modelId?: string;
  reason: string;
}

export default function DefaultEditor({
  value,
  onClose,
  onSaved
}: {
  value: DefaultModelView;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const [form] = Form.useForm<DefaultFields>();
  const action = Form.useWatch('action', form) ?? 'SET';
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<{ value: string; label: string }>();
  const [current, setCurrent] = useState(value);
  const [preview, setPreview] = useState<ImpactPreview>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const sessionGeneration = useEnterpriseStore(state => state.generation);
  const generation = useRef(sessionGeneration);
  const sequence = useRef(0);
  useEffect(() => {
    if (!preview) return;
    const timer = setTimeout(() => setPreview(undefined), Math.max(0, Date.parse(preview.expiresAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [preview]);
  const invalidate = useAiAccess();
  const models = useAiRead(`default-models:${search}:${page}`, () =>
    listAiModels({ search, enabled: true, page, pageSize: 20 })
  );
  const options = (models.data?.items ?? []).map(model => ({
    value: model.id,
    label: `${model.displayName} · ${model.alias} · ${model.id}${model.active ? '' : '（尚无活动映射）'}`,
    disabled: !model.enabled || !model.active
  }));
  if (selected && !options.some(option => option.value === selected.value))
    options.unshift({ ...selected, disabled: false });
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
    const values = await form.validateFields();
    const modelId = values.action === 'SET' ? values.modelId! : null;
    const attempt = ++sequence.current;
    setBusy(true);
    setPreview(undefined);
    setError(undefined);
    try {
      const result = await previewAiImpact({
        action: 'DEFAULT_SET',
        targetId: '1',
        expectedVersion: current.version,
        proposed: { modelId }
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
      await models.refresh();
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
        modelId: values.action === 'SET' ? values.modelId! : null
      })
    );
  };
  return (
    <AiEditorModal
      title="设置企业默认模型"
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
            disabled={busy || command.conflict || !!command.pending || !preview || !!preview.blockedReasons.length}
            onClick={() => void submit().catch(() => undefined)}
          >
            {action === 'SET' ? '确认设置默认' : '确认清除默认'}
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
        description="后台将在预览和提交时核验所选活动模型的业务资格。默认仅影响模型选择，各员工仍须具备使用权限；清除后不会自动选择其他模型。"
      />
      {models.error && (
        <Alert
          type="warning"
          title="可选模型读取失败"
          description="请刷新模型列表。已选模型仍须重新通过后台预览和提交核验。"
        />
      )}
      {command.feedback}
      {error && <Alert type="error" title={error} />}
      {command.conflict && <Button onClick={() => void reread()}>读取当前版本后重新确认</Button>}
      <Form
        form={form}
        layout="vertical"
        initialValues={{ action: 'SET' }}
        disabled={busy || command.busy || !!command.pending}
        onValuesChange={() => {
          sequence.current++;
          setPreview(undefined);
          setBusy(false);
        }}
      >
        <Form.Item name="action" label="默认模型操作">
          <Radio.Group
            options={[
              { value: 'SET', label: '设置默认模型' },
              { value: 'CLEAR', label: '清除默认模型' }
            ]}
          />
        </Form.Item>
        {action === 'SET' && (
          <>
            <Form.Item label="搜索活动模型">
              <Input.Search
                aria-label="搜索活动模型"
                placeholder="模型名称或别名"
                maxLength={128}
                enterButton="搜索"
                onSearch={value => {
                  setSearch(value.trim());
                  setPage(1);
                }}
              />
            </Form.Item>
            <Form.Item name="modelId" label="企业默认模型" rules={[{ required: true, message: '请选择活动模型' }]}>
              <Select
                virtual={false}
                aria-label="企业默认模型"
                placeholder="请选择已启用且有活动映射的模型"
                loading={models.loading}
                options={options}
                onChange={value => {
                  const option = options.find(item => item.value === value);
                  setSelected(option ? { value: option.value, label: option.label } : undefined);
                }}
              />
            </Form.Item>
            <Pagination
              size="small"
              current={page}
              pageSize={20}
              total={models.data?.total ?? 0}
              showSizeChanger={false}
              disabled={busy || command.busy || !!command.pending}
              onChange={setPage}
            />
            <Button disabled={busy || command.busy || !!command.pending} onClick={() => void models.refresh()}>
              刷新模型列表
            </Button>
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
