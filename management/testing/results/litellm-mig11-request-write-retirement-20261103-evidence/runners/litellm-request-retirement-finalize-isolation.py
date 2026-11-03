from pathlib import Path
import json,xml.etree.ElementTree as ET,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');stem='litellm-mig11-request-write-retirement-20261103';out=root/'management/testing/results'/(stem+'-evidence')
meta=json.loads((out/'backend-round4-meta.json').read_text());assert meta['state']=='FINISHED' and meta['exitCode']==0
checks={}
for kind in ['surefire-reports','failsafe-reports']:
 rows=[]
 for p in sorted((out/'backend-round4'/kind).glob('TEST-*.xml')):
  x=ET.parse(p).getroot();row={'name':x.get('name'),**{k:int(x.get(k,'0')) for k in ['tests','failures','errors','skipped']}};row['passed']=row['tests']-row['failures']-row['errors']-row['skipped'];row['skippedCases']=[];rows.append(row)
 assert len(rows)==1 and rows[0]['tests']==rows[0]['passed']==1
 checks[kind]={'suites':rows,**{k:sum(x[k] for x in rows) for k in ['tests','passed','failures','errors','skipped']}}
assert checks['surefire-reports']['suites'][0]['name'].endswith('.NativeRequestFixtureIsolationTest')
assert checks['failsafe-reports']['suites'][0]['name'].endswith('.NativeTurnActivationIT')
proof=json.loads((out/'source-and-jar-proof.json').read_text());assert proof['allFinalRound4JavaSourcesMatch']
report=root/'management/testing/results'/(stem+'.json');doc=root/'docs/specs/litellm-mig11-request-write-retirement-development-20261103.md'
for p in [report,doc]:
 q=out/('before-fixture-isolation-'+p.name);assert not q.exists();shutil.copy2(p,q)
d=json.loads(report.read_text());assert '4' not in d['rounds'];d['rounds']['4']=meta;d['checksByRound']['4']=checks;d['sourceAndJarProof']=proof;d['dockerPreservation']=json.loads((out/'docker-preservation-check.json').read_text());assert d['dockerPreservation']['preserved'] and not d['dockerPreservation']['newRemainingContainers'];d['phases']['localAcceptance']='ROUNDS_2_3_4_REQUIRED_CHECKS_PASSED_SEPARATELY_WITH_ONE_OPTIONAL_PLANNER_SKIP';d['fixtureIsolationCorrection']={'reason':'Final review found historical HTTP fixtures could be scanned on a full test classpath when gateway conditions matched','fix':'Mark both as Boot TestComponent; production code unchanged','verification':'Round 4 actual Boot scan excludes both fixtures under enabled gateway conditions; explicit historical V2 Desktop/gateway HTTP case still passes','existingAssertionsChanged':False};report.write_text(json.dumps(d,ensure_ascii=False,indent=2)+'\n')
idx=json.loads((out/'executed-case-index.json').read_text());idx['4']={}
for kind in ['surefire-reports','failsafe-reports']:
 for p in (out/'backend-round4'/kind).glob('TEST-*.xml'):
  x=ET.parse(p).getroot();idx['4'][x.get('name')]=[c.get('name') for c in x.findall('testcase')]
(out/'executed-case-index.json').write_text(json.dumps(idx,ensure_ascii=False,indent=2)+'\n')
s=doc.read_text();assert '必需本机检查分两轮通过' in s;s=s.replace('必需本机检查分两轮通过','必需本机检查分三轮通过')
s=s.replace('四个 `Historical*Request*Fixture` 只在测试目录构造旧事实及旧 HTTP 场景，不注册进完整应用，不进入生产 JAR。','四个 `Historical*Request*Fixture` 只在测试目录构造旧事实及旧 HTTP 场景，不进入生产 JAR。最终复核发现两份 HTTP 夹具原带普通 Controller 标记，存在在完整测试类路径被扫描的风险；第四轮为它们增加 Spring Boot TestComponent，实际扫描测试确认开启网关条件也会排除，仅显式历史测试配置加载。')
anchor='| 源码/JAR |';pos=s.index(anchor);s=s[:pos]+'| 第四轮夹具隔离 | 仅修改两个历史 Controller 的测试组件标记并新增 1 项 Boot 扫描隔离测试：默认扫描排除两者；另 1 项原历史 V2 Desktop/gateway mTLS/HTTP 场景通过，确认显式加载仍可使用。没有更改生产源码或原断言，不重跑已通过的无关检查。 |\n'+s[pos:]
s=s.replace('被移除方法和额外任务限额依赖不在原生产类','被移除方法不在原生产 Store，额外任务限额依赖不在原 admission Store')
s=s.replace('第三轮只增加当前接口测试和两个测试访问方法，没有修改既有断言或生产源码。','第三轮只增加当前接口测试和两个测试访问方法，第四轮仅补上述夹具隔离；最终第四轮 Java 源码摘要一致，第二至四轮生产源码保持，第三、四轮没有修改既有断言。')
s=s.replace('第三轮仅补当前 mTLS 场景，不重复不受影响的已通过检查。','第三轮仅补当前 mTLS 场景，第四轮仅补扫描隔离及受影响的历史 HTTP 验证，不重复不受影响的已通过检查。')
doc.write_text(s)
for name in ['litellm-a04-implementation-plan.md','litellm-native-current-scope.md']:
 p=root/'docs/specs'/name;s=p.read_text();old='第三轮仅补当前 mTLS 接口 1 项通过，不拼为完整推理整链。' if 'implementation' in name else '第三轮单独当前 mTLS 1 项通过。'
 new='第三轮仅补当前 mTLS 接口 1 项通过，第四轮补夹具扫描隔离 1 单元及受影响历史 HTTP 1 项通过，不拼为完整推理整链。' if 'implementation' in name else '第三轮单独当前 mTLS 1 项、第四轮夹具隔离 1 单元及历史 HTTP 1 项分别通过。'
 assert s.count(old)==1;s=s.replace(old,new);p.write_text(s)
shutil.copy2(__file__,out/'runners'/Path(__file__).name);print(json.dumps({'round4UnitPassed':1,'round4HistoricalHttpPassed':1,'productionCodeChanged':False,'formalAcceptance':False}))
