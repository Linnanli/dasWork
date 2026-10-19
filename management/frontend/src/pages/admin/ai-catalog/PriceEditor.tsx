import { Alert, Button, Form, Input, Radio, Select, Space, Typography } from 'antd';
import { useRef, useState } from 'react';
import type { AiCapabilities, ModelView, PriceFields, SourceFields } from '@/api/enterprise/aiTypes';
import { createAiPrice, getAiModel, listAiRevisions } from '@/api/enterprise/ai';
import { errorText } from '@/api/enterprise/request';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { aiSessionCurrent, denied, useAiAccess } from './access';
import AiEditorModal from './AiEditorModal';
import { priceCodes } from './labels';
import { useAiCommand } from './useAiCommand';
import { useAiRead } from './useAiRead';

interface Values extends PriceFields {
  reason: string;
  source: SourceFields;
}
const pricePattern = /^(?:0|[1-9][0-9]{0,19})(?:\.[0-9]{1,18})?$/;
const utcRule = {
  validator: async (_: unknown, value: string) => {
    if (!value?.endsWith('Z') || Number.isNaN(Date.parse(value)))
      throw new Error('请输入 UTC 时间，例如 2026-10-11T00:00:00Z');
  }
};
export default function PriceEditor({
  model,
  capabilities,
  modelRevision,
  onClose,
  onSaved
}: {
  model: ModelView;
  capabilities: AiCapabilities;
  modelRevision?: string;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const [form] = Form.useForm<Values>();
  const [current, setCurrent] = useState(model);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string>();
  const [page, setPage] = useState(1);
  const sessionGeneration = useEnterpriseStore(state => state.generation);
  const generation = useRef(sessionGeneration);
  const invalidate = useAiAccess();
  const revisions = useAiRead(`price-revisions:${model.id}:${page}`, () =>
    listAiRevisions(model.id, { page, pageSize: 20 })
  );
  const profileId = Form.useWatch('upperBoundProfileId', form);
  const profile = capabilities.pricingProfiles.find(item => item.id === profileId) ?? capabilities.pricingProfiles[0];
  const command = useAiCommand<unknown>(async () => {
    form.resetFields();
    await onSaved();
    onClose();
  });
  const close = () => {
    form.resetFields();
    command.reset();
    onClose();
  };
  const failed = (failure: unknown) => {
    if (denied(failure)) {
      form.resetFields();
      invalidate();
    } else if (aiSessionCurrent(generation.current)) setError(errorText(failure));
  };
  const reread = async () => {
    try {
      const value = await getAiModel(model.id);
      if (!aiSessionCurrent(generation.current)) return;
      setCurrent(value);
      command.reset();
      setError(`已读取模型版本 ${value.version}。保留价格输入，请重新确认。`);
    } catch (failure) {
      failed(failure);
    }
  };
  const submit = async () => {
    const values = await form.validateFields();
    if (!aiSessionCurrent(generation.current) || !profile) return;
    setError(undefined);
    await command.execute(async commandId => {
      try {
        return await createAiPrice(model.id, {
          commandId,
          reason: values.reason.trim(),
          expectedVersion: current.version,
          modelRevision: values.modelRevision,
          currency: values.currency,
          effectiveAt: values.effectiveAt,
          upperBoundProfileId: values.upperBoundProfileId || null,
          upperBoundProfileVersion: values.upperBoundProfileId ? profile.version : null,
          roundingProfile: profile.roundingProfile,
          items: profile.itemCodes.map((code, index) => ({
            code,
            unit: profile.unit,
            unitSize: profile.unitSize,
            applicability: values.items[index].applicability,
            ...(values.items[index].applicability === 'APPLICABLE'
              ? { unitPrice: values.items[index].unitPrice }
              : { notApplicableReason: values.items[index].notApplicableReason })
          })),
          sourceRefs: [{ ...values.source, sourceUrl: values.source.sourceUrl || null }]
        });
      } catch (failure) {
        failed(failure);
        throw failure;
      }
    });
  };
  return (
    <AiEditorModal
      title="追加不可变价格"
      width={720}
      dirty={dirty}
      pending={command.pending}
      onClose={close}
      footer={
        <Button
          type="primary"
          loading={command.busy}
          disabled={command.conflict || !!command.pending || !profile}
          onClick={() => void submit().catch(() => undefined)}
        >
          保存为新价格
        </Button>
      }
    >
      <Typography.Paragraph>
        {current.displayName} · 模型版本 {current.version}
      </Typography.Paragraph>
      <Alert
        type="info"
        title="单价按十进制原文保存；价格不会自动生效"
        description="最多 20 位整数、18 位小数。来源和计费上界不完整会标记草稿；未来生效时间不会自动切换映射。"
      />
      {command.feedback}
      {error && <Alert type="error" title={error} />}
      {command.conflict && <Button onClick={() => void reread()}>读取当前版本后重新确认</Button>}
      <Form
        form={form}
        layout="vertical"
        preserve={false}
        disabled={command.busy || !!command.pending}
        onValuesChange={() => setDirty(true)}
        initialValues={{
          modelRevision,
          reason: '',
          items: profile?.itemCodes.map(code => ({ code, applicability: 'APPLICABLE' })),
          source: {}
        }}
      >
        <Form.Item name="modelRevision" label="固定映射版本" rules={[{ required: true }]}>
          <Select
            virtual={false}
            options={(revisions.data?.items ?? []).map(item => ({
              value: item.revision,
              label: `映射 ${item.revision}`,
              disabled: !!item.retiredAt
            }))}
          />
        </Form.Item>
        <Space>
          <Button size="small" disabled={page === 1} onClick={() => setPage(value => value - 1)}>
            映射上一页
          </Button>
          <span>{page}</span>
          <Button
            size="small"
            disabled={(revisions.data?.items.length ?? 0) < 20}
            onClick={() => setPage(value => value + 1)}
          >
            映射下一页
          </Button>
        </Space>
        <Form.Item name="currency" label="币种" rules={[{ required: true }]}>
          <Select
            virtual={false}
            options={['CNY', 'USD', 'EUR', 'GBP', 'JPY'].map(value => ({ value, label: value }))}
          />
        </Form.Item>
        {profile?.itemCodes.map((code, index) => (
          <div key={code}>
            <Typography.Text strong>
              {priceCodes[code] ?? code} · 每 {profile.unitSize.toLocaleString()} token
            </Typography.Text>
            <Form.Item
              name={['items', index, 'applicability']}
              label={`${priceCodes[code] ?? code}适用性`}
              rules={[{ required: true }]}
            >
              <Radio.Group
                options={[
                  { value: 'APPLICABLE', label: '适用' },
                  { value: 'NOT_APPLICABLE', label: '不适用' }
                ]}
              />
            </Form.Item>
            <Form.Item
              noStyle
              shouldUpdate={(before, after) =>
                before.items?.[index]?.applicability !== after.items?.[index]?.applicability
              }
            >
              {({ getFieldValue }) =>
                getFieldValue(['items', index, 'applicability']) === 'NOT_APPLICABLE' ? (
                  <Form.Item
                    name={['items', index, 'notApplicableReason']}
                    label={`${priceCodes[code] ?? code}不适用依据`}
                    preserve={false}
                    rules={[{ required: true, whitespace: true, max: 8000 }]}
                  >
                    <Input.TextArea maxLength={8000} rows={2} />
                  </Form.Item>
                ) : (
                  <Form.Item
                    name={['items', index, 'unitPrice']}
                    label={`${priceCodes[code] ?? code}单价`}
                    preserve={false}
                    rules={[
                      { required: true },
                      { pattern: pricePattern, message: '请输入非负十进制单价，最多 20 位整数、18 位小数' }
                    ]}
                  >
                    <Input inputMode="decimal" maxLength={39} placeholder="单价初始为空" />
                  </Form.Item>
                )
              }
            </Form.Item>
          </div>
        ))}
        <Form.Item name="upperBoundProfileId" label="计费上界规则" extra="可暂空保存草稿，未配置上界不能正式准入。">
          <Select
            virtual={false}
            allowClear
            options={capabilities.pricingProfiles.map(item => ({
              value: item.id,
              label: `${item.id} · 版本 ${item.version}`
            }))}
          />
        </Form.Item>
        <Form.Item name="effectiveAt" label="最早可激活时间（UTC）" rules={[{ required: true }, utcRule]}>
          <Input placeholder="2026-10-11T00:00:00Z" />
        </Form.Item>
        <Form.Item
          name={['source', 'title']}
          label="价格来源标题"
          rules={[{ required: true, whitespace: true, max: 80 }]}
        >
          <Input maxLength={80} />
        </Form.Item>
        <Form.Item
          name={['source', 'text']}
          label="冻结的价格依据"
          rules={[{ required: true, whitespace: true, max: 8000 }]}
        >
          <Input.TextArea maxLength={8000} rows={4} />
        </Form.Item>
        <Form.Item name={['source', 'sourceUrl']} label="来源链接" rules={[{ max: 2048 }]}>
          <Input placeholder="https://..." maxLength={2048} />
        </Form.Item>
        <Form.Item name={['source', 'capturedAt']} label="来源采集时间（UTC）" rules={[{ required: true }, utcRule]}>
          <Input placeholder="2026-10-11T00:00:00Z" />
        </Form.Item>
        <Form.Item name="reason" label="原因" rules={[{ required: true, whitespace: true, max: 500 }]}>
          <Input.TextArea maxLength={500} rows={3} />
        </Form.Item>
      </Form>
    </AiEditorModal>
  );
}
