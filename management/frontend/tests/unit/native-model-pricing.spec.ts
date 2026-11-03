import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
function pricingModule() {
  const exports = {} as {
    nativePriceChanges(values: Record<string, unknown>): Record<string, any>;
    millionTokenDisplay(value: unknown): string;
  };
  const compiled = ts.transpileModule(
    readFileSync(new URL('../../src/pages/admin/ai-catalog/NativeModelPriceFields.tsx', import.meta.url), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }
  ).outputText;
  runInNewContext(compiled, { exports, require: () => ({}) });
  return exports;
}
const changes = (values: Record<string, unknown>) => pricingModule().nativePriceChanges(values);
test('回读金额换算展示保持十进制，不把缺省值显示为零', () => {
  const { millionTokenDisplay } = pricingModule();
  expect(millionTokenDisplay('0.000002')).toBe('2');
  expect(millionTokenDisplay('0.000002000000000001')).toBe('2.000000000001');
  expect(millionTokenDisplay('0')).toBe('0');
  expect(millionTokenDisplay(undefined)).toBe('未设置（回退待核验）');
});
test('百万 token 金额保持原文交给 Java，零、清空、继承和未修改分别提交', () => {
  const value = changes({
    priceSource: '人工报价',
    rates: {
      input_cost_per_token: { action: 'SET', amount: '2.000000000001' },
      output_cost_per_token: { action: 'SET', amount: '0' },
      cache_read_input_token_cost: { action: 'INHERIT_INPUT' },
      cache_creation_input_token_cost: { action: 'CLEAR' },
      input_cost_per_second: { action: 'SET', amount: '0.25' }
    }
  });
  expect(value.input_cost_per_token).toEqual({
    action: 'SET',
    unit: 'CNY_PER_MILLION_TOKENS',
    amount: '2.000000000001'
  });
  expect(value.output_cost_per_token.amount).toBe('0');
  expect(value.cache_read_input_token_cost).toEqual({ action: 'INHERIT_INPUT' });
  expect(value.cache_creation_input_token_cost).toEqual({ action: 'CLEAR' });
  expect(value.output_cost_per_second).toEqual({ action: 'KEEP' });
  expect(value.input_cost_per_second).toEqual({ action: 'SET', unit: 'CNY_PER_SECOND', amount: '0.25' });
});
test('高级字段保留原生单位、金额字符串和结构；同字段重复和浮点金额拒绝', () => {
  const value = changes({
    priceSource: '报价',
    advanced: [
      { name: 'tiered_pricing', action: 'SET', value: '[{"range":[0,128000],"input_cost_per_token":"0.000002"}]' }
    ]
  });
  expect(value.tiered_pricing).toEqual({
    action: 'SET',
    unit: 'NATIVE',
    value: [{ range: [0, 128000], input_cost_per_token: '0.000002' }]
  });
  for (const advanced of [
    [{ name: 'input_cost_per_token', action: 'CLEAR' as const }],
    [{ name: 'tiered_pricing', action: 'SET' as const, value: '0.000002' }],
    [{ name: 'tiered_pricing', action: 'SET' as const, value: 'invalid' }]
  ])
    expect(() => changes({ priceSource: '报价', advanced })).toThrow();
});

test('分时时窗复用 UTC 小时与声明时区，单价保持原生单位和明确零价', () => {
  const value = changes({
    priceSource: '分时报价',
    offPeak: {
      action: 'SET',
      timezone: 'Asia/Shanghai',
      windows: [{ hoursUtc: ['00:00-06:00'], weekdays: [1, 2, 3, 4, 5] }],
      dates: ['2026-10-31'],
      rates: { input_cost_per_token: '0.000001', cache_read_input_token_cost: '0' }
    }
  });
  expect(value.off_peak_pricing).toEqual({
    action: 'SET',
    unit: 'NATIVE',
    value: {
      weekday_timezone: 'Asia/Shanghai',
      windows: [{ hours_utc: ['00:00-06:00'], weekdays: [1, 2, 3, 4, 5] }],
      off_peak_dates: ['2026-10-31'],
      input_cost_per_token: '0.000001',
      cache_read_input_token_cost: '0'
    }
  });
  expect(changes({ priceSource: '保留', offPeak: { action: 'KEEP' } })).not.toHaveProperty('off_peak_pricing');
});
