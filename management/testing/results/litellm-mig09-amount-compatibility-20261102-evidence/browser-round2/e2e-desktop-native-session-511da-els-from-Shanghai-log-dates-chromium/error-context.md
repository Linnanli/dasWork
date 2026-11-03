# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop daily writer and Java distinguish native date labels from Shanghai log dates
- Location: tests/e2e/desktop-native-session.spec.ts:40:1

# Error details

```
Error: expect(locator).toHaveText(expected) failed

Locator: getByRole('region', { name: '日志部署分组', exact: true }).getByRole('region', { name: '848ba772-badf-4e41-8de5-f87214fac9c4上海日期明细', exact: true }).getByRole('row').filter({ has: getByRole('region', { name: '日志部署分组', exact: true }).getByRole('region', { name: '848ba772-badf-4e41-8de5-f87214fac9c4上海日期明细', exact: true }).getByRole('cell', { name: '2026-11-30', exact: true }) }).getByRole('cell').nth(1)
Expected: "2"
Timeout: 15000ms
Error: element(s) not found

Call log:
  - Expect "toHaveText" getByRole('region', { name: '日志部署分组', exact: true }).getByRole('region', { name: '848ba772-badf-4e41-8de5-f87214fac9c4上海日期明细', exact: true }).getByRole('row').filter({ has: getByRole('region', { name: '日志部署分组', exact: true }).getByRole('region', { name: '848ba772-badf-4e41-8de5-f87214fac9c4上海日期明细', exact: true }).getByRole('cell', { name: '2026-11-30', exact: true }) }).getByRole('cell').nth(1) with timeout 15000ms
  - waiting for getByRole('region', { name: '日志部署分组', exact: true }).getByRole('region', { name: '848ba772-badf-4e41-8de5-f87214fac9c4上海日期明细', exact: true }).getByRole('row').filter({ has: getByRole('region', { name: '日志部署分组', exact: true }).getByRole('region', { name: '848ba772-badf-4e41-8de5-f87214fac9c4上海日期明细', exact: true }).getByRole('cell', { name: '2026-11-30', exact: true }) }).getByRole('cell').nth(1)

```

```yaml
- complementary:
  - menu:
    - menuitem "首页":
      - button "首页"
    - menuitem "appstore 当前预算":
      - button "appstore 当前预算":
        - img "appstore"
        - text: 当前预算
    - menuitem "appstore 模型与 Provider":
      - button "appstore 模型与 Provider":
        - img "appstore"
        - text: 模型与 Provider
    - menuitem "原生主体初始化":
      - button "原生主体初始化"
    - menuitem "任务追踪与凭据":
      - button "任务追踪与凭据"
    - menuitem "系统管理"
    - menuitem "系统监控"
    - menuitem "系统工具"
    - menuitem "测试菜单"
    - menuitem "AI会话":
      - button "AI会话"
    - menuitem "PLUS官网":
      - button "PLUS官网"
- banner
- banner:
  - img "logo"
  - text: DasWork
  - button "搜索菜单":
    - img "search"
  - button "bell":
    - img "bell"
  - button "查询操作"
  - button "Gitee":
    - img "github"
  - button "文档":
    - img "question-circle"
  - button "全屏":
    - img "fullscreen"
  - button "语言":
    - img "global"
  - button "布局大小":
    - img "column-height"
  - button "布局设置":
    - img "setting"
  - img
  - text: 测试管理员 · 企业管理员
- main:
  - button "首页"
  - button "down":
    - img "down"
  - button "reload 刷新":
    - img "reload"
    - text: 刷新
  - main "AI 用量概览":
    - heading "AI 用量概览" [level=2]
    - alert: 统计口径尚未全部核验 业务完成情况、人民币费用和上海日界趋势暂不可用。下方原生记录仅供参考，原生成功次数不代表任务完成；记录为空或为零，也不能证明没有调用或费用。
    - text: "查询范围 原生记录起始日期 :"
    - textbox "原生记录起始日期": 2026-11-30
    - text: "原生记录结束日期 :"
    - textbox "原生记录结束日期": 2026-12-01
    - button "查询日期"
    - button "刷新统计来源"
    - text: 企业范围；每 60 秒刷新，页面隐藏时暂停。预算仍按当前周期查询。 关键指标状态
    - table:
      - rowgroup:
        - 'row "业务请求与完成率 : 未接入 人民币费用（CNY） : 未知 上海日界趋势 : 暂不可用"':
          - 'cell "业务请求与完成率 : 未接入"'
          - 'cell "人民币费用（CNY） : 未知"'
          - 'cell "上海日界趋势 : 暂不可用"'
        - 'row "采集完整性 : 无法确认"':
          - 'cell "采集完整性 : 无法确认"'
    - text: 原生记录参考 日期采用原生记录的日期标签，日界未核验。此处包含该企业原生统计记录的各类调用；未核验 token 是否完整上报，金额未确认币种，不计入人民币费用。
    - table:
      - rowgroup:
        - 'row "原生累计次数 : 3 原生成功次数 : 3 原生失败次数 : 0"':
          - 'cell "原生累计次数 : 3"'
          - 'cell "原生成功次数 : 3"'
          - 'cell "原生失败次数 : 0"'
        - 'row "原生调用成功率 : 100% 原生金额（币种未核验） : 0.0000606 每次原生记录平均金额（币种未核验） : 0.0000202"':
          - 'cell "原生调用成功率 : 100%"'
          - 'cell "原生金额（币种未核验） : 0.0000606"'
          - 'cell "每次原生记录平均金额（币种未核验） : 0.0000202"'
        - 'row "输入 token : 30 输出 token : 15 原生总 token（上报完整性未知） : 45"':
          - 'cell "输入 token : 30"'
          - 'cell "输出 token : 15"'
          - 'cell "原生总 token（上报完整性未知） : 45"'
        - 'row "缓存读取输入 token : 0 缓存创建输入 token : 0"':
          - 'cell "缓存读取输入 token : 0"'
          - 'cell "缓存创建输入 token : 0"'
    - text: 成功率以同范围原生成功次数除以记录次数，保留两位小数；平均原始金额以同范围原始金额除以记录次数，最多保留八位小数。记录次数为零时不适用。这些指标不代表业务完成率、人民币均价或实际余额。
    - region "原生成功调用耗时参考":
      - text: 仅含成功、非内部调用且有有效耗时的已计时样本；不能代表全部调用、业务端到端耗时或首 token 时间。平均值按样本数加权，毫秒值最多保留三位小数。
      - table:
        - rowgroup:
          - 'row "原生成功调用平均耗时（毫秒） : 484480 已计时样本数 : 3 计时总耗时（毫秒） : 1453440"':
            - 'cell "原生成功调用平均耗时（毫秒） : 484480"'
            - 'cell "已计时样本数 : 3"'
            - 'cell "计时总耗时（毫秒） : 1453440"'
    - region "原生每日趋势":
      - heading "原生每日趋势" [level=4]
      - text: 原生请求次数
      - combobox "趋势指标"
      - img "down"
      - text: 与下表使用同一次查询和日期范围。缺失日期留空，不补零；日界未核验。图形刻度为近似值，金额按展示精度显示，原生返回值可在提示中查看；耗时只反映有效计时样本。
      - img "原生请求次数趋势图，2026-11-30 至 2026-12-01":
        - 'img "This is a chart. It consists of 3 series count. The 0 series is a Bar chart representing 原生次数.The data is as follows: the data for 2026-11-30 is 0, 3, the data for 2026-12-01 is 1, NaN. The 1 series is a Bar chart representing 原生成功.The data is as follows: the data for 2026-11-30 is 0, 3, the data for 2026-12-01 is 1, NaN. The 2 series is a Bar chart representing 原生失败.The data is as follows: the data for 2026-11-30 is 0, 0, the data for 2026-12-01 is 1, NaN."':
          - img: 原生记录次数 原生日期标签 0 0.5 1 1.5 2 2.5 3 2026-11-30 2026-12-01 原生次数 原生成功 原生失败
    - text: 缓存读取/创建 token 为原生独立子项，沿用原生上报口径，不重复加到输入或总 token。
    - table:
      - rowgroup:
        - row "原生日期标签 原生次数 原生成功 原生失败 原生调用成功率 输入 token 输出 token 总 token 缓存读取输入 token 缓存创建输入 token 原生金额（币种未核验） 平均原始金额（币种未核验） 已计时样本 样本平均耗时（毫秒）":
          - columnheader "原生日期标签"
          - columnheader "原生次数"
          - columnheader "原生成功"
          - columnheader "原生失败"
          - columnheader "原生调用成功率"
          - columnheader "输入 token"
          - columnheader "输出 token"
          - columnheader "总 token"
          - columnheader "缓存读取输入 token"
          - columnheader "缓存创建输入 token"
          - columnheader "原生金额（币种未核验）"
          - columnheader "平均原始金额（币种未核验）"
          - columnheader "已计时样本"
          - columnheader "样本平均耗时（毫秒）"
      - rowgroup:
        - row "2026-11-30 3 3 0 100% 30 15 45 0 0 0.0000606 0.0000202 3 484480":
          - cell "2026-11-30"
          - cell "3"
          - cell "3"
          - cell "0"
          - cell "100%"
          - cell "30"
          - cell "15"
          - cell "45"
          - cell "0"
          - cell "0"
          - cell "0.0000606"
          - cell "0.0000202"
          - cell "3"
          - cell "484480"
    - region "原生分组排行":
      - heading "原生分组排行" [level=4]
      - text: 原生模型名
      - combobox "统计分组"
      - img "down"
      - text: 原生次数
      - combobox "排行指标"
      - img "down"
      - text: 与企业总计使用同一次查询和日期范围。仅展示原生已记录的分组值；缺少模型标签的记录可能未归组，不补零或推算占比。Provider 的 unknown 沿用原生含义，不代表已识别供应商。模型名和模型组不等同于业务模型或 deployment；部署分组需单独查询下方原生日志，使用当前日志筛选结果。 图中展示当前指标前 10 项；表格保留全部已返回项，展开可查看同范围的日记录。图形刻度近似，金额按展示精度显示，原生返回值可在提示中查看。
      - img "原生模型名按原生次数排行图":
        - 'img "This is a chart with type Bar chart.The data is as follows: the data for openai/session-synthetic is 3, 0."':
          - img: openai/session-synthetic 0 0.5 1 1.5 2 2.5 3
      - table:
        - rowgroup:
          - row "原生分组值 原生次数 原生成功 原生失败 输入 token 输出 token 总 token 缓存读取输入 token 缓存创建输入 token 原始金额（币种未核验）":
            - columnheader
            - columnheader "原生分组值"
            - columnheader "原生次数"
            - columnheader "原生成功"
            - columnheader "原生失败"
            - columnheader "输入 token"
            - columnheader "输出 token"
            - columnheader "总 token"
            - columnheader "缓存读取输入 token"
            - columnheader "缓存创建输入 token"
            - columnheader "原始金额（币种未核验）"
        - rowgroup:
          - row "展开行 openai/session-synthetic 3 3 0 30 15 45 0 0 0.0000606":
            - cell "展开行":
              - button "展开行"
            - cell "openai/session-synthetic"
            - cell "3"
            - cell "3"
            - cell "0"
            - cell "30"
            - cell "15"
            - cell "45"
            - cell "0"
            - cell "0"
            - cell "0.0000606"
      - list:
        - listitem "上一页":
          - button "left" [disabled]:
            - img "left"
        - listitem "1"
        - listitem "下一页":
          - button "right" [disabled]:
            - img "right"
    - table:
      - rowgroup:
        - 'row "当前日期筛选 : 2026-11-30 ~ 2026-12-01 本次读取时间 : 2026-11-30T16:00:51.061Z 原生来源读取时间 : 2026-11-30T16:00:51.051651056Z"':
          - 'cell "当前日期筛选 : 2026-11-30 ~ 2026-12-01"'
          - 'cell "本次读取时间 : 2026-11-30T16:00:51.061Z"'
          - 'cell "原生来源读取时间 : 2026-11-30T16:00:51.051651056Z"'
        - 'row "本次查询编号 : 3a475b38-03b9-46d5-80fb-87918c1776ab"':
          - 'cell "本次查询编号 : 3a475b38-03b9-46d5-80fb-87918c1776ab"'
    - text: 原生统计 CSV
    - region "统计 CSV 导出":
      - text: 按日
      - combobox "原生 CSV 分组"
      - img "down"
      - button "导出原生 CSV"
      - text: 当前企业及日期范围；最多 10000 数据行、4 MiB。失败后可重新导出。 文件保留原生字段和值，可能与之前读取的统计不同。金额币种、日期日界及记录完整性尚未核验。
    - text: 原生请求日志
    - region "独立原生日志":
      - text: "按上方日期范围查询，日期采用上海时间。记录为空不能证明未执行或零费用；原生成功不代表业务完成，金额币种与记录完整性尚未核验。 员工编号 :"
      - textbox "日志员工编号"
      - text: "部门编号 :"
      - textbox "日志部门编号"
      - text: "模型编号 :"
      - textbox "日志模型编号"
      - text: "请求或调用号 :"
      - textbox "日志请求或调用号"
      - text: "原生状态 :"
      - combobox "日志原生状态"
      - img "down"
      - button "查询原生日志"
      - text: 匹配的已核验日志 3 条；核对时间 2026-11-30T16:00:51.741663805Z。分页查询期间数据仍可能变化。
      - table:
        - rowgroup:
          - row "请求号 调用号 模型 原生部署编号 原生状态 错误分类 开始时间 结束时间 网关耗时(ms) 输入 token 输出 token 总 token 原始金额（币种未核验）":
            - columnheader "请求号"
            - columnheader "调用号"
            - columnheader "模型"
            - columnheader "原生部署编号"
            - columnheader "原生状态"
            - columnheader "错误分类"
            - columnheader "开始时间"
            - columnheader "结束时间"
            - columnheader "网关耗时(ms)"
            - columnheader "输入 token"
            - columnheader "输出 token"
            - columnheader "总 token"
            - columnheader "原始金额（币种未核验）"
        - rowgroup:
          - row "chatcmpl-session-15f7f101-252d-4578-bf1d-8e15e8ee85ec fa48f90d-012d-40f6-9dc7-5f4371263df1 dw-model-2127425846691360768 848ba772-badf-4e41-8de5-f87214fac9c4 success 未知 2026-11-30T16:00:38.319Z 2026-11-30T16:00:38.629Z 309 10 5 15 0.0000202":
            - cell "chatcmpl-session-15f7f101-252d-4578-bf1d-8e15e8ee85ec"
            - cell "fa48f90d-012d-40f6-9dc7-5f4371263df1"
            - cell "dw-model-2127425846691360768"
            - cell "848ba772-badf-4e41-8de5-f87214fac9c4"
            - cell "success"
            - cell "未知"
            - cell "2026-11-30T16:00:38.319Z"
            - cell "2026-11-30T16:00:38.629Z"
            - cell "309"
            - cell "10"
            - cell "5"
            - cell "15"
            - cell "0.0000202"
          - row "chatcmpl-session-03305bef-53c9-4d01-8073-60ed3adae009 ef48e9b5-e5df-47c2-a0a2-fec34f9d4de4 dw-model-2127425846691360768 848ba772-badf-4e41-8de5-f87214fac9c4 success 未知 2026-11-30T15:35:54.123Z 2026-11-30T16:00:06.110Z 1451986 10 5 15 0.0000202":
            - cell "chatcmpl-session-03305bef-53c9-4d01-8073-60ed3adae009"
            - cell "ef48e9b5-e5df-47c2-a0a2-fec34f9d4de4"
            - cell "dw-model-2127425846691360768"
            - cell "848ba772-badf-4e41-8de5-f87214fac9c4"
            - cell "success"
            - cell "未知"
            - cell "2026-11-30T15:35:54.123Z"
            - cell "2026-11-30T16:00:06.110Z"
            - cell "1451986"
            - cell "10"
            - cell "5"
            - cell "15"
            - cell "0.0000202"
          - row "chatcmpl-session-1b828dc9-2743-4f75-88bd-28218146e630 e4e50222-95d2-4fe1-b5b5-0e0d7eb38ffa dw-model-2127425846691360768 848ba772-badf-4e41-8de5-f87214fac9c4 success 未知 2026-11-30T15:35:30.487Z 2026-11-30T15:35:31.633Z 1145 10 5 15 0.0000202":
            - cell "chatcmpl-session-1b828dc9-2743-4f75-88bd-28218146e630"
            - cell "e4e50222-95d2-4fe1-b5b5-0e0d7eb38ffa"
            - cell "dw-model-2127425846691360768"
            - cell "848ba772-badf-4e41-8de5-f87214fac9c4"
            - cell "success"
            - cell "未知"
            - cell "2026-11-30T15:35:30.487Z"
            - cell "2026-11-30T15:35:31.633Z"
            - cell "1145"
            - cell "10"
            - cell "5"
            - cell "15"
            - cell "0.0000202"
      - button "上一页日志" [disabled]
      - text: 第 1 页 / 1 页
      - button "下一页日志" [disabled]
      - text: 首 token 耗时未知：尚未核验流式来源。部门筛选使用记录时的部门及祖先归属。
      - region "日志部署分组":
        - heading "部署分组：当前日志筛选结果" [level=4]
        - text: 按记录中的原生部署编号分组，统计全部匹配日志，包含日志其他页；日明细按开始时间转换为上海日期。这里的日志条数不等同于完整调用次数或上方日聚合统计，空结果不能证明零使用。 缺少可展示部署编号的日志 0 条，未推测归组。任一记录缺少数值时，相应分组或日合计显示未知。
        - img "部署日志条数前十排行图":
          - 'img "This is a chart with type Bar chart.The data is as follows: the data for 848ba772-badf-4e41-8de5-f87214fac9c4 is 3, 0."':
            - img: 848ba772-badf-4e41-8de5-f87214fac9c4 0 1 2 3
        - table:
          - rowgroup:
            - row "原生部署编号 日志条数 原生成功条数 原生失败条数 状态未识别条数 输入 token 输出 token 总 token 原始金额（币种未核验）":
              - columnheader
              - columnheader "原生部署编号"
              - columnheader "日志条数"
              - columnheader "原生成功条数"
              - columnheader "原生失败条数"
              - columnheader "状态未识别条数"
              - columnheader "输入 token"
              - columnheader "输出 token"
              - columnheader "总 token"
              - columnheader "原始金额（币种未核验）"
          - rowgroup:
            - row "关闭行 848ba772-badf-4e41-8de5-f87214fac9c4 3 3 0 0 30 15 45 0.0000606":
              - cell "关闭行":
                - button "关闭行" [expanded]
              - cell "848ba772-badf-4e41-8de5-f87214fac9c4"
              - cell "3"
              - cell "3"
              - cell "0"
              - cell "0"
              - cell "30"
              - cell "15"
              - cell "45"
              - cell "0.0000606"
            - row "848ba772-badf-4e41-8de5-f87214fac9c4上海日期明细":
              - cell "848ba772-badf-4e41-8de5-f87214fac9c4上海日期明细":
                - region "848ba772-badf-4e41-8de5-f87214fac9c4上海日期明细":
                  - table:
                    - rowgroup:
                      - row "上海日期（开始时间） 日志条数 原生成功条数 原生失败条数 状态未识别条数 输入 token 输出 token 总 token 原始金额（币种未核验）":
                        - columnheader "上海日期（开始时间）"
                        - columnheader "日志条数"
                        - columnheader "原生成功条数"
                        - columnheader "原生失败条数"
                        - columnheader "状态未识别条数"
                        - columnheader "输入 token"
                        - columnheader "输出 token"
                        - columnheader "总 token"
                        - columnheader "原始金额（币种未核验）"
                    - rowgroup:
                      - row "2026-11-30 2 2 0 0 20 10 30 0.0000404":
                        - cell "2026-11-30"
                        - cell "2"
                        - cell "2"
                        - cell "0"
                        - cell "0"
                        - cell "20"
                        - cell "10"
                        - cell "30"
                        - cell "0.0000404"
                      - row "2026-12-01 1 1 0 0 10 5 15 0.0000202":
                        - cell "2026-12-01"
                        - cell "1"
                        - cell "1"
                        - cell "0"
                        - cell "0"
                        - cell "10"
                        - cell "5"
                        - cell "15"
                        - cell "0.0000202"
        - list:
          - listitem "上一页":
            - button "left" [disabled]:
              - img "left"
          - listitem "1"
          - listitem "下一页":
            - button "right" [disabled]:
              - img "right"
```

# Test source

```ts
  211 |         }
  212 |       );
  213 |       expect(response.status, path).toBe(200);
  214 |       return (await response.json()).data;
  215 |     };
  216 |     proof.overview = await read('/overview', 'LITELLM_NATIVE_V1', range);
  217 |     proof.department = await read('/usage/departments/' + departmentId, 'LITELLM_NATIVE_DEPARTMENT_USAGE_V1', range);
  218 |     expect(proof.overview.nativeReference).toMatchObject({
  219 |       state: 'OBSERVED',
  220 |       dayBoundary: 'UNVERIFIED',
  221 |       currencyEvidence: 'UNVERIFIED',
  222 |       totals: { nativeCalls: '3', inputTokens: '30', outputTokens: '15', totalTokens: '45' }
  223 |     });
  224 |     expect(proof.overview.nativeReference.totals.rawSpend).toBe(proof.nativeApi.organization.metadata.total_spend_decimal);
  225 |     expect(proof.overview.nativeReference.days).toHaveLength(1);
  226 |     expect(proof.overview.nativeReference.days[0]).toMatchObject({
  227 |       nativeDate: nativeDay,
  228 |       counters: { nativeCalls: '3' }
  229 |     });
  230 |     expect(proof.overview.shanghaiTrendState).toBe('UNAVAILABLE');
  231 |     expect(proof.overview.nativeCnyCost).toBeNull();
  232 |     expect(proof.department).toMatchObject({
  233 |       state: 'OBSERVED',
  234 |       dayBoundary: 'UNVERIFIED',
  235 |       currencyEvidence: 'UNVERIFIED',
  236 |       nativeReference: { totals: { nativeCalls: '3', totalTokens: '45' } }
  237 |     });
  238 |     expect(proof.department.nativeReference.totals.rawSpend).toBe(proof.nativeApi.department.metadata.total_spend_decimal);
  239 |     expect(proof.department.nativeReference.days).toHaveLength(1);
  240 |     expect(proof.department.nativeReference.days[0]).toMatchObject({
  241 |       nativeDate: nativeDay,
  242 |       counters: { nativeCalls: '3' }
  243 |     });
  244 |     const logs = async (startDate: string, endDate: string) =>
  245 |       read('/native-logs', 'LITELLM_NATIVE_LOGS_V1', {
  246 |         startDate,
  247 |         endDate,
  248 |         employeeId,
  249 |         departmentId,
  250 |         modelId,
  251 |         page: '1',
  252 |         pageSize: '20'
  253 |       }) as Promise<NativeLogView>;
  254 |     proof.logs = {
  255 |       before: await logs(nativeDay, nativeDay),
  256 |       after: await logs(afterDay, afterDay),
  257 |       all: await logs(nativeDay, afterDay)
  258 |     };
  259 |     expect(proof.logs.before.total).toBe(2);
  260 |     expect(proof.logs.after.total).toBe(1);
  261 |     expect(proof.logs.after.rows[0].nativeRequestId).toBe(fresh[0].request_id);
  262 |     const groups = proof.logs.all.deployments;
  263 |     expect(groups).toMatchObject({ state: 'OBSERVED', dateBasis: 'LOG_START_TIME_ASIA_SHANGHAI' });
  264 |     expect(groups.groups).toHaveLength(1);
  265 |     expect(groups.groups[0].deploymentId).toBe(owner.deployment);
  266 |     expect(groups.groups[0].days.map((day: any) => [day.shanghaiDate, day.metrics.logRows])).toEqual([
  267 |       [nativeDay, '2'],
  268 |       [afterDay, '1']
  269 |     ]);
  270 |     checkpoint('actual-private-Java-organization-Tag-native-dates-and-Shanghai-log-filters-do-not-mix');
  271 | 
  272 |     await loginPage(managementPage, 'test.admin');
  273 |     await managementPage.goto('/admin/home');
  274 |     await managementPage.getByLabel('原生记录起始日期', { exact: true }).fill(range.startDate);
  275 |     await managementPage.getByLabel('原生记录结束日期', { exact: true }).fill(range.endDate);
  276 |     await managementPage.getByRole('button', { name: '查询日期', exact: true }).click();
  277 |     await expect(managementPage.getByText('日期采用原生记录的日期标签，日界未核验。', { exact: false })).toBeVisible();
  278 |     await expect(
  279 |       managementPage.getByRole('img', {
  280 |         name: `原生请求次数趋势图，${range.startDate} 至 ${range.endDate}`,
  281 |         exact: true
  282 |       })
  283 |     ).toBeVisible();
  284 |     const nativeTable = managementPage.getByRole('table').filter({
  285 |       has: managementPage.getByRole('columnheader', { name: '原生日期标签', exact: true })
  286 |     });
  287 |     const nativeRow = nativeTable.getByRole('row').filter({
  288 |       has: managementPage.getByRole('cell', { name: nativeDay, exact: true })
  289 |     });
  290 |     await expect(nativeRow.getByRole('cell').nth(1)).toHaveText('3');
  291 |     const amount = nativeRow.getByRole('cell').nth(10);
  292 |     await expect(amount).toHaveText('0.0000606');
  293 |     await amount.locator('span').hover();
  294 |     await expect(managementPage.getByRole('tooltip')).toHaveText('原生返回值：' + proof.overview.nativeReference.days[0].counters.rawSpend);
  295 |     await nativeRow.getByRole('cell').first().hover();
  296 |     proof.amountDisplay = { displayed: await amount.innerText(), original: proof.overview.nativeReference.days[0].counters.rawSpend, tooltipVerified: true };
  297 |     await expect(nativeTable.getByRole('cell', { name: afterDay, exact: true })).toHaveCount(0);
  298 |     const response = managementPage.waitForResponse(
  299 |       r => new URL(r.url()).pathname.endsWith('/native-logs') && r.request().method() === 'GET'
  300 |     );
  301 |     await managementPage.getByRole('button', { name: /查询原生日志/ }).click();
  302 |     expect((await response).status()).toBe(200);
  303 |     const group = managementPage.getByRole('region', { name: '日志部署分组', exact: true });
  304 |     await expect(group).toContainText(owner.deployment);
  305 |     await group.getByRole('button', { name: '展开行', exact: true }).click();
  306 |     const detail = group.getByRole('region', { name: owner.deployment + '上海日期明细', exact: true });
  307 |     const dateRow = (date: string) =>
  308 |       detail.getByRole('row').filter({
  309 |         has: detail.getByRole('cell', { name: date, exact: true })
  310 |       });
> 311 |     await expect(dateRow(nativeDay).getByRole('cell').nth(1)).toHaveText('2');
      |                                                               ^ Error: expect(locator).toHaveText(expected) failed
  312 |     await expect(dateRow(afterDay).getByRole('cell').nth(1)).toHaveText('1');
  313 |     await managementPage.screenshot({
  314 |       path: testInfo.outputPath('actual-native-daily-and-Shanghai-log-dates.png'),
  315 |       fullPage: true
  316 |     });
  317 |     checkpoint('actual-management-browser-keeps-native-trend-and-Shanghai-log-details-separate');
  318 | 
  319 |     const files = [
  320 |       'proxy/db/db_spend_update_writer.py',
  321 |       'proxy/management_endpoints/common_daily_activity.py',
  322 |       'repositories/daily_activity_sql.py',
  323 |       'repositories/daily_activity_repository.py',
  324 |       'proxy/management_endpoints/tag_management_endpoints.py'
  325 |     ];
  326 |     const hashes: Record<string, string> = JSON.parse(
  327 |       await deployment.compose([
  328 |         'exec',
  329 |         '-T',
  330 |         'native-management',
  331 |         'python',
  332 |         '-c',
  333 |         `
  334 | import hashlib,json
  335 | from importlib.metadata import distribution
  336 | root=distribution('litellm').locate_file('litellm')
  337 | files=${JSON.stringify(files)}
  338 | print(json.dumps({p:hashlib.sha256((root/p).read_bytes()).hexdigest() for p in files}))
  339 | `
  340 |       ])
  341 |     );
  342 |     for (const [path, digest] of Object.entries(hashes))
  343 |       expect(digest).toBe(
  344 |         createHash('sha256')
  345 |           .update(await readFile(new URL('../../../../reference-projects/litellm/litellm/' + path, import.meta.url)))
  346 |           .digest('hex')
  347 |       );
  348 |     proof.fixedNativeSourceHashes = hashes;
  349 |     proof.accepted = true;
  350 |     return proof;
  351 |   } finally {
  352 |     await writeFile(
  353 |       testInfo.outputPath('actual-native-daily-writer-proof.json'),
  354 |       JSON.stringify(proof, null, 2) + '\n'
  355 |     );
  356 |   }
  357 | }
  358 | 
```