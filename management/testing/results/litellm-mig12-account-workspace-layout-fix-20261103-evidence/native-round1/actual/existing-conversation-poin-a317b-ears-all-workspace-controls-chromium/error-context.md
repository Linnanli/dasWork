# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: existing-conversation-pointer.spec.ts >> actual existing conversation account button clears all workspace controls
- Location: ../../../../../../../private/tmp/dascowork-account-layout-fix-20261103/existing-conversation-pointer.spec.ts:75:1

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByText('session-chain-ok', { exact: true }).last()
Expected: visible
Timeout: 90000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" getByText('session-chain-ok', { exact: true }).last() with timeout 90000ms
  - waiting for getByText('session-chain-ok', { exact: true }).last()

```

```yaml
- main:
  - text: C dasWork
  - button "隐藏侧栏"
  - complementary:
    - button "新对话"
    - button "插件"
    - region "Projects":
      - text: Projects
      - button "Open folder"
      - button "Select 原生会话验收": 原生会话验收
      - button "Collapse 原生会话验收" [expanded]
      - button "在 原生会话验收 中新对话"
      - button "Remove 原生会话验收"
      - button "Reply with session-chain-ok.": Reply with session-chain-ok. 2026/11/3 14:47:02
    - region "Quick chats":
      - text: Quick chats
      - button "New quick chat"
      - text: No quick chats
  - button "打开底部工作区"
  - button "打开工作区"
  - text: Reply with session-chain-ok.
  - button "切换置顶摘要"
  - text: Reply with session-chain-ok.
  - alert:
    - text: 企业模型调用未完成，请核对本次调用状态。
    - button "重试"
  - button "复制" [disabled]
  - textbox:
    - paragraph
  - text: 输入消息（@ 提及工具，/ 输入命令）
  - button "添加文件和更多"
  - button "审批类型：请求批准": 请求批准
  - combobox: 本地会话整链模型
  - button "发送消息"
  - region "Notifications alt+T"
  - status
- button "账户"
```

# Test source

```ts
  546 |                         status: ['completed', 'failed', 'interrupted'].includes(turn?.status) ? turn.status : 'UNKNOWN',
  547 |                         errorInfo:
  548 |                           typeof info === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,80}$/.test(info)
  549 |                             ? info
  550 |                             : info && typeof info === 'object'
  551 |                               ? Object.keys(info).filter(key => /^[A-Za-z][A-Za-z0-9_]{0,80}$/.test(key)).slice(0, 8)
  552 |                               : null,
  553 |                         ...(goalSteer || commandTools || hostTools || compaction ? {
  554 |                           errorClassifications: [
  555 |                             'NATIVE_SESSION_CHECK_UNAVAILABLE', 'NATIVE_AUTHENTICATION_TERMINATED',
  556 |                             'NATIVE_BACKGROUND_NOT_SUPPORTED', 'NATIVE_REQUEST_HOLD_AUTHORITY_UNAVAILABLE',
  557 |                             'model_not_found', 'invalid_request_error'
  558 |                           ].filter(code => [turn?.error?.message, turn?.error?.additionalDetails]
  559 |                             .some(value => typeof value === 'string' && value.includes(code)))
  560 |                         } : {})
  561 |                       });
  562 |                       diagnostics.terminalEvents = diagnostics.terminalEvents.slice(-200);
  563 |                       console.log('NATIVE_SESSION_TERMINAL_METADATA ' + JSON.stringify({ client: diagnostics.client, ...diagnostics.terminalEvents.at(-1) }));
  564 |                     }
  565 |                   } catch {
  566 |                     diagnostics.malformedPacketLines++;
  567 |                   }
  568 |                 }
  569 |                 if (line.includes('[workbench-session]')) warning = line;
  570 |                 else if (warning) warning += '\n' + line;
  571 |                 if (warning && line.trim() === '}') {
  572 |                   const fields: Record<string, string> = {};
  573 |                   for (const key of ['checkpoint', 'category', 'bootstrapCheckpoint']) {
  574 |                     const value = warning.match(new RegExp(key + ": ['\"]([A-Z][A-Z0-9_]{0,100})['\"]"))?.[1];
  575 |                     if (value) fields[key] = value;
  576 |                   }
  577 |                   if (fields.category) diagnostics.workflowFailures.push(fields);
  578 |                   diagnostics.workflowFailures = diagnostics.workflowFailures.slice(-100);
  579 |                   warning = '';
  580 |                 }
  581 |                 if (warning.length > 4096) warning = '';
  582 |               }
  583 |               if (buffered.length > 65536) {
  584 |                 buffered = '';
  585 |                 diagnostics.droppedLongLines++;
  586 |               }
  587 |             });
  588 |           }
  589 |         }
  590 |         return client;
  591 |       };
  592 |       app = await launchClient('');
  593 |       if (calendar) {
  594 |         await app.evaluate((_, offset) => {
  595 |           const realNow = Date.now.bind(Date);
  596 |           (globalThis as any).dasworkCalendarRealNow = realNow;
  597 |           Date.now = () => realNow() + offset;
  598 |         }, deployment.calendar!.offsetMs);
  599 |         proof.desktopClockScope = 'MAIN_DATE_NOW_ONLY_TEST_INPUT';
  600 |       }
  601 |       const page = await app.firstWindow();
  602 |       await page.getByLabel('账号', { exact: true }).fill('native.employee');
  603 |       await page.getByLabel('密码', { exact: true }).fill(password);
  604 |       await page.getByRole('button', { name: '登录', exact: true }).click();
  605 |       await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible();
  606 |       await expect
  607 |         .poll(
  608 |           async () => {
  609 |             const state = (await page.evaluate(() => (window as any).desktopApp.enterprise.getState())).state
  610 |               .modelCredential;
  611 |             proof.credential = { state: state?.state, reasonCode: state?.reasonCode };
  612 |             return state?.state;
  613 |           },
  614 |           { timeout: 30_000 }
  615 |         )
  616 |         .toBe('READY');
  617 |       const issued = JSON.parse(
  618 |         await deployment.sql(
  619 |           "select row_to_json(x) from (select count(*) as count,min((specification->>'durationSeconds')::bigint) as duration from enterprise_ai_session_key) x"
  620 |         )
  621 |       );
  622 |       expect(issued).toEqual({ count: 1, duration: faults ? 90 : 86400 });
  623 |       proof.sessionKey = issued;
  624 |       const nativeLifetime = Number(
  625 |         await deployment.nativeSql('select max(extract(epoch from (expires-now()))) from "LiteLLM_VerificationToken"')
  626 |       );
  627 |       expect(nativeLifetime).toBeGreaterThan(faults ? 80 : 86100);
  628 |       expect(nativeLifetime).toBeLessThanOrEqual(faults ? 90 : 86400);
  629 |       proof.nativeKeyRemainingSeconds = nativeLifetime;
  630 |       checkpoint('actual-desktop-login-native-key-ready');
  631 |       const beforeKeys = await deployment.nativeSql('select count(*) from "LiteLLM_VerificationToken"');
  632 |       await page.evaluate(
  633 |         async sourceRoot => {
  634 |           await (window as any).desktopApp.projects.createLocalProject({
  635 |             name: '原生会话验收',
  636 |             sourceRoots: [sourceRoot]
  637 |           });
  638 |         },
  639 |         join(root, 'workspace')
  640 |       );
  641 |       await page.locator('[data-slot="model-selector-trigger"]').click();
  642 |       await page.getByRole('option', { name: '本地会话整链模型', exact: true }).click();
  643 |       await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill('Reply with session-chain-ok.');
  644 |       await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled();
  645 |       await page.getByRole('button', { name: '发送消息', exact: true }).click();
> 646 |       await expect(page.getByText('session-chain-ok', { exact: true }).last()).toBeVisible({ timeout: 90_000 });
      |                                                                                ^ Error: expect(locator).toBeVisible() failed
  647 |       expect(await deployment.nativeSql('select count(*) from "LiteLLM_VerificationToken"')).toBe(beforeKeys);
  648 |       const logs = await deployment.compose(['logs', '--no-color', 'native-management']);
  649 |       proof.syntheticCalls = (logs.match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
  650 |       expect(proof.syntheticCalls).toBeGreaterThanOrEqual(2); // explicit health and actual chat
  651 |       for (const table of [
  652 |         'enterprise_ai_execution_instance',
  653 |         'enterprise_ai_task',
  654 |         'enterprise_ai_generation',
  655 |         'enterprise_ai_binding',
  656 |         'enterprise_ai_binding_lease',
  657 |         'enterprise_ai_native_credential'
  658 |       ])
  659 |         expect(await deployment.sql('select count(*) from ' + table), table).toBe('0');
  660 |       proof.positiveInferenceAccepted = true;
  661 |       checkpoint('actual-renderer-native-response-and-zero-legacy-writes');
  662 |       // Diagnostic only: reopen the real persisted conversation via the normal sidebar.
  663 |       proof.scope = 'actual complete Electron/Main/preload/Renderer/app-server; persisted existing conversation normal mouse probe; isolated Java/LiteLLM with synthetic upstream';
  664 |       await expect(page.getByRole('button', {name:'停止生成',exact:true})).toHaveCount(0);
  665 |       const savedBefore = await page.evaluate(async () => (await (window as any).desktopApp.conversations.getConversationList()).conversations);
  666 |       expect(savedBefore).toHaveLength(1);
  667 |       expect(savedBefore[0].threadId).toMatch(/^[a-f0-9-]{36}$/);
  668 |       await page.getByRole('button', {name:'新对话',exact:true}).click();
  669 |       await page.getByRole('button', {name:/^Reply with session-chain-ok\./}).click();
  670 |       await expect(page.getByText('session-chain-ok', {exact:true}).last()).toBeVisible();
  671 |       const bottomButton = page.getByRole('button', {name:'打开底部工作区',exact:true});
  672 |       await expect(bottomButton).toBeVisible();
  673 |       await expect(bottomButton).toBeEnabled();
  674 |       await expect(page.getByRole('button', {name:'账户',exact:true})).toBeVisible();
  675 |       const beforeList = await page.evaluate(async () => (await (window as any).desktopApp.workspace.terminal.list({version:2})).sessions);
  676 |       const headerGeometry = async () => page.evaluate(() => {
  677 |         const account=[...document.querySelectorAll('button')].find(b=>b.textContent?.trim()==='账户')!;
  678 |         const a=account.getBoundingClientRect();
  679 |         const rectangle=(r:DOMRect)=>({x:r.x,y:r.y,width:r.width,height:r.height});
  680 |         const buttons=[...document.querySelectorAll('button')].filter(b=>b!==account&&!b.closest('[inert]')).map(b=>({b,r:b.getBoundingClientRect()})).filter(({b,r})=>r.width>0&&r.height>0&&r.y>=0&&r.y<60&&r.x>innerWidth-420&&getComputedStyle(b).visibility!=='hidden').map(({b,r})=>({label:b.getAttribute('aria-label')||b.textContent?.trim(),...rectangle(r),accountOverlap:r.x<a.right&&r.right>a.x&&r.y<a.bottom&&r.bottom>a.y,centerHit:document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('button')===b}));
  681 |         const bottom=document.querySelector('button[aria-label="打开底部工作区"],button[aria-label="关闭底部工作区"]')!;
  682 |         const b=bottom.getBoundingClientRect();
  683 |         return {viewport:{width:innerWidth,height:innerHeight},account:rectangle(a),bottom:rectangle(b),buttons,overlaps:buttons.filter(b=>b.accountOverlap).map(b=>b.label),bottomCenter:{x:b.x+b.width/2,y:b.y+b.height/2},bottomCenterHit:document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)?.closest('button')?.getAttribute('aria-label')};
  684 |       });
  685 |       const assertHeaderClear = async () => {
  686 |         await expect.poll(async()=>(await headerGeometry()).overlaps).toEqual([]);
  687 |         return headerGeometry();
  688 |       };
  689 |       const before=await assertHeaderClear();
  690 |       expect(before.bottomCenterHit).toBe('打开底部工作区');
  691 |       await page.screenshot({path:testInfo.outputPath('existing-conversation-before.png')});
  692 |       await page.mouse.click(before.bottomCenter.x,before.bottomCenter.y);
  693 |       await expect(page.getByRole('button',{name:'关闭底部工作区',exact:true})).toBeVisible();
  694 |       const accountPanel=page.getByRole('region',{name:'账户',exact:true});
  695 |       expect(await accountPanel.isVisible()).toBe(false);
  696 |       await expect.poll(async()=> (await page.evaluate(async () => (await (window as any).desktopApp.workspace.terminal.list({version:2})).sessions)).length).toBe(beforeList.length+1);
  697 |       await page.screenshot({path:testInfo.outputPath('existing-conversation-bottom-open.png')});
  698 |       await page.getByRole('button',{name:'账户',exact:true}).click();
  699 |       await expect(accountPanel).toBeVisible();
  700 |       await expect(page.getByRole('button',{name:'关闭底部工作区',exact:true})).toBeVisible();
  701 |       await page.screenshot({path:testInfo.outputPath('existing-conversation-account-open.png')});
  702 |       await page.getByRole('button',{name:'账户',exact:true}).click();
  703 |       await expect(accountPanel).toBeHidden();
  704 |       await page.getByRole('button',{name:'打开工作区',exact:true}).click();
  705 |       await expect(page.getByRole('button',{name:'最大化工作区',exact:true})).toBeVisible();
  706 |       const rightOpen=await assertHeaderClear();
  707 |       await page.getByRole('button',{name:'最大化工作区',exact:true}).click();
  708 |       await expect(page.getByRole('button',{name:'恢复工作区宽度',exact:true})).toBeVisible();
  709 |       const rightMaximized=await assertHeaderClear();
  710 |       await page.screenshot({path:testInfo.outputPath('existing-conversation-all-workspace-controls.png')});
  711 |       await page.getByRole('button',{name:'恢复工作区宽度',exact:true}).click();
  712 |       await page.getByRole('button',{name:'关闭工作区',exact:true}).click();
  713 |       const finalList=await page.evaluate(async () => (await (window as any).desktopApp.workspace.terminal.list({version:2})).sessions);
  714 |       proof.pointerProbe={classification:'FIXED_EXISTING_CONVERSATION_MOUSE_PATH',persistedNativeThread:true,reopenedFromSidebar:true,completedReplyVisible:true,normalMouseClick:true,forcedClick:false,keyboardActivation:false,before,rightOpen,rightMaximized,after:{bottomOpen:true,accountButtonClickable:true,accountPanelClosed:true},terminalCountBefore:beforeList.length,terminalCountAfter:finalList.length};
  715 |       proof.pointerProbeAccepted=true;
  716 |       checkpoint('actual-existing-conversation-normal-mouse-probe-recorded');
  717 |       await writeFile(testInfo.outputPath('pointer-probe.json'),JSON.stringify(proof.pointerProbe,null,2)+'\n');
  718 |       console.log('ACTUAL_EXISTING_CONVERSATION_POINTER '+JSON.stringify(proof.pointerProbe));
  719 |       return;
  720 | 
  721 |       if (compaction) {
  722 |         proof.compaction = { accepted: false, testOnlyAutoCompactTokenLimit: 100000 };
  723 |         await verifyNativeCompaction({
  724 |           page, deployment, checkpoint, proof: proof.compaction,
  725 |           diagnostics: () => proof.nativeDesktopDiagnostics,
  726 |           restart: async () => {
  727 |             await app!.close();
  728 |             clients.splice(clients.indexOf(app!), 1);
  729 |             app = await launchClient('');
  730 |             return app.firstWindow();
  731 |           }
  732 |         });
  733 |       }
  734 |       if (hostTools) {
  735 |         proof.hostTools = { accepted: false };
  736 |         await verifyNativeHostTools({
  737 |           page, workspace: join(root, 'workspace'), deployment, checkpoint, proof: proof.hostTools,
  738 |           diagnostics: () => proof.nativeDesktopDiagnostics,
  739 |           restart: async () => {
  740 |             await app!.close();
  741 |             clients.splice(clients.indexOf(app!), 1);
  742 |             app = await launchClient('');
  743 |             return app.firstWindow();
  744 |           }
  745 |         });
  746 |       }
```