import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import type { Draft, Preview, Validation } from '../../src/api/enterprise/governanceTypes.js';
interface CommandState {
  busy: boolean;
  pending?: string;
  conflict: boolean;
  error?: string;
  retryAllowed: boolean;
}
interface Operation {
  request: (id: string) => Promise<unknown>;
  valid: (value: unknown) => boolean;
  accepted: (value: unknown) => void;
}
interface Controller {
  execute(operation: Operation): Promise<void>;
  check(): Promise<void>;
  retry(): Promise<void>;
  reset(): void;
  stop(): void;
}
const compile = (path: string) =>
  ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText;
class AccessError extends Error {
  constructor(readonly status?: number) {
    super('test error');
  }
}
const originalId = '11111111-1111-4111-8111-111111111111';
function harness(
  query: (id: string) => Promise<{ commandId: string; result: unknown }> = async id => ({
    commandId: id,
    result: { policyId: 'original', version: '2' }
  })
) {
  const module = {} as {
    governanceCommand(options: {
      current: () => boolean;
      nextId: () => string;
      query: (id: string) => Promise<{ commandId: string; result: unknown }>;
      changed: (state: CommandState) => void;
      denied: () => void;
    }): Controller;
  };
  runInNewContext(compile('../../src/pages/admin/governance/governanceCommand.ts'), {
    exports: module,
    require: () => ({
      EnterpriseError: AccessError,
      errorText: (e: Error) => e.message,
      isUnknownResult: (e: AccessError) => !e.status || e.status >= 500
    })
  });
  let current = true,
    denied = 0,
    state: CommandState = { busy: false, conflict: false, retryAllowed: false };
  const accepted: unknown[] = [];
  const sent: string[] = [];
  const queries: string[] = [];
  const command = module.governanceCommand({
    current: () => current,
    nextId: () => originalId,
    query: async id => {
      queries.push(id);
      return query(id);
    },
    changed: next => {
      state = next;
    },
    denied: () => {
      denied++;
    }
  });
  const run = (
    request: () => Promise<unknown> = async () => {
      throw new AccessError(503);
    }
  ) =>
    command.execute({
      request: async id => {
        sent.push(id);
        return request();
      },
      valid: value =>
        (value as { policyId: string; version: string })?.policyId === 'original' &&
        (value as { version: string }).version === '2',
      accepted: value => accepted.push(value)
    });
  return {
    command,
    run,
    accepted,
    sent,
    queries,
    state: () => state,
    denied: () => denied,
    invalidate: () => {
      current = false;
    }
  };
}
test('重复点击只发送一次；未知结果锁定原操作并查询后恢复', async () => {
  let reject!: (error: Error) => void;
  const h = harness();
  const first = h.run(
    () =>
      new Promise((_, fail) => {
        reject = fail;
      })
  );
  await h.run();
  expect(h.sent).toEqual([originalId]);
  reject(new AccessError());
  await first;
  expect(h.state().pending).toBe(originalId);
  await h.run();
  expect(h.sent).toEqual([originalId]);
  await h.command.check();
  expect(h.queries).toEqual([originalId]);
  expect(h.accepted).toEqual([{ policyId: 'original', version: '2' }]);
  expect(h.state().pending).toBeUndefined();
});
test('404 只开放显式原编号重试，不自动重新提交', async () => {
  const h = harness(async () => {
    throw new AccessError(404);
  });
  await h.run();
  await h.command.check();
  expect(h.sent).toEqual([originalId]);
  expect(h.state().retryAllowed).toBe(true);
  h.command.reset();
  await h.run();
  expect(h.sent).toEqual([originalId]);
  await h.command.retry();
  expect(h.sent).toEqual([originalId, originalId]);
  expect(h.state().pending).toBe(originalId);
});
for (const value of [null, { policyId: 'other', version: '2' }, { policyId: 'original', version: '3' }])
  test(`错误原结果不接受 ${JSON.stringify(value)}`, async () => {
    const h = harness(async id => ({ commandId: id, result: value }));
    await h.run();
    await h.command.check();
    expect(h.accepted).toEqual([]);
    expect(h.state().pending).toBe(originalId);
  });
test('错误命令信封不接受，409 核对前禁止新操作', async () => {
  const h = harness(async () => ({
    commandId: 'wrong',
    result: { policyId: 'original', version: '2' }
  }));
  await h.run();
  await h.command.check();
  expect(h.accepted).toEqual([]);
  const conflict = harness();
  await conflict.run(async () => {
    throw new AccessError(409);
  });
  expect(conflict.state().conflict).toBe(true);
  await conflict.run();
  expect(conflict.sent).toHaveLength(1);
  conflict.command.reset();
  await conflict.run();
  expect(conflict.sent).toHaveLength(2);
});
for (const status of [401, 403])
  test(`权限 ${status} 清除原命令`, async () => {
    const h = harness();
    await h.run(async () => {
      throw new AccessError(status);
    });
    expect(h.denied()).toBe(1);
    expect(h.state().pending).toBeUndefined();
  });
for (const boundary of ['close', 'session'])
  test(`${boundary} 后的迟到查询不恢复输入`, async () => {
    let resolve!: (value: { commandId: string; result: unknown }) => void;
    const h = harness(
      () =>
        new Promise(done => {
          resolve = done;
        })
    );
    await h.run();
    const pending = h.command.check();
    if (boundary === 'close') h.command.stop();
    else h.invalidate();
    resolve({ commandId: originalId, result: { policyId: 'original', version: '2' } });
    await pending;
    expect(h.accepted).toEqual([]);
  });
test('发布必须同策略、同草稿、同校验摘要、同控制/组织版本且未过期', () => {
  const language = {} as {
    canPublish(
      draft: Draft | undefined,
      validation: Validation | undefined,
      preview: Preview | undefined,
      dirty: boolean,
      now: number
    ): boolean;
  };
  runInNewContext(compile('../../src/pages/admin/governance/language.ts'), { exports: language });
  const draft = { policyId: 'original', version: '9007199254740993' } as Parameters<typeof language.canPublish>[0];
  const validation = {
    policyId: 'original',
    draftVersion: draft!.version,
    validationId: 'v',
    digest: 'digest',
    controlVersion: '3',
    organizationVersion: '4',
    issues: [],
    samples: [{ passed: true }, { passed: true }],
    blockedReasons: []
  } as unknown as NonNullable<Parameters<typeof language.canPublish>[1]>;
  const preview = {
    ...validation,
    previewId: 'p',
    expiresAt: '2026-10-17T00:01:00Z'
  } as unknown as NonNullable<Parameters<typeof language.canPublish>[2]>;
  const now = Date.parse('2026-10-17T00:00:00Z');
  expect(language.canPublish(draft, validation, preview, false, now)).toBe(true);
  for (const patch of [
    { policyId: 'other' },
    { draftVersion: '9007199254740992' },
    { validationId: 'other' },
    { digest: 'other' },
    { controlVersion: '5' },
    { organizationVersion: '5' },
    { expiresAt: 'invalid' },
    { expiresAt: '2026-10-17T00:00:00Z' },
    { blockedReasons: ['SOURCE_NOT_CONNECTED'] }
  ])
    expect(language.canPublish(draft, validation, { ...preview, ...patch }, false, now)).toBe(false);
  expect(
    language.canPublish(
      draft,
      { ...validation, issues: [{ field: 'x', code: 'BAD', ruleId: null }] },
      preview,
      false,
      now
    )
  ).toBe(false);
  expect(
    language.canPublish(
      draft,
      { ...validation, samples: [{ sampleId: 's', passed: false, actual: {} as never }] },
      preview,
      false,
      now
    )
  ).toBe(false);
  expect(language.canPublish(draft, validation, preview, true, now)).toBe(false);
});
test('草稿与动作 API 投影固定业务字段，版本保持字符串，提交快照不随表单变化', async () => {
  const requests: Array<{ url: string; data?: any }> = [];
  const api = {} as {
    savePolicy(id: string, input: object): Promise<unknown>;
    validatePolicy(id: string, input: object): Promise<unknown>;
    previewPolicy(id: string, input: object): Promise<unknown>;
    publishPolicy(id: string, input: object): Promise<unknown>;
    copyPolicyVersion(id: string, input: object): Promise<unknown>;
  };
  runInNewContext(compile('../../src/api/enterprise/governance.ts'), {
    exports: api,
    require: () => ({
      enterpriseRequest: async (config: (typeof requests)[number]) => {
        requests.push(config);
        return {};
      }
    })
  });
  const fields = {
    name: 'draft',
    description: '',
    scope: { subjectType: 'ENTERPRISE' as const, subjectId: '1', actions: ['MODEL_SEND'] },
    content: {
      schemaVersion: 1 as const,
      adapter: 'AGT_FLAT_RULES_V1' as const,
      combination: 'DENY_CONFIRM_WARN_ALLOW_V1' as const,
      limits: {
        totalToolCalls: 10,
        concurrentToolCalls: 1,
        activeSeconds: 10,
        consecutiveTechnicalFailures: 1,
        cooldownSeconds: 1,
        probeConcurrency: 1
      },
      rules: [
        {
          ruleId: 'ALLOW',
          stages: ['MODEL_PRE'],
          when: { action: 'MODEL_SEND' },
          decision: 'ALLOW' as const,
          reason: 'allowed',
          confirmation: null
        }
      ],
      samples: []
    }
  };
  const input = {
    ...fields,
    commandId: originalId,
    reason: 'save',
    expectedVersion: '9007199254740993',
    sourceQualified: true
  };
  await api.savePolicy('original', input);
  fields.scope.actions.push('FILE_READ');
  fields.content.rules[0].when.action = 'FILE_READ';
  expect(requests[0].data.scope.actions).toEqual(['MODEL_SEND']);
  expect(requests[0].data.content.rules[0].when.action).toBe('MODEL_SEND');
  expect(requests[0].data.sourceQualified).toBeUndefined();
  expect(requests[0].data.expectedVersion).toBe('9007199254740993');
  await api.validatePolicy('original', input);
  expect(requests[1].data).toEqual({
    commandId: originalId,
    reason: 'save',
    expectedVersion: '9007199254740993'
  });
  await api.previewPolicy('original', { ...input, validationId: 'v' });
  expect(requests[2].data).toEqual({ expectedVersion: '9007199254740993', validationId: 'v' });
  await api.publishPolicy('original', { ...input, validationId: 'v', previewId: 'p' });
  expect(requests[3].data).toEqual({
    commandId: originalId,
    reason: 'save',
    expectedVersion: '9007199254740993',
    validationId: 'v',
    previewId: 'p'
  });
  await api.copyPolicyVersion('original', { ...input, revision: '9007199254740995' });
  expect(requests[4].data).toEqual({
    commandId: originalId,
    reason: 'save',
    expectedVersion: '9007199254740993',
    revision: '9007199254740995'
  });
});

test('全局策略目录查询只投影筛选字段，精确历史版本保留宽整数文本', async () => {
  const requests: Array<{ url: string; method: string; params?: Record<string, unknown> }> = [];
  const api = {} as {
    listPolicyCatalog(input: object): Promise<unknown>;
    getPolicyPublication(id: string, revision: string): Promise<unknown>;
  };
  runInNewContext(compile('../../src/api/enterprise/governance.ts'), {
    exports: api,
    require: () => ({
      enterpriseRequest: async (config: (typeof requests)[number]) => {
        requests.push(config);
        return {};
      }
    })
  });
  const input = {
    page: 3,
    pageSize: 20,
    search: '%_literal',
    scopeType: 'USER',
    scopeId: '9007199254740993',
    status: 'SUPERSEDED',
    qualified: true,
    source: 'browser'
  };
  await api.listPolicyCatalog(input);
  expect(requests[0]).toEqual({
    url: '/enterprise/ai/governance/policy-catalog',
    method: 'get',
    params: {
      page: 3,
      pageSize: 20,
      search: '%_literal',
      scopeType: 'USER',
      scopeId: '9007199254740993',
      status: 'SUPERSEDED'
    }
  });
  input.search = 'changed';
  expect(requests[0].params?.search).toBe('%_literal');
  await api.getPolicyPublication('original/id', '9007199254740993');
  expect(requests[1]).toEqual({
    url: '/enterprise/ai/governance/policies/original%2Fid/publications/9007199254740993',
    method: 'get',
    params: undefined
  });
});
