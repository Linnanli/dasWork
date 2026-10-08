import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  enterpriseInitial,
  enterpriseReducer,
  selectors,
  evaluatePolicy,
} from '../src/enterprise-model.mjs';

const act = (state, type, payload = {}) => enterpriseReducer(state, { type, ...payload });
const task = state => selectors.task(state);
const userBudget = state => state.budget.find(row => row.scope === 'user' && row.objectId === 'user01');
const balances = state => selectors.budgetFor(state, 'user01').rows.map(({ id, limit, settled, reserved, pending }) => ({ id, limit, settled, reserved, pending }));
const occupancy = row => row.settled + row.reserved;
const execution = state => state.tasks.map(({ id, thread, turn, generation, status, events, artifact }) => ({ id, thread, turn, generation, status, events, artifact }));

function clientReady(state = enterpriseInitial('ready'), limit = 50) {
  let next = state;
  const model = next.models.find(row => row.id === 'MODEL-A');
  assert.ok(model, '固定 MODEL-A 应存在');
  const provider = next.providers.find(row => row.id === model.providerId);
  if (!provider.credentialConfigured) {
    next = act(next, 'SAVE_PROVIDER', { id: provider.id, name: provider.name, protocol: provider.protocol, address: provider.address, key: 'SYNTHETIC-CREDENTIAL-NOT-A-REAL-KEY', reason: '完成合成 Provider 准入配置' });
    assert.equal(next.lastResult.ok, true);
    assert.equal(JSON.stringify(next).includes('SYNTHETIC-CREDENTIAL-NOT-A-REAL-KEY'), false);
  }
  if (model.checks !== 'passed') next = act(next, 'CHECK_MODEL', { id: model.id, pass: true });
  if (next.models.find(row => row.id === model.id).status !== 'enabled') {
    next = act(next, 'ENABLE_MODEL', { id: model.id, reason: '合成模型准入检查通过' });
  }
  if (userBudget(next).limit !== limit) {
    next = act(next, 'ADJUST_BUDGET', { id: userBudget(next).id, limit, reason: '准备独立原型脚本' });
    assert.equal(next.lastResult.ok, true);
  }
  next = act(next, 'CLIENT_LOGIN', { login: 'user01' });
  if (next.client.session === 'restricted') {
    next = act(next, 'CLIENT_CHANGE_PASSWORD', { password: 'Demo-Password-2026!', confirmation: 'Demo-Password-2026!' });
  }
  next = act(next, 'CLIENT_REFRESH');
  next = act(next, 'CLIENT_SELECT_MODEL', { id: 'MODEL-A' });
  assert.equal(next.client.session, 'active');
  assert.equal(next.client.modelId, 'MODEL-A');
  return next;
}

function createTask(state = clientReady(), scenario = 'allow') {
  const before = state.tasks.length;
  const next = act(state, 'CREATE_TASK', { goal: '分析 sales.csv 并生成报告', modelId: 'MODEL-A', workspace: '演示工作区', scenario });
  assert.equal(next.lastResult.ok, true, next.lastResult.message);
  assert.equal(next.tasks.length, before + 1);
  return next;
}

function advanceUntil(state, predicate, max = 12) {
  let next = state;
  for (let index = 0; index < max && !predicate(task(next)); index += 1) next = act(next, 'STEP_TASK');
  assert.ok(predicate(task(next)), `任务状态未到达预期：${task(next)?.status}`);
  return next;
}

function complete(state) {
  let next = state;
  for (let index = 0; index < 12 && task(next).status !== 'completed'; index += 1) {
    next = task(next).status === 'waiting'
      ? act(next, 'CONFIRM_OPERATION', { operationId: task(next).confirmation.operationId })
      : act(next, 'STEP_TASK');
  }
  assert.equal(task(next).status, 'completed');
  return next;
}

test('F03：新建部门与账号、交付及改密后才可完成首次受管任务', () => {
  let state = enterpriseInitial('onboarding');
  assert.equal(selectors.user(state, 'user01'), undefined);
  assert.equal(selectors.department(state, 'DA'), undefined);
  state = act(state, 'CREATE_DEPARTMENT', { code: 'DA', name: '产品部', parentCode: null });
  assert.equal(state.lastResult.ok, true);
  state = act(state, 'CREATE_USER', { login: 'user01', name: '林晓', departmentCode: 'DA', jobNumber: '00123', email: 'user01@example.invalid' });
  assert.equal(state.lastResult.ok, true);
  assert.equal(selectors.user(state, 'user01').status, 'pendingPassword');
  assert.equal(selectors.user(state, 'user01').jobNumber, '00123');
  assert.equal(userBudget(state).limit, 50);
  state = act(state, 'SAVE_GRANT', { scope: 'department', objectId: 'DA', models: ['MODEL-A'], reason: '为新开通 DA 冻结模型 A 授权' });
  assert.equal(state.lastResult.ok, true);
  state = act(state, 'DELIVER_CREDENTIAL', { id: 'user01' });
  assert.equal(selectors.user(state, 'user01').credential.delivered, true);
  state = act(state, 'CLIENT_LOGIN', { login: 'user01' });
  assert.equal(state.client.session, 'restricted');
  const before = { tasks: state.tasks.length, requests: state.requests.length, budget: balances(state) };
  state = act(state, 'CREATE_TASK', { goal: '改密前尝试任务', scenario: 'allow' });
  assert.equal(state.lastResult.ok, false);
  assert.deepEqual({ tasks: state.tasks.length, requests: state.requests.length, budget: balances(state) }, before);
  state = act(state, 'CLIENT_CHANGE_PASSWORD', { password: 'Too-short-2026', confirmation: 'Too-short-2026' });
  assert.equal(state.lastResult.ok, false);
  assert.equal(state.client.session, 'restricted');
  state = act(state, 'CLIENT_CHANGE_PASSWORD', { password: 'Demo-Password-2026!', confirmation: 'different-confirmation' });
  assert.equal(state.lastResult.ok, false);
  state = clientReady(state);
  assert.deepEqual(selectors.effectiveModels(state, 'user01').ids, ['MODEL-A']);
  const created = createTask(state);
  const thread = task(created).thread;
  state = complete(created);
  assert.equal(task(state).thread, thread);
  assert.equal(task(state).userId, 'user01');
  assert.equal(task(state).departmentCode, 'DA');
  for (const answer of ['200', '250', '25%']) assert.ok(task(state).artifact.content.includes(answer));
  assert.ok(state.requests.some(request => request.taskId === task(state).id));
  assert.ok(state.attempts.some(attempt => attempt.taskId === task(state).id && attempt.cost === 4));
  assert.ok(state.events.some(event => event.taskId === task(state).id));
  assert.equal(JSON.stringify(state).includes('Demo-Password-2026!'), false, '新密码不得留在共享状态或日志');
});

test('F03：不合法输出上限拒绝，模型授权逐层取交集，继承与显式无权不同', () => {
  let state = enterpriseInitial('ready');
  state = act(state, 'SAVE_MODEL', { id: 'MODEL-A', name: '企业通用模型 A', providerId: state.models.find(row => row.id === 'MODEL-A').providerId, contextLimit: 8000, maxOutput: 8001, priceVersion: 'PRICE-1' });
  assert.equal(state.lastResult.ok, false);
  const grantBefore = structuredClone(state.grants);
  state = act(state, 'SAVE_GRANT', { scope: 'user', objectId: 'user01', models: ['MODEL-B'], reason: '尝试扩大 DA 模型范围' });
  assert.equal(state.lastResult.ok, false);
  assert.deepEqual(state.grants, grantBefore);
  state = act(state, 'SAVE_GRANT', { scope: 'user', objectId: 'user01', models: [], reason: '显式清空用户授权' });
  assert.equal(state.lastResult.ok, true);
  assert.deepEqual(selectors.effectiveModels(state, 'user01').ids, []);
  state = act(state, 'SAVE_GRANT', { scope: 'user', objectId: 'user01', models: null, reason: '恢复上层继承' });
  assert.equal(state.lastResult.ok, true);
  assert.deepEqual(selectors.effectiveModels(state, 'user01').ids, ['MODEL-A']);
});

test('F03：新模型未测或检查失败不能启用，通过检查及有效价格后方可准入', () => {
  let unconfigured = enterpriseInitial('onboarding');
  unconfigured = act(unconfigured, 'CHECK_MODEL', { id: 'MODEL-A', pass: true });
  assert.equal(unconfigured.models.find(model => model.id === 'MODEL-A').checks, 'failed', '演示 pass 参数不能绕过 Provider 凭据配置');
  unconfigured = act(unconfigured, 'ENABLE_MODEL', { id: 'MODEL-A', reason: '无凭据尝试准入' });
  assert.equal(unconfigured.lastResult.ok, false);
  let state = enterpriseInitial('ready');
  state = act(state, 'SAVE_MODEL', { name: '合成准入模型', providerId: state.providers[0].id, contextLimit: 8000, maxOutput: 2000, priceVersion: 'PRICE-1' });
  assert.equal(state.lastResult.ok, true);
  const modelId = state.models.find(model => model.name === '合成准入模型').id;
  assert.equal(state.models.find(model => model.id === modelId).checks, 'untested');
  state = act(state, 'ENABLE_MODEL', { id: modelId, reason: '尝试未测启用' });
  assert.equal(state.lastResult.ok, false);
  assert.notEqual(state.models.find(model => model.id === modelId).status, 'enabled');
  state = act(state, 'CHECK_MODEL', { id: modelId, pass: false });
  assert.equal(state.models.find(model => model.id === modelId).checks, 'failed');
  state = act(state, 'ENABLE_MODEL', { id: modelId, reason: '尝试失败后启用' });
  assert.equal(state.lastResult.ok, false);
  state = act(state, 'CHECK_MODEL', { id: modelId, pass: true });
  state = act(state, 'ENABLE_MODEL', { id: modelId, reason: '已核对合成兼容和价格' });
  assert.equal(state.lastResult.ok, true);
  assert.equal(state.models.find(model => model.id === modelId).status, 'enabled');
  state = act(state, 'SAVE_MODEL', { name: '缺计价模型', providerId: state.providers[0].id, contextLimit: 8000, maxOutput: 2000, priceVersion: 'PRICE-BAD' });
  const badId = state.models.find(model => model.name === '缺计价模型').id;
  state = act(state, 'CHECK_MODEL', { id: badId, pass: true });
  state = act(state, 'ENABLE_MODEL', { id: badId, reason: '价格失效不能启用' });
  assert.equal(state.lastResult.ok, false);
  assert.notEqual(state.models.find(model => model.id === badId).status, 'enabled');
});

test('配置版本冲突保留已保存授权和预算，不覆盖其他管理员结果', () => {
  let state = enterpriseInitial('ready');
  const grantVersion = state.grants.version;
  state = act(state, 'SAVE_GRANT', { scope: 'user', objectId: 'user01', models: [], version: grantVersion, reason: '第一位管理员清空用户授权' });
  assert.equal(state.lastResult.ok, true);
  const firstGrant = structuredClone(state.grants);
  state = act(state, 'SAVE_GRANT', { scope: 'user', objectId: 'user01', models: null, version: grantVersion, reason: '旧版本管理员尝试覆盖' });
  assert.equal(state.lastResult.ok, false);
  assert.deepEqual(state.grants, firstGrant);
  const budget = userBudget(state);
  const version = budget.version;
  state = act(state, 'ADJUST_BUDGET', { id: budget.id, limit: 50, version, reason: '第一位管理员调整' });
  assert.equal(state.lastResult.ok, true);
  const savedBudget = structuredClone(userBudget(state));
  state = act(state, 'ADJUST_BUDGET', { id: budget.id, limit: 60, version, reason: '旧版本管理员尝试覆盖' });
  assert.equal(state.lastResult.ok, false);
  assert.deepEqual(userBudget(state), savedBudget);
});

test('F03：初始凭据72小时到期不能登录或改密，过期不开放业务权限', () => {
  let state = enterpriseInitial('onboarding');
  state = act(state, 'CREATE_DEPARTMENT', { code: 'DA', name: '产品部', parentCode: null });
  state = act(state, 'CREATE_USER', { login: 'user01', name: '林晓', departmentCode: 'DA', jobNumber: '00123', email: 'user01@example.invalid' });
  state = act(state, 'DELIVER_CREDENTIAL', { id: 'user01' });
  state = act(state, 'CLIENT_LOGIN', { login: 'user01' });
  assert.equal(state.client.session, 'restricted');
  state = act(state, 'ADVANCE_TIME', { milliseconds: 72 * 3600000 + 1 });
  state = act(state, 'CLIENT_LOGIN', { login: 'user01' });
  assert.equal(state.lastResult.ok, false);
  state = act(state, 'CLIENT_CHANGE_PASSWORD', { password: 'Expired-Password-2026!', confirmation: 'Expired-Password-2026!' });
  assert.equal(state.lastResult.ok, false);
  assert.equal(selectors.user(state, 'user01').status, 'pendingPassword');
  assert.notEqual(state.client.session, 'active');
  assert.equal(selectors.canStart(state, { goal: '过期凭据不能执行任务' }).ok, false);
  assert.equal(JSON.stringify(state).includes('Expired-Password-2026!'), false);
});

test('XLSX导入拒绝CSV和错误整批，合法账号及工号前导零保留，批次重复提交不多写', () => {
  let state = enterpriseInitial('ready');
  const before = state.users.length;
  const row = { login: '0001', name: '测试员工甲', departmentCode: 'DA', jobNumber: '00123', email: '' };
  state = act(state, 'PREVIEW_IMPORT', { kind: 'people', mode: 'create', fileName: 'people.csv', rows: [row] });
  assert.equal(state.lastResult.ok, false);
  assert.equal(state.users.length, before);
  state = act(state, 'PREVIEW_IMPORT', { kind: 'people', mode: 'create', fileName: 'people-errors.xlsx', rows: [{ ...row, login: 'abc001', jobNumber: '123' }, { ...row, login: 'ABC001', jobNumber: '124' }] });
  assert.equal(state.lastResult.ok, false);
  const badBatch = state.importPreview.batchId;
  state = act(state, 'COMMIT_IMPORT', { batchId: badBatch });
  assert.equal(state.lastResult.ok, false);
  assert.equal(state.users.length, before);
  state = act(state, 'PREVIEW_IMPORT', { kind: 'people', mode: 'create', fileName: 'people-template.xlsx', rows: [row] });
  assert.equal(state.lastResult.ok, true);
  const batchId = state.importPreview.batchId;
  assert.equal(state.users.length, before, '预览不写入人员');
  state = act(state, 'COMMIT_IMPORT', { batchId });
  assert.equal(state.lastResult.ok, true);
  assert.equal(state.users.length, before + 1);
  assert.equal(selectors.user(state, '0001').jobNumber, '00123');
  assert.equal(selectors.user(state, '0001').role, 'employee');
  const committed = { users: structuredClone(state.users), batches: structuredClone(state.importBatches), budget: structuredClone(state.budget) };
  state = act(state, 'COMMIT_IMPORT', { batchId });
  assert.deepEqual({ users: state.users, batches: state.importBatches, budget: state.budget }, committed);
  assert.equal(JSON.stringify(state.managementLogs).includes('password'), false);
});

test('F04：预算 10+20=30，待核对5属于预留，首次15预留被用户40原子拒绝', () => {
  let state = clientReady(enterpriseInitial('ready'), 40);
  const rows = balances(state);
  assert.equal(rows.length, 3);
  for (const row of rows) {
    assert.equal(row.settled, 10);
    assert.equal(row.reserved, 20);
    assert.equal(row.pending, 5);
    assert.equal(occupancy(row), 30);
    assert.ok(row.pending <= row.reserved);
  }
  assert.equal(selectors.budgetFor(state, 'user01').available, 10);
  const before = { tasks: state.tasks.length, requests: state.requests.length, attempts: state.attempts.length, balances: rows };
  state = act(state, 'CREATE_TASK', { goal: '尝试新任务', modelId: 'MODEL-A', scenario: 'allow' });
  assert.equal(state.lastResult.ok, false);
  assert.deepEqual({ tasks: state.tasks.length, requests: state.requests.length, attempts: state.attempts.length, balances: balances(state) }, before);
});

test('F04：低于占用29被拒，调50不自动运行；主动重试各适用层预留15、结算4释放11', () => {
  let state = clientReady(enterpriseInitial('ready'), 40);
  const budgetId = userBudget(state).id;
  state = act(state, 'ADJUST_BUDGET', { id: budgetId, limit: 29, reason: '测试下限' });
  assert.equal(state.lastResult.ok, false);
  assert.equal(userBudget(state).limit, 40);
  const counts = [state.tasks.length, state.requests.length, state.attempts.length];
  state = act(state, 'ADJUST_BUDGET', { id: budgetId, limit: 50, reason: '员工申请增加预算' });
  assert.equal(state.lastResult.ok, true);
  assert.deepEqual([state.tasks.length, state.requests.length, state.attempts.length], counts);
  state = createTask(state);
  const attemptId = task(state).attemptId;
  for (const row of balances(state)) assert.deepEqual([row.settled, row.reserved, row.pending], [10, 35, 5]);
  const attempt = state.attempts.find(row => row.id === attemptId);
  assert.equal(attempt.reservation, 15);
  assert.equal(attempt.budgetIds.length, 3);
  state = complete(state);
  for (const row of balances(state)) assert.deepEqual([row.settled, row.reserved, row.pending], [14, 20, 5]);
  assert.equal(state.attempts.find(row => row.id === attemptId).cost, 4);
});

test('F04：任一预算层不足都拒绝整次预留，不部分写入其他预算层', () => {
  for (const scope of ['enterprise', 'department', 'user']) {
    let state = clientReady(enterpriseInitial('ready'), 50);
    const row = selectors.budgetFor(state, 'user01').rows.find(budget => budget.scope === scope);
    state = act(state, 'ADJUST_BUDGET', { id: row.id, limit: 40, reason: `验证 ${scope} 层级预算不足` });
    assert.equal(state.lastResult.ok, true);
    const before = { counts: [state.tasks.length, state.requests.length, state.attempts.length], balances: balances(state) };
    state = act(state, 'CREATE_TASK', { goal: `${scope} 预算不足时尝试任务`, modelId: 'MODEL-A', scenario: 'allow' });
    assert.equal(state.lastResult.ok, false);
    assert.deepEqual({ counts: [state.tasks.length, state.requests.length, state.attempts.length], balances: balances(state) }, before);
  }
});

test('F04：U1无证据不能释放，费用3核清预留5；重复及迟到证据均不二次计费', () => {
  let state = enterpriseInitial('ready');
  assert.ok(state.attempts.find(attempt => attempt.id === 'U1'));
  const before = balances(state);
  state = act(state, 'RECONCILE_ATTEMPT', { id: 'U1', evidence: '', reason: '缺少证据样例', cost: 3, operationId: 'REC-U1-EMPTY' });
  assert.equal(state.lastResult.ok, false);
  assert.deepEqual(balances(state), before);
  const payload = { id: 'U1', evidence: 'gateway:usage-U1-001', reason: '按合成网关核定费用', cost: 3, operationId: 'REC-U1-001' };
  state = act(state, 'RECONCILE_ATTEMPT', payload);
  assert.equal(state.lastResult.ok, true);
  for (const row of balances(state)) assert.deepEqual([row.settled, row.reserved, row.pending], [13, 15, 0]);
  const settled = { balances: balances(state), adjustments: structuredClone(state.attempts.find(row => row.id === 'U1').adjustments) };
  state = act(state, 'RECONCILE_ATTEMPT', payload);
  assert.deepEqual({ balances: balances(state), adjustments: state.attempts.find(row => row.id === 'U1').adjustments }, settled);
  state = act(state, 'RECONCILE_ATTEMPT', { ...payload, operationId: 'REC-U1-LATE' });
  assert.deepEqual({ balances: balances(state), adjustments: state.attempts.find(row => row.id === 'U1').adjustments }, settled);
});

test('F05：三个策略样例分别为允许、单操作确认和硬拒绝', () => {
  const state = act(enterpriseInitial('ready'), 'VALIDATE_POLICY');
  assert.equal(state.policies.validation.valid, true);
  const cases = selectors.policyCases(state);
  for (const [action, resource, expected] of [['read', 'workspace', 'ALLOW'], ['write', 'report', 'CONFIRM'], ['read', 'outside', 'DENY']]) {
    const sample = cases.find(row => row.input.action === action && row.input.resource === resource);
    assert.ok(sample, `${action}/${resource} 样例缺失`);
    assert.equal(sample.expected, expected);
    assert.equal(sample.actual, expected);
    assert.equal(sample.passed, true);
    assert.ok(sample.matchedRules.length > 0);
  }
});

test('F05：合法多规则按 DENY>CONFIRM>WARN>ALLOW 合并，顺序不变更结果和最高级理由', () => {
  for (const [decisions, expected] of [
    [['ALLOW', 'DENY'], 'DENY'],
    [['ALLOW', 'CONFIRM'], 'CONFIRM'],
    [['ALLOW', 'WARN'], 'WARN'],
    [['WARN', 'CONFIRM', 'DENY', 'ALLOW'], 'DENY'],
  ]) {
    const rules = decisions.map((decision, index) => ({ id: `R-${index}`, action: 'read', resource: 'workspace', decision, reason: `理由-${index}` }));
    assert.equal(evaluatePolicy(rules, { action: 'read', resource: 'workspace' }).decision, expected);
    assert.deepEqual(evaluatePolicy(rules, { action: 'read', resource: 'workspace' }), evaluatePolicy([...rules].reverse(), { action: 'read', resource: 'workspace' }));
  }
  const highest = [{ id: 'Z-DENY', decision: 'DENY', reason: '理由 Z' }, { id: 'A-DENY', decision: 'DENY', reason: '理由 A' }, { id: 'B-ALLOW', decision: 'ALLOW', reason: '低等级理由' }].map(rule => ({ ...rule, action: 'read', resource: '*' }));
  const merged = evaluatePolicy(highest, { action: 'read', resource: 'outside' });
  assert.equal(merged.decision, 'DENY');
  assert.ok(merged.reason.includes('理由 A'));
  assert.ok(merged.reason.includes('理由 Z'));
  assert.equal(merged.reason.includes('低等级理由'), false);
  assert.deepEqual(merged, evaluatePolicy([...highest].reverse(), { action: 'read', resource: 'outside' }));
});

test('F05：合法重叠可发布；重复 ruleId 是配置错误且禁止发布', () => {
  let state = enterpriseInitial('ready');
  const overlapping = [...state.policies.draft.rules, { id: 'OUTSIDE-ALLOW', action: 'read', resource: 'outside', decision: 'ALLOW', reason: '低级规则不能覆盖拒绝' }];
  state = act(state, 'SAVE_POLICY_DRAFT', { rules: overlapping });
  state = act(state, 'VALIDATE_POLICY');
  assert.equal(state.policies.validation.valid, true);
  const versions = state.policies.versions.length;
  const oldLoaded = state.client.policyVersion;
  state = act(state, 'PUBLISH_POLICY', { reason: '合法合并样例核对通过', operationId: 'PUB-VALID-MERGE' });
  assert.equal(state.lastResult.ok, true);
  assert.equal(state.policies.versions.length, versions + 1);
  assert.notEqual(state.policies.targetVersion, oldLoaded);
  assert.equal(state.client.policyVersion, oldLoaded, '发布不能代表客户端已加载');
  state = act(state, 'LOAD_POLICY');
  assert.equal(state.client.policyVersion, state.policies.targetVersion);
  const duplicate = [...state.policies.draft.rules, { ...state.policies.draft.rules[0] }];
  state = act(state, 'SAVE_POLICY_DRAFT', { rules: duplicate });
  state = act(state, 'VALIDATE_POLICY');
  assert.equal(state.policies.validation.valid, false);
  assert.ok(JSON.stringify(state.policies.validation.errors).includes('DUPLICATE_RULE_ID'));
  const before = { target: state.policies.targetVersion, versions: state.policies.versions.length };
  state = act(state, 'PUBLISH_POLICY', { reason: '不能发布重复规则', operationId: 'PUB-DUPLICATE' });
  assert.equal(state.lastResult.ok, false);
  assert.deepEqual({ target: state.policies.targetVersion, versions: state.policies.versions.length }, before);
});

test('F05：task级确认、LOG_ONLY和排序取首条合并均为非法配置，验证及发布明确拒绝', () => {
  for (const [change, expectedCode] of [
    [{ confirmationScope: 'task' }, 'INVALID_CONFIRMATION_SCOPE'],
    [{ decision: 'LOG_ONLY' }, 'UNSUPPORTED_DECISION'],
    [{ confirmationTtl: 301 }, 'INVALID_CONFIRMATION_TTL'],
  ]) {
    let state = enterpriseInitial('ready');
    const rules = state.policies.draft.rules.map(rule => rule.decision === 'CONFIRM' ? { ...rule, ...change } : rule);
    state = act(state, 'SAVE_POLICY_DRAFT', { rules });
    state = act(state, 'VALIDATE_POLICY');
    assert.equal(state.policies.validation.valid, false);
    assert.ok(state.policies.validation.errors.some(error => error.code === expectedCode));
    const versions = state.policies.versions.length;
    state = act(state, 'PUBLISH_POLICY', { reason: '非法配置不能发布' });
    assert.equal(state.lastResult.ok, false);
    assert.equal(state.policies.versions.length, versions);
  }
  let state = act(enterpriseInitial('ready'), 'SAVE_POLICY_DRAFT', { mergeStrategy: 'priority_first_match' });
  state = act(state, 'VALIDATE_POLICY');
  assert.equal(state.policies.validation.valid, false);
  assert.ok(state.policies.validation.errors.some(error => error.code === 'UNSUPPORTED_COMBINATION'));
  state = act(state, 'PUBLISH_POLICY', { reason: '按首条排序无法满足固定严格合并' });
  assert.equal(state.lastResult.ok, false);
});

test('F05：加载失败保留实际已加载版本，任务不能伪称目标策略已生效', () => {
  let state = clientReady();
  const loaded = state.client.policyVersion;
  state = act(state, 'VALIDATE_POLICY');
  state = act(state, 'PUBLISH_POLICY', { reason: '验证加载失败', operationId: 'PUB-LOAD-FAIL' });
  const target = state.policies.targetVersion;
  assert.notEqual(target, loaded);
  state = act(state, 'LOAD_POLICY', { fail: true, message: 'DEV-1 合成校验失败' });
  assert.equal(state.client.policyVersion, loaded);
  assert.equal(state.client.policyStatus, 'failed');
  assert.ok(state.client.policyError.includes('校验失败'));
  const before = state.tasks.length;
  state = act(state, 'CREATE_TASK', { goal: '失败后开始受管任务', modelId: 'MODEL-A', scenario: 'allow' });
  if (state.lastResult.ok) assert.equal(task(state).policyVersion, loaded);
  else assert.equal(state.tasks.length, before);
});

test('确认绑定单操作，错误操作不能消费；正确消费一次仍须执行才有产物', () => {
  let state = advanceUntil(createTask(clientReady(), 'confirm'), row => row.status === 'waiting');
  const confirmation = structuredClone(task(state).confirmation);
  assert.ok(confirmation.operationId);
  assert.ok(confirmation.parameterDigest);
  assert.ok(confirmation.deadline > state.now);
  assert.equal(task(state).artifact, null);
  state = act(state, 'CONFIRM_OPERATION', { operationId: 'OTHER-OPERATION' });
  assert.equal(state.lastResult.ok, false);
  assert.equal(task(state).status, 'waiting');
  assert.equal(task(state).confirmation.consumed, false);
  state = act(state, 'CONFIRM_OPERATION', { operationId: confirmation.operationId });
  assert.equal(task(state).confirmation.consumed, true);
  assert.equal(task(state).status, 'running');
  assert.equal(task(state).artifact, null);
  const before = execution(state);
  state = act(state, 'CONFIRM_OPERATION', { operationId: confirmation.operationId });
  assert.deepEqual(execution(state), before);
  state = complete(state);
  assert.ok(task(state).artifact);
});

test('拒绝或过期确认均无被禁副作用，过期授权不能再次消费', () => {
  for (const type of ['REFUSE_OPERATION', 'EXPIRE_CONFIRMATION']) {
    let state = advanceUntil(createTask(clientReady(), 'confirm'), row => row.status === 'waiting');
    const operationId = task(state).confirmation.operationId;
    if (type === 'EXPIRE_CONFIRMATION') {
      const waiting = execution(state);
      state = act(state, 'EXPIRE_CONFIRMATION');
      assert.deepEqual(execution(state), waiting, '截止前不应伪造确认过期');
      state = act(state, 'ADVANCE_TIME', { milliseconds: task(state).confirmation.deadline - state.now + 1 });
    }
    state = act(state, type);
    assert.equal(task(state).status, 'paused');
    assert.equal(task(state).artifact, null);
    const before = execution(state);
    state = act(state, 'CONFIRM_OPERATION', { operationId });
    assert.deepEqual(execution(state), before);
  }
  let state = advanceUntil(createTask(clientReady(), 'confirm'), row => row.status === 'waiting');
  const operationId = task(state).confirmation.operationId;
  state = act(state, 'ADVANCE_TIME', { milliseconds: task(state).confirmation.deadline - state.now + 1 });
  state = act(state, 'CONFIRM_OPERATION', { operationId });
  assert.equal(state.lastResult.ok, false);
  assert.notEqual(task(state).status, 'running');
  assert.equal(task(state).artifact, null);
  assert.equal(task(state).confirmation.consumed, true, '到期确认已关闭，不能再次消费或执行');
});

test('硬拒绝不能通过确认覆盖；工具故障与策略拒绝保持不同', () => {
  const denied = advanceUntil(createTask(clientReady(), 'deny'), row => row.status === 'paused' || row.status === 'failed');
  assert.equal(task(denied).artifact, null);
  const events = selectors.taskEvents(denied);
  assert.ok(events.some(event => event.decision === 'DENY' || event.decision === '拒绝'));
  const confirmed = act(denied, 'CONFIRM_OPERATION');
  assert.deepEqual(execution(confirmed), execution(denied));
  const failed = advanceUntil(createTask(clientReady(), 'failure'), row => row.status === 'failed');
  assert.equal(task(failed).artifact, null);
  assert.ok(selectors.taskEvents(failed).some(event => event.decision === 'ALLOW' || event.decision === '允许'));
});

test('撤权先 dirty 与取消中、无停止证据转未知，迟到证据只核对且恢复必须新 thread', () => {
  let state = createTask();
  state = act(state, 'STEP_TASK');
  const original = { id: task(state).id, thread: task(state).thread, turn: task(state).turn, generation: task(state).generation };
  state = act(state, 'DISABLE_USER', { id: 'user01', reason: '撤销企业账号', confirmLogin: 'user01' });
  assert.equal(state.lastResult.ok, true);
  assert.equal(task(state).dirty, true);
  assert.equal(task(state).status, 'cancelling');
  state = act(state, 'STOP_TIMEOUT');
  assert.equal(task(state).status, 'unknown');
  const counts = [state.tasks.length, state.requests.length, state.attempts.length];
  state = act(state, 'NEW_CLEAN_TASK', { goal: '未知时尝试恢复' });
  assert.equal(state.lastResult.ok, false);
  assert.deepEqual([state.tasks.length, state.requests.length, state.attempts.length], counts);
  state = act(state, 'CONTINUE_TASK', { text: '继续旧任务' });
  assert.equal(state.lastResult.ok, false);
  const unknownBalances = balances(state);
  state = act(state, 'STOP_PROOF', { evidence: 'process:stop-proof-001' });
  assert.equal(task(state).status, 'cancelled');
  assert.deepEqual(balances(state), unknownBalances, '仅有停止证据不能释放尚未核清的费用');
  assert.deepEqual({ id: task(state).id, thread: task(state).thread, turn: task(state).turn, generation: task(state).generation }, original);
  assert.ok(task(state).events.some(event => event.result === '结果未知' || event.result === 'unknown'));
  assert.equal(task(state).artifact, null);
  state = act(state, 'ENABLE_USER', { id: 'user01', reason: '核清停止后恢复资格' });
  state = act(state, 'CLIENT_LOGIN', { login: 'user01' });
  state = act(state, 'CLIENT_REFRESH');
  state = act(state, 'CLIENT_SELECT_MODEL', { id: 'MODEL-A' });
  state = act(state, 'ADJUST_BUDGET', { id: userBudget(state).id, limit: 60, reason: '保留未知费用的前提下授予新请求额度' });
  assert.equal(state.lastResult.ok, true);
  state = act(state, 'NEW_CLEAN_TASK', { id: original.id, goal: '新授权的干净任务' });
  assert.equal(state.lastResult.ok, true, state.lastResult.message);
  assert.notEqual(task(state).thread, original.thread);
  assert.notEqual(task(state).id, original.id);
  assert.equal(state.tasks.find(row => row.id === original.id).dirty, true);
});

test('模型撤权不静默换 B，旧任务上下文失效并请求停止', () => {
  let state = createTask();
  state = act(state, 'REVOKE_MODEL', { userId: 'user01', modelId: 'MODEL-A', reason: '撤回默认模型授权' });
  assert.equal(state.lastResult.ok, true);
  assert.equal(task(state).dirty, true);
  assert.equal(task(state).status, 'cancelling');
  state = act(state, 'CLIENT_REFRESH');
  assert.notEqual(state.client.modelId, 'MODEL-B');
  assert.equal(selectors.effectiveModels(state, 'user01').ids.includes('MODEL-A'), false);
  const before = state.tasks.length;
  state = act(state, 'CREATE_TASK', { goal: '继续使用失权模型', modelId: 'MODEL-A', scenario: 'allow' });
  assert.equal(state.lastResult.ok, false);
  assert.equal(state.tasks.length, before);
});

test('迟到停止证据与费用核对独立：停止后未知占用仍可凭可靠usage结算一次', () => {
  let state = createTask();
  const attemptId = task(state).attemptId;
  state = act(state, 'CANCEL_TASK');
  state = act(state, 'STOP_TIMEOUT');
  const occupied = balances(state);
  assert.equal(state.attempts.find(row => row.id === attemptId).cost, null);
  state = act(state, 'STOP_PROOF', { evidence: 'process:stop-proof-ledger' });
  assert.equal(task(state).status, 'cancelled');
  assert.deepEqual(balances(state), occupied);
  const payload = { id: attemptId, evidence: 'gateway:stopped-task-usage-4', reason: '停止核清后收到可靠费用证据', cost: 4, operationId: 'REC-STOPPED-4' };
  state = act(state, 'RECONCILE_ATTEMPT', payload);
  assert.equal(state.lastResult.ok, true, state.lastResult.message);
  for (const row of balances(state)) assert.deepEqual([row.settled, row.reserved, row.pending], [14, 20, 5]);
  assert.equal(task(state).status, 'cancelled', '费用核对不能改变已停止执行状态');
  const reconciled = { balances: balances(state), task: execution(state) };
  state = act(state, 'RECONCILE_ATTEMPT', payload);
  assert.deepEqual({ balances: balances(state), task: execution(state) }, reconciled);
});

test('重连仅保留标识与事件，不创建任务、请求、attempt 或新 turn', () => {
  const waiting = advanceUntil(createTask(clientReady(), 'confirm'), row => row.status === 'waiting');
  const unknown = act(act(createTask(), 'CANCEL_TASK'), 'STOP_TIMEOUT');
  for (const source of [waiting, unknown, complete(createTask())]) {
    const before = { tasks: execution(source), requests: source.requests, attempts: source.attempts, events: source.events, budget: source.budget };
    const result = act(source, 'RECONNECT');
    assert.deepEqual({ tasks: execution(result), requests: result.requests, attempts: result.attempts, events: result.events, budget: result.budget }, before);
  }
});

test('部门管理员仅见 DA 范围，正文和未知账本核对拒绝；员工不能改管理对象', () => {
  let state = act(enterpriseInitial('ready'), 'SET_ROLE', { role: 'departmentAdmin' });
  assert.equal(selectors.canAccessUser(state, 'user01'), true);
  assert.equal(selectors.canAccessUser(state, 'user02'), false);
  assert.equal(selectors.visibleUsers(state).some(row => row.id === 'user02'), false);
  assert.equal(selectors.visibleTasks(state).some(row => row.departmentCode === 'DB'), false);
  assert.equal(selectors.visibleRequests(state).some(row => row.departmentCode === 'DB'), false);
  assert.deepEqual(selectors.visibleReviews(state), []);
  const reviewId = state.reviews[0].id;
  state = act(state, 'DOWNLOAD_REVIEW', { id: reviewId, part: 'both' });
  assert.equal(state.lastResult.ok, false);
  assert.equal(state.lastResult.download, undefined);
  const before = balances(state);
  state = act(state, 'RECONCILE_ATTEMPT', { id: 'U1', evidence: 'gateway:usage-U1-001', reason: '部门角色越权核对', cost: 3, operationId: 'REC-DEPT-DENY' });
  assert.equal(state.lastResult.ok, false);
  assert.deepEqual(balances(state), before);
  state = act(state, 'SET_ROLE', { role: 'employee' });
  const departments = structuredClone(state.departments);
  state = act(state, 'CREATE_DEPARTMENT', { code: 'EVIL', name: '员工越权新建', parentCode: null });
  assert.equal(state.lastResult.ok, false);
  assert.deepEqual(state.departments, departments);
  assert.equal(selectors.visibleTasks(state).some(row => row.userId !== 'user01'), false);
});

test('正文完整性与归档分别保存，完整/待归档可读，响应失败不阻止单独请求下载', () => {
  let state = enterpriseInitial('ready');
  const id = state.reviews.find(row => row.id === 'REV-F')?.id ?? state.reviews[0].id;
  state = act(state, 'SET_REVIEW_STATE', { id, part: 'request', integrity: 'COMPLETE', archiveStatus: 'PENDING' });
  assert.equal(state.lastResult.ok, true);
  let review = state.reviews.find(row => row.id === id);
  assert.equal(review.request.integrity, 'COMPLETE');
  assert.equal(review.request.archiveStatus, 'PENDING');
  state = act(state, 'DOWNLOAD_REVIEW', { id, part: 'request' });
  assert.equal(state.lastResult.ok, true);
  assert.ok(state.lastResult.download);
  state = act(state, 'SET_REVIEW_STATE', { id, part: 'response', integrity: 'SAVE_FAILED', archiveStatus: null, missingReason: '合成容量不足' });
  review = state.reviews.find(row => row.id === id);
  assert.equal(review.request.integrity, 'COMPLETE');
  assert.equal(review.request.archiveStatus, 'PENDING');
  assert.equal(review.response.integrity, 'SAVE_FAILED');
  assert.equal(review.response.archiveStatus, null);
  for (const part of ['response', 'both']) {
    state = act(state, 'DOWNLOAD_REVIEW', { id, part });
    assert.equal(state.lastResult.ok, false);
    assert.equal(state.lastResult.download, undefined);
  }
  state = act(state, 'DOWNLOAD_REVIEW', { id, part: 'request' });
  assert.equal(state.lastResult.ok, true);
  assert.equal(state.lastResult.download.includes('report.md'), false, '网关正文不能混入本地报告产物');
});

test('正文过期清内容并禁下载，未知费用与占用不受正文生命周期影响', () => {
  let state = enterpriseInitial('ready');
  const id = state.reviews.find(row => row.id === 'REV-F')?.id ?? state.reviews[0].id;
  const before = balances(state);
  state = act(state, 'EXPIRE_REVIEW', { id });
  const review = state.reviews.find(row => row.id === id);
  for (const part of ['request', 'response']) {
    assert.equal(review[part].integrity, 'EXPIRED');
    assert.ok(!review[part].content);
  }
  state = act(state, 'DOWNLOAD_REVIEW', { id, part: 'both' });
  assert.equal(state.lastResult.ok, false);
  assert.equal(state.lastResult.download, undefined);
  assert.deepEqual(balances(state), before);
  assert.equal(state.attempts.find(row => row.id === 'U1').reservation, 5);
});

test('取消立即关闭确认；30秒无停止回执自动转未知，pending仍属于有效预留', () => {
  let state = advanceUntil(createTask(clientReady(), 'confirm'), row => row.status === 'waiting');
  const operationId = task(state).confirmation.operationId;
  state = act(state, 'CANCEL_TASK');
  assert.equal(task(state).status, 'cancelling');
  assert.equal(task(state).confirmation.consumed, true);
  assert.equal(task(state).artifact, null);
  for (const row of balances(state)) assert.deepEqual([row.settled, row.reserved, row.pending], [10, 35, 5]);
  const cancelling = execution(state);
  state = act(state, 'CONFIRM_OPERATION', { operationId });
  assert.equal(state.lastResult.ok, false);
  assert.deepEqual(execution(state), cancelling);
  state = act(state, 'ADVANCE_TIME', { milliseconds: 29999 });
  assert.equal(task(state).status, 'cancelling');
  state = act(state, 'ADVANCE_TIME', { milliseconds: 1 });
  assert.equal(task(state).status, 'unknown');
  for (const row of balances(state)) {
    assert.deepEqual([row.settled, row.reserved, row.pending], [10, 35, 20]);
    assert.ok(row.pending <= row.reserved);
    assert.equal(occupancy(row), 45);
  }
  const unknown = { execution: execution(state), balances: balances(state) };
  state = act(state, 'ADVANCE_TIME', { milliseconds: 30000 });
  assert.deepEqual({ execution: execution(state), balances: balances(state) }, unknown, '时间推进不能重复登记未知或重复增加pending');
});

test('主动继续产生新代次；第二代次拒绝或取消保留第一代次已经生成的真实报告', () => {
  for (const outcome of ['refuse', 'cancel']) {
    let state = complete(createTask());
    const previous = { thread: task(state).thread, turn: task(state).turn, artifact: structuredClone(task(state).artifact), events: structuredClone(task(state).events) };
    assert.deepEqual(task(state).artifacts, [previous.artifact]);
    state = act(state, 'CONTINUE_TASK', { text: '补充新的经营建议' });
    assert.equal(task(state).generation, 2);
    assert.equal(task(state).thread, previous.thread);
    assert.notEqual(task(state).turn, previous.turn);
    assert.equal(task(state).artifact, null);
    assert.deepEqual(task(state).artifacts, [previous.artifact]);
    state = advanceUntil(state, row => row.status === 'waiting');
    if (outcome === 'refuse') {
      state = act(state, 'REFUSE_OPERATION');
      assert.equal(task(state).status, 'paused');
    } else {
      state = act(state, 'CANCEL_TASK');
      state = act(state, 'ADVANCE_TIME', { milliseconds: 30000 });
      assert.equal(task(state).status, 'unknown');
      state = act(state, 'STOP_PROOF', { evidence: 'process:G2-stop-preserves-G1-report' });
      assert.equal(task(state).status, 'cancelled');
    }
    assert.equal(task(state).artifact, null, '未完成的第二代次没有新产物');
    assert.deepEqual(task(state).artifacts, [previous.artifact]);
    assert.deepEqual(task(state).events.slice(0, previous.events.length), previous.events);
    for (const value of ['200', '250', '25%']) assert.ok(task(state).artifacts[0].content.includes(value));
    assert.equal(task(state).artifacts[0].generation, 1);
  }
});

test('从 POL-12 创建草稿后发布独立 POL-14，历史版本不可变且实际加载目标必须存在', () => {
  let state = enterpriseInitial('ready');
  const original12 = structuredClone(state.policies.versions.find(version => version.id === 'POL-12'));
  state = act(state, 'SAVE_POLICY_DRAFT', { name: '合成策略 POL-13' });
  state = act(state, 'VALIDATE_POLICY');
  assert.equal(state.policies.validation.valid, true);
  state = act(state, 'PUBLISH_POLICY', { reason: '发布第一份新策略', operationId: 'PUB-IMMUTABLE-13' });
  assert.equal(state.policies.targetVersion, 'POL-13');
  const original13 = structuredClone(state.policies.versions.find(version => version.id === 'POL-13'));
  state = act(state, 'CLONE_POLICY', { id: 'POL-12' });
  assert.equal(state.policies.draft.baseVersion, 'POL-12');
  assert.equal(state.policies.validation, null);
  state = act(state, 'VALIDATE_POLICY');
  assert.equal(state.policies.validation.valid, true, JSON.stringify(state.policies.validation.errors));
  state = act(state, 'PUBLISH_POLICY', { reason: '以 POL-12 为基础形成新版本', operationId: 'PUB-IMMUTABLE-14' });
  assert.equal(state.lastResult.ok, true);
  assert.equal(state.policies.targetVersion, 'POL-14');
  assert.deepEqual(state.policies.versions.map(version => version.id), ['POL-12', 'POL-13', 'POL-14']);
  assert.deepEqual(state.policies.versions.find(version => version.id === 'POL-12'), original12);
  assert.deepEqual(state.policies.versions.find(version => version.id === 'POL-13'), original13);
  assert.equal(state.client.policyVersion, 'POL-12');
  state = act(state, 'LOAD_POLICY');
  assert.equal(state.lastResult.ok, true);
  assert.equal(state.client.policyVersion, 'POL-14');
  assert.ok(state.policies.versions.some(version => version.id === state.client.policyVersion));
  const loaded = structuredClone(state.policies.versions.find(version => version.id === 'POL-14'));
  state = act(state, 'SAVE_POLICY_DRAFT', { name: '后续草稿变化' });
  assert.deepEqual(state.policies.versions.find(version => version.id === 'POL-14'), loaded);
});

test('普通聊天不注入文件工具和Skill，未注入制品撤回不会停止聊天；响应和账本仍受管理', () => {
  let state = clientReady();
  const content = '---\nname: 合成聊天隔离能力\nversion: 1.1.0\n---\n只分析公开合成数字。';
  state = act(state, 'OPS_UPLOAD', { name: '合成聊天隔离能力', kind: 'Skill', version: '1.1.0', publisher: '示例企业', source: '企业上传', compatibility: 'PRD-v1', entry: 'SKILL.md', permissions: '获准工作区', changeNote: '验证聊天与未注入能力隔离', archiveFiles: ['SKILL.md'], size: Buffer.byteLength(content), digest: createHash('sha256').update(content).digest('hex'), content, scenario: 'GOOD' });
  assert.equal(state.lastResult.ok, true);
  const versionId = state.lastResult.objectId;
  state = act(state, 'OPS_ARTIFACT_SCAN', { versionId, scenario: 'GOOD' });
  state = act(state, 'OPS_ARTIFACT_APPROVE', { versionId, reason: '合成必要检查齐全' });
  state = act(state, 'OPS_ARTIFACT_ENABLE', { versionId });
  assert.equal(state.lastResult.ok, true);
  state = act(state, 'CREATE_TASK', { goal: '聊聊企业受管使用规则', workspace: '', modelId: 'MODEL-A' });
  assert.equal(state.lastResult.ok, true);
  assert.equal(task(state).kind, 'chat');
  assert.deepEqual(task(state).toolSnapshot, []);
  assert.equal(task(state).versionId, null);
  assert.equal(task(state).artifactDigest, null);
  state = act(state, 'STEP_TASK');
  assert.equal(task(state).status, 'running');
  state = act(state, 'OPS_ARTIFACT_REVOKE', { versionId, reason: '仅撤回未注入聊天的后续Skill' });
  assert.equal(state.lastResult.ok, true);
  assert.equal(task(state).dirty, false);
  assert.equal(task(state).status, 'running');
  state = act(state, 'STEP_TASK');
  assert.equal(task(state).status, 'completed');
  assert.ok(task(state).assistantText);
  assert.equal(task(state).artifact, null);
  assert.deepEqual(task(state).artifacts, []);
  assert.deepEqual(task(state).toolSnapshot, []);
  assert.equal(state.attempts.find(attempt => attempt.id === task(state).attemptId).cost, 4);
  for (const row of balances(state)) assert.deepEqual([row.settled, row.reserved, row.pending], [14, 20, 5]);
});

test('导入预览31分钟后失效，提交整批零写入，人员与预算均不产生新对象', () => {
  let state = enterpriseInitial('ready');
  state = act(state, 'PREVIEW_IMPORT', { kind: 'people', mode: 'create', fileName: 'people-template.xlsx', rows: [{ login: '0001', name: '超期预览员工', departmentCode: 'DA', jobNumber: '00123', email: '' }] });
  assert.equal(state.lastResult.ok, true);
  const batchId = state.importPreview.batchId;
  const before = { users: structuredClone(state.users), budget: structuredClone(state.budget), batches: structuredClone(state.importBatches) };
  state = act(state, 'ADVANCE_TIME', { milliseconds: 31 * 60000 });
  state = act(state, 'COMMIT_IMPORT', { batchId });
  assert.equal(state.lastResult.ok, false);
  assert.deepEqual({ users: state.users, budget: state.budget, batches: state.importBatches }, before);
});

test('all筛选保留真实数据；10001行容量样例拒绝，21行导出实际含21行且24小时后禁下载', () => {
  let state = enterpriseInitial('ready');
  const filters = { user: 'all', department: 'all', model: 'all', result: 'all' };
  const realRequests = structuredClone(state.requests);
  state = act(state, 'EXPORT_USAGE', { filters });
  assert.equal(state.lastResult.ok, true);
  assert.equal(state.exports[0].rows, realRequests.length);
  assert.equal(state.exports[0].content.split('\n').length, realRequests.length + 1);
  assert.equal(state.exports[0].simulation, false);
  const exportsBefore = structuredClone(state.exports);
  state = act(state, 'EXPORT_USAGE', { filters: { ...filters, rowCount: 10001 } });
  assert.equal(state.lastResult.ok, false);
  assert.deepEqual(state.exports, exportsBefore);
  state = act(state, 'EXPORT_USAGE', { filters: { ...filters, rowCount: 21 } });
  assert.equal(state.lastResult.ok, true);
  const entry = state.exports[0];
  assert.equal(entry.rows, 21);
  assert.equal(entry.content.split('\n').length, 22);
  assert.equal(entry.simulation, true, '容量数据明确标记合成，不能伪造真实账本请求');
  assert.deepEqual(state.requests, realRequests);
  state = act(state, 'DOWNLOAD_EXPORT', { id: entry.id });
  assert.equal(state.lastResult.ok, true);
  assert.equal(state.lastResult.download.split('\n').length, 22);
  state = act(state, 'ADVANCE_TIME', { milliseconds: 24 * 3600000 + 1 });
  state = act(state, 'DOWNLOAD_EXPORT', { id: entry.id });
  assert.equal(state.lastResult.ok, false);
  assert.equal(state.lastResult.download, undefined);
});

test('SLO允许100%目标与独立P95，零样本保持不足且所有数值有定义', () => {
  let state = enterpriseInitial('ready');
  assert.equal(state.slo.enabled, false);
  state = act(state, 'SLO_SAVE', { config: { metric: 'successRate', target: 100 } });
  assert.equal(state.lastResult.ok, true);
  state = act(state, 'SLO_PREVIEW');
  state = act(state, 'SLO_PUBLISH', { reason: '验证100%成功率边界' });
  assert.equal(state.lastResult.ok, true);
  state = act(state, 'SLO_SAMPLE', { sampleCount: 0, age: 0, rate: 100 });
  assert.equal(state.slo.status, 'insufficient');
  state = act(state, 'SLO_SAMPLE', { sampleCount: 10, age: 0, rate: 100 });
  assert.equal(state.slo.status, 'met');
  state = act(state, 'SLO_SAMPLE', { sampleCount: 10, age: 0, rate: 99 });
  assert.equal(state.slo.status, 'breached');
  const previousHistory = structuredClone(state.slo.history);
  state = act(state, 'SLO_SAVE', { config: { metric: 'p95', target: 1000 } });
  assert.equal(state.lastResult.ok, true);
  state = act(state, 'SLO_PREVIEW');
  state = act(state, 'SLO_PUBLISH', { reason: '验证P95独立阈值' });
  state = act(state, 'SLO_SAMPLE', { sampleCount: 10, age: 0, rate: 900 });
  assert.equal(state.slo.status, 'met');
  state = act(state, 'SLO_SAMPLE', { sampleCount: 10, age: 0, rate: 1001 });
  assert.equal(state.slo.status, 'breached');
  assert.deepEqual(state.slo.history.slice(0, previousHistory.length), previousHistory);
  const checkNumbers = value => {
    if (typeof value === 'number') assert.ok(Number.isFinite(value), 'SLO不得产生NaN或无穷值');
    else if (value && typeof value === 'object') Object.values(value).forEach(checkNumbers);
  };
  checkNumbers(state.slo);
});

test('旧代次operationId不能消费新代次确认，只有当前单操作授权可推进执行', () => {
  let state = advanceUntil(createTask(clientReady(), 'confirm'), row => row.status === 'waiting');
  const firstConfirmation = structuredClone(task(state).confirmation);
  state = act(state, 'CONFIRM_OPERATION', { operationId: firstConfirmation.operationId });
  state = complete(state);
  const firstArtifact = structuredClone(task(state).artifact);
  state = act(state, 'CONTINUE_TASK', { text: '对报告做第二轮补充' });
  assert.equal(state.lastResult.ok, true);
  state = advanceUntil(state, row => row.status === 'waiting');
  const secondConfirmation = structuredClone(task(state).confirmation);
  assert.notEqual(secondConfirmation.operationId, firstConfirmation.operationId);
  assert.notEqual(secondConfirmation.parameterDigest, firstConfirmation.parameterDigest);
  const waiting = { task: structuredClone(task(state)), balances: balances(state), attempts: structuredClone(state.attempts) };
  state = act(state, 'CONFIRM_OPERATION', { operationId: firstConfirmation.operationId });
  assert.equal(state.lastResult.ok, false);
  assert.deepEqual({ task: task(state), balances: balances(state), attempts: state.attempts }, waiting);
  assert.equal(task(state).confirmation.consumed, false);
  state = act(state, 'CONFIRM_OPERATION', { operationId: secondConfirmation.operationId });
  assert.equal(task(state).status, 'running');
  assert.equal(task(state).confirmation.consumed, true);
  assert.equal(task(state).artifact, null);
  assert.deepEqual(task(state).artifacts, [firstArtifact]);
});

test('文件结果未知阻止同工作区冲突，普通聊天无需该文件能力但仍保留其未知费用', () => {
  let state = createTask();
  state = act(state, 'CANCEL_TASK');
  state = act(state, 'ADVANCE_TIME', { milliseconds: 30000 });
  assert.equal(task(state).status, 'unknown');
  const fileTask = structuredClone(task(state));
  state = act(state, 'ADJUST_BUDGET', { id: userBudget(state).id, limit: 60, reason: '保留未知文件费用后授予普通聊天额度' });
  assert.equal(state.lastResult.ok, true);
  const before = { counts: [state.tasks.length, state.requests.length, state.attempts.length], balances: balances(state) };
  state = act(state, 'CREATE_TASK', { goal: '未知期间尝试同目录写入', workspace: fileTask.workspace, modelId: 'MODEL-A', scenario: 'allow' });
  assert.equal(state.lastResult.ok, false);
  assert.deepEqual({ counts: [state.tasks.length, state.requests.length, state.attempts.length], balances: balances(state) }, before);
  state = act(state, 'CREATE_TASK', { goal: '仅讨论公开受管规则', workspace: '', modelId: 'MODEL-A' });
  assert.equal(state.lastResult.ok, true, state.lastResult.message);
  assert.equal(task(state).kind, 'chat');
  assert.deepEqual(task(state).toolSnapshot, []);
  state = act(act(state, 'STEP_TASK'), 'STEP_TASK');
  assert.equal(task(state).status, 'completed');
  assert.ok(task(state).assistantText);
  assert.equal(task(state).artifact, null);
  assert.deepEqual(state.tasks.find(row => row.id === fileTask.id), fileTask);
  assert.equal(state.attempts.find(row => row.id === fileTask.attemptId).cost, null);
  for (const row of balances(state)) assert.deepEqual([row.settled, row.reserved, row.pending], [14, 35, 20]);
});

test('SLO非法输入使旧预览失效，不能通过旧配置预览或发布绕过校验', () => {
  for (const invalid of [{ target: 101 }, { target: 0 }, { minSamples: 0 }]) {
    let state = enterpriseInitial('ready');
    state = act(state, 'SLO_SAVE', { config: { metric: 'successRate', target: 99 } });
    state = act(state, 'SLO_PREVIEW');
    assert.ok(state.slo.preview);
    const saved = { config: structuredClone(state.slo.config), version: state.slo.version, history: structuredClone(state.slo.history) };
    state = act(state, 'SLO_SAVE', { config: invalid });
    assert.equal(state.lastResult.ok, false);
    assert.equal(state.slo.preview, null);
    state = act(state, 'SLO_PREVIEW');
    assert.equal(state.lastResult.ok, false);
    assert.equal(state.slo.preview, null);
    state = act(state, 'SLO_PUBLISH', { reason: '不能用旧配置绕过非法新输入' });
    assert.equal(state.lastResult.ok, false);
    assert.deepEqual({ config: state.slo.config, version: state.slo.version, history: state.slo.history }, saved);
    assert.equal(state.slo.enabled, false);
    state = act(state, 'SLO_SAVE', { config: { target: 100, minSamples: 10 } });
    state = act(state, 'SLO_PREVIEW');
    state = act(state, 'SLO_PUBLISH', { reason: '修正后重新预览发布' });
    assert.equal(state.lastResult.ok, true);
    assert.equal(state.slo.enabled, true);
  }
});
