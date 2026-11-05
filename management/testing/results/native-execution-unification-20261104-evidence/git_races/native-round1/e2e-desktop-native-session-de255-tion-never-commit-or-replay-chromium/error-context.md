# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop Git before-send and completed-native cancellation never commit or replay
- Location: tests/e2e/desktop-native-session.spec.ts:103:1

# Error details

```
Error: expect(received).not.toBeNull()

Received: null
```

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: true
Received: undefined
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
          - button "历史日志" [ref=f1e28]
        - menuitem [ref=f1e33] [cursor=pointer]:
          - button "appstore 模型与 Provider" [ref=f1e35]:
            - generic [ref=f1e36]:
              - img "appstore" [ref=f1e38]
              - generic [ref=f1e41]: 模型与 Provider
        - menuitem [ref=f1e42] [cursor=pointer]:
          - button "原生主体初始化" [ref=f1e44]
        - menuitem [ref=f1e49] [cursor=pointer]:
          - button "任务追踪与凭据" [ref=f1e51]
        - menuitem "系统管理" [ref=f1e56] [cursor=pointer]
        - menuitem "系统监控" [ref=f1e62] [cursor=pointer]
        - menuitem "系统工具" [ref=f1e68] [cursor=pointer]
        - menuitem "测试菜单" [ref=f1e74] [cursor=pointer]
        - menuitem [ref=f1e80] [cursor=pointer]:
          - button "AI会话" [ref=f1e82]
        - menuitem [ref=f1e87] [cursor=pointer]:
          - button "PLUS官网" [ref=f1e89]
      - generic [ref=f1e94] [cursor=pointer]
  - generic [ref=f1e97]:
    - banner [ref=f1e98]
    - banner [ref=f1e99]:
      - generic [ref=f1e100]:
        - generic [ref=f1e102]:
          - img "logo" [ref=f1e103]
          - generic [ref=f1e104]: DasWork
        - generic [ref=f1e108]:
          - button "搜索菜单" [ref=f1e110] [cursor=pointer]:
            - img "search" [ref=f1e112]
          - button [ref=f1e117] [cursor=pointer]:
            - img "bell" [ref=f1e119]
          - button "查询操作" [ref=f1e123] [cursor=pointer]
          - button "Gitee" [ref=f1e126] [cursor=pointer]:
            - img "github" [ref=f1e128]
          - button "文档" [ref=f1e132] [cursor=pointer]:
            - img "question-circle" [ref=f1e134]
          - button "全屏" [ref=f1e139] [cursor=pointer]:
            - img "fullscreen" [ref=f1e141]
          - button "语言" [ref=f1e145] [cursor=pointer]:
            - img "global" [ref=f1e147]
          - button "布局大小" [ref=f1e151] [cursor=pointer]:
            - img "column-height" [ref=f1e153]
          - button "布局设置" [ref=f1e157] [cursor=pointer]:
            - img "setting" [ref=f1e159]
          - generic [ref=f1e162] [cursor=pointer]: 测试管理员 · 企业管理员
    - main [ref=f1e167]:
      - generic [ref=f1e168]:
        - generic [ref=f1e169]:
          - button "首页" [ref=f1e170] [cursor=pointer]
          - button "appstore 模型与 Provider close" [ref=f1e174] [cursor=pointer]:
            - img "appstore" [ref=f1e176]
            - generic [ref=f1e179]: 模型与 Provider
            - img "close" [ref=f1e180]
        - button [ref=f1e183] [cursor=pointer]:
          - img "down" [ref=f1e185]
        - button "reload 刷新" [ref=f1e188] [cursor=pointer]:
          - img "reload" [ref=f1e190]
          - generic [ref=f1e193]: 刷新
      - main [ref=f1e195]:
        - generic [ref=f1e196]:
          - generic [ref=f1e198]:
            - generic [ref=f1e199]: 模型与 Provider
            - button "重新读取" [ref=f1e201] [cursor=pointer]
          - generic [ref=f1e203]:
            - generic [ref=f1e204]: 当前企业：测试企业 · 网关状态：配置阶段 · 截至 2026-11-04T11:05:21.888070470Z
            - alert [ref=f1e205]:
              - generic [ref=f1e206]:
                - generic [ref=f1e207]: 当前可管理配置草稿和持久凭据
                - generic [ref=f1e208]: 在线资格尚未接入
            - generic [ref=f1e209]: 企业默认：无 · 待核对操作 0 个。读取和轮询不会延长空闲会话。
        - generic [ref=f1e210]:
          - generic [ref=f1e212]:
            - generic [ref=f1e213]: Provider 详情
            - button "返回列表" [ref=f1e215] [cursor=pointer]
          - generic [ref=f1e217]:
            - table [ref=f1e220]:
              - rowgroup [ref=f1e221]:
                - row [ref=f1e222]:
                  - rowheader "名称" [ref=f1e223]
                  - cell "会话整链本地来源" [ref=f1e224]
                  - rowheader "ID" [ref=f1e225]
                  - cell "2117935435019309056" [ref=f1e226]
                - row [ref=f1e227]:
                  - rowheader "状态" [ref=f1e228]
                  - cell "已启用" [ref=f1e229]
                  - rowheader "当前版本" [ref=f1e230]
                  - cell "2" [ref=f1e231]
                - row [ref=f1e232]:
                  - rowheader "协议" [ref=f1e233]
                  - cell "OpenAI Chat Completions 草稿" [ref=f1e234]
                  - rowheader "当前配置版本" [ref=f1e235]
                  - cell "1" [ref=f1e236]
                - row [ref=f1e237]:
                  - rowheader "服务地址" [ref=f1e238]
                  - cell "https://api.provider.test/v1" [ref=f1e239]
                  - rowheader "凭据状态" [ref=f1e240]
                  - cell "曾收到原生保存回执；当前值及模型可用性待检查" [ref=f1e241]
                - row [ref=f1e242]:
                  - rowheader "凭据更新时间" [ref=f1e243]
                  - cell "2026-11-04T11:02:12.235950Z" [ref=f1e244]
                  - rowheader "已配置字段" [ref=f1e245]
                  - cell "apiKey" [ref=f1e246]
            - generic [ref=f1e247]: 更换当前配置或凭据不会改变已有模型映射；下面展示原生凭据版本和模型绑定。
            - generic [ref=f1e248]:
              - button "编辑配置" [ref=f1e250] [cursor=pointer]
              - button "启用 Provider" [disabled] [ref=f1e253]
              - button "停用 Provider" [ref=f1e255] [cursor=pointer]
              - button "删除 Provider（保留历史）" [ref=f1e258] [cursor=pointer]
            - generic [ref=f1e260]:
              - tablist [ref=f1e261]:
                - generic [ref=f1e263]:
                  - tab "配置版本" [selected] [ref=f1e265] [cursor=pointer]
                  - tab "LiteLLM 凭据" [ref=f1e267] [cursor=pointer]
                  - tab "关联模型及固定绑定" [ref=f1e269] [cursor=pointer]
                  - tab "操作记录" [ref=f1e271] [cursor=pointer]
              - tabpanel "配置版本" [ref=f1e274]:
                - table [ref=f1e281]:
                  - rowgroup [ref=f1e282]:
                    - row [ref=f1e283]:
                      - columnheader "配置版本" [ref=f1e284]
                      - columnheader "协议" [ref=f1e285]
                      - columnheader "服务地址" [ref=f1e286]
                      - columnheader "创建时间" [ref=f1e287]
                  - rowgroup [ref=f1e288]:
                    - row [ref=f1e289]:
                      - cell "1" [ref=f1e290]
                      - cell "OPENAI_CHAT_COMPLETIONS_V1" [ref=f1e291]
                      - cell "https://api.provider.test/v1" [ref=f1e292]
                      - cell "2026-11-04T11:02:11.695737Z" [ref=f1e293]
                - generic [ref=f1e294]:
                  - list [ref=f1e296]:
                    - listitem [ref=f1e297]: 共 1 条
                    - listitem "上一页" [ref=f1e298]:
                      - button [disabled] [ref=f1e299]:
                        - img "left" [ref=f1e300]
                    - listitem "1" [ref=f1e303] [cursor=pointer]
                    - listitem "下一页" [ref=f1e305]:
                      - button [disabled] [ref=f1e306]:
                        - img "right" [ref=f1e307]
                    - listitem [ref=f1e310]:
                      - generic [ref=f1e311]:
                        - generic "20 条/页" [ref=f1e312]:
                          - text: 20 条/页
                          - combobox "页码" [ref=f1e313]
                        - img "down" [ref=f1e315]
                  - generic [ref=f1e318]: 截至 2026-11-04T11:05:22.069440935Z
```

# Test source

```ts
  2569 |         const nativeLog = await deployment.compose(['logs', '--no-color', 'native-management']).catch(() => '');
  2570 |         proof.nativeHttpStatuses = [
  2571 |           ...nativeLog.matchAll(/"POST \/(?:v1\/)?(?:responses|chat\/completions)[^"]*" \d{3}/g)
  2572 |         ].map(match => match[0]);
  2573 |         if (gitCommitMessage || gitFaults || gitRaces) {
  2574 |           proof.nativeSubjectHttpStatuses = [...nativeLog.matchAll(
  2575 |             /"(GET|POST) \/(budget|organization|tag|team|user)\/(new|info)[^"]*" (\d{3})/g
  2576 |           )].map(match => ({ method: match[1], path: '/' + match[2] + '/' + match[3], status: Number(match[4]) }));
  2577 |         }
  2578 |         proof.nativeFailureClasses = [
  2579 |           ...new Set([...nativeLog.matchAll(/[\w.]+(?:Exception|Error)(?=:)/g)].map(match => match[0]))
  2580 |         ];
  2581 |         if (goalSteer || commandTools || hostTools || compaction || gitCommitMessage || gitFaults || gitRaces) {
  2582 |           // Fixed public codes and package-relative frames only. Never persist raw messages or bodies.
  2583 |           proof.nativeFailureCodes = [
  2584 |             'NATIVE_SESSION_CHECK_UNAVAILABLE', 'NATIVE_AUTHENTICATION_TERMINATED',
  2585 |             'NATIVE_BACKGROUND_NOT_SUPPORTED', 'NATIVE_REQUEST_HOLD_AUTHORITY_UNAVAILABLE',
  2586 |             'model_not_found', 'invalid_request_error'
  2587 |           ].filter(code => nativeLog.includes(code));
  2588 |           proof.nativeFailureFrames = [...nativeLog.matchAll(
  2589 |             /File "[^"\n]*\/(litellm|daswork_native_policy)\/([\w/.-]+\.py)", line (\d+), in (\w+)/g
  2590 |           )].map(match => ({ package: match[1], file: match[2], line: Number(match[3]), function: match[4] })).slice(-80);
  2591 |         }
  2592 |       }
  2593 |       if (access)
  2594 |         proof.accessWrites = await deployment
  2595 |           .sql(
  2596 |             "select coalesce(json_agg(x),'[]'::json) from (select state,read_state,native_status,failure_code from enterprise_ai_session_key_access_write order by created_at,id) x"
  2597 |           )
  2598 |           .then(value => JSON.parse(value))
  2599 |           .catch(() => null);
  2600 |       if (access) {
  2601 |         proof.keyUpdateObservations = await deployment.keyUpdateObservations().catch(() => null);
  2602 |         proof.keyResultObservations = await deployment.keyResultObservations().catch(() => null);
  2603 |       }
  2604 |       if (providerRecovery) proof.providerRecovery.catalogObservations = await app?.evaluate(() =>
  2605 |         (globalThis as any).providerRecoveryCatalogObservations).catch(() => null);
  2606 |       proof.cleanupCheckpoint = 'DIAGNOSTICS_CAPTURED';
  2607 |       const inferenceLog = await deployment.compose(['logs', '--no-color', 'native-management']).catch(() => '');
  2608 |       proof.inferenceAuthObservations = [...inferenceLog.matchAll(/DASWORK_SESSION_INFERENCE_AUTH (\{[^\n]+\})/g)]
  2609 |         .map(match => JSON.parse(match[1]));
  2610 |       await writeFile(testInfo.outputPath('native-session-chain-proof.json'), JSON.stringify(proof, null, 2) + '\n');
  2611 |       const closed = await Promise.allSettled(clients.map(client => client.close()));
  2612 |       proof.desktopClientsClosed = closed.every(result => result.status === 'fulfilled');
  2613 |       proof.cleanupCheckpoint = 'DESKTOP_CLOSE_SETTLED';
  2614 |       await writeFile(testInfo.outputPath('native-session-chain-proof.json'), JSON.stringify(proof, null, 2) + '\n');
  2615 |       expect.soft(proof.desktopClientsClosed).toBe(true);
  2616 |       const pids = (await readFile(join(root, 'native-pids'), 'utf8').catch(() => ''))
  2617 |         .trim()
  2618 |         .split(/\s+/)
  2619 |         .filter(Boolean)
  2620 |         .map(Number);
  2621 |       const living = () =>
  2622 |         pids.filter(pid => {
  2623 |           try {
  2624 |             process.kill(pid, 0);
  2625 |             return true;
  2626 |           } catch (error) {
  2627 |             if ((error as NodeJS.ErrnoException).code === 'ESRCH') return false;
  2628 |             throw error;
  2629 |           }
  2630 |         });
  2631 |       let exitFailure: unknown;
  2632 |       try {
  2633 |         if (pids.length) await expect.poll(() => living().length, { timeout: 10_000 }).toBe(0);
  2634 |       } catch (error) {
  2635 |         exitFailure = error;
  2636 |       }
  2637 |       proof.appServerProcessesExited = pids.length ? !exitFailure : null;
  2638 |       proof.appServerProcessesRemaining = living();
  2639 |       if (proof.appServerProcessesRemaining.length) {
  2640 |         const processState = await promisify(execFile)('ps', [
  2641 |           '-p', proof.appServerProcessesRemaining.join(','), '-o', 'pid=,ppid=,stat='
  2642 |         ]).catch(() => ({ stdout: '' }));
  2643 |         proof.appServerProcessStates = processState.stdout.trim().split('\n').filter(Boolean).map(line => {
  2644 |           const [pid, parentPid, state] = line.trim().split(/\s+/);
  2645 |           return { pid: Number(pid), parentPid: Number(parentPid), state };
  2646 |         });
  2647 |       }
  2648 |       proof.cleanupCheckpoint = 'PROCESS_EXIT_OBSERVED';
  2649 |       proof.nativeAuthObservations = await readFile(join(root, 'native-auth-observations.jsonl'), 'utf8')
  2650 |         .then(value => value.trim().split('\n').filter(Boolean).map(line => JSON.parse(line)))
  2651 |         .catch(error => {
  2652 |           if (error.code === 'ENOENT') return [];
  2653 |           proof.nativeAuthObservationReadFailure = 'OBSERVATION_READ_FAILED';
  2654 |           return null;
  2655 |         });
  2656 |       if (coldHistory) {
  2657 |         const helperTimeouts = proof.nativeAuthObservations?.filter((entry: any) =>
  2658 |           entry.kind === 'AUTH_FAILURE' && entry.classification === 'COMMAND_TIMEOUT') ?? [];
  2659 |         (proof.coldHistory ??= { accepted: false }).authCommandTimeouts = helperTimeouts.length;
  2660 |         expect.soft(helperTimeouts).toHaveLength(0);
  2661 |         for (const entry of proof.nativeAuthObservations ?? [])
  2662 |           if (entry.kind === 'OBSERVER_CLOSED') expect.soft(entry.discardedLines).toBe(0);
  2663 |       }
  2664 |       if (process.env.MANAGEMENT_NATIVE_AUTH_CORRELATION === 'true') {
  2665 |         proof.nativeAuthCorrelation = await readFile(join(root, 'native-auth-correlation.jsonl'), 'utf8')
  2666 |           .then(value => value.trim().split('\n').filter(Boolean).map(line => JSON.parse(line)))
  2667 |           .catch(() => null);
  2668 |         expect.soft(proof.nativeAuthCorrelation).not.toBeNull();
> 2669 |         expect.soft(proof.nativeAuthCorrelation?.some((entry: any) => entry.kind === 'CORRELATION_CLOSED')).toBe(true);
       |                                                                                                             ^ Error: expect(received).toBe(expected) // Object.is equality
  2670 |       }
  2671 |       if (mcpTools) proof.mcpProcessCleanup = await collectNativeMcpCleanup(root);
  2672 |       await writeFile(testInfo.outputPath('native-session-chain-proof.json'), JSON.stringify(proof, null, 2) + '\n');
  2673 |       if (!exitFailure && (!mcpTools || proof.mcpProcessCleanup.processesRemaining.length === 0)) await rm(root, { recursive: true, force: true });
  2674 |       // A teardown failure must not replace the already recorded business failure.
  2675 |       expect.soft(proof.appServerProcessesExited).not.toBe(false);
  2676 |       expect.soft(proof.nativeAuthObservations).not.toBeNull();
  2677 |       if (pids.length && !exitFailure)
  2678 |         expect.soft(proof.nativeAuthObservations?.some((entry: any) => entry.kind === 'OBSERVER_CLOSED')).toBe(true);
  2679 |     }
  2680 |   }
  2681 | );
  2682 | 
```