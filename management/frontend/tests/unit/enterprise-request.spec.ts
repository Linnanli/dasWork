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
    clearSession() {
      state.token = undefined;
      state.generation++;
      state.cleared++;
    }
  };
  let resolve!: (value: unknown) => void;
  let reject!: (error: unknown) => void;
  const response = new Promise((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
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
    request: (anonymous = false) =>
      exports.enterpriseRequest({ url: '/enterprise/auth/me' }, anonymous).catch(error => error),
    respond: (status: number, data: unknown) => resolve({ status, data }),
    reject: (status: number, data: unknown) =>
      reject({
        isAxiosError: true,
        response: { status, data },
        config: { headers: { Authorization: 'secret-token' }, data: 'secret-body' }
      }),
    fail: (kind: 'HTTP' | 'PAYLOAD' | 'EXPIRED') => {
      if (kind === 'HTTP')
        reject({ isAxiosError: true, response: { status: 401, data: { errorCode: 'AUTH_REVOKED' } } });
      else
        resolve({
          status: 200,
          data: { code: 401, errorCode: kind === 'EXPIRED' ? 'SESSION_EXPIRED' : '401', msg: '会话已失效' }
        });
    }
  };
}

for (const transport of ['HTTP', 'PAYLOAD'] as const) {
  test(`${transport}: 错误仅保留合同字段，当前版本仍为字符串`, async () => {
    const client = clientHarness();
    const pending = client.request();
    const payload = {
      code: 409,
      errorCode: 'VERSION_CONFLICT',
      msg: '版本变化',
      currentVersion: '9223372036854775807',
      operationId: 'operation-id',
      correlationId: 'public-correlation',
      retryAfterSeconds: 2,
      fieldErrors: [
        { field: 'endpoint', code: 'INVALID', message: '地址未获准', rawInput: 'secret-input' },
        { field: 'invalid' }
      ],
      data: { rawRequest: 'secret-body', secretRef: 'internal-path' },
      stack: 'private-stack'
    };
    if (transport === 'HTTP') client.reject(409, payload);
    else client.respond(200, payload);
    const result = (await pending) as { details?: unknown };
    expect(result.details).toEqual({
      currentVersion: '9223372036854775807',
      operationId: 'operation-id',
      correlationId: 'public-correlation',
      retryAfterSeconds: 2,
      fieldErrors: [{ field: 'endpoint', code: 'INVALID', message: '地址未获准' }]
    });
    expect(
      ['secret-token', 'secret-body', 'secret-input', 'private-stack', 'internal-path'].some(value =>
        JSON.stringify(result).includes(value)
      )
    ).toBe(false);
    expect(client.state.cleared).toBe(0);
  });
}

test('202 返回受理回执，200 保留原同步业务数据', async () => {
  for (const status of [200, 202]) {
    const client = clientHarness();
    const pending = client.request();
    const data =
      status === 202 ? { state: 'ACCEPTED', operationId: 'original-operation' } : { version: 1, name: '同步结果' };
    client.respond(status, { code: 200, data });
    expect(await pending).toEqual(data);
  }
});

for (const kind of ['HTTP', 'PAYLOAD', 'EXPIRED'] as const) {
  test(`${kind}: 旧请求不能清除重新登录后的会话`, async () => {
    const client = clientHarness();
    const pending = client.request();
    client.state.token = 'new-session';
    client.state.generation++;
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
