import { Alert, Button, Form, Input, Radio, Select, Space, Typography } from 'antd';
import { useRef, useState } from 'react';
import type { GrantFields, GrantPreview, GrantView } from '@/api/enterprise/aiTypes';
import { getAiGrant, listAiModels, previewAiGrant, saveAiGrant } from '@/api/enterprise/ai';
import { errorText } from '@/api/enterprise/request';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { aiSessionCurrent, denied, useAiAccess } from './access';
import AiEditorModal from './AiEditorModal';
import ImpactSummary from './ImpactSummary';
import { useAiCommand } from './useAiCommand';
import { useAiRead } from './useAiRead';

interface Values extends GrantFields {
  reason: string;
}
export default function GrantEditor({
  grant,
  subjectLabel,
  onClose,
  onSaved
}: {
  grant: GrantView;
  subjectLabel: string;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const [form] = Form.useForm<Values>();
  const [current, setCurrent] = useState(grant);
  const [dirty, setDirty] = useState(false);
  const [preview, setPreview] = useState<GrantPreview>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const sessionGeneration = useEnterpriseStore(state => state.generation);
  const generation = useRef(sessionGeneration);
  const sequence = useRef(0);
  const invalidate = useAiAccess();
  const allowMode = Form.useWatch('allowMode', form);
  const models = useAiRead('grant-options:' + search, () => listAiModels({ search, pageSize: 100 }));
  const known = new Map((models.data?.items ?? []).map(item => [item.id, item]));
  const options = [...new Set([...known.keys(), ...current.allowModelIds, ...current.denyModelIds])].map(id => {
    const item = known.get(id);
    return {
      value: id,
      label: `${item?.displayName ?? '已存模型'} · ${id}${!item?.enabled ? '（未启用或尚无资格）' : ''}`
    };
  });
  const command = useAiCommand<GrantView>(async () => {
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
    if (denied(failure)) {
      form.resetFields();
      invalidate();
    } else if (aiSessionCurrent(generation.current)) setError(errorText(failure));
  };
  const fields = (values: Values): GrantFields => ({
    allowMode: values.allowMode,
    allowModelIds: values.allowMode === 'INHERIT' ? [] : (values.allowModelIds ?? []),
    denyModelIds: values.denyModelIds ?? []
  });
  const prepare = async () => {
    const values = await form.validateFields();
    if (!aiSessionCurrent(generation.current)) return;
    const attempt = ++sequence.current;
    setBusy(true);
    setError(undefined);
    setPreview(undefined);
    try {
      const result = await previewAiGrant({
        ...fields(values),
        subjectType: current.subjectType,
        subjectId: current.subjectId,
        expectedVersion: current.version
      });
      if (attempt === sequence.current && aiSessionCurrent(generation.current)) setPreview(result);
    } catch (failure) {
      failed(failure);
    } finally {
      if (attempt === sequence.current && aiSessionCurrent(generation.current)) setBusy(false);
    }
  };
  const reread = async () => {
    const attempt = ++sequence.current;
    try {
      const result = await getAiGrant(current.subjectType, current.subjectId);
      if (attempt !== sequence.current || !aiSessionCurrent(generation.current)) return;
      setCurrent(result);
      setPreview(undefined);
      command.reset();
      setError(`已读取版本 ${result.version}、组织版本 ${result.organizationVersion}；保留输入，请重新预览。`);
    } catch (failure) {
      failed(failure);
    }
  };
  const submit = async () => {
    const values = await form.validateFields();
    if (!aiSessionCurrent(generation.current)) return;
    if (!preview || preview.blockedReasons.length || Date.parse(preview.expiresAt) <= Date.now()) {
      setError('请先取得有效的授权影响预览。');
      return;
    }
    setError(undefined);
    await command.execute(commandId =>
      saveAiGrant(current.subjectType, current.subjectId, {
        ...fields(values),
        commandId,
        reason: values.reason.trim(),
        expectedVersion: current.version,
        previewId: preview.previewId
      })
    );
  };
  return (
    <AiEditorModal
      title="编辑模型授权"
      width={760}
      dirty={dirty}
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
            确认保存
          </Button>
        </Space>
      }
    >
      <Typography.Paragraph>
        {subjectLabel} · 授权版本 {current.version} · 组织版本 {current.organizationVersion} · policyEpoch{' '}
        {current.policyEpoch}
      </Typography.Paragraph>
      <Alert
        type="info"
        title="每层允许范围取交集，任何层拒绝均优先"
        description="企业必须显式配置，空集表示没有权限。当前尚无在线资格，新增允许项禁选；已存失效项保留，您仍可移除它们或增加拒绝。"
      />
      {command.feedback}
      {error && <Alert type="error" title={error} />}
      {command.conflict && <Button onClick={() => void reread()}>读取当前版本后重新确认</Button>}
      <Form
        form={form}
        layout="vertical"
        preserve={false}
        disabled={command.busy || !!command.pending}
        initialValues={{ ...grant, reason: '' }}
        onValuesChange={changed => {
          sequence.current++;
          setPreview(undefined);
          setBusy(false);
          setDirty(true);
          if (changed.allowMode === 'INHERIT') form.setFieldsValue({ allowModelIds: [] });
        }}
      >
        <Form.Item name="allowMode" label="允许方式" rules={[{ required: true }]}>
          <Radio.Group
            options={[
              { value: 'EXPLICIT', label: '显式允许' },
              { value: 'INHERIT', label: '继承上层', disabled: current.subjectType === 'ENTERPRISE' }
            ]}
          />
        </Form.Item>
        {allowMode !== 'INHERIT' && (
          <Form.Item name="allowModelIds" label="显式允许模型" extra="空集即无权限。未启用或无资格的新增项不能加入。">
            <Select
              virtual={false}
              mode="multiple"
              showSearch
              filterOption={false}
              onSearch={value => setSearch(value.trim().slice(0, 128))}
              options={options.map(option => ({ ...option, disabled: !current.allowModelIds.includes(option.value) }))}
            />
          </Form.Item>
        )}
        <Form.Item
          name="denyModelIds"
          label="显式拒绝模型"
          dependencies={['allowModelIds']}
          rules={[
            {
              validator: async (_, values: string[]) => {
                const allow = form.getFieldValue('allowModelIds') ?? [];
                if ((values ?? []).some(id => allow.includes(id))) throw new Error('同一模型不能同时允许和拒绝');
              }
            }
          ]}
        >
          <Select
            virtual={false}
            mode="multiple"
            showSearch
            filterOption={false}
            onSearch={value => setSearch(value.trim().slice(0, 128))}
            options={options}
          />
        </Form.Item>
        <Form.Item name="reason" label="原因" rules={[{ required: true, whitespace: true, max: 500 }]}>
          <Input.TextArea maxLength={500} rows={3} />
        </Form.Item>
      </Form>
      {preview && (
        <>
          <ImpactSummary preview={preview} />
          <Typography.Paragraph>
            有效模型：保存前 {preview.before.effectiveModelIds.length} 个 → 保存后{' '}
            {preview.after.effectiveModelIds.length} 个
          </Typography.Paragraph>
          <Typography.Paragraph>
            上层版本：
            {preview.versions.ancestors
              .map(item => `${item.subjectType}/${item.subjectId} v${item.version}`)
              .join('；') || '企业外层，无上层授权'}
          </Typography.Paragraph>
        </>
      )}
    </AiEditorModal>
  );
}
