import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const exports = {} as {
  nativeDiagnosticLaunchUrl(id: string): string | undefined;
  nativeDiagnosticBudgetAllowed(value: string, maximum: string | null): boolean;
};
runInNewContext(
  ts.transpileModule(
    readFileSync(new URL('../../src/pages/admin/ai-catalog/nativeDiagnosticLaunch.ts', import.meta.url), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }
  ).outputText,
  { exports }
);

test('桌面链接只携带规范原操作编号，不接受主机、秘密或自动执行参数', () => {
  const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  expect(exports.nativeDiagnosticLaunchUrl(id)).toBe(`daswork://model-diagnostics/${id}`);
  for (const invalid of [
    id.toUpperCase(),
    `${id}?start=true`,
    `${id}#apiKey=secret`,
    `https://example.test/${id}`,
    '../' + id,
    'operation',
    ''
  ])
    expect(exports.nativeDiagnosticLaunchUrl(invalid)).toBeUndefined();
});

test('人民币诊断上限按整数分比较，不四舍五入、不换汇', () => {
  for (const [amount, max] of [
    ['0.01', '1'],
    ['0.1', '0.10'],
    ['1.00', '1'],
    ['999999.99', '999999.99']
  ])
    expect(exports.nativeDiagnosticBudgetAllowed(amount, max)).toBe(true);
  for (const [amount, max] of [
    ['0', '1'],
    ['0.00', '1'],
    ['1.01', '1'],
    ['0.001', '1'],
    ['1e-2', '1'],
    ['01', '1'],
    ['+1', '1'],
    [' 1', '1'],
    ['1000000', '999999.99'],
    ['1', null]
  ])
    expect(exports.nativeDiagnosticBudgetAllowed(amount!, max)).toBe(false);
});
