import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const compile = (path: string) => ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS }
}).outputText;
const api = compile('../../src/api/enterprise/budgets.ts');
const observation = compile('../../src/pages/admin/budgets/budgetObservation.ts');
const common = compile('../../src/pages/admin/ai-catalog/aiObservation.ts');
class AccessError extends Error {
  constructor(message: string, readonly code: string, readonly status?: number) { super(message); }
}
const settle = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };

test('仅发送当前业务对象合同，保留十进制字符串，丢弃调用方附带历史或原生 ID 参数', async () => {
  const requests: object[] = [];
  const amount = '12345678901234567890.000000000000000001';
  const value = { contractVersion: 'LITELLM_NATIVE_V1', cycleMode: 'CURRENT', scope: { subjectType: 'USER', subjectId: '23' }, layers: [{ nativeValues: { maxBudget: amount } }] };
  const exports = {} as { getCurrentBudget(scope: object): Promise<typeof value> };
  runInNewContext(api, { exports, require: () => ({ EnterpriseError: AccessError, enterpriseRequest: async (config: object) => { requests.push(config); return value; } }) });
  const result = await exports.getCurrentBudget({ subjectType: 'USER', subjectId: '23', period: '2020-01', nativeId: 'must-not-send' });
  expect(requests).toEqual([{ url: '/enterprise/ai/budgets/effective', method: 'get', params: { subjectType: 'USER', subjectId: '23' }, headers: { 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1' } }]);
  expect(result.layers[0].nativeValues.maxBudget).toBe(amount);
});

for (const wrong of [{ cycleMode: 'HISTORY' }, { contractVersion: 'LEGACY' }, { scope: { subjectType: 'DEPARTMENT', subjectId: '23' } }, { scope: { subjectType: 'USER', subjectId: '24' } }, { scope: null }]) {
  test(`拒绝不属于当前查询的响应 ${JSON.stringify(wrong)}`, async () => {
    const exports = {} as { getCurrentBudget(scope: object): Promise<unknown> };
    runInNewContext(api, { exports, require: () => ({ EnterpriseError: AccessError, enterpriseRequest: async () => ({ contractVersion: 'LITELLM_NATIVE_V1', cycleMode: 'CURRENT', scope: { subjectType: 'USER', subjectId: '23' }, ...wrong }) }) });
    const failure = await Promise.resolve(exports.getCurrentBudget({ subjectType: 'USER', subjectId: '23' })).then(() => undefined, error => error);
    expect(failure).toBeInstanceOf(AccessError);
    expect(failure.status).toBe(409);
  });
}

function harness(read: () => Promise<string>) {
  const timers = new Map<number, { callback: () => void; delay: number }>();
  const listeners = new Set<() => void>();
  let sequence = 0, current = true;
  let displayed: string | undefined;
  const events: string[] = [];
  const document = { hidden: false, addEventListener: (_: string, f: () => void) => listeners.add(f), removeEventListener: (_: string, f: () => void) => listeners.delete(f) };
  const environment = { document, window: { setTimeout: (callback: () => void, delay: number) => { timers.set(++sequence, { callback, delay }); return sequence; }, clearTimeout: (id: number) => timers.delete(id) } };
  const shared = {};
  runInNewContext(common, { ...environment, exports: shared, require: () => ({ EnterpriseError: AccessError }) });
  const exports = {} as { observeBudget(options: object): { refresh(): Promise<void>; stop(): void } };
  runInNewContext(observation, { ...environment, exports, require: (id: string) => id.endsWith('aiObservation') ? shared : { EnterpriseError: AccessError } });
  const observer = exports.observeBudget({ read, current: () => current,
    onValue: (value: string) => { displayed = value; },
    onFailure: (_: unknown, kind: string) => { events.push(kind); if (kind !== 'TRANSIENT') displayed = undefined; }
  });
  return { observer, events, timers, value: () => displayed, invalidate: () => { current = false; },
    visible: (hidden: boolean) => { document.hidden = hidden; listeners.forEach(f => f()); },
    tick: () => { const [id, entry] = [...timers.entries()][0]; timers.delete(id); entry.callback(); } };
}

for (const status of [401, 403, 404, 409, 503]) {
  test(`${status} 按失权、对象丢失、范围冲突或瞬时故障处理旧值与重查`, async () => {
    let calls = 0;
    const view = harness(async () => { if (++calls === 1) return 'as-of-original'; throw new AccessError('Unavailable', 'TEST', status); });
    await settle();
    expect(view.value()).toBe('as-of-original');
    expect([...view.timers.values()][0].delay).toBe(60_000);
    view.tick(); await settle();
    const kind = status === 503 ? 'TRANSIENT' : status === 409 ? 'SCOPE_CHANGED' : status === 404 ? 'OBJECT_LOST' : 'ACCESS_LOST';
    expect(view.events).toEqual([kind]);
    expect(view.value()).toBe(status === 503 ? 'as-of-original' : undefined);
    const terminal = status === 401 || status === 403 || status === 404;
    expect(view.timers.size).toBe(terminal ? 0 : 1);
    if (terminal) { view.visible(true); view.visible(false); await view.observer.refresh(); expect(calls).toBe(2); }
    else expect([...view.timers.values()][0].delay).toBe(2000);
    view.observer.stop();
  });
}

test('对象或会话切换后迟到结果不可回填，隐藏时不新查', async () => {
  let resolve!: (value: string) => void;
  let calls = 0;
  const view = harness(() => { calls++; return new Promise<string>(done => { resolve = done; }); });
  view.visible(true); await view.observer.refresh(); expect(calls).toBe(1);
  view.invalidate(); resolve('late-budget'); await settle();
  expect(view.value()).toBeUndefined(); expect(view.timers.size).toBe(0);
  view.visible(false); await view.observer.refresh(); expect(calls).toBe(1);
  view.observer.stop();
});
