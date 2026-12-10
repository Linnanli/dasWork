import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { create } from 'zustand';

const source = readFileSync(new URL('../../src/stores/enterpriseStore.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true }
}).outputText;

function sessionHarness(entries: [string, string][], writable = true) {
  const values = new Map(entries);
  const exports = {} as { useEnterpriseStore: { getState(): { token?: string; clearSession(): void } } };
  runInNewContext(compiled, {
    exports,
    window: {},
    sessionStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (!writable) throw new Error('storage unavailable');
        values.set(key, value);
      },
      removeItem: (key: string) => values.delete(key)
    },
    require: (id: string) => {
      if (id === 'zustand') return { create };
      throw new Error(`Unexpected production import: ${id}`);
    }
  });
  return { values, state: exports.useEnterpriseStore.getState };
}

test('迁移旧企业会话并写入 DasWork 存储键', () => {
  const session = sessionHarness([['dasCowork-enterprise-session', 'saved-session']]);
  expect(session.state().token).toBe('saved-session');
  expect(session.values.get('DasWork-enterprise-session')).toBe('saved-session');
  expect(session.values.has('dasCowork-enterprise-session')).toBe(false);
});

test('当前会话优先且退出后不会从旧键恢复登录', () => {
  const session = sessionHarness([
    ['dasCowork-enterprise-session', 'old-session'],
    ['DasWork-enterprise-session', 'current-session']
  ]);
  expect(session.state().token).toBe('current-session');
  session.state().clearSession();
  expect(session.state().token).toBeUndefined();
  expect(session.values.size).toBe(0);
});

test('迁移写入失败时仍能读取已有会话', () => {
  const session = sessionHarness([['dasCowork-enterprise-session', 'saved-session']], false);
  expect(session.state().token).toBe('saved-session');
  expect(session.values.get('dasCowork-enterprise-session')).toBe('saved-session');
});
