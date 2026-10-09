import { expect, test } from '@playwright/test';
import axios, { type AxiosRequestConfig } from 'axios';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

// Execute the production client with deferred transport and an isolated session store.
const source = readFileSync(new URL('../../src/api/enterprise/request.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true }
}).outputText;

function clientHarness() {
  const state = {
    token: 'old-session' as string | undefined,
    generation: 1,
    cleared: 0,
    clearSession() { state.token = undefined; state.generation++; state.cleared++; }
  };
  let resolve!: (value: unknown) => void;
  let reject!: (error: unknown) => void;
  const response = new Promise((onResolve, onReject) => { resolve = onResolve; reject = onReject; });
  const exports = {} as { enterpriseRequest<T>(config: AxiosRequestConfig, anonymous?: boolean): Promise<T> };
  runInNewContext(compiled, {
    exports,
    require: (id: string) => {
      if (id === 'axios') return { create: () => ({ request: () => response }), isAxiosError: axios.isAxiosError };
      if (id === '@/stores/enterpriseStore') return { useEnterpriseStore: { getState: () => state } };
      if (id === '@/utils/env') return { appEnv: { baseApi: '/api' } };
      throw new Error(`Unexpected production import: ${id}`);
    }
  });
  return {
    state,
    request: (anonymous = false) => exports.enterpriseRequest({ url: '/enterprise/auth/me' }, anonymous).catch(error => error),
    fail: (kind: 'HTTP' | 'PAYLOAD' | 'EXPIRED') => {
      if (kind === 'HTTP') reject({ isAxiosError: true, response: { status: 401, data: { errorCode: 'AUTH_REVOKED' } } });
      else resolve({ status: 200, data: { code: 401, errorCode: kind === 'EXPIRED' ? 'SESSION_EXPIRED' : '401', msg: '会话已失效' } });
    }
  };
}

for (const kind of ['HTTP', 'PAYLOAD', 'EXPIRED'] as const) {
  test(`${kind}: 旧请求不能清除重新登录后的会话`, async () => {
    const client = clientHarness();
    const pending = client.request();
    client.state.token = 'new-session'; client.state.generation++;
    client.fail(kind);
    await pending;
    expect(client.state.token).toBe('new-session');
    expect(client.state.cleared).toBe(0);
  });

  test(`${kind}: token 相同但代次已变化也不能清除`, async () => {
    const client = clientHarness();
    const pending = client.request();
    client.state.generation++;
    client.fail(kind);
    await pending;
    expect(client.state.token).toBe('old-session');
    expect(client.state.cleared).toBe(0);
  });

  test(`${kind}: 当前认证请求失效仍清除当前会话`, async () => {
    const client = clientHarness();
    const pending = client.request();
    client.fail(kind);
    expect(await pending).toMatchObject({ name: 'EnterpriseError' });
    expect(client.state.token).toBeUndefined();
    expect(client.state.cleared).toBe(1);
  });

  test(`${kind}: 匿名请求失败不能清除已登录会话`, async () => {
    const client = clientHarness();
    const pending = client.request(true);
    client.fail(kind);
    await pending;
    expect(client.state.token).toBe('old-session');
    expect(client.state.cleared).toBe(0);
  });
}
