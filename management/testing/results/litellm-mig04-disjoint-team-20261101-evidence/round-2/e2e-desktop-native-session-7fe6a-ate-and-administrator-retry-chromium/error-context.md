# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop multi-client original Keys survive partial department update and administrator retry
- Location: tests/e2e/desktop-native-session.spec.ts:18:1

# Error details

```
Error: expect(locator).toHaveCount(expected) failed

Locator:  getByText('session-chain-ok', { exact: true })
Expected: 1
Received: 0
Timeout:  30000ms

Call log:
  - Expect "toHaveCount" getByText('session-chain-ok', { exact: true }) with timeout 30000ms
  - waiting for getByText('session-chain-ok', { exact: true })
    52 × locator resolved to 0 elements
       - unexpected value "0"

```

# Page snapshot

```yaml
- generic [ref=f1e4]:
  - complementary [ref=f1e6]:
    - generic [ref=f1e7]:
      - menu [ref=f1e9]:
        - menuitem [ref=f1e10] [cursor=pointer]:
          - button "首页" [ref=f1e12]
        - menuitem [ref=f1e17] [cursor=pointer]:
          - button "appstore 当前预算" [ref=f1e19]:
            - generic [ref=f1e20]:
              - img "appstore" [ref=f1e22]
              - generic [ref=f1e25]: 当前预算
        - menuitem [ref=f1e26] [cursor=pointer]:
          - button "appstore 模型与 Provider" [ref=f1e28]:
            - generic [ref=f1e29]:
              - img "appstore" [ref=f1e31]
              - generic [ref=f1e34]: 模型与 Provider
        - menuitem [ref=f1e35] [cursor=pointer]:
          - button "原生主体初始化" [ref=f1e37]
        - menuitem [ref=f1e42] [cursor=pointer]:
          - button "任务追踪与凭据" [ref=f1e44]
        - menuitem "系统管理" [ref=f1e49] [cursor=pointer]
        - menuitem "系统监控" [ref=f1e55] [cursor=pointer]
        - menuitem "系统工具" [ref=f1e61] [cursor=pointer]
        - menuitem "测试菜单" [ref=f1e67] [cursor=pointer]
        - menuitem [ref=f1e73] [cursor=pointer]:
          - button "AI会话" [ref=f1e75]
        - menuitem [ref=f1e80] [cursor=pointer]:
          - button "PLUS官网" [ref=f1e82]
      - generic [ref=f1e87] [cursor=pointer]
  - generic [ref=f1e90]:
    - banner [ref=f1e91]
    - banner [ref=f1e92]:
      - generic [ref=f1e93]:
        - generic [ref=f1e95]:
          - img "logo" [ref=f1e96]
          - generic [ref=f1e97]: DasWork
        - generic [ref=f1e101]:
          - button "搜索菜单" [ref=f1e103] [cursor=pointer]:
            - img "search" [ref=f1e105]
          - button [ref=f1e110] [cursor=pointer]:
            - img "bell" [ref=f1e112]
          - button "查询操作" [ref=f1e116] [cursor=pointer]
          - button "Gitee" [ref=f1e119] [cursor=pointer]:
            - img "github" [ref=f1e121]
          - button "文档" [ref=f1e125] [cursor=pointer]:
            - img "question-circle" [ref=f1e127]
          - button "全屏" [ref=f1e132] [cursor=pointer]:
            - img "fullscreen" [ref=f1e134]
          - button "语言" [ref=f1e138] [cursor=pointer]:
            - img "global" [ref=f1e140]
          - button "布局大小" [ref=f1e144] [cursor=pointer]:
            - img "column-height" [ref=f1e146]
          - button "布局设置" [ref=f1e150] [cursor=pointer]:
            - img "setting" [ref=f1e152]
          - generic [ref=f1e155] [cursor=pointer]: 测试管理员 · 企业管理员
    - main [ref=f1e160]:
      - generic [ref=f1e161]:
        - generic [ref=f1e162]:
          - button "首页" [ref=f1e163] [cursor=pointer]
          - button "appstore 模型与 Provider close" [ref=f1e167] [cursor=pointer]:
            - img "appstore" [ref=f1e169]
            - generic [ref=f1e172]: 模型与 Provider
            - img "close" [ref=f1e173]
        - button [ref=f1e176] [cursor=pointer]:
          - img "down" [ref=f1e178]
        - button "reload 刷新" [ref=f1e181] [cursor=pointer]:
          - img "reload" [ref=f1e183]
          - generic [ref=f1e186]: 刷新
      - main [ref=f1e188]:
        - generic [ref=f1e189]:
          - generic [ref=f1e191]:
            - generic [ref=f1e192]: 模型与 Provider
            - button "重新读取" [ref=f1e194] [cursor=pointer]
          - generic [ref=f1e196]:
            - generic [ref=f1e197]: 当前企业：测试企业 · 网关状态：配置阶段 · 截至 2026-11-01T09:07:24.913375644Z
            - alert [ref=f1e198]:
              - generic [ref=f1e199]:
                - generic [ref=f1e200]: 当前可管理配置草稿和持久凭据
                - generic [ref=f1e201]: 在线资格尚未接入
            - generic [ref=f1e202]: 企业默认：无 · 待核对操作 0 个。读取和轮询不会延长空闲会话。
        - generic [ref=f1e203]:
          - generic [ref=f1e205]:
            - generic [ref=f1e206]: Provider 详情
            - button "返回列表" [ref=f1e208] [cursor=pointer]
          - generic [ref=f1e210]:
            - table [ref=f1e213]:
              - rowgroup [ref=f1e214]:
                - row [ref=f1e215]:
                  - rowheader "名称" [ref=f1e216]
                  - cell "会话整链本地来源" [ref=f1e217]
                  - rowheader "ID" [ref=f1e218]
                  - cell "2116818944621199360" [ref=f1e219]
                - row [ref=f1e220]:
                  - rowheader "状态" [ref=f1e221]
                  - cell "已启用" [ref=f1e222]
                  - rowheader "当前版本" [ref=f1e223]
                  - cell "2" [ref=f1e224]
                - row [ref=f1e225]:
                  - rowheader "协议" [ref=f1e226]
                  - cell "OpenAI Chat Completions 草稿" [ref=f1e227]
                  - rowheader "当前配置版本" [ref=f1e228]
                  - cell "1" [ref=f1e229]
                - row [ref=f1e230]:
                  - rowheader "服务地址" [ref=f1e231]
                  - cell "https://api.provider.test/v1" [ref=f1e232]
                  - rowheader "凭据状态" [ref=f1e233]
                  - cell "曾收到原生保存回执；当前值及模型可用性待检查" [ref=f1e234]
                - row [ref=f1e235]:
                  - rowheader "凭据更新时间" [ref=f1e236]
                  - cell "2026-11-01T09:05:39.993447Z" [ref=f1e237]
                  - rowheader "已配置字段" [ref=f1e238]
                  - cell "apiKey" [ref=f1e239]
            - generic [ref=f1e240]: 更换当前配置或凭据不会改变已有模型映射；下面展示原生凭据版本和模型绑定。
            - generic [ref=f1e241]:
              - button "编辑配置" [ref=f1e243] [cursor=pointer]
              - button "启用 Provider" [disabled] [ref=f1e246]
              - button "停用 Provider" [ref=f1e248] [cursor=pointer]
              - button "删除 Provider（保留历史）" [ref=f1e251] [cursor=pointer]
            - generic [ref=f1e253]:
              - tablist [ref=f1e254]:
                - generic [ref=f1e256]:
                  - tab "配置版本" [selected] [ref=f1e258] [cursor=pointer]
                  - tab "LiteLLM 凭据" [ref=f1e260] [cursor=pointer]
                  - tab "关联模型及固定绑定" [ref=f1e262] [cursor=pointer]
                  - tab "操作记录" [ref=f1e264] [cursor=pointer]
              - tabpanel "配置版本" [ref=f1e267]:
                - table [ref=f1e274]:
                  - rowgroup [ref=f1e275]:
                    - row [ref=f1e276]:
                      - columnheader "配置版本" [ref=f1e277]
                      - columnheader "协议" [ref=f1e278]
                      - columnheader "服务地址" [ref=f1e279]
                      - columnheader "创建时间" [ref=f1e280]
                  - rowgroup [ref=f1e281]:
                    - row [ref=f1e282]:
                      - cell "1" [ref=f1e283]
                      - cell "OPENAI_CHAT_COMPLETIONS_V1" [ref=f1e284]
                      - cell "https://api.provider.test/v1" [ref=f1e285]
                      - cell "2026-11-01T09:05:39.643406Z" [ref=f1e286]
                - generic [ref=f1e287]:
                  - list [ref=f1e289]:
                    - listitem [ref=f1e290]: 共 1 条
                    - listitem "上一页" [ref=f1e291]:
                      - button [disabled] [ref=f1e292]:
                        - img "left" [ref=f1e293]
                    - listitem "1" [ref=f1e296] [cursor=pointer]
                    - listitem "下一页" [ref=f1e298]:
                      - button [disabled] [ref=f1e299]:
                        - img "right" [ref=f1e300]
                    - listitem [ref=f1e303]:
                      - generic [ref=f1e304]:
                        - generic "20 条/页" [ref=f1e305]:
                          - text: 20 条/页
                          - combobox "页码" [ref=f1e306]
                        - img "down" [ref=f1e308]
                  - generic [ref=f1e311]: 截至 2026-11-01T09:07:24.946257561Z
```

# Test source

```ts
  424 |           join(root, 'workspace-second')
  425 |         );
  426 |         const snapshots = async (): Promise<Record<string, any>[]> =>
  427 |           JSON.parse(
  428 |             await deployment.nativeSql(
  429 |               'select coalesce(json_agg(x order by x.token),\'[]\'::json) from (select token,key_alias,expires,user_id,organization_id,team_id,models,blocked,metadata from "LiteLLM_VerificationToken") x'
  430 |             )
  431 |           );
  432 |         const originals = await snapshots();
  433 |         expect(originals).toHaveLength(2);
  434 |         const originalOldMembers = JSON.parse(
  435 |           await deployment.nativeSql(
  436 |             'select members_with_roles from "LiteLLM_TeamTable" where team_id=\'' + before.team_id + "'"
  437 |           )
  438 |         );
  439 |         const secondKey = originals.find(key => key.token !== before.token)!;
  440 |         expect(secondKey.token).toMatch(/^[a-f0-9]{64}$/);
  441 |         expect(secondKey.metadata.dw_session_ref).not.toBe(before.metadata.dw_session_ref);
  442 |         const javaSessions = async () =>
  443 |           JSON.parse(
  444 |             await deployment.sql(
  445 |               'select json_agg(x order by x.ref) from (select ref,auth_version,issued_at,expires_at,revoked_at from enterprise_ai_desktop_session where actor_id=' +
  446 |                 employee.id +
  447 |                 ') x'
  448 |             )
  449 |           );
  450 |         const originalJavaSessions = await javaSessions();
  451 |         expect(originalJavaSessions).toHaveLength(2);
  452 |         const primaryRoute = 'dw-model-' + model.id;
  453 |         const secondaryRoute = 'dw-model-' + secondary!.model.id;
  454 |         expect(before.models).toEqual([primaryRoute, secondaryRoute].sort());
  455 |         const snapshot = async () =>
  456 |           JSON.parse(
  457 |             await deployment.nativeSql(
  458 |               'select row_to_json(x) from (select token,key_alias,expires,user_id,organization_id,team_id,models,blocked,metadata from "LiteLLM_VerificationToken" where token=\'' +
  459 |                 before.token +
  460 |                 "') x"
  461 |             )
  462 |           );
  463 |         const unchanged = async () => {
  464 |           const current = await snapshot();
  465 |           const all = await snapshots();
  466 |           expect(all).toHaveLength(2);
  467 |           for (const original of originals) {
  468 |             const same = all.find(key => key.token === original.token);
  469 |             expect(same).toBeDefined();
  470 |             for (const field of ['token', 'key_alias', 'expires', 'user_id', 'organization_id'])
  471 |               expect(same![field], field).toEqual(original[field]);
  472 |           }
  473 |           expect(await javaSessions()).toEqual(originalJavaSessions);
  474 |           expect(await deployment.sql('select count(*) from enterprise_ai_session_key')).toBe('2');
  475 |           expect(
  476 |             await deployment.sql(
  477 |               'select bool_and(revoked_at is null and expires_at>clock_timestamp()) from enterprise_ai_desktop_session where actor_id=' +
  478 |                 employee.id
  479 |             )
  480 |           ).toBe('t');
  481 |           for (const clientPage of [page, secondPage])
  482 |             expect(
  483 |               (await clientPage.evaluate(() => (window as any).desktopApp.enterprise.getState())).state.status
  484 |             ).toBe('authenticated');
  485 |           return current;
  486 |         };
  487 |         const calls = async () =>
  488 |           (
  489 |             (await deployment.compose(['logs', '--no-color', 'native-management'])).match(
  490 |               /DASWORK_SESSION_SYNTHETIC_CALL /g
  491 |             ) ?? []
  492 |           ).length;
  493 |         const conversation = async (name: string, reselect: boolean, clientPage: Page) => {
  494 |           await expect(clientPage.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0, {
  495 |             timeout: 30_000
  496 |           });
  497 |           await clientPage
  498 |             .locator('[data-slot="codex-sidebar"]')
  499 |             .getByRole('button', { name: '新对话', exact: true })
  500 |             .click();
  501 |           await clientPage.locator('[data-slot="model-selector-trigger"]').click();
  502 |           await clientPage.getByRole('option', { name, exact: true }).click();
  503 |           const changed = clientPage.getByText(/模型授权或配置已变化，请刷新模型目录后重新选择。/).last();
  504 |           if (reselect) {
  505 |             await expect(changed).toBeVisible();
  506 |             await clientPage.locator('[data-slot="model-selector-trigger"]').click();
  507 |             await clientPage.getByRole('option', { name, exact: true }).click();
  508 |           }
  509 |           await expect(clientPage.locator('[data-slot="model-selector-trigger"]')).toContainText(name);
  510 |           await expect(changed).toHaveCount(0);
  511 |         };
  512 |         const send = async (clientPage = page) => {
  513 |           await clientPage
  514 |             .locator('.aui-lexical-input[contenteditable="true"]')
  515 |             .last()
  516 |             .fill('Reply with session-chain-ok.');
  517 |           await expect(clientPage.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled();
  518 |           await clientPage.getByRole('button', { name: '发送消息', exact: true }).click();
  519 |         };
  520 |         const success = async (name: string, reselect = false, clientPage = page) => {
  521 |           await conversation(name, reselect, clientPage);
  522 |           const previous = await calls();
  523 |           await send(clientPage);
> 524 |           await expect(clientPage.getByText('session-chain-ok', { exact: true })).toHaveCount(1, { timeout: 30_000 });
      |                                                                                   ^ Error: expect(locator).toHaveCount(expected) failed
  525 |           expect(await calls()).toBeGreaterThan(previous);
  526 |           await unchanged();
  527 |         };
  528 |         const changeGrants = async (ids: string[], subjectType = 'ENTERPRISE', subjectId = '1') => {
  529 |           const current = await admin.get('/enterprise/ai/grants/' + subjectType + '/' + subjectId);
  530 |           const selection = {
  531 |             expectedVersion: current.version,
  532 |             allowMode: 'EXPLICIT',
  533 |             allowModelIds: ids,
  534 |             denyModelIds: []
  535 |           };
  536 |           const preview = await admin.post('/enterprise/ai/grants:preview', {
  537 |             subjectType,
  538 |             subjectId,
  539 |             ...selection
  540 |           });
  541 |           await native('PUT', '/grants/' + subjectType + '/' + subjectId, {
  542 |             ...selection,
  543 |             commandId: randomUUID(),
  544 |             reason: '实际原 Key 授权更新验证',
  545 |             previewId: preview.previewId
  546 |           });
  547 |         };
  548 |         const rejectedAfterChange = async (name: string, ids: string[], targetRoutes: string[]) => {
  549 |           await conversation(name, false, page);
  550 |           const previous = await calls();
  551 |           activeGate = await deployment.armInferenceGate();
  552 |           await send();
  553 |           await expect.poll(() => deployment.gateArrived(activeGate!), { timeout: 20_000 }).toBe(true);
  554 |           await changeGrants(ids);
  555 |           await expect
  556 |             .poll(async () => (await snapshots()).map(key => key.models), { timeout: 30_000 })
  557 |             .toEqual([targetRoutes, targetRoutes]);
  558 |           const current = await unchanged();
  559 |           expect(current.blocked).toBe(targetRoutes.length === 0);
  560 |           await deployment.releaseInferenceGate(activeGate);
  561 |           await expect.poll(() => deployment.gateResult(activeGate!), { timeout: 20_000 }).not.toBeNull();
  562 |           const result = (await deployment.gateResult(activeGate))!;
  563 |           (proof.accessGateResults ??= []).push(result);
  564 |           expect(result.status).toBeGreaterThanOrEqual(400);
  565 |           if (targetRoutes.length) expect(result.nativeModelAuthorizationRejected).toBe(true);
  566 |           else expect(result.nativeAuthenticationRejected).toBe(true);
  567 |           expect(result.sessionCheckRejected).toBe(false);
  568 |           expect(await calls()).toBe(previous);
  569 |           activeGate = undefined;
  570 |           await unchanged();
  571 |           return result;
  572 |         };
  573 |         await success('本地会话保留模型');
  574 |         await success('本地会话保留模型', false, secondPage);
  575 |         proof.realDesktopClients = 2;
  576 |         proof.sameKeyTwoModels = true;
  577 |         checkpoint('original-key-two-models-through-actual-app-server');
  578 |         proof.revokedModel = await rejectedAfterChange('本地会话整链模型', [secondary!.model.id], [secondaryRoute]);
  579 |         await success('本地会话保留模型', true);
  580 |         await success('本地会话保留模型', true, secondPage);
  581 |         proof.retainedModelAfterRevocation = true;
  582 |         checkpoint('same-key-model-revocation-zero-upstream-and-retained-model-success');
  583 | 
  584 |         await deployment.setKeyUpdateRejection(secondKey.metadata.dw_session_ref);
  585 |         const person = await admin.get('/enterprise/people/' + employee.id);
  586 |         await admin.api('PUT', '/enterprise/people/' + employee.id, {
  587 |           commandId: randomUUID(),
  588 |           reason: '实际原 Key 部门更新验证',
  589 |           expectedVersion: person.version,
  590 |           name: person.name,
  591 |           departmentId: destination!.id
  592 |         });
  593 |         const expected = JSON.parse(
  594 |           await deployment.sql(
  595 |             "select row_to_json(x) from (select native_id,team_id from enterprise_ai_native_subject where subject_type='DEPARTMENT' and subject_id=" +
  596 |               destination!.id +
  597 |               ') x'
  598 |           )
  599 |         );
  600 |         const syncPath = '/api/enterprise/ai/grants/USER/' + employee.id + '/session-sync';
  601 |         const syncState = async () => {
  602 |           const response = await fetch(deployment.baseURL + syncPath, {
  603 |             headers: { Authorization: 'Bearer ' + admin.token, 'X-Daswork-AI-Contract': 'LITELLM_SESSION_V1' },
  604 |             signal: AbortSignal.timeout(30_000)
  605 |           });
  606 |           const payload = await response.json();
  607 |           const observed = { status: response.status, code: payload.errorCode ?? payload.code };
  608 |           if (
  609 |             !(proof.syncReadiness ??= []).some(
  610 |               (item: any) => item.status === observed.status && item.code === observed.code
  611 |             )
  612 |           )
  613 |             proof.syncReadiness.push(observed);
  614 |           if (response.status === 409 && observed.code === 'SESSION_ACCESS_SOURCE_UNAVAILABLE') return null;
  615 |           expect(response.status, JSON.stringify(observed)).toBe(200);
  616 |           return payload.data;
  617 |         };
  618 |         await expect
  619 |           .poll(
  620 |             async () => {
  621 |               const state = await syncState();
  622 |               return state && [state.sessions, state.nativeReadbackMatched, state.retryRequired, state.writeUnknown];
  623 |             },
  624 |             { timeout: 45_000 }
```