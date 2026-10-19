import { Alert, Button, Form, Input, Select, Space, Typography } from 'antd';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type {
  AiAccepted,
  ModelView,
  NativeCostField,
  NativeRevisionView,
  SourceFields
} from '@/api/enterprise/aiTypes';
import { createAiNativePrice, getAiModel, listAiNativeRevisions } from '@/api/enterprise/ai';
import { errorText } from '@/api/enterprise/request';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { aiSessionCurrent, denied, useAiAccess } from './access';
import AiEditorModal from './AiEditorModal';
import { useAiCommand } from './useAiCommand';
import { useAiRead } from './useAiRead';

type CostName = NativeCostField['name'];
interface Values {
  reason: string;
  modelRevision: string;
  costCatalogId: string;
  costCatalogVersion: string;
  costCatalogDigest: string;
  rates: Record<CostName, { amount: string; zeroPriceReason?: string }>;
  source: SourceFields;
  effectiveAt: string;
}
const fields: Array<{ name: CostName; label: string }> = [
  { name: 'input_cost_per_token', label: '输入 token' },
  { name: 'output_cost_per_token', label: '输出 token' },
  { name: 'cache_read_input_token_cost', label: '缓存读取 token' }
];
const pricePattern = /^(?:0|[1-9][0-9]{0,19})(?:\.[0-9]{1,18})?$/;
const zero = (value?: string) => !!value && /^0(?:\.0+)?$/.test(value);
const utcRule = {
  validator: async (_: unknown, value: string) => {
    if (!value?.endsWith('Z') || Number.isNaN(Date.parse(value)))
      throw new Error('请输入 UTC 时间，例如 2026-10-16T00:00:00Z');
  }
};
const usable = (revision: NativeRevisionView) =>
  !revision.retiredAt &&
  !revision.missingFields.length &&
  revision.credentialSourceState === 'ACKNOWLEDGED_ADOPTION_UNVERIFIED';

/** Declared CNY candidate input. Acceptance creates an original operation, never an activation or verified cost source. */
export default function NativePriceEditor({
  model,
  onClose,
  onAccepted
}: {
  model: ModelView;
  onClose: () => void;
  onAccepted: (value: AiAccepted) => void;
}) {
  const [form] = Form.useForm<Values>();
  const [currentModel, setCurrentModel] = useState(model);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string>();
  const [page, setPage] = useState(1);
  const [readingModel, setReadingModel] = useState(false);
  const generation = useEnterpriseStore(state => state.generation);
  const initialGeneration = useRef(generation);
  const alive = useRef(true),
    sequence = useRef(0);
  const invalidate = useAiAccess();
  const revisionId = Form.useWatch('modelRevision', form);
  const rates = Form.useWatch('rates', form);
  const revisions = useAiRead(`native-price-mappings:${model.id}:${page}`, () =>
    listAiNativeRevisions(model.id, { page, pageSize: 20 })
  );
  const selected = revisions.data?.items.find(item => item.revision === revisionId);
  const ready = !!selected && usable(selected) && !revisions.error;
  const current = () => alive.current && aiSessionCurrent(initialGeneration.current);
  const command = useAiCommand<AiAccepted>(value => {
    form.resetFields();
    onClose();
    onAccepted(value);
  });
  const close = () => {
    sequence.current++;
    form.resetFields();
    command.reset();
    onClose();
  };
  const closeForSession = useEffectEvent(() => {
    form.resetFields();
    command.reset();
    onClose();
  });
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      sequence.current++;
      form.resetFields();
    };
  }, [form]);
  useEffect(() => {
    if (generation !== initialGeneration.current) closeForSession();
  }, [generation]);
  const fail = (value: unknown) => {
    if (!current()) return;
    if (denied(value)) {
      form.resetFields();
      invalidate();
    } else setError(errorText(value));
  };
  const reread = async () => {
    const attempt = ++sequence.current;
    setReadingModel(true);
    try {
      const value = await getAiModel(model.id);
      if (!current() || attempt !== sequence.current) return;
      setCurrentModel(value);
      command.reset();
      setError(`已读取模型版本 ${value.version}，请核对保留的价格输入后重新确认。`);
    } catch (value) {
      if (attempt === sequence.current) fail(value);
    } finally {
      if (current() && attempt === sequence.current) setReadingModel(false);
    }
  };
  const submit = async () => {
    const values = await form.validateFields();
    if (!current() || !ready || readingModel) return;
    setError(undefined);
    // Capture the complete non-secret payload once; uncertain retries retain original values and command ID.
    const payload = {
      contractVersion: 'LITELLM_NATIVE_V1' as const,
      executionBackend: 'LITELLM_DB_API' as const,
      reason: values.reason.trim(),
      expectedVersion: currentModel.version,
      modelRevision: values.modelRevision,
      currency: 'CNY' as const,
      costCatalogId: values.costCatalogId,
      costCatalogVersion: values.costCatalogVersion,
      costCatalogDigest: values.costCatalogDigest,
      fields: fields.map(({ name }) => ({
        name,
        unit: 'CNY_PER_TOKEN' as const,
        amount: values.rates[name].amount,
        sourceIndex: 0,
        zeroPriceReason: zero(values.rates[name].amount) ? values.rates[name].zeroPriceReason!.trim() : null
      })),
      sourceRefs: [{ ...values.source, sourceUrl: values.source.sourceUrl || null }],
      effectiveAt: values.effectiveAt
    };
    await command.execute(async commandId => {
      try {
        return await createAiNativePrice(model.id, { ...payload, commandId });
      } catch (value) {
        fail(value);
        throw value;
      }
    });
  };
  const blocked = command.busy || !!command.pending;
  return (
    <AiEditorModal
      title="登记 LiteLLM 价格候选"
      width={760}
      dirty={dirty}
      pending={command.pending}
      onClose={close}
      footer={
        <Button
          type="primary"
          loading={command.busy}
          disabled={!ready || blocked || command.conflict || readingModel}
          onClick={() => void submit().catch(() => undefined)}
        >
          保存价格并受理注册
        </Button>
      }
    >
      <Typography.Paragraph>
        {currentModel.displayName} · 模型版本 {currentModel.version}
      </Typography.Paragraph>
      <Alert
        type="info"
        title="保存后创建独立候选和注册操作，模型不会自动启用"
        description="受理后请查看原操作进度。价格依据、实际人民币计费、完整费项和全部服务采用仍需核验。"
      />
      <Alert
        type="warning"
        title="当前可声明输入、输出及缓存读取三项成本"
        description="均按 CNY / token 原文提交，不换算、不补零。其他分层、缓存写入、工具或多模态费项尚不能在此登记，不能用三项声明替代完整成本核验。"
      />
      {command.feedback}
      {error && <Alert type="error" title={error} />}
      {command.conflict && (
        <Button loading={readingModel} onClick={() => void reread()}>
          读取当前模型后重新确认价格
        </Button>
      )}
      {revisions.error && <Alert type="error" title={revisions.error} />}
      <Form
        form={form}
        layout="vertical"
        preserve={false}
        disabled={blocked}
        initialValues={{ reason: '', source: {} }}
        onValuesChange={() => setDirty(true)}
      >
        <Form.Item name="modelRevision" label="固定原生映射版本" rules={[{ required: true }]}>
          <Select
            virtual={false}
            allowClear
            options={(revisions.data?.items ?? []).map(item => ({
              value: item.revision,
              label: `映射 ${item.revision}${usable(item) ? '' : ' · 来源关闭或草稿未齐'}`,
              disabled: !usable(item)
            }))}
          />
        </Form.Item>
        <Space>
          <Button size="small" disabled={blocked || page === 1} onClick={() => setPage(value => value - 1)}>
            映射上一页
          </Button>
          <span>{page}</span>
          <Button
            size="small"
            disabled={blocked || (revisions.data?.items.length ?? 0) < 20}
            onClick={() => setPage(value => value + 1)}
          >
            映射下一页
          </Button>
          <Button size="small" disabled={blocked || revisions.loading} onClick={() => void revisions.refresh()}>
            刷新原生映射来源
          </Button>
        </Space>
        {!revisions.loading && !revisions.error && !revisions.data?.items.some(usable) && (
          <Alert
            type="info"
            title="本页没有可登记价格的原生映射"
            description="请先补齐原生映射，并核对其凭据来源；也可翻页查看。"
          />
        )}
        <Form.Item label="声明币种">
          <Input aria-label="声明币种" value="CNY" readOnly />
        </Form.Item>
        {fields.map(({ name, label }) => (
          <div key={name}>
            <Form.Item
              name={['rates', name, 'amount']}
              label={`${label}成本（CNY / token）`}
              rules={[
                { required: true },
                { pattern: pricePattern, message: '请输入非负十进制原文，最多 20 位整数、18 位小数' }
              ]}
            >
              <Input inputMode="decimal" maxLength={39} placeholder="未知不能按零填写" />
            </Form.Item>
            {zero(rates?.[name]?.amount) && (
              <Form.Item
                name={['rates', name, 'zeroPriceReason']}
                label={`${label}零价依据`}
                preserve={false}
                rules={[{ required: true, whitespace: true, max: 500, message: '请填写零价依据' }]}
              >
                <Input.TextArea rows={2} maxLength={500} />
              </Form.Item>
            )}
          </div>
        ))}
        <Typography.Paragraph>声明的成本目录身份与以下价格依据一并保存，实际目录仍需单独核对。</Typography.Paragraph>
        <Form.Item
          name="costCatalogId"
          label="成本目录标识"
          rules={[
            { required: true },
            { pattern: /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/, message: '请输入成本来源提供的目录标识' }
          ]}
        >
          <Input maxLength={200} />
        </Form.Item>
        <Form.Item
          name="costCatalogVersion"
          label="成本目录版本"
          rules={[
            { required: true },
            { pattern: /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/, message: '请输入成本来源提供的目录版本' }
          ]}
        >
          <Input maxLength={128} />
        </Form.Item>
        <Form.Item
          name="costCatalogDigest"
          label="成本目录内容摘要（SHA256）"
          rules={[{ required: true }, { pattern: /^[a-f0-9]{64}$/, message: '请输入 64 位小写十六进制摘要' }]}
        >
          <Input maxLength={64} />
        </Form.Item>
        <Form.Item
          name={['source', 'title']}
          label="三项成本的共同依据标题"
          rules={[{ required: true, whitespace: true, max: 80 }]}
        >
          <Input maxLength={80} />
        </Form.Item>
        <Form.Item
          name={['source', 'text']}
          label="冻结的价格依据原文"
          rules={[{ required: true, whitespace: true, max: 8000 }]}
        >
          <Input.TextArea maxLength={8000} rows={4} />
        </Form.Item>
        <Form.Item name={['source', 'sourceUrl']} label="价格依据链接" rules={[{ max: 2048 }]}>
          <Input maxLength={2048} placeholder="https://..." />
        </Form.Item>
        <Form.Item name={['source', 'capturedAt']} label="依据采集时间（UTC）" rules={[{ required: true }, utcRule]}>
          <Input placeholder="2026-10-16T00:00:00Z" />
        </Form.Item>
        <Form.Item name="effectiveAt" label="最早可激活时间（UTC）" rules={[{ required: true }, utcRule]}>
          <Input placeholder="2026-10-16T00:00:00Z" />
        </Form.Item>
        <Form.Item name="reason" label="原因" rules={[{ required: true, whitespace: true, max: 500 }]}>
          <Input.TextArea maxLength={500} rows={3} />
        </Form.Item>
      </Form>
    </AiEditorModal>
  );
}
