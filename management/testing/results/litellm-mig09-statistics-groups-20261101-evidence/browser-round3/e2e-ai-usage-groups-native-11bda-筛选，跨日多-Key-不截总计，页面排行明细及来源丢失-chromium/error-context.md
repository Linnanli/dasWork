# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/ai-usage-groups-native.spec.ts >> 企业缓存与三种原生分组同筛选，跨日多 Key 不截总计，页面排行明细及来源丢失
- Location: tests/e2e/ai-usage-groups-native.spec.ts:11:1

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByRole('region', { name: '原生分组排行' }).getByText('unknown', { exact: true })
Expected: visible
Error: strict mode violation: getByRole('region', { name: '原生分组排行' }).getByText('unknown', { exact: true }) resolved to 2 elements:
    1) <text fill="#54555a" text-anchor="end" dominant-baseline="central" transform="translate(68.0352 42.458)">unknown</text> aka getByRole('img', { name: 'This is a chart with type Bar' }).getByText('unknown')
    2) <td class="ant-table-cell">unknown</td> aka getByRole('cell', { name: 'unknown' })

Call log:
  - Expect "toBeVisible" getByRole('region', { name: '原生分组排行' }).getByText('unknown', { exact: true }) with timeout 15000ms
  - waiting for getByRole('region', { name: '原生分组排行' }).getByText('unknown', { exact: true })

```

# Page snapshot

```yaml
- generic [ref=f1e1]:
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
          - button "首页" [ref=f1e163] [cursor=pointer]
          - button [ref=f1e167] [cursor=pointer]:
            - img "down" [ref=f1e169]
          - button "reload 刷新" [ref=f1e172] [cursor=pointer]:
            - img "reload" [ref=f1e174]
            - generic [ref=f1e177]: 刷新
        - main "AI 用量概览" [ref=f1e179]:
          - heading "AI 用量概览" [level=2] [ref=f1e180]
          - alert [ref=f1e181]:
            - generic [ref=f1e182]:
              - generic [ref=f1e183]: 统计口径尚未全部核验
              - generic [ref=f1e184]: 业务完成情况、人民币费用和上海日界趋势暂不可用。下方原生记录仅供参考，原生成功次数不代表任务完成；记录为空或为零，也不能证明没有调用或费用。
          - generic [ref=f1e185]:
            - generic [ref=f1e186]: 查询范围
            - generic [ref=f1e189]:
              - generic [ref=f1e190]:
                - generic [ref=f1e192]:
                  - generic "原生记录起始日期" [ref=f1e194]: "原生记录起始日期 :"
                  - textbox "原生记录起始日期" [ref=f1e198]: 2026-10-21
                - generic [ref=f1e200]:
                  - generic "原生记录结束日期" [ref=f1e202]: "原生记录结束日期 :"
                  - textbox "原生记录结束日期" [ref=f1e206]: 2026-10-22
                - button "查询日期" [ref=f1e207] [cursor=pointer]
              - generic [ref=f1e209]:
                - button "刷新统计来源" [ref=f1e211] [cursor=pointer]
                - generic [ref=f1e213]: 企业范围；每 60 秒刷新，页面隐藏时暂停。预算仍按当前周期查询。
          - generic [ref=f1e214]:
            - generic [ref=f1e215]: 关键指标状态
            - table [ref=f1e221]:
              - rowgroup [ref=f1e222]:
                - row [ref=f1e223]:
                  - 'cell "业务请求与完成率 : 未接入" [ref=f1e224]':
                    - generic [ref=f1e225]:
                      - generic [ref=f1e226]: "业务请求与完成率 :"
                      - generic [ref=f1e227]: 未接入
                  - 'cell "人民币费用（CNY） : 未知" [ref=f1e228]':
                    - generic [ref=f1e229]:
                      - generic [ref=f1e230]: "人民币费用（CNY） :"
                      - generic [ref=f1e231]: 未知
                  - 'cell "上海日界趋势 : 暂不可用" [ref=f1e232]':
                    - generic [ref=f1e233]:
                      - generic [ref=f1e234]: "上海日界趋势 :"
                      - generic [ref=f1e235]: 暂不可用
                - row [ref=f1e236]:
                  - 'cell "采集完整性 : 无法确认" [ref=f1e237]':
                    - generic [ref=f1e238]:
                      - generic [ref=f1e239]: "采集完整性 :"
                      - generic [ref=f1e240]: 无法确认
          - generic [ref=f1e241]:
            - generic [ref=f1e242]: 原生记录参考
            - generic [ref=f1e245]:
              - generic [ref=f1e246]: 日期采用原生记录的日期标签，日界未核验。此处包含该企业原生统计记录的各类调用；未核验 token 是否完整上报，金额未确认币种，不计入人民币费用。
              - table [ref=f1e249]:
                - rowgroup [ref=f1e250]:
                  - row [ref=f1e251]:
                    - 'cell "原生累计次数 : 7" [ref=f1e252]':
                      - generic [ref=f1e253]:
                        - generic [ref=f1e254]: "原生累计次数 :"
                        - generic [ref=f1e255]: "7"
                    - 'cell "原生成功次数 : 5" [ref=f1e256]':
                      - generic [ref=f1e257]:
                        - generic [ref=f1e258]: "原生成功次数 :"
                        - generic [ref=f1e259]: "5"
                    - 'cell "原生失败次数 : 2" [ref=f1e260]':
                      - generic [ref=f1e261]:
                        - generic [ref=f1e262]: "原生失败次数 :"
                        - generic [ref=f1e263]: "2"
                  - row [ref=f1e264]:
                    - 'cell "原生调用成功率 : 71.43%" [ref=f1e265]':
                      - generic [ref=f1e266]:
                        - generic [ref=f1e267]: "原生调用成功率 :"
                        - generic [ref=f1e268]: 71.43%
                    - 'cell "原生金额（币种未核验） : 0.8750000010000001" [ref=f1e269]':
                      - generic [ref=f1e270]:
                        - generic [ref=f1e271]: "原生金额（币种未核验） :"
                        - generic [ref=f1e272]: "0.8750000010000001"
                    - 'cell "每次原生记录平均金额（币种未核验） : 0.125" [ref=f1e273]':
                      - generic [ref=f1e274]:
                        - generic [ref=f1e275]: "每次原生记录平均金额（币种未核验） :"
                        - generic [ref=f1e276]: "0.125"
                  - row [ref=f1e277]:
                    - 'cell "输入 token : 9007199254741025" [ref=f1e278]':
                      - generic [ref=f1e279]:
                        - generic [ref=f1e280]: "输入 token :"
                        - generic [ref=f1e281]: "9007199254741025"
                    - 'cell "输出 token : 7" [ref=f1e282]':
                      - generic [ref=f1e283]:
                        - generic [ref=f1e284]: "输出 token :"
                        - generic [ref=f1e285]: "7"
                    - 'cell "原生总 token（上报完整性未知） : 9007199254741032" [ref=f1e286]':
                      - generic [ref=f1e287]:
                        - generic [ref=f1e288]: "原生总 token（上报完整性未知） :"
                        - generic [ref=f1e289]: "9007199254741032"
                  - row [ref=f1e290]:
                    - 'cell "缓存读取输入 token : 9" [ref=f1e291]':
                      - generic [ref=f1e292]:
                        - generic [ref=f1e293]: "缓存读取输入 token :"
                        - generic [ref=f1e294]: "9"
                    - 'cell "缓存创建输入 token : 6" [ref=f1e295]':
                      - generic [ref=f1e296]:
                        - generic [ref=f1e297]: "缓存创建输入 token :"
                        - generic [ref=f1e298]: "6"
              - generic [ref=f1e299]: 成功率以同范围原生成功次数除以记录次数，保留两位小数；平均原始金额以同范围原始金额除以记录次数，保留六位小数。记录次数为零时不适用。这些指标不代表业务完成率、人民币均价或实际余额。
              - region "原生成功调用耗时参考" [ref=f1e300]:
                - generic [ref=f1e301]: 仅含成功、非内部调用且有有效耗时的已计时样本；不能代表全部调用、业务端到端耗时或首 token 时间。平均值按样本数加权，毫秒值最多保留三位小数。
                - table [ref=f1e304]:
                  - rowgroup [ref=f1e305]:
                    - row [ref=f1e306]:
                      - 'cell "原生成功调用平均耗时（毫秒） : 440" [ref=f1e307]':
                        - generic [ref=f1e308]:
                          - generic [ref=f1e309]: "原生成功调用平均耗时（毫秒） :"
                          - generic [ref=f1e310]: "440"
                      - 'cell "已计时样本数 : 5" [ref=f1e311]':
                        - generic [ref=f1e312]:
                          - generic [ref=f1e313]: "已计时样本数 :"
                          - generic [ref=f1e314]: "5"
                      - 'cell "计时总耗时（毫秒） : 2200" [ref=f1e315]':
                        - generic [ref=f1e316]:
                          - generic [ref=f1e317]: "计时总耗时（毫秒） :"
                          - generic [ref=f1e318]: "2200"
              - region "原生每日趋势" [ref=f1e319]:
                - generic [ref=f1e320]:
                  - heading "原生每日趋势" [level=4] [ref=f1e322]
                  - generic [ref=f1e324] [cursor=pointer]:
                    - generic "原生请求次数" [ref=f1e325]:
                      - text: 原生请求次数
                      - combobox "趋势指标" [ref=f1e326]
                    - img "down" [ref=f1e328]
                - generic [ref=f1e331]: 与下表使用同一次查询和日期范围。缺失日期留空，不补零；日界未核验。图形刻度为近似值，精确数值见提示和表格；耗时只反映有效计时样本。
                - img "原生请求次数趋势图，2026-10-21 至 2026-10-22" [ref=f1e332]:
                  - 'img "This is a chart. It consists of 3 series count. The 0 series is a Bar chart representing 原生次数.The data is as follows: the data for 2026-10-21 is 0, 3, the data for 2026-10-22 is 1, 4. The 1 series is a Bar chart representing 原生成功.The data is as follows: the data for 2026-10-21 is 0, 2, the data for 2026-10-22 is 1, 3. The 2 series is a Bar chart representing 原生失败.The data is as follows: the data for 2026-10-21 is 0, 1, the data for 2026-10-22 is 1, 1." [ref=f1e333]':
                    - img [ref=f1e335]:
                      - generic [ref=f1e337]:
                        - generic [ref=f1e338]: 原生记录次数
                        - generic [ref=f1e339]: 原生日期标签
                        - generic [ref=f1e340]: "0"
                        - generic [ref=f1e341]: "1"
                        - generic [ref=f1e342]: "2"
                        - generic [ref=f1e343]: "3"
                        - generic [ref=f1e344]: "4"
                        - generic [ref=f1e345]: 2026-10-21
                        - generic [ref=f1e346]: 2026-10-22
                        - generic [ref=f1e355]: 原生次数
                        - generic [ref=f1e358]: 原生成功
                        - generic [ref=f1e361]: 原生失败
              - generic [ref=f1e363]: 缓存读取/创建 token 为原生独立子项，沿用原生上报口径，不重复加到输入或总 token。
              - table [ref=f1e370]:
                - rowgroup [ref=f1e371]:
                  - row [ref=f1e372]:
                    - columnheader "原生日期标签" [ref=f1e373]
                    - columnheader "原生次数" [ref=f1e374]
                    - columnheader "原生成功" [ref=f1e375]
                    - columnheader "原生失败" [ref=f1e376]
                    - columnheader "原生调用成功率" [ref=f1e377]
                    - columnheader "输入 token" [ref=f1e378]
                    - columnheader "输出 token" [ref=f1e379]
                    - columnheader "总 token" [ref=f1e380]
                    - columnheader "缓存读取输入 token" [ref=f1e381]
                    - columnheader "缓存创建输入 token" [ref=f1e382]
                    - columnheader "原生金额（币种未核验）" [ref=f1e383]
                    - columnheader "平均原始金额（币种未核验）" [ref=f1e384]
                    - columnheader "已计时样本" [ref=f1e385]
                    - columnheader "样本平均耗时（毫秒）" [ref=f1e386]
                - rowgroup [ref=f1e387]:
                  - row [ref=f1e388]:
                    - cell "2026-10-21" [ref=f1e389]
                    - cell "3" [ref=f1e390]
                    - cell "2" [ref=f1e391]
                    - cell "1" [ref=f1e392]
                    - cell "66.67%" [ref=f1e393]
                    - cell "9007199254740993" [ref=f1e394]
                    - cell "2" [ref=f1e395]
                    - cell "9007199254740995" [ref=f1e396]
                    - cell "7" [ref=f1e397]
                    - cell "2" [ref=f1e398]
                    - cell "0.125" [ref=f1e399]
                    - cell "0.041667" [ref=f1e400]
                    - cell "2" [ref=f1e401]
                    - cell "500" [ref=f1e402]
                  - row [ref=f1e403]:
                    - cell "2026-10-22" [ref=f1e404]
                    - cell "4" [ref=f1e405]
                    - cell "3" [ref=f1e406]
                    - cell "1" [ref=f1e407]
                    - cell "75%" [ref=f1e408]
                    - cell "32" [ref=f1e409]
                    - cell "5" [ref=f1e410]
                    - cell "37" [ref=f1e411]
                    - cell "2" [ref=f1e412]
                    - cell "4" [ref=f1e413]
                    - cell "0.7500000010000001" [ref=f1e414]
                    - cell "0.1875" [ref=f1e415]
                    - cell "3" [ref=f1e416]
                    - cell "400" [ref=f1e417]
              - region "原生分组排行" [ref=f1e418]:
                - generic [ref=f1e419]:
                  - heading "原生分组排行" [level=4] [ref=f1e421]
                  - generic [ref=f1e423] [cursor=pointer]:
                    - generic "原生 Provider" [ref=f1e424]:
                      - text: 原生 Provider
                      - combobox "统计分组" [ref=f1e425]
                    - img "down" [ref=f1e427]
                  - generic [ref=f1e430]:
                    - generic: 原始金额（币种未核验）
                    - generic [ref=f1e431] [cursor=pointer]:
                      - generic "原始金额（币种未核验）" [ref=f1e432]:
                        - text: 原始金额（币种未核验）
                        - combobox "排行指标" [active] [ref=f1e433]
                      - img "down" [ref=f1e435]
                - generic [ref=f1e438]: 与企业总计使用同一次查询和日期范围。仅展示原生已记录的分组值；缺少模型标签的记录可能未归组，不补零或推算占比。Provider 的 unknown 沿用原生含义，不代表已识别供应商。模型名和模型组不等同于业务模型或 deployment；deployment 分组暂不可用。
                - generic [ref=f1e439]: 图中展示当前指标前 10 项；表格保留全部已返回项，展开可查看同范围的日记录。图形刻度近似，提示和表格保留精确数值。
                - img "原生 Provider按原始金额（币种未核验）排行图" [ref=f1e440]:
                  - 'img "This is a chart with type Bar chart.The data is as follows: the data for unknown is 0.5, 0, the data for openai is 0.375, 1, the data for azure is 1e-9, 2." [ref=f1e441]':
                    - img [ref=f1e443]:
                      - generic [ref=f1e445]:
                        - generic [ref=f1e446]: unknown
                        - generic [ref=f1e447]: openai
                        - generic [ref=f1e448]: azure
                        - generic [ref=f1e449]: "0"
                        - generic [ref=f1e450]: "0.1"
                        - generic [ref=f1e451]: "0.2"
                        - generic [ref=f1e452]: "0.3"
                        - generic [ref=f1e453]: "0.4"
                        - generic [ref=f1e454]: "0.5"
                - generic [ref=f1e459]:
                  - table [ref=f1e463]:
                    - rowgroup [ref=f1e466]:
                      - row [ref=f1e467]:
                        - columnheader [ref=f1e468]
                        - columnheader "原生分组值" [ref=f1e469]
                        - columnheader "原生次数" [ref=f1e470]
                        - columnheader "原生成功" [ref=f1e471]
                        - columnheader "原生失败" [ref=f1e472]
                        - columnheader "输入 token" [ref=f1e473]
                        - columnheader "输出 token" [ref=f1e474]
                        - columnheader "总 token" [ref=f1e475]
                        - columnheader "缓存读取输入 token" [ref=f1e476]
                        - columnheader "缓存创建输入 token" [ref=f1e477]
                        - columnheader "原始金额（币种未核验）" [ref=f1e478]
                    - rowgroup [ref=f1e479]:
                      - row [ref=f1e480]:
                        - cell [ref=f1e481]:
                          - button "展开行" [ref=f1e482] [cursor=pointer]
                        - cell "unknown" [ref=f1e483]
                        - cell "1" [ref=f1e484]
                        - cell "1" [ref=f1e485]
                        - cell "0" [ref=f1e486]
                        - cell "2" [ref=f1e487]
                        - cell "0" [ref=f1e488]
                        - cell "2" [ref=f1e489]
                        - cell "0" [ref=f1e490]
                        - cell "0" [ref=f1e491]
                        - cell "0.5" [ref=f1e492]
                      - row [ref=f1e493]:
                        - cell [ref=f1e494]:
                          - button "展开行" [ref=f1e495] [cursor=pointer]
                        - cell "openai" [ref=f1e496]
                        - cell "4" [ref=f1e497]
                        - cell "3" [ref=f1e498]
                        - cell "1" [ref=f1e499]
                        - cell "9007199254741003" [ref=f1e500]
                        - cell "4" [ref=f1e501]
                        - cell "9007199254741007" [ref=f1e502]
                        - cell "9" [ref=f1e503]
                        - cell "3" [ref=f1e504]
                        - cell "0.375" [ref=f1e505]
                      - row [ref=f1e506]:
                        - cell [ref=f1e507]:
                          - button "展开行" [ref=f1e508] [cursor=pointer]
                        - cell "azure" [ref=f1e509]
                        - cell "2" [ref=f1e510]
                        - cell "1" [ref=f1e511]
                        - cell "1" [ref=f1e512]
                        - cell "20" [ref=f1e513]
                        - cell "3" [ref=f1e514]
                        - cell "23" [ref=f1e515]
                        - cell "0" [ref=f1e516]
                        - cell "3" [ref=f1e517]
                        - cell "0.0000000010" [ref=f1e518]
                  - list [ref=f1e519]:
                    - listitem "上一页" [ref=f1e520]:
                      - button [disabled] [ref=f1e521]:
                        - img "left" [ref=f1e522]
                    - listitem "1" [ref=f1e525] [cursor=pointer]
                    - listitem "下一页" [ref=f1e527]:
                      - button [disabled] [ref=f1e528]:
                        - img "right" [ref=f1e529]
              - table [ref=f1e534]:
                - rowgroup [ref=f1e535]:
                  - row [ref=f1e536]:
                    - 'cell "当前日期筛选 : 2026-10-21 ~ 2026-10-22" [ref=f1e537]':
                      - generic [ref=f1e538]:
                        - generic [ref=f1e539]: "当前日期筛选 :"
                        - generic [ref=f1e540]: 2026-10-21 ~ 2026-10-22
                    - 'cell "本次读取时间 : 2026-11-01T13:30:59.062Z" [ref=f1e541]':
                      - generic [ref=f1e542]:
                        - generic [ref=f1e543]: "本次读取时间 :"
                        - generic [ref=f1e544]: 2026-11-01T13:30:59.062Z
                    - 'cell "原生来源读取时间 : 2026-11-01T13:30:59.043826937Z" [ref=f1e545]':
                      - generic [ref=f1e546]:
                        - generic [ref=f1e547]: "原生来源读取时间 :"
                        - generic [ref=f1e548]: 2026-11-01T13:30:59.043826937Z
                  - row [ref=f1e549]:
                    - 'cell "本次查询编号 : 4f928131-a33f-448d-84b9-9b54187ec862" [ref=f1e550]':
                      - generic [ref=f1e551]:
                        - generic [ref=f1e552]: "本次查询编号 :"
                        - generic [ref=f1e553]: 4f928131-a33f-448d-84b9-9b54187ec862
          - generic [ref=f1e554]:
            - generic [ref=f1e555]: 原生统计 CSV
            - region "统计 CSV 导出" [ref=f1e559]:
              - generic [ref=f1e560]:
                - generic [ref=f1e562] [cursor=pointer]:
                  - generic "按日" [ref=f1e563]:
                    - text: 按日
                    - combobox "原生 CSV 分组" [ref=f1e564]
                  - img "down" [ref=f1e566]
                - button "导出原生 CSV" [ref=f1e570] [cursor=pointer]
                - generic [ref=f1e572]: 当前企业及日期范围；最多 10000 数据行、4 MiB。失败后可重新导出。
              - generic [ref=f1e573]: 文件保留原生字段和值，可能与之前读取的统计不同。金额币种、日期日界及记录完整性尚未核验。
          - generic [ref=f1e574]:
            - generic [ref=f1e575]: 原生请求日志
            - region "独立原生日志" [ref=f1e579]:
              - generic [ref=f1e580]: 按上方日期范围查询，日期采用上海时间。记录为空不能证明未执行或零费用；原生成功不代表业务完成，金额币种与记录完整性尚未核验。
              - generic [ref=f1e581]:
                - generic [ref=f1e583]:
                  - generic "员工编号" [ref=f1e585]: "员工编号 :"
                  - textbox "日志员工编号" [ref=f1e589]
                - generic [ref=f1e591]:
                  - generic "部门编号" [ref=f1e593]: "部门编号 :"
                  - textbox "日志部门编号" [ref=f1e597]
                - generic [ref=f1e599]:
                  - generic "模型编号" [ref=f1e601]: "模型编号 :"
                  - textbox "日志模型编号" [ref=f1e605]
                - generic [ref=f1e607]:
                  - generic "请求或调用号" [ref=f1e609]: "请求或调用号 :"
                  - textbox "日志请求或调用号" [ref=f1e613]
                - generic [ref=f1e615]:
                  - generic "原生状态" [ref=f1e617]: "原生状态 :"
                  - generic [ref=f1e621] [cursor=pointer]:
                    - combobox "日志原生状态" [ref=f1e623]
                    - img "down" [ref=f1e625]
                - button "查询原生日志" [ref=f1e628] [cursor=pointer]
  - generic:
    - generic:
      - generic:
        - generic:
          - generic:
            - generic:
              - listbox:
                - option "原生模型名"
                - option "原生模型组"
                - option "原生 Provider" [selected]
  - generic:
    - generic:
      - generic:
        - generic:
          - generic:
            - generic:
              - listbox:
                - option "原生次数"
                - option "总 token"
                - option "原始金额（币种未核验）" [selected]
```

# Test source

```ts
  1   | import { createHash, randomUUID } from 'node:crypto';
  2   | import { readFile, writeFile } from 'node:fs/promises';
  3   | import { loginPage } from '../fixtures/enterprise.js';
  4   | import { test, expect } from '../fixtures/native-management.js';
  5   | import type { UsageOverview } from '../../src/api/enterprise/usageTypes.js';
  6   | 
  7   | test.skip(process.env.MANAGEMENT_NATIVE_BROWSER !== 'true' || process.env.MANAGEMENT_NATIVE_TAG_USAGE !== 'true',
  8   |   'Requires a pinned installed runtime and isolated diagnostic mapping');
  9   | 
  10  | // Real browser/public Java/pinned TLS/native query, with explicit synthetic mapping and daily rows. No model calls.
  11  | test('企业缓存与三种原生分组同筛选，跨日多 Key 不截总计，页面排行明细及来源丢失', async ({ page, admin, deployment }, testInfo) => {
  12  |   test.setTimeout(240_000);
  13  |   const reset = "(date_trunc('month',clock_timestamp() at time zone 'Asia/Shanghai')+interval '1 month') at time zone 'Asia/Shanghai'";
  14  |   await deployment.sql(`begin;
  15  |     insert into enterprise_ai_native_subject(id,subject_type,subject_id,native_id,organization_id,budget_id,initial_limit,initial_reset_at)
  16  |     values('${randomUUID()}','ORGANIZATION',1,'dw-groups-business','dw-groups-business','dw-groups-budget',100,${reset});
  17  |     insert into enterprise_ai_native_write(id,subject_ref,action)
  18  |     select gen_random_uuid(),s.id,a.action from enterprise_ai_native_subject s cross join(values('CREATE_BUDGET'),('CREATE_ENTITY')) a(action) where native_id='dw-groups-business';
  19  |     update enterprise_ai_native_write set state='SEND_CLAIMED',version=version+1,claimed_at=clock_timestamp();
  20  |     update enterprise_ai_native_write set state='OBSERVED',version=version+1,observed_at=clock_timestamp();
  21  |     update enterprise_ai_native_subject set state='VERIFIED',version=version+1,verified_at=clock_timestamp();commit;`);
  22  |   const nativeSql = (sql: string) => deployment.compose(['exec', '-T', 'native-postgres', 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-U', 'native_keys', '-d', 'native_keys', '-At'], sql);
  23  |   await nativeSql(`insert into "LiteLLM_BudgetTable"(budget_id,max_budget,created_by,updated_by) values('dw-groups-budget',100,'fixture','fixture');
  24  |     insert into "LiteLLM_OrganizationTable"(organization_id,organization_alias,budget_id,models,created_by,updated_by)
  25  |     values('dw-groups-business','Synthetic usage grouping','dw-groups-budget','{}','fixture','fixture');
  26  |     insert into "LiteLLM_DailyOrganizationSpend"(id,organization_id,date,api_key,model,model_group,custom_llm_provider,spend,prompt_tokens,completion_tokens,api_requests,successful_requests,failed_requests,cache_read_input_tokens,cache_creation_input_tokens,total_response_time_ms,timed_requests,updated_at)
  27  |     values('groups-a1','dw-groups-business','2026-10-21','synthetic-private-a','native-a','route-a','openai',0.125,9007199254740993,2,3,2,1,7,2,1000,2,now()),
  28  |     ('groups-a2','dw-groups-business','2026-10-22','synthetic-private-b','native-a','route-a','openai',0.25,10,2,1,1,0,2,1,900,1,now()),
  29  |     ('groups-b','dw-groups-business','2026-10-22','synthetic-private-c','native-b','route-b','azure',0.000000001,20,3,2,1,1,0,3,300,1,now()),
  30  |     ('groups-unassigned','dw-groups-business','2026-10-22','synthetic-private-d',null,null,null,0.5,2,0,1,1,0,0,0,0,1,now()),
  31  |     ('groups-foreign','dw-groups-foreign','2026-10-22','synthetic-private-foreign','foreign-model','foreign-route','foreign-provider',999,999,0,99,99,0,0,0,0,0,now()),
  32  |     ('groups-before','dw-groups-business','2026-09-30','synthetic-private-before','before-model','before-route','before-provider',888,888,0,88,88,0,0,0,0,0,now()),
  33  |     ('groups-diagnostic','dw-diagnostic-tag-browser','2026-10-22','synthetic-private-diagnostic','diagnostic-model','diagnostic-route','diagnostic-provider',777,777,0,77,77,0,0,0,0,0,now());`);
  34  |   const range = { startDate: '2026-10-21', endDate: '2026-10-22' }, path = deployment.baseURL + '/api/enterprise/ai/overview?' + new URLSearchParams(range);
  35  |   const headers = { Authorization: 'Bearer ' + admin.token, 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1' };
  36  |   const response = await fetch(path, { headers });expect(response.status).toBe(200);
  37  |   const view = (await response.json()).data as UsageOverview, reference = view.nativeReference;
  38  |   expect(reference.state).toBe('OBSERVED');expect(reference.totals).toMatchObject({ nativeCalls: '7', successfulCalls: '5', failedCalls: '2', totalTokens: '9007199254741032' });
  39  |   expect(reference.cacheTokens).toEqual({ state: 'OBSERVED', readInputTokens: '9', creationInputTokens: '6', reasonCode: null });
  40  |   expect(reference.groupings.every(group => group.state === 'OBSERVED')).toBe(true);
  41  |   const model = reference.groupings.find(group => group.dimension === 'MODEL')!;
  42  |   expect(model.groups.map(group => group.value)).toEqual(['native-a', 'native-b']);
  43  |   expect(model.groups[0].totals).toMatchObject({ nativeCalls: '4', totalTokens: '9007199254741007', rawSpend: '0.375' });
  44  |   expect(model.groups[0].days.map(day => day.nativeDate)).toEqual(['2026-10-21', '2026-10-22']);
  45  |   expect(reference.groupings.find(group => group.dimension === 'MODEL_GROUP')!.groups.map(group => group.value)).toEqual(['route-a', 'route-b']);
  46  |   expect(reference.groupings.find(group => group.dimension === 'PROVIDER')!.groups.map(group => group.value)).toEqual(['azure', 'openai', 'unknown']);
  47  |   expect(view.nativeCnyCost).toBeNull();expect(view.shanghaiTrendState).toBe('UNAVAILABLE');
  48  |   const serialized = JSON.stringify(view);
  49  |   for (const forbidden of ['synthetic-private', 'foreign-model', 'before-model', 'diagnostic-model', 'api_key_breakdown', 'dw-groups-business']) expect(serialized).not.toContain(forbidden);
  50  |   expect((await fetch(path + '&model=native-a', { headers })).status).toBe(400);
  51  |   const department = await admin.department('GROUPS-AUTH'), person = await admin.person('groups.employee', department.id), employee = await admin.activate(person);
  52  |   expect((await fetch(path, { headers: { ...headers, Authorization: 'Bearer ' + employee.token } })).status).toBe(403);
  53  |   const native = JSON.parse(await deployment.compose(['exec', '-T', 'native-management', 'python', '-c', `
  54  | import hashlib,importlib.metadata,json,litellm,os,ssl,urllib.request
  55  | from pathlib import Path
  56  | from decimal import Decimal
  57  | def metrics(row): return {k:format(Decimal(str(v)),'f') for k,v in row.items()}
  58  | files=['proxy/management_endpoints/common_daily_activity.py','repositories/daily_activity_sql.py','repositories/daily_activity_repository.py','types/proxy/management_endpoints/common_daily_activity.py']
  59  | source={name:hashlib.sha256((Path(litellm.__file__).resolve().parent/name).read_bytes()).hexdigest() for name in files}
  60  | r=urllib.request.Request('https://localhost:4000/organization/daily/activity/aggregated?organization_ids=dw-groups-business&exclude_organization_ids=dw-diagnostic-tag-browser&start_date=2026-10-21&end_date=2026-10-22&api_key_limit=1',headers={'Authorization':'Bearer '+os.environ['LITELLM_MASTER_KEY']})
  61  | with urllib.request.urlopen(r,context=ssl.create_default_context(cafile='/test-native/ca.crt'),timeout=15) as response: data=json.load(response)
  62  | print(json.dumps({'core':importlib.metadata.version('litellm'),'enterprise':importlib.metadata.version('litellm-enterprise'),'sourceSha256':source,'metadata':{k:(v if isinstance(v,bool) or k=='api_key_limit' else format(Decimal(str(v)),'f')) for k,v in data['metadata'].items() if k.startswith('total_') or k in ['api_key_limit','has_more']},'days':[{'date':d['date'],'metrics':metrics(d['metrics']),'groupings':{name:{label:metrics(row['metrics']) for label,row in d['breakdown'][name].items()} for name in ['models','model_groups','providers']}} for d in data['results']]}))
  63  | `]));
  64  |   expect(String(native.metadata.total_api_requests)).toBe(reference.totals!.nativeCalls);expect(native.metadata.api_key_limit).toBe(1);
  65  |   expect(native.metadata.total_api_keys).toBe('4');
  66  |   for (const [name, hash] of Object.entries(native.sourceSha256))
  67  |     expect(createHash('sha256').update(await readFile(new URL('../../../../reference-projects/litellm/litellm/' + name, import.meta.url))).digest('hex')).toBe(hash);
  68  |   expect(native.days).toHaveLength(reference.days.length);
  69  |   const amountUnits = (value: string) => { const [whole, fraction = ''] = value.split('.');return BigInt(whole + fraction.padEnd(18, '0')); };
  70  |   for (const day of reference.days) {
  71  |     const source = native.days.find((row: { date: string }) => row.date === day.nativeDate);
  72  |     expect(String(source.metrics.cache_read_input_tokens)).toBe(day.cacheTokens.readInputTokens);
  73  |     for (const [dimension, field] of [['MODEL', 'models'], ['MODEL_GROUP', 'model_groups'], ['PROVIDER', 'providers']]) {
  74  |       const groups = reference.groupings.find(group => group.dimension === dimension)!;
  75  |       expect(Object.keys(source.groupings[field]).sort()).toEqual(groups.groups.filter(group => group.days.some(row => row.nativeDate === day.nativeDate)).map(group => group.value).sort());
  76  |       for (const group of groups.groups) {
  77  |         const item = group.days.find(row => row.nativeDate === day.nativeDate);if (!item) continue;
  78  |         const raw = source.groupings[field][group.value];
  79  |         expect(String(raw.api_requests)).toBe(item.counters.nativeCalls);expect(String(raw.total_tokens)).toBe(item.counters.totalTokens);
  80  |         expect(amountUnits(String(raw.spend))).toBe(amountUnits(item.counters.rawSpend));expect(String(raw.cache_creation_input_tokens)).toBe(item.cacheTokens.creationInputTokens);
  81  |       }
  82  |     }
  83  |   }
  84  |   await loginPage(page, 'test.admin');await page.goto('/admin/home');
  85  |   await page.getByLabel('原生记录起始日期', { exact: true }).fill(range.startDate);await page.getByLabel('原生记录结束日期', { exact: true }).fill(range.endDate);
  86  |   await page.getByRole('button', { name: '查询日期', exact: true }).click();
  87  |   const groups = page.getByRole('region', { name: '原生分组排行' });
  88  |   await expect(groups.getByRole('img', { name: '原生模型名按原生次数排行图', exact: true })).toBeVisible();
  89  |   await expect(groups.getByRole('img').locator('svg').first()).toBeVisible();await expect(groups.getByText('9007199254741007', { exact: true })).toBeVisible();
  90  |   await groups.getByRole('button', { name: '展开行', exact: true }).first().click();
  91  |   const detail = groups.getByRole('region', { name: 'native-a每日明细' });await expect(detail.getByText('2026-10-21', { exact: true })).toBeVisible();await expect(detail.getByText('2026-10-22', { exact: true })).toBeVisible();
  92  |   let reads = 0;page.on('request', request => { if (request.url().includes('/enterprise/ai/overview?')) reads++; });
  93  |   await groups.getByRole('combobox', { name: '统计分组', exact: true }).click();await page.getByRole('option', { name: '原生 Provider', exact: true }).click();
  94  |   await groups.getByRole('combobox', { name: '排行指标', exact: true }).click();await page.getByRole('option', { name: '原始金额（币种未核验）', exact: true }).click();
  95  |   await expect(groups.getByRole('img', { name: '原生 Provider按原始金额（币种未核验）排行图', exact: true })).toBeVisible();
> 96  |   await expect(groups.getByText('unknown', { exact: true })).toBeVisible();expect(reads).toBe(0);
      |                                                              ^ Error: expect(locator).toBeVisible() failed
  97  |   await groups.screenshot({ path: testInfo.outputPath('provider-groups.png') });
  98  |   await deployment.compose(['stop', 'native-management']);
  99  |   await page.getByRole('button', { name: '刷新统计来源', exact: true }).click();
  100 |   await expect(page.getByText('原生来源未知', { exact: true })).toBeVisible();await expect(groups).toHaveCount(0);
  101 |   expect(await deployment.sql('select count(*) from enterprise_ai_usage_export')).toBe('0');
  102 |   await writeFile(testInfo.outputPath('usage-groups-proof.json'), JSON.stringify({ explicitSyntheticMappingAndDailyRows: true, paidModelCalls: 0, licenseMock: false,
  103 |     formalAcceptance: false, native, public: view, exactNativeComparison: true, localChartSwitchReadCount: reads, sourceLossCleared: true }, null, 2));
  104 | });
  105 | 
```