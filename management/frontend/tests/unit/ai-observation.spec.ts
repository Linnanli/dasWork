import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const compiled = ts.transpileModule(
  readFileSync(new URL('../../src/pages/admin/ai-catalog/aiObservation.ts', import.meta.url), 'utf8'),
  {
    compilerOptions: { module: ts.ModuleKind.CommonJS }
  }
).outputText;
class AccessError extends Error {
  constructor(readonly status: number) {
    super('Access unavailable');
  }
}

/** Execute the production observer with a virtual browser clock; requests and visibility are independently controlled. */
function harness(read: () => Promise<string>, nextDelay = () => 2000) {
  const listeners = new Set<() => void>();
  const timers = new Map<number, { callback: () => void; delay: number }>();
  const values: string[] = [];
  const failures: boolean[] = [];
  let sequence = 0,
    current = true;
  const document = {
    hidden: false,
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener)
  };
  const exports = {} as { observeAi(options: object): { refresh(): Promise<void>; stop(): void } };
  runInNewContext(compiled, {
    exports,
    document,
    window: {
      setTimeout: (callback: () => void, delay: number) => {
        timers.set(++sequence, { callback, delay });
        return sequence;
      },
      clearTimeout: (id: number) => timers.delete(id)
    },
    require: (id: string) => {
      if (id === '@/api/enterprise/request') return { EnterpriseError: AccessError };
      throw new Error('Unexpected observer import');
    }
  });
  const observer = exports.observeAi({
    read,
    nextDelay,
    current: () => current,
    onValue: (value: string) => values.push(value),
    onFailure: (_: unknown, denied: boolean) => failures.push(denied)
  });
  return {
    observer,
    values,
    failures,
    timers,
    listeners,
    invalidate: () => {
      current = false;
    },
    visible: (hidden: boolean) => {
      document.hidden = hidden;
      listeners.forEach(listener => listener());
    },
    tick: () => {
      const [id, timer] = [...timers.entries()][0] ?? [];
      if (!timer) throw new Error('No observer timer');
      timers.delete(id);
      timer.callback();
    }
  };
}
const settle = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

test('隐藏暂停，返回前台立即读取，关闭仅停止观察', async () => {
  let calls = 0;
  const view = harness(async () => String(++calls));
  await settle();
  expect(view.values).toEqual(['1']);
  expect([...view.timers.values()][0].delay).toBe(2000);
  view.visible(true);
  expect(view.timers.size).toBe(0);
  await view.observer.refresh();
  expect(calls).toBe(1);
  view.visible(false);
  await settle();
  expect(view.values).toEqual(['1', '2']);
  view.observer.stop();
  view.visible(false);
  await view.observer.refresh();
  expect(calls).toBe(2);
  expect(view.timers.size).toBe(0);
  expect(view.listeners.size).toBe(0);
});

for (const status of [401, 403]) {
  test(`${status} 报告失权，停止计时及前台重查`, async () => {
    let calls = 0;
    const view = harness(async () => {
      if (++calls === 1) return 'public-dto';
      throw new AccessError(status);
    });
    await settle();
    view.tick();
    await settle();
    expect(view.failures).toEqual([true]);
    expect(view.timers.size).toBe(0);
    view.visible(true);
    view.visible(false);
    await view.observer.refresh();
    expect(calls).toBe(2);
    view.observer.stop();
  });
}

for (const boundary of ['STOP', 'SESSION_CHANGED'] as const) {
  test(`${boundary} 后迟到响应不能回填详情或恢复计时`, async () => {
    let resolve!: (value: string) => void;
    const view = harness(
      () =>
        new Promise<string>(done => {
          resolve = done;
        })
    );
    if (boundary === 'STOP') view.observer.stop();
    else view.invalidate();
    resolve('late-dto');
    await settle();
    expect(view.values).toEqual([]);
    expect(view.failures).toEqual([]);
    expect(view.timers.size).toBe(0);
    view.observer.stop();
  });
}

test('并发刷新合并，依赖故障退避到十秒，成功后采用服务端间隔', async () => {
  let resolve!: (value: string) => void;
  let calls = 0,
    fail = true;
  const view = harness(
    () => {
      calls++;
      if (calls === 1)
        return new Promise<string>(done => {
          resolve = done;
        });
      return fail ? Promise.reject(new Error('Dependency unavailable')) : Promise.resolve('recovered');
    },
    () => 5000
  );
  await Promise.all([view.observer.refresh(), view.observer.refresh()]);
  expect(calls).toBe(1);
  resolve('first');
  await settle();
  for (const delay of [2000, 4000, 8000, 10_000, 10_000]) {
    view.tick();
    await settle();
    expect([...view.timers.values()][0].delay).toBe(delay);
  }
  fail = false;
  view.tick();
  await settle();
  expect(view.values).toEqual(['first', 'recovered']);
  expect([...view.timers.values()][0].delay).toBe(5000);
  view.observer.stop();
});
