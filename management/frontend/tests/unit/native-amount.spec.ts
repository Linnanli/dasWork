import { expect, test } from '@playwright/test';
import { nativeAmountModule as amounts } from './nativeAmountModule.js';

test('原生尾数保留，展示只做一次十进制 HALF_UP，极小正数优先标记阈值', () => {
  for (const [raw, display] of [
    ['0.000060599999999999996', '0.0000606'], ['1.234567885', '1.23456789'], ['1.230000000', '1.23'],
    ['0', '0'], ['0.000000009999999999999', '<0.00000001'], ['0.00000001', '0.00000001'],
    ['9007199254740993.000000005', '9007199254740993.00000001'], ['0.000000042', '0.00000004']
  ]) expect(amounts.formatNativeAmount(raw)).toBe(display);
  expect(amounts.formatNativeAmount(null)).toBe('未知');
  expect(amounts.formatNativeMeanAmount('0.000000042', 3n)).toBe('0.00000001');
  expect(amounts.formatNativeMeanAmount('0.000000029999999999999', 3n)).toBe('<0.00000001');
});

test('有界展开覆盖合法原生浮点范围，拒绝字符串指数、负数、非有限数和容量越界', () => {
  for (const raw of ['0.' + '0'.repeat(323) + '5', '1' + '0'.repeat(308), '9'.repeat(313) + '.' + '1'.repeat(324)])
    expect(amounts.validNativeAmount(raw)).toBe(true);
  for (const raw of ['1e-8', '-1', 'NaN', 'Infinity', '01', '0.' + '0'.repeat(324) + '1', '1' + '0'.repeat(313), '', null, 0])
    expect(amounts.validNativeAmount(raw)).toBe(false);
});

test('不同小数位按原值相加，超过 18 位仍不丢失尾数', () => {
  expect(amounts.nativeAmountUnits('0.000000000000000000002')).toBeGreaterThan(amounts.nativeAmountUnits('0.0000000000000000000019'));
  expect(amounts.nativeAmountUnits('0.000000014') * 3n).toBe(amounts.nativeAmountUnits('0.000000042'));
  expect(amounts.nativeAmountUnits('1.0')).toBe(amounts.nativeAmountUnits('1'));
});
