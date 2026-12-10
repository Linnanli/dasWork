import { Alert, Button, Form, Input, Select, Space, Typography } from 'antd';
import type { NativePriceChange, NativePricingSchema } from '@/api/enterprise/aiTypes';

export const commonPriceFields = [
  ['input_cost_per_token', '输入', 'CNY_PER_MILLION_TOKENS'],
  ['output_cost_per_token', '输出', 'CNY_PER_MILLION_TOKENS'],
  ['cache_read_input_token_cost', '缓存读取', 'CNY_PER_MILLION_TOKENS'],
  ['cache_creation_input_token_cost', '缓存写入', 'CNY_PER_MILLION_TOKENS'],
  ['input_cost_per_second', '按秒输入', 'CNY_PER_SECOND'],
  ['output_cost_per_second', '按秒输出', 'CNY_PER_SECOND']
] as const;
export interface PriceValues {
  rates?: Record<string, { action?: NativePriceChange['action']; amount?: string }>;
  advanced?: Array<{ name: string; action: 'SET' | 'CLEAR'; value?: string }>;
  priceSource: string;
  offPeak?: {
    action?: 'KEEP' | 'SET';
    timezone?: 'UTC' | 'Asia/Shanghai';
    dates?: string[];
    windows?: Array<{ hoursUtc: string[]; weekdays: number[] }>;
    rates?: Record<string, string>;
  };
}
const amountPattern = /^(?:0|[1-9][0-9]{0,31})(?:\.[0-9]{1,24})?$/;
const hourPattern = /^(?:[01][0-9]|2[0-3]):[0-5][0-9]-(?:[01][0-9]|2[0-3]):[0-5][0-9]$/;
const offPeakFields = [
  ...commonPriceFields.slice(0, 4).map(([name, label]) => [name, label]),
  ['output_cost_per_reasoning_token', '推理输出']
] as const;
/** Unit display only; do not round native values through a JavaScript number. */
export function millionTokenDisplay(value: unknown): string {
  if (typeof value !== 'string' || !/^[0-9]+(?:\.[0-9]+)?$/.test(value)) return '未设置（回退待核验）';
  const [whole, fraction = ''] = value.split('.');
  const digits = whole + fraction.padEnd(6, '0');
  const point = whole.length + 6;
  const integer = digits.slice(0, point).replace(/^0+(?=\d)/, '');
  const tail = digits.slice(point).replace(/0+$/, '');
  return integer + (tail ? '.' + tail : '');
}
/** Keep decimal input textual. Java owns the sole million-token conversion. */
export function nativePriceChanges(values: PriceValues): Record<string, NativePriceChange> {
  const result: Record<string, NativePriceChange> = {};
  for (const [name, , unit] of commonPriceFields) {
    const row = values.rates?.[name];
    const action = row?.action ?? 'KEEP';
    if (action === 'SET') {
      if (!row?.amount || !amountPattern.test(row.amount)) throw new Error('请输入非负十进制价格，零价请明确填 0');
      result[name] = { action, unit, amount: row.amount };
    } else result[name] = { action };
  }
  for (const field of values.advanced ?? []) {
    if (field.name === 'off_peak_pricing') throw new Error('分时价格请使用时窗表单');
    if (!field.name || field.name in result) throw new Error('同一价格字段只能提交一次');
    if (field.action === 'CLEAR') result[field.name] = { action: 'CLEAR' };
    else {
      if (!field.value?.trim()) throw new Error('请填写高级价格值');
      let value: unknown;
      try {
        value = JSON.parse(field.value);
      } catch {
        throw new Error('高级价格值必须为有效 JSON；金额请用十进制字符串');
      }
      const check = (item: unknown): void => {
        if (typeof item === 'number' && !Number.isSafeInteger(item))
          throw new Error('高级配置的金额请使用十进制字符串，避免浏览器精度损失');
        if (Array.isArray(item)) item.forEach(check);
        else if (item && typeof item === 'object') Object.values(item).forEach(check);
      };
      check(value);
      result[field.name] = { action: 'SET', unit: 'NATIVE', value };
    }
  }
  const offPeak = values.offPeak;
  if (offPeak?.action === 'SET') {
    const rates: Record<string, string> = {};
    for (const [name] of offPeakFields) {
      const amount = offPeak.rates?.[name];
      if (amount === undefined || amount === '') continue;
      if (!amountPattern.test(amount)) throw new Error('分时价格请输入非负十进制价格');
      rates[name] = amount;
    }
    if (!Object.keys(rates).length || !offPeak.windows?.length) throw new Error('分时价格需要明确费项和时窗');
    result.off_peak_pricing = {
      action: 'SET',
      unit: 'NATIVE',
      value: {
        ...rates,
        weekday_timezone: offPeak.timezone ?? 'UTC',
        windows: offPeak.windows.map(window => ({ hours_utc: window.hoursUtc, weekdays: window.weekdays })),
        ...(offPeak.dates?.length ? { off_peak_dates: offPeak.dates } : {})
      }
    };
  }
  return result;
}

export default function NativeModelPriceFields({ schema, draft }: { schema: NativePricingSchema; draft?: number }) {
  const path = (...fields: string[]) => draft === undefined ? fields : [draft, ...fields];
  const absolute = (...fields: string[]) => draft === undefined ? fields : ['drafts', draft, ...fields];
  return (
    <>
      <Typography.Title level={5}>人民币价格</Typography.Title>
      <Alert
        type="info"
        title="空白或未修改保留原覆盖值，首次保存时不设置覆盖值。零价、清空和继承分别提交。"
        description="普通 token 价格使用人民币/百万 token；按秒使用人民币/秒。高级字段保持原生单位。读回配置不能证明实际费用币种。"
      />
      {commonPriceFields.map(([name, label, unit]) => (
        <Form.Item key={name} label={`${label}（${unit === 'CNY_PER_SECOND' ? '人民币/秒' : '人民币/百万 token'}）`}>
          <Space wrap>
            <Form.Item name={path('rates', name, 'action')} initialValue="KEEP" noStyle>
              <Select
                aria-label={`${label}价格操作`}
                style={{ width: 160 }}
                virtual={false}
                options={[
                  { value: 'KEEP', label: '未修改 / 未设置' },
                  { value: 'SET', label: '设置明确价格' },
                  ...(schema.clearableFields.includes(name) ? [{ value: 'CLEAR', label: '清空覆盖值' }] : []),
                  ...(name === 'cache_read_input_token_cost'
                    ? [{ value: 'INHERIT_INPUT', label: '继承明确输入价' }]
                    : [])
                ]}
              />
            </Form.Item>
            <Form.Item
              noStyle
              shouldUpdate
            >
              {({ getFieldValue }) =>
                getFieldValue(absolute('rates', name, 'action')) === 'SET' && (
                  <Form.Item
                    name={path('rates', name, 'amount')}
                    noStyle
                    rules={[{ required: true, pattern: amountPattern, message: '请输入非负十进制价格' }]}
                  >
                    <Input
                      aria-label={`${label}价格金额`}
                      maxLength={58}
                      placeholder="例如 2 或 0"
                      style={{ width: 200 }}
                    />
                  </Form.Item>
                )
              }
            </Form.Item>
          </Space>
        </Form.Item>
      ))}
      <Form.List name={path('advanced')}>
        {(fields, { add, remove }) => (
          <>
            {fields.map(field => (
              <Space key={field.key} align="start" wrap>
                <Form.Item name={[field.name, 'name']} label="高级原生费项" rules={[{ required: true }]}>
                  <Select
                    virtual={false}
                    showSearch
                    style={{ width: 310 }}
                    options={schema.fields
                      .filter(
                        name => name !== 'off_peak_pricing' && !commonPriceFields.some(([common]) => common === name)
                      )
                      .map(value => ({ value, label: value }))}
                  />
                </Form.Item>
                <Form.Item
                  name={[field.name, 'action']}
                  label="高级操作"
                  initialValue="SET"
                  rules={[{ required: true }]}
                >
                  <Select
                    virtual={false}
                    style={{ width: 130 }}
                    options={[
                      { value: 'SET', label: '设置原生值' },
                      { value: 'CLEAR', label: '清空（限支持字段）' }
                    ]}
                  />
                </Form.Item>
                <Form.Item name={[field.name, 'value']} label="原生单位 JSON 值（金额用字符串）">
                  <Input.TextArea
                    rows={3}
                    maxLength={20000}
                    style={{ width: 350 }}
                    placeholder={'例如 "0.000004"；阶梯/分时结构由服务端固定字段清单校验'}
                  />
                </Form.Item>
                <Button onClick={() => remove(field.name)}>移除此项编辑</Button>
              </Space>
            ))}
            <Button onClick={() => add({ action: 'SET' })}>添加高级价格字段</Button>
          </>
        )}
      </Form.List>
      <Form.Item name={path('offPeak', 'action')} label="分时价格" initialValue="KEEP">
        <Select
          aria-label="分时价格操作"
          virtual={false}
          options={[
            { value: 'KEEP', label: '保留 / 未设置' },
            { value: 'SET', label: '设置时窗与价格' }
          ]}
        />
      </Form.Item>
      <Form.Item noStyle shouldUpdate>
        {({ getFieldValue }) =>
          getFieldValue(absolute('offPeak', 'action')) === 'SET' && (
            <>
              <Alert
                type="info"
                title="小时按 UTC，星期按所选时区判断（周一为 1）"
                description="以下分时单价使用人民币/token 原生单位，留空的费项按原生规则回退。显式日期为项目扩展，需目标运行时支持；不会推断节假日。"
              />
              <Form.Item
                name={path('offPeak', 'timezone')}
                label="分时星期和日期的时区"
                initialValue="UTC"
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
                name={path('offPeak', 'dates')}
                label="全天使用分时价格的日期（项目扩展）"
                extra={
                  schema.offPeakDatesSupported
                    ? '指定日期全天使用分时价格。'
                    : '当前网关仅按时段和星期计价。历史指定日期仍可查看。'
                }
                rules={[
                  {
                    validator: async (_, dates?: string[]) => {
                      if (
                        dates &&
                        (dates.length > 366 ||
                          dates.some(
                            date =>
                              !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(date) ||
                              Number.isNaN(Date.parse(date + 'T00:00:00Z')) ||
                              new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) !== date
                          ))
                      )
                        throw new Error('请填写有效 YYYY-MM-DD 日期，最多 366 个');
                    }
                  }
                ]}
              >
                <Select
                  disabled={!schema.offPeakDatesSupported}
                  mode="tags"
                  virtual={false}
                  tokenSeparators={[',', '，', ' ']}
                />
              </Form.Item>
              {offPeakFields.map(([name, label]) => (
                <Form.Item
                  key={name}
                  name={path('offPeak', 'rates', name)}
                  label={`分时${label}（人民币/token）`}
                  rules={[{ pattern: amountPattern, message: '请输入非负十进制价格' }]}
                >
                  <Input maxLength={58} placeholder="留空采用原生回退；零价填 0" />
                </Form.Item>
              ))}
              <Form.List
                name={path('offPeak', 'windows')}
                rules={[
                  {
                    validator: async (_, windows?: unknown[]) => {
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
                          rules={[
                            {
                              validator: async (_, hours?: string[]) => {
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
          )
        }
      </Form.Item>
      <Form.Item
        name="priceSource"
        label="人民币价格来源及适用范围"
        rules={[{ required: true, whitespace: true, max: 2000 }]}
      >
        <Input.TextArea
          rows={3}
          maxLength={2000}
          placeholder="填写实际接入模型的报价来源；缺省回退费项的人民币依据需另行核验"
        />
      </Form.Item>
    </>
  );
}
