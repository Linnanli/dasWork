# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/ai-native-budget-recovery.spec.ts >> actual native budget ACK/read faults, restart and concurrent commands retain original send ownership
- Location: tests/e2e/ai-native-budget-recovery.spec.ts:8:1

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: "VERIFIED"
Received: undefined

Call Log:
- Timeout 45000ms exceeded while waiting on the predicate
```

# Test source

```ts
  1   | import { randomUUID } from 'node:crypto';
  2   | import { writeFile } from 'node:fs/promises';
  3   | import type { AiAccepted, OperationView } from '../../src/api/enterprise/aiTypes.js';
  4   | import { loginPage } from '../fixtures/enterprise.js';
  5   | import { test, expect } from '../fixtures/native-session.js';
  6   | 
  7   | test.skip(process.env.MANAGEMENT_NATIVE_BUDGET_RECOVERY !== 'true', 'Explicit owned actual budget recovery only');
  8   | test('actual native budget ACK/read faults, restart and concurrent commands retain original send ownership', async ({
  9   |   admin,
  10  |   deployment,
  11  |   page
  12  | }, testInfo) => {
  13  |   test.setTimeout(600_000);
  14  |   expect(process.env.MANAGEMENT_NATIVE_SESSION).toBe('true');
  15  |   for (const flag of [
  16  |     'MANAGEMENT_NATIVE_SESSION_FAULTS',
  17  |     'MANAGEMENT_NATIVE_SESSION_ACCESS',
  18  |     'MANAGEMENT_NATIVE_SESSION_BUDGET'
  19  |   ])
  20  |     expect(process.env[flag]).not.toBe('true');
  21  |   const proof: Record<string, any> = {
  22  |     accepted: false,
  23  |     checkpoints: [],
  24  |     scope: 'actual Java/native authenticated budget handlers and management browser; owned transport fault injection',
  25  |     mockEnterpriseLicense: true,
  26  |     modelCalls: 0,
  27  |     paidSupplierCalls: 0,
  28  |     formalAcceptance: false
  29  |   };
  30  |   const checkpoint = (value: string) => {
  31  |     proof.checkpoints.push(value);
  32  |     console.log('NATIVE_BUDGET_RECOVERY ' + value);
  33  |   };
  34  |   const contract = { contractVersion: 'LITELLM_NATIVE_V1', executionBackend: 'LITELLM_DB_API' };
  35  |   const api = async <T = any>(method: string, path: string, body?: object, expected = 200): Promise<T> => {
  36  |     const response = await fetch(deployment.baseURL + '/api/enterprise' + path, {
  37  |       method,
  38  |       headers: {
  39  |         'Content-Type': 'application/json',
  40  |         'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1',
  41  |         Authorization: 'Bearer ' + admin.token
  42  |       },
  43  |       body: body === undefined ? undefined : JSON.stringify(body),
  44  |       signal: AbortSignal.timeout(60_000)
  45  |     });
  46  |     const value = await response.json();
  47  |     expect(response.status, method + ' ' + path + ': ' + (value.errorCode ?? value.code)).toBe(expected);
  48  |     return expected >= 400 ? value : value.data;
  49  |   };
  50  |   const operation = (id: string) => api<OperationView>('GET', '/ai/operations/' + id);
  51  |   const waitState = async (id: string, state: string) => {
  52  |     await expect.poll(async () => (await operation(id)).state, { timeout: 45_000 }).toBe(state);
  53  |     return operation(id);
  54  |   };
  55  |   const path = (id: string) => '/ai/budgets/DEPARTMENT/' + id;
  56  |   const control = (id: string) =>
  57  |     api<{ version: string; writeState: string; cacheState: string; operationId: string | null }>(
  58  |       'GET',
  59  |       path(id) + '/control'
  60  |     );
  61  |   const provision = async (subject: string, id: string) => {
  62  |     const created = await api<any>(
  63  |       'POST',
  64  |       '/ai/native-subjects',
  65  |       {
  66  |         ...contract,
  67  |         commandId: randomUUID(),
  68  |         reason: '明确隔离预算恢复主体',
  69  |         subject,
  70  |         subjectId: id,
  71  |         initialBudgetAction: 'LIMIT',
  72  |         initialLimit: '100'
  73  |       },
  74  |       201
  75  |     );
  76  |     await api(
  77  |       'POST',
  78  |       '/ai/native-subjects/' + created.id + ':provision',
  79  |       { ...contract, commandId: randomUUID(), expectedVersion: created.version, reason: '明确原生预算初始化' },
  80  |       202
  81  |     );
  82  |     await expect
  83  |       .poll(async () => (await api<any>('GET', '/ai/native-subjects/' + created.id)).state, { timeout: 45_000 })
> 84  |       .toBe('VERIFIED');
      |        ^ Error: expect(received).toBe(expected) // Object.is equality
  85  |     return created.id as string;
  86  |   };
  87  |   const mapping = async (id: string) => {
  88  |     expect(id).toMatch(/^[1-9][0-9]*$/);
  89  |     const nativeId = await deployment.sql(
  90  |       "select native_id from enterprise_ai_native_subject where subject_type='DEPARTMENT' and subject_id=" + id
  91  |     );
  92  |     expect(nativeId).toMatch(/^[A-Za-z0-9_-]{1,128}$/);
  93  |     return nativeId;
  94  |   };
  95  |   const intent = async (id: string) => {
  96  |     expect(id).toMatch(/^[a-f0-9-]{36}$/);
  97  |     return JSON.parse(
  98  |       await deployment.sql(`select json_build_object('operationId',operation_id,'sendState',send_state,
  99  |       'sendClaim',send_claim,'writeAckPresent',write_ack_at is not null,'lastCheck',last_check_state,'baseline',baseline)
  100 |       from enterprise_ai_native_budget_intent where operation_id='${id}'`)
  101 |     );
  102 |   };
  103 |   const nativeFacts = async (id: string) =>
  104 |     JSON.parse(
  105 |       await deployment.nativeSql(`select json_build_object(
  106 |     'nativeId',t.tag_name,'budgetId',t.budget_id,'duration',b.budget_duration,'resetAt',b.budget_reset_at::text,
  107 |     'maxBudget',b.max_budget::numeric(38,18)::text) from "LiteLLM_TagTable" t join "LiteLLM_BudgetTable" b using(budget_id)
  108 |     where t.tag_name='${id}'`)
  109 |     );
  110 |   const writes = async (nativeId: string) =>
  111 |     (await deployment.budgetRecoveryObservations()).filter(row => row.nativeId === nativeId && row.action === 'WRITE');
  112 |   const unchangedCycle = (before: any, after: any) => {
  113 |     expect(after.budgetId).toBe(before.budgetId);
  114 |     expect(after.duration).toBe(before.duration);
  115 |     expect(after.resetAt).toBe(before.resetAt);
  116 |   };
  117 |   const open = (id: string, operationId?: string) =>
  118 |     page.goto(
  119 |       '/admin/budgets?subjectType=DEPARTMENT&subjectId=' + id + (operationId ? '&operationId=' + operationId : '')
  120 |     );
  121 |   const submit = async (id: string, amount: string) => {
  122 |     await open(id);
  123 |     await page.getByRole('button', { name: '调整额度', exact: true }).click();
  124 |     const dialog = page.getByRole('dialog', { name: '调整当前预算上限', exact: true });
  125 |     await dialog.getByLabel('新上限（原生数值）', { exact: true }).fill(amount);
  126 |     await dialog.getByLabel('操作原因', { exact: true }).fill('明确实际原生预算恢复联验');
  127 |     await dialog.getByRole('button', { name: '预览影响', exact: true }).click();
  128 |     await dialog.getByRole('checkbox').check();
  129 |     const result = page.waitForResponse(
  130 |       r => new URL(r.url()).pathname.endsWith(path(id) + ':adjust') && r.request().method() === 'POST'
  131 |     );
  132 |     await dialog.getByRole('button', { name: '确认提交调额', exact: true }).click();
  133 |     const response = await result;
  134 |     expect(response.status()).toBe(202);
  135 |     const payload = response.request().postDataJSON();
  136 |     const receipt = (await response.json()).data as AiAccepted;
  137 |     expect(receipt.commandId).toBe(payload.commandId);
  138 |     await expect(dialog).toHaveCount(0);
  139 |     return { payload, receipt };
  140 |   };
  141 |   const recover = async (id: string, operationId: string) => {
  142 |     await open(id, operationId);
  143 |     await page.getByRole('button', { name: '只核对原调额结果', exact: true }).click();
  144 |     const dialog = page.getByRole('dialog', { name: '只核对原调额结果', exact: true });
  145 |     await dialog.getByLabel('操作原因', { exact: true }).fill('明确核对原编号，禁止重发');
  146 |     const result = page.waitForResponse(
  147 |       r =>
  148 |         new URL(r.url()).pathname.endsWith('/operations/' + operationId + '/recover') && r.request().method() === 'POST'
  149 |     );
  150 |     await dialog.getByRole('button', { name: '确认本次动作', exact: true }).click();
  151 |     const response = await result;
  152 |     expect(response.status()).toBe(202);
  153 |     expect(response.request().postDataJSON().mode).toBe('RECONCILE');
  154 |     await expect(dialog).toHaveCount(0);
  155 |   };
  156 |   const blocked = async (id: string) => {
  157 |     const current = await control(id);
  158 |     const preview = await api<any>('POST', path(id) + ':preview', {
  159 |       ...contract,
  160 |       expectedVersion: current.version,
  161 |       action: 'LIMIT',
  162 |       maxBudget: '90'
  163 |     });
  164 |     expect(preview.blockedReasons).toContain('BUDGET_OPERATION_IN_PROGRESS');
  165 |     const denial = await api<any>(
  166 |       'POST',
  167 |       path(id) + ':adjust',
  168 |       {
  169 |         ...contract,
  170 |         commandId: randomUUID(),
  171 |         expectedVersion: current.version,
  172 |         action: 'LIMIT',
  173 |         maxBudget: '90',
  174 |         previewId: preview.previewId,
  175 |         reason: '核对新命令不能越过未知原操作'
  176 |       },
  177 |       409
  178 |     );
  179 |     expect(denial.errorCode).toBe('IMPACT_BLOCKED');
  180 |   };
  181 |   try {
  182 |     const ack = await admin.department('RECOVERY-ACK');
  183 |     const unknown = await admin.department('RECOVERY-UNKNOWN');
  184 |     const concurrent = await admin.department('RECOVERY-CONCURRENT');
```