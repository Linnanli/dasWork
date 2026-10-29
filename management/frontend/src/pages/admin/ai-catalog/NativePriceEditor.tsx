import { Alert, Button, Checkbox, Form, Input, Select, Space, Typography } from 'antd';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type {
  AiAccepted,
  ModelView,
  NativeCostField,
  NativeOffPeakWindow,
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
  offPeakEnabled?: boolean;
  offPeakRates: Values['rates'];
  offPeakWindows: NativeOffPeakWindow[];
  offPeakWeekdayTimezone: 'UTC' | 'Asia/Shanghai';
  offPeakDates?: string[];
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
const hourPattern = /^(?:[01][0-9]|2[0-3]):[0-5][0-9]-(?:[01][0-9]|2[0-3]):[0-5][0-9]$/;
const nativeFields = (rates: Values['rates']): NativeCostField[] =>
  fields.map(({ name }) => ({
    name,
    unit: 'CNY_PER_TOKEN',
    amount: rates[name].amount,
    sourceIndex: 0,
    zeroPriceReason: zero(rates[name].amount) ? rates[name].zeroPriceReason!.trim() : null
  }));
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
  const offPeakEnabled = Form.useWatch('offPeakEnabled', form);
  const offPeakRates = Form.useWatch('offPeakRates', form);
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
      fields: nativeFields(values.rates),
      ...(values.offPeakEnabled
        ? {
            offPeakPricing: {
              fields: nativeFields(values.offPeakRates),
              windows: values.offPeakWindows,
              weekdayTimezone: values.offPeakWeekdayTimezone,
              ...(values.offPeakDates?.length ? { offPeakDates: values.offPeakDates } : {}),
              sourceIndex: 0
            }
          }
        : {}),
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
        title="可登记固定单价和原生分时单价"
        description="均按 CNY / token 原文提交，不换算、不补零。分层、缓存写入、工具或多模态费项尚不能在此登记，仍须核对全部适用费用。"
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
        <Form.Item name="offPeakEnabled" valuePropName="checked">
          <Checkbox>登记分时价格</Checkbox>
        </Form.Item>
        {offPeakEnabled && (
          <>
            <Alert
              type="warning"
              title="时段按 UTC 填写，星期按所选时区判断（周一为 1）"
              description="请按价格依据填写三个分时单价、窗口及适用日期。指定日期全天使用分时价格，需网关支持此规则；不会自动推断节假日或调休。价格及日历依据仍需核验。"
            />
            <Form.Item
              name="offPeakWeekdayTimezone"
              label="分时星期和日期的时区"
              initialValue="UTC"
              preserve={false}
              rules={[{ required: true }]}
            >
              <Select
                virtual={false}
                options={[
                  { value: 'UTC', label: 'UTC' },
                  { value: 'Asia/Shanghai', label: '北京时间（Asia/Shanghai）' }
                ]}
              />
            </Form.Item>
            <Form.Item
              name="offPeakDates"
              label="全天使用分时价格的日期"
              preserve={false}
              extra="可选，按所选时区填写 YYYY-MM-DD；日期依据写入下方冻结原文。"
              rules={[{
                validator: (_, dates?: string[]) => !dates || dates.length <= 366 && dates.every(date =>
                  /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(date) && !date.startsWith('0000') &&
                  !Number.isNaN(Date.parse(date + 'T00:00:00Z')) &&
                  new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) === date)
                  ? Promise.resolve() : Promise.reject(new Error('请填写有效的 YYYY-MM-DD 日期，最多 366 个'))
              }]}
            >
              <Select mode="tags" virtual={false} tokenSeparators={[',', '，', ' ']} />
            </Form.Item>
            {fields.map(({ name, label }) => (
              <div key={`off-peak:${name}`}>
                <Form.Item
                  name={['offPeakRates', name, 'amount']}
                  label={`分时${label}成本（CNY / token）`}
                  preserve={false}
                  rules={[
                    { required: true },
                    { pattern: pricePattern, message: '请输入非负十进制原文，最多 20 位整数、18 位小数' }
                  ]}
                >
                  <Input inputMode="decimal" maxLength={39} placeholder="未知不能按零填写" />
                </Form.Item>
                {zero(offPeakRates?.[name]?.amount) && (
                  <Form.Item
                    name={['offPeakRates', name, 'zeroPriceReason']}
                    label={`分时${label}零价依据`}
                    preserve={false}
                    rules={[{ required: true, whitespace: true, max: 500 }]}
                  >
                    <Input.TextArea rows={2} maxLength={500} />
                  </Form.Item>
                )}
              </div>
            ))}
            <Form.List
              name="offPeakWindows"
              rules={[
                {
                  validator: async (_, windows: NativeOffPeakWindow[] | undefined) => {
                    if (!windows?.length || windows.length > 64) throw new Error('请填写 1 至 64 个分时窗口');
                  }
                }
              ]}
            >
              {(windows, { add, remove }, { errors }) => (
                <>
                  {windows.map(window => (
                    <div key={window.key}>
                      <Form.Item
                        name={[window.name, 'hoursUtc']}
                        label={`分时窗口 ${window.name + 1} 的 UTC 时段`}
                        preserve={false}
                        rules={[
                          { required: true },
                          {
                            validator: async (_, hours: string[] | undefined) => {
                              if (
                                !hours?.length ||
                                hours.length > 64 ||
                                new Set(hours).size !== hours.length ||
                                hours.some(hour => !hourPattern.test(hour))
                              )
                                throw new Error('请输入不重复的 HH:mm-HH:mm UTC 时段');
                            }
                          }
                        ]}
                      >
                        <Select
                          mode="tags"
                          virtual={false}
                          tokenSeparators={[',']}
                          placeholder="例如 00:00-06:00，回车确认"
                        />
                      </Form.Item>
                      <Form.Item
                        name={[window.name, 'weekdays']}
                        label={`分时窗口 ${window.name + 1} 的星期`}
                        preserve={false}
                        rules={[{ required: true, type: 'array', min: 1, max: 7 }]}
                      >
                        <Select
                          mode="multiple"
                          virtual={false}
                          options={['周一', '周二', '周三', '周四', '周五', '周六', '周日'].map((day, index) => ({
                            value: index + 1,
                            label: `${day}（${index + 1}）`
                          }))}
                        />
                      </Form.Item>
                      <Button onClick={() => remove(window.name)}>删除分时窗口 {window.name + 1}</Button>
                    </div>
                  ))}
                  <Form.ErrorList errors={errors} />
                  <Button disabled={windows.length >= 64} onClick={() => add({ hoursUtc: [], weekdays: [] })}>
                    添加分时窗口
                  </Button>
                </>
              )}
            </Form.List>
          </>
        )}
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
          label="成本及分时窗口的共同依据标题"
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
