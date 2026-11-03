# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop multi-client original Keys survive partial department update and administrator retry
- Location: tests/e2e/desktop-native-session.spec.ts:18:1

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 200
Received: 409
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
            - generic [ref=f1e197]: 当前企业：测试企业 · 网关状态：配置阶段 · 截至 2026-11-01T08:12:10.953081915Z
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
                  - cell "2116804742402793472" [ref=f1e219]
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
                  - cell "2026-11-01T08:09:14.003900Z" [ref=f1e237]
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
                      - cell "2026-11-01T08:09:13.568889Z" [ref=f1e286]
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
                  - generic [ref=f1e311]: 截至 2026-11-01T08:12:11.061365573Z
```

# Test source

```ts
  501 |             await clientPage.locator('[data-slot="model-selector-trigger"]').click();
  502 |             await clientPage.getByRole('option', { name, exact: true }).click();
  503 |           }
  504 |           await expect(clientPage.locator('[data-slot="model-selector-trigger"]')).toContainText(name);
  505 |           await expect(changed).toHaveCount(0);
  506 |         };
  507 |         const send = async (clientPage = page) => {
  508 |           await clientPage
  509 |             .locator('.aui-lexical-input[contenteditable="true"]')
  510 |             .last()
  511 |             .fill('Reply with session-chain-ok.');
  512 |           await expect(clientPage.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled();
  513 |           await clientPage.getByRole('button', { name: '发送消息', exact: true }).click();
  514 |         };
  515 |         const success = async (name: string, reselect = false, clientPage = page) => {
  516 |           await conversation(name, reselect, clientPage);
  517 |           const previous = await calls();
  518 |           await send(clientPage);
  519 |           await expect(clientPage.getByText('session-chain-ok', { exact: true })).toHaveCount(1, { timeout: 30_000 });
  520 |           expect(await calls()).toBeGreaterThan(previous);
  521 |           await unchanged();
  522 |         };
  523 |         const changeGrants = async (ids: string[]) => {
  524 |           const current = await admin.get('/enterprise/ai/grants/ENTERPRISE/1');
  525 |           const selection = {
  526 |             expectedVersion: current.version,
  527 |             allowMode: 'EXPLICIT',
  528 |             allowModelIds: ids,
  529 |             denyModelIds: []
  530 |           };
  531 |           const preview = await admin.post('/enterprise/ai/grants:preview', {
  532 |             subjectType: 'ENTERPRISE',
  533 |             subjectId: '1',
  534 |             ...selection
  535 |           });
  536 |           await native('PUT', '/grants/ENTERPRISE/1', {
  537 |             ...selection,
  538 |             commandId: randomUUID(),
  539 |             reason: '实际原 Key 授权更新验证',
  540 |             previewId: preview.previewId
  541 |           });
  542 |         };
  543 |         const rejectedAfterChange = async (name: string, ids: string[], targetRoutes: string[]) => {
  544 |           await conversation(name, false, page);
  545 |           const previous = await calls();
  546 |           activeGate = await deployment.armInferenceGate();
  547 |           await send();
  548 |           await expect.poll(() => deployment.gateArrived(activeGate!), { timeout: 20_000 }).toBe(true);
  549 |           await changeGrants(ids);
  550 |           await expect
  551 |             .poll(async () => (await snapshots()).map(key => key.models), { timeout: 30_000 })
  552 |             .toEqual([targetRoutes, targetRoutes]);
  553 |           const current = await unchanged();
  554 |           expect(current.blocked).toBe(targetRoutes.length === 0);
  555 |           await deployment.releaseInferenceGate(activeGate);
  556 |           await expect.poll(() => deployment.gateResult(activeGate!), { timeout: 20_000 }).not.toBeNull();
  557 |           const result = (await deployment.gateResult(activeGate))!;
  558 |           (proof.accessGateResults ??= []).push(result);
  559 |           expect(result.status).toBeGreaterThanOrEqual(400);
  560 |           if (targetRoutes.length) expect(result.nativeModelAuthorizationRejected).toBe(true);
  561 |           else expect(result.nativeAuthenticationRejected).toBe(true);
  562 |           expect(result.sessionCheckRejected).toBe(false);
  563 |           expect(await calls()).toBe(previous);
  564 |           activeGate = undefined;
  565 |           await unchanged();
  566 |           return result;
  567 |         };
  568 |         await success('本地会话保留模型');
  569 |         await success('本地会话保留模型', false, secondPage);
  570 |         proof.realDesktopClients = 2;
  571 |         proof.sameKeyTwoModels = true;
  572 |         checkpoint('original-key-two-models-through-actual-app-server');
  573 |         proof.revokedModel = await rejectedAfterChange('本地会话整链模型', [secondary!.model.id], [secondaryRoute]);
  574 |         await success('本地会话保留模型', true);
  575 |         await success('本地会话保留模型', true, secondPage);
  576 |         proof.retainedModelAfterRevocation = true;
  577 |         checkpoint('same-key-model-revocation-zero-upstream-and-retained-model-success');
  578 | 
  579 |         await deployment.setKeyUpdateRejection(secondKey.metadata.dw_session_ref);
  580 |         const person = await admin.get('/enterprise/people/' + employee.id);
  581 |         await admin.api('PUT', '/enterprise/people/' + employee.id, {
  582 |           commandId: randomUUID(),
  583 |           reason: '实际原 Key 部门更新验证',
  584 |           expectedVersion: person.version,
  585 |           name: person.name,
  586 |           departmentId: destination!.id
  587 |         });
  588 |         const expected = JSON.parse(
  589 |           await deployment.sql(
  590 |             "select row_to_json(x) from (select native_id,team_id from enterprise_ai_native_subject where subject_type='DEPARTMENT' and subject_id=" +
  591 |               destination!.id +
  592 |               ') x'
  593 |           )
  594 |         );
  595 |         const syncPath = '/api/enterprise/ai/grants/USER/' + employee.id + '/session-sync';
  596 |         const syncState = async () => {
  597 |           const response = await fetch(deployment.baseURL + syncPath, {
  598 |             headers: { Authorization: 'Bearer ' + admin.token, 'X-Daswork-AI-Contract': 'LITELLM_SESSION_V1' },
  599 |             signal: AbortSignal.timeout(30_000)
  600 |           });
> 601 |           expect(response.status).toBe(200);
      |                                   ^ Error: expect(received).toBe(expected) // Object.is equality
  602 |           return (await response.json()).data;
  603 |         };
  604 |         await expect
  605 |           .poll(
  606 |             async () => {
  607 |               const state = await syncState();
  608 |               return [state.sessions, state.nativeReadbackMatched, state.retryRequired, state.writeUnknown];
  609 |             },
  610 |             { timeout: 45_000 }
  611 |           )
  612 |           .toEqual([2, 1, 1, 0]);
  613 |         const partial = await syncState();
  614 |         expect(partial.failureCodes).toContain('NATIVE_KEY_UPDATE_REJECTED');
  615 |         const partiallyMoved = await snapshots();
  616 |         expect(partiallyMoved.find(key => key.token === before.token)!.team_id).toBe(expected.team_id);
  617 |         expect(partiallyMoved.find(key => key.token === secondKey.token)!.team_id).toBe(secondKey.team_id);
  618 |         await unchanged();
  619 |         const attemptsAtPartial = await deployment.keyUpdateObservations();
  620 |         expect(attemptsAtPartial.filter(event => event.injected)).toEqual([
  621 |           { sessionRef: secondKey.metadata.dw_session_ref, status: 403, injected: true }
  622 |         ]);
  623 |         await managementPage.goto('/admin/models?tab=grants&subjectType=USER&subjectId=' + employee.id);
  624 |         const syncPanel = managementPage
  625 |           .locator('.ant-card')
  626 |           .filter({
  627 |             has: managementPage.getByText('会话 Key 授权同步', { exact: true })
  628 |           })
  629 |           .last();
  630 |         await expect(syncPanel.getByText('撤销未完成，请重试', { exact: true })).toBeVisible();
  631 |         await syncPanel.getByRole('button', { name: '刷新会话同步状态', exact: true }).click();
  632 |         // More than three production 2-second calculation/observation intervals:
  633 |         // refreshing and waiting must never repeat the known-rejected native write.
  634 |         const observeUntil = Date.now() + 6500;
  635 |         await expect
  636 |           .poll(
  637 |             async () => {
  638 |               expect(await deployment.keyUpdateObservations()).toEqual(attemptsAtPartial);
  639 |               return Date.now() >= observeUntil;
  640 |             },
  641 |             { timeout: 12_000, intervals: [500, 1000] }
  642 |           )
  643 |           .toBe(true);
  644 |         await unchanged();
  645 |         await deployment.setKeyUpdateRejection(null);
  646 |         const reconciled = managementPage.waitForResponse(
  647 |           response => response.request().method() === 'POST' && response.url().endsWith(syncPath + ':reconcile')
  648 |         );
  649 |         await syncPanel.getByRole('button', { name: '核对并重试会话授权', exact: true }).click();
  650 |         const response = await reconciled;
  651 |         expect(response.status()).toBe(200);
  652 |         const completed = (await response.json()).data;
  653 |         expect([
  654 |           completed.sessions,
  655 |           completed.nativeReadbackMatched,
  656 |           completed.retryRequired,
  657 |           completed.writeUnknown
  658 |         ]).toEqual([2, 2, 0, 0]);
  659 |         await expect(syncPanel.getByText('原生配置回读匹配；网关执行生效尚未验证', { exact: true })).toBeVisible();
  660 |         const attemptsAfterRetry = await deployment.keyUpdateObservations();
  661 |         expect(attemptsAfterRetry).toEqual([
  662 |           ...attemptsAtPartial,
  663 |           { sessionRef: secondKey.metadata.dw_session_ref, status: 200, injected: false }
  664 |         ]);
  665 |         proof.partialDepartmentUpdate = {
  666 |           sessions: partial.sessions,
  667 |           matched: partial.nativeReadbackMatched,
  668 |           retryRequired: partial.retryRequired,
  669 |           failureCodes: partial.failureCodes,
  670 |           injectedTransportStatus: 403,
  671 |           bothSessionsAndKeysPreserved: true,
  672 |           refreshAndWaitingDidNotResend: true,
  673 |           administratorRetriedThroughActualPage: true,
  674 |           completedKeysNotRewritten: true,
  675 |           afterRetry: {
  676 |             sessions: completed.sessions,
  677 |             matched: completed.nativeReadbackMatched,
  678 |             retryRequired: completed.retryRequired
  679 |           }
  680 |         };
  681 |         checkpoint('two-client-partial-transfer-keeps-sessions-and-only-manual-page-retries-failed-key');
  682 |         await expect
  683 |           .poll(async () => (await snapshots()).map(key => key.team_id), { timeout: 30_000 })
  684 |           .toEqual([expected.team_id, expected.team_id]);
  685 |         const moved = await unchanged();
  686 |         for (const key of await snapshots()) {
  687 |           expect(key.metadata.tags).toEqual([...before.metadata.tags.slice(0, -1), expected.native_id]);
  688 |           expect(key.models).toEqual([secondaryRoute]);
  689 |         }
  690 |         expect(await javaSessions()).toEqual(originalJavaSessions);
  691 |         const members = JSON.parse(
  692 |           await deployment.nativeSql(
  693 |             'select members_with_roles from "LiteLLM_TeamTable" where team_id=\'' + expected.team_id + "'"
  694 |           )
  695 |         );
  696 |         expect(members).toEqual(
  697 |           expect.arrayContaining([expect.objectContaining({ user_id: moved.user_id, role: 'user' })])
  698 |         );
  699 |         const oldMembers = JSON.parse(
  700 |           await deployment.nativeSql(
  701 |             'select members_with_roles from "LiteLLM_TeamTable" where team_id=\'' + before.team_id + "'"
```