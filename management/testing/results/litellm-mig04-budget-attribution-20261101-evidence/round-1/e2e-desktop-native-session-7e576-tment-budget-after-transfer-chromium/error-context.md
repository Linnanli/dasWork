# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop original Keys retain in-flight historical costs and use the new department budget after transfer
- Location: tests/e2e/desktop-native-session.spec.ts:21:1

# Error details

```
Error: expect(received).toEqual(expected) // deep equality

- Expected  - 0
+ Received  + 3

  Array [
    "dw-department-151a4131-fa83-4139-a7cd-2af9d12f85d1",
    "dw-department-38046bb1-6c2e-4cc9-ba29-8844e42bbb14",
+   "Credential: dw-provider-2116834900981485568-managed",
+   "User-Agent: daswork_desktop",
+   "User-Agent: daswork_desktop/0.158.0-alpha.2.1 (Mac OS 26.5.2; x86_64) unknown (daswork_desktop; 1.0.0)",
  ]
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
            - generic [ref=f1e197]: 当前企业：测试企业 · 网关状态：配置阶段 · 截至 2026-11-01T10:09:49.530782592Z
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
                  - cell "2116834900981485568" [ref=f1e219]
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
                  - cell "2026-11-01T10:09:04.375642Z" [ref=f1e237]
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
                      - cell "2026-11-01T10:09:03.884358Z" [ref=f1e286]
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
                  - generic [ref=f1e311]: 截至 2026-11-01T10:09:49.861927241Z
```

# Test source

```ts
  543 |                   (select organization_id,spend,budget_id from "LiteLLM_OrganizationTable") x),
  544 |                 'users',(select json_agg(x) from (select user_id,spend from "LiteLLM_UserTable") x),
  545 |                 'teams',(select json_agg(x) from (select team_id,spend,max_budget from "LiteLLM_TeamTable") x),
  546 |                 'keys',(select json_agg(x order by x.token) from (select token,spend from "LiteLLM_VerificationToken") x),
  547 |                 'logs',(select coalesce(json_agg(x order by x.request_id),'[]'::json) from
  548 |                   (select request_id,api_key,spend,prompt_tokens,completion_tokens,team_id,organization_id,"user",request_tags
  549 |                    from "LiteLLM_SpendLogs" where spend>0 and api_key in
  550 |                      (select token from "LiteLLM_VerificationToken")) x))`)
  551 |             );
  552 |             for (const row of state.logs) {
  553 |               if (typeof row.request_tags === 'string') row.request_tags = JSON.parse(row.request_tags);
  554 |               expect(Array.isArray(row.request_tags)).toBe(true);
  555 |             }
  556 |             proof.budgetObservedState = state;
  557 |             return state;
  558 |           };
  559 |           const tag = (state: any, name: string) => state.tags.find((row: any) => row.tag_name === name);
  560 |           const oldTag = before.metadata.tags.at(-1);
  561 |           expect(oldTag).toBeTruthy();
  562 |           const expected = JSON.parse(
  563 |             await deployment.sql(
  564 |               "select row_to_json(x) from (select native_id,team_id from enterprise_ai_native_subject where subject_type='DEPARTMENT' and subject_id=" +
  565 |                 destination!.id +
  566 |                 ') x'
  567 |             )
  568 |           );
  569 |           const newTags = [...before.metadata.tags.slice(0, -1), expected.native_id];
  570 |           const accounted = async (count: number) => {
  571 |             await expect
  572 |               .poll(
  573 |                 async () => {
  574 |                   const state = await nativeState();
  575 |                   if (state.logs.length !== count) return false;
  576 |                   for (const row of state.tags) {
  577 |                     const sum = state.logs
  578 |                       .filter((log: any) => log.request_tags.includes(row.tag_name))
  579 |                       .reduce((value: number, log: any) => value + log.spend, 0);
  580 |                     if (Math.abs(row.spend - sum) > 1e-12) return false;
  581 |                   }
  582 |                   for (const [rows, identity, logIdentity] of [
  583 |                     [state.organizations, 'organization_id', 'organization_id'],
  584 |                     [state.users.filter((row: any) => row.user_id === before.user_id), 'user_id', 'user'],
  585 |                     [state.teams, 'team_id', 'team_id'],
  586 |                     [state.keys, 'token', 'api_key']
  587 |                   ]) {
  588 |                     for (const row of rows) {
  589 |                       const sum = state.logs
  590 |                         .filter((log: any) => log[logIdentity] === row[identity])
  591 |                         .reduce((value: number, log: any) => value + log.spend, 0);
  592 |                       if (Math.abs(row.spend - sum) > 1e-12) return false;
  593 |                     }
  594 |                   }
  595 |                   return true;
  596 |                 },
  597 |                 { timeout: 45_000, intervals: [500, 1000, 2000] }
  598 |               )
  599 |               .toBe(true);
  600 |             return nativeState();
  601 |           };
  602 |           const initial = await accounted(1);
  603 |           expect(tag(initial, oldTag).spend).toBeGreaterThan(0);
  604 |           expect(tag(initial, expected.native_id).spend).toBe(0);
  605 |           proof.budgetInitial = initial;
  606 |           await conversation(primary.model.displayName, false, page);
  607 |           const sentBefore = await calls();
  608 |           activeBudgetGate = await deployment.armBudgetResponseGate();
  609 |           await send();
  610 |           await expect.poll(() => deployment.budgetUpstreamArrived(activeBudgetGate!), { timeout: 30_000 }).toBe(true);
  611 |           expect(await calls()).toBe(sentBefore + 1);
  612 |           expect((await nativeState()).logs).toEqual(initial.logs);
  613 |           checkpoint('original-request-admitted-and-sent-before-transfer-usage-held-at-synthetic-upstream');
  614 |           const person = await admin.get('/enterprise/people/' + employee.id);
  615 |           await admin.api('PUT', '/enterprise/people/' + employee.id, {
  616 |             commandId: randomUUID(),
  617 |             reason: '实际在途费用与原会话 Key 调岗验证',
  618 |             expectedVersion: person.version,
  619 |             name: person.name,
  620 |             departmentId: destination!.id
  621 |           });
  622 |           await expect
  623 |             .poll(
  624 |               async () =>
  625 |                 (await snapshots()).map(key => ({ team: key.team_id, tags: key.metadata.tags, blocked: key.blocked })),
  626 |               { timeout: 45_000 }
  627 |             )
  628 |             .toEqual(originals.map(() => ({ team: expected.team_id, tags: newTags, blocked: false })));
  629 |           await unchanged();
  630 |           const held = await nativeState();
  631 |           expect(held.logs).toEqual(initial.logs);
  632 |           expect(held.tags).toEqual(initial.tags);
  633 |           proof.budgetTransferWhileResponseHeld = { keysMoved: 2, sameSessionsAndKeys: true, oldSpendUnchanged: true };
  634 |           await deployment.releaseBudgetResponseGate(activeBudgetGate);
  635 |           activeBudgetGate = undefined;
  636 |           await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(1, { timeout: 30_000 });
  637 |           const late = await accounted(2);
  638 |           const originalLate = late.logs.filter(
  639 |             (row: any) => !initial.logs.some((old: any) => old.request_id === row.request_id)
  640 |           );
  641 |           expect(originalLate).toHaveLength(1);
  642 |           expect(originalLate[0].team_id).toBe(before.team_id);
> 643 |           expect(originalLate[0].request_tags).toEqual(before.metadata.tags);
      |                                                ^ Error: expect(received).toEqual(expected) // deep equality
  644 |           expect(originalLate[0].api_key).toBe(before.token);
  645 |           expect(originalLate[0].organization_id).toBe(before.organization_id);
  646 |           expect(originalLate[0].user).toBe(before.user_id);
  647 |           expect(tag(late, expected.native_id).spend).toBe(0);
  648 |           expect(tag(late, oldTag).spend - tag(initial, oldTag).spend).toBeCloseTo(originalLate[0].spend, 12);
  649 |           proof.budgetLateOriginalRequest = { log: originalLate[0], state: late };
  650 |           checkpoint('native-late-cost-after-original-key-transfer-retains-original-team-and-ancestor-tags');
  651 |           await success(primary.model.displayName, true, secondPage);
  652 |           const moved = await accounted(3);
  653 |           const newLog = moved.logs.filter(
  654 |             (row: any) => !late.logs.some((old: any) => old.request_id === row.request_id)
  655 |           );
  656 |           expect(newLog).toHaveLength(1);
  657 |           expect(newLog[0].team_id).toBe(expected.team_id);
  658 |           expect(newLog[0].request_tags).toEqual(newTags);
  659 |           expect(newLog[0].api_key).toBe(secondKey.token);
  660 |           expect(tag(moved, oldTag).spend).toBe(tag(late, oldTag).spend);
  661 |           expect(tag(moved, expected.native_id).spend).toBeCloseTo(newLog[0].spend, 12);
  662 |           for (const shared of before.metadata.tags.slice(0, -1))
  663 |             expect(tag(moved, shared).spend - tag(late, shared).spend).toBeCloseTo(newLog[0].spend, 12);
  664 |           proof.budgetNewPathRequest = { log: newLog[0], state: moved };
  665 |           const adjust = async (departmentId: string, amount: string, nativeTag: string) => {
  666 |             const path = '/budgets/DEPARTMENT/' + departmentId + '/control';
  667 |             const control = await native('GET', path);
  668 |             const proposal = { ...contract, expectedVersion: control.version, action: 'LIMIT', maxBudget: amount };
  669 |             const preview = await native('POST', path + ':preview', proposal);
  670 |             expect(preview.blockedReasons).toEqual([]);
  671 |             const accepted = await native(
  672 |               'POST',
  673 |               path + ':adjust',
  674 |               {
  675 |                 ...proposal,
  676 |                 commandId: randomUUID(),
  677 |                 reason: '实际预算归属验证，不重置消费和周期',
  678 |                 previewId: preview.previewId
  679 |               },
  680 |               202
  681 |             );
  682 |             await expect
  683 |               .poll(
  684 |                 async () => {
  685 |                   const observed = await native('GET', path);
  686 |                   return observed.operationId === accepted.operationId && observed.writeState === 'VERIFIED';
  687 |                 },
  688 |                 { timeout: 45_000 }
  689 |               )
  690 |               .toBe(true);
  691 |             const observed = await nativeState();
  692 |             const same = tag(observed, nativeTag);
  693 |             const prior = tag(moved, nativeTag);
  694 |             expect(same.max_budget).toBe(Number(amount));
  695 |             expect(same.budget_id).toBe(prior.budget_id);
  696 |             expect(same.budget_duration).toBe(prior.budget_duration);
  697 |             expect(same.budget_reset_at).toBe(prior.budget_reset_at);
  698 |             expect(same.spend).toBeGreaterThanOrEqual(prior.spend);
  699 |             (proof.budgetAdjustments ??= []).push({
  700 |               departmentId,
  701 |               amount,
  702 |               operationId: accepted.operationId,
  703 |               observed: same
  704 |             });
  705 |           };
  706 |           const belowRecordedSpend = '0.000000001';
  707 |           await adjust(department.id, belowRecordedSpend, oldTag);
  708 |           await success(primary.model.displayName, true, page);
  709 |           const oldLimited = await accounted(4);
  710 |           expect(tag(oldLimited, oldTag).spend).toBe(tag(late, oldTag).spend);
  711 |           checkpoint('new-department-request-allowed-while-old-department-budget-is-exceeded');
  712 |           await adjust(destination!.id, belowRecordedSpend, expected.native_id);
  713 |           await conversation(primary.model.displayName, false, page);
  714 |           const beforeRejected = await calls();
  715 |           activeGate = await deployment.armInferenceGate();
  716 |           await send();
  717 |           await expect.poll(() => deployment.gateArrived(activeGate!), { timeout: 20_000 }).toBe(true);
  718 |           await deployment.releaseInferenceGate(activeGate);
  719 |           await expect.poll(() => deployment.gateResult(activeGate!), { timeout: 20_000 }).not.toBeNull();
  720 |           const rejected = (await deployment.gateResult(activeGate))!;
  721 |           proof.budgetRejection = rejected;
  722 |           expect(rejected.nativeBudgetRejected).toBe(true);
  723 |           expect(rejected.status).toBeGreaterThanOrEqual(400);
  724 |           expect(await calls()).toBe(beforeRejected);
  725 |           await unchanged();
  726 |           activeGate = undefined;
  727 |           const rejectedState = await accounted(4);
  728 |           expect(rejectedState.logs).toEqual(oldLimited.logs);
  729 |           await adjust(destination!.id, String(tag(initial, expected.native_id).max_budget), expected.native_id);
  730 |           await success(primary.model.displayName, false, page);
  731 |           const restored = await accounted(5);
  732 |           expect(tag(restored, oldTag).spend).toBe(tag(late, oldTag).spend);
  733 |           for (const historical of late.logs)
  734 |             expect(restored.logs.find((row: any) => row.request_id === historical.request_id)).toEqual(historical);
  735 |           expect(restored.logs.filter((row: any) => row.team_id === expected.team_id)).toHaveLength(3);
  736 |           expect(restored.logs.filter((row: any) => row.team_id === before.team_id)).toHaveLength(2);
  737 |           proof.budgetFinal = restored;
  738 |           proof.budgetAttributionAccepted = true;
  739 |           checkpoint('new-native-tag-budget-rejects-zero-upstream-and-explicit-increase-retains-spend-and-cycle');
  740 |           return;
  741 |         }
  742 |         const changeGrants = async (ids: string[], subjectType = 'ENTERPRISE', subjectId = '1') => {
  743 |           const current = await admin.get('/enterprise/ai/grants/' + subjectType + '/' + subjectId);
```