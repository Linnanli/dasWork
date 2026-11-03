# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop original Keys retain in-flight historical costs and use the new department budget after transfer
- Location: tests/e2e/desktop-native-session.spec.ts:21:1

# Error details

```
TypeError: Cannot read properties of null (reading 'blockedReasons')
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
            - generic [ref=f1e197]: 当前企业：测试企业 · 网关状态：配置阶段 · 截至 2026-11-01T10:15:29.310526541Z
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
                  - cell "2116836083553976320" [ref=f1e219]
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
                  - cell "2026-11-01T10:13:46.221856Z" [ref=f1e237]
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
                      - cell "2026-11-01T10:13:45.882393Z" [ref=f1e286]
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
                  - generic [ref=f1e311]: 截至 2026-11-01T10:15:29.299066581Z
```

# Test source

```ts
  572 |           const accounted = async (count: number) => {
  573 |             await expect
  574 |               .poll(
  575 |                 async () => {
  576 |                   const state = await nativeState();
  577 |                   if (state.logs.length !== count) return false;
  578 |                   for (const row of state.tags) {
  579 |                     const sum = state.logs
  580 |                       .filter((log: any) => log.request_tags.includes(row.tag_name))
  581 |                       .reduce((value: number, log: any) => value + log.spend, 0);
  582 |                     if (Math.abs(row.spend - sum) > 1e-12) return false;
  583 |                   }
  584 |                   for (const [rows, identity, logIdentity] of [
  585 |                     [state.organizations, 'organization_id', 'organization_id'],
  586 |                     [state.users.filter((row: any) => row.user_id === before.user_id), 'user_id', 'user'],
  587 |                     [state.teams, 'team_id', 'team_id'],
  588 |                     [state.keys, 'token', 'api_key']
  589 |                   ]) {
  590 |                     for (const row of rows) {
  591 |                       const sum = state.logs
  592 |                         .filter((log: any) => log[logIdentity] === row[identity])
  593 |                         .reduce((value: number, log: any) => value + log.spend, 0);
  594 |                       if (Math.abs(row.spend - sum) > 1e-12) return false;
  595 |                     }
  596 |                   }
  597 |                   return true;
  598 |                 },
  599 |                 { timeout: 45_000, intervals: [500, 1000, 2000] }
  600 |               )
  601 |               .toBe(true);
  602 |             return nativeState();
  603 |           };
  604 |           const initial = await accounted(1);
  605 |           expect(tag(initial, oldTag).spend).toBeGreaterThan(0);
  606 |           expect(tag(initial, expected.native_id).spend).toBe(0);
  607 |           proof.budgetInitial = initial;
  608 |           await conversation(primary.model.displayName, false, page);
  609 |           const sentBefore = await calls();
  610 |           activeBudgetGate = await deployment.armBudgetResponseGate();
  611 |           await send();
  612 |           await expect.poll(() => deployment.budgetUpstreamArrived(activeBudgetGate!), { timeout: 30_000 }).toBe(true);
  613 |           expect(await calls()).toBe(sentBefore + 1);
  614 |           expect((await nativeState()).logs).toEqual(initial.logs);
  615 |           checkpoint('original-request-admitted-and-sent-before-transfer-usage-held-at-synthetic-upstream');
  616 |           const person = await admin.get('/enterprise/people/' + employee.id);
  617 |           await admin.api('PUT', '/enterprise/people/' + employee.id, {
  618 |             commandId: randomUUID(),
  619 |             reason: '实际在途费用与原会话 Key 调岗验证',
  620 |             expectedVersion: person.version,
  621 |             name: person.name,
  622 |             departmentId: destination!.id
  623 |           });
  624 |           await expect
  625 |             .poll(
  626 |               async () =>
  627 |                 (await snapshots()).map(key => ({ team: key.team_id, tags: key.metadata.tags, blocked: key.blocked })),
  628 |               { timeout: 45_000 }
  629 |             )
  630 |             .toEqual(originals.map(() => ({ team: expected.team_id, tags: newTags, blocked: false })));
  631 |           await unchanged();
  632 |           const held = await nativeState();
  633 |           expect(held.logs).toEqual(initial.logs);
  634 |           expect(held.tags).toEqual(initial.tags);
  635 |           proof.budgetTransferWhileResponseHeld = { keysMoved: 2, sameSessionsAndKeys: true, oldSpendUnchanged: true };
  636 |           await deployment.releaseBudgetResponseGate(activeBudgetGate);
  637 |           activeBudgetGate = undefined;
  638 |           await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(1, { timeout: 30_000 });
  639 |           const late = await accounted(2);
  640 |           const originalLate = late.logs.filter(
  641 |             (row: any) => !initial.logs.some((old: any) => old.request_id === row.request_id)
  642 |           );
  643 |           expect(originalLate).toHaveLength(1);
  644 |           expect(originalLate[0].team_id).toBe(before.team_id);
  645 |           expect(departmentTags(originalLate[0])).toEqual(before.metadata.tags);
  646 |           expect(originalLate[0].api_key).toBe(before.token);
  647 |           expect(originalLate[0].organization_id).toBe(before.organization_id);
  648 |           expect(originalLate[0].user).toBe(before.user_id);
  649 |           expect(tag(late, expected.native_id).spend).toBe(0);
  650 |           expect(tag(late, oldTag).spend - tag(initial, oldTag).spend).toBeCloseTo(originalLate[0].spend, 12);
  651 |           proof.budgetLateOriginalRequest = { log: originalLate[0], state: late };
  652 |           checkpoint('native-late-cost-after-original-key-transfer-retains-original-team-and-ancestor-tags');
  653 |           await success(primary.model.displayName, true, secondPage);
  654 |           const moved = await accounted(3);
  655 |           const newLog = moved.logs.filter(
  656 |             (row: any) => !late.logs.some((old: any) => old.request_id === row.request_id)
  657 |           );
  658 |           expect(newLog).toHaveLength(1);
  659 |           expect(newLog[0].team_id).toBe(expected.team_id);
  660 |           expect(departmentTags(newLog[0])).toEqual(newTags);
  661 |           expect(newLog[0].api_key).toBe(secondKey.token);
  662 |           expect(tag(moved, oldTag).spend).toBe(tag(late, oldTag).spend);
  663 |           expect(tag(moved, expected.native_id).spend).toBeCloseTo(newLog[0].spend, 12);
  664 |           for (const shared of before.metadata.tags.slice(0, -1))
  665 |             expect(tag(moved, shared).spend - tag(late, shared).spend).toBeCloseTo(newLog[0].spend, 12);
  666 |           proof.budgetNewPathRequest = { log: newLog[0], state: moved };
  667 |           const adjust = async (departmentId: string, amount: string, nativeTag: string) => {
  668 |             const path = '/budgets/DEPARTMENT/' + departmentId + '/control';
  669 |             const control = await native('GET', path);
  670 |             const proposal = { ...contract, expectedVersion: control.version, action: 'LIMIT', maxBudget: amount };
  671 |             const preview = await native('POST', path + ':preview', proposal);
> 672 |             expect(preview.blockedReasons).toEqual([]);
      |                            ^ TypeError: Cannot read properties of null (reading 'blockedReasons')
  673 |             const accepted = await native(
  674 |               'POST',
  675 |               path + ':adjust',
  676 |               {
  677 |                 ...proposal,
  678 |                 commandId: randomUUID(),
  679 |                 reason: '实际预算归属验证，不重置消费和周期',
  680 |                 previewId: preview.previewId
  681 |               },
  682 |               202
  683 |             );
  684 |             await expect
  685 |               .poll(
  686 |                 async () => {
  687 |                   const observed = await native('GET', path);
  688 |                   return observed.operationId === accepted.operationId && observed.writeState === 'VERIFIED';
  689 |                 },
  690 |                 { timeout: 45_000 }
  691 |               )
  692 |               .toBe(true);
  693 |             const observed = await nativeState();
  694 |             const same = tag(observed, nativeTag);
  695 |             const prior = tag(moved, nativeTag);
  696 |             expect(same.max_budget).toBe(Number(amount));
  697 |             expect(same.budget_id).toBe(prior.budget_id);
  698 |             expect(same.budget_duration).toBe(prior.budget_duration);
  699 |             expect(same.budget_reset_at).toBe(prior.budget_reset_at);
  700 |             expect(same.spend).toBeGreaterThanOrEqual(prior.spend);
  701 |             (proof.budgetAdjustments ??= []).push({
  702 |               departmentId,
  703 |               amount,
  704 |               operationId: accepted.operationId,
  705 |               observed: same
  706 |             });
  707 |           };
  708 |           const belowRecordedSpend = '0.000000001';
  709 |           await adjust(department.id, belowRecordedSpend, oldTag);
  710 |           await success(primary.model.displayName, true, page);
  711 |           const oldLimited = await accounted(4);
  712 |           expect(tag(oldLimited, oldTag).spend).toBe(tag(late, oldTag).spend);
  713 |           checkpoint('new-department-request-allowed-while-old-department-budget-is-exceeded');
  714 |           await adjust(destination!.id, belowRecordedSpend, expected.native_id);
  715 |           await conversation(primary.model.displayName, false, page);
  716 |           const beforeRejected = await calls();
  717 |           activeGate = await deployment.armInferenceGate();
  718 |           await send();
  719 |           await expect.poll(() => deployment.gateArrived(activeGate!), { timeout: 20_000 }).toBe(true);
  720 |           await deployment.releaseInferenceGate(activeGate);
  721 |           await expect.poll(() => deployment.gateResult(activeGate!), { timeout: 20_000 }).not.toBeNull();
  722 |           const rejected = (await deployment.gateResult(activeGate))!;
  723 |           proof.budgetRejection = rejected;
  724 |           expect(rejected.nativeBudgetRejected).toBe(true);
  725 |           expect(rejected.status).toBeGreaterThanOrEqual(400);
  726 |           expect(await calls()).toBe(beforeRejected);
  727 |           await unchanged();
  728 |           activeGate = undefined;
  729 |           const rejectedState = await accounted(4);
  730 |           expect(rejectedState.logs).toEqual(oldLimited.logs);
  731 |           await adjust(destination!.id, String(tag(initial, expected.native_id).max_budget), expected.native_id);
  732 |           await success(primary.model.displayName, false, page);
  733 |           const restored = await accounted(5);
  734 |           expect(tag(restored, oldTag).spend).toBe(tag(late, oldTag).spend);
  735 |           for (const historical of late.logs)
  736 |             expect(restored.logs.find((row: any) => row.request_id === historical.request_id)).toEqual(historical);
  737 |           expect(restored.logs.filter((row: any) => row.team_id === expected.team_id)).toHaveLength(3);
  738 |           expect(restored.logs.filter((row: any) => row.team_id === before.team_id)).toHaveLength(2);
  739 |           proof.budgetFinal = restored;
  740 |           proof.budgetAttributionAccepted = true;
  741 |           checkpoint('new-native-tag-budget-rejects-zero-upstream-and-explicit-increase-retains-spend-and-cycle');
  742 |           return;
  743 |         }
  744 |         const changeGrants = async (ids: string[], subjectType = 'ENTERPRISE', subjectId = '1') => {
  745 |           const current = await admin.get('/enterprise/ai/grants/' + subjectType + '/' + subjectId);
  746 |           const selection = {
  747 |             expectedVersion: current.version,
  748 |             allowMode: 'EXPLICIT',
  749 |             allowModelIds: ids,
  750 |             denyModelIds: []
  751 |           };
  752 |           const preview = await admin.post('/enterprise/ai/grants:preview', {
  753 |             subjectType,
  754 |             subjectId,
  755 |             ...selection
  756 |           });
  757 |           await native('PUT', '/grants/' + subjectType + '/' + subjectId, {
  758 |             ...selection,
  759 |             commandId: randomUUID(),
  760 |             reason: '实际原 Key 授权更新验证',
  761 |             previewId: preview.previewId
  762 |           });
  763 |         };
  764 |         const rejectedAfterChange = async (name: string, ids: string[], targetRoutes: string[]) => {
  765 |           await conversation(name, false, page);
  766 |           const previous = await calls();
  767 |           activeGate = await deployment.armInferenceGate();
  768 |           await send();
  769 |           await expect.poll(() => deployment.gateArrived(activeGate!), { timeout: 20_000 }).toBe(true);
  770 |           await changeGrants(ids);
  771 |           await expect
  772 |             .poll(async () => (await snapshots()).map(key => key.models), { timeout: 30_000 })
```