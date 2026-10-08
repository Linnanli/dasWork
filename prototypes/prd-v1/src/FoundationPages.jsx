import {EditDialog, EditSurface, ResultScope, useEditorResult} from './EditDialog.jsx';
import {DepartmentTree} from './DepartmentTree.jsx';
import {PersonUsageStats} from './PersonUsageStats.jsx';
import {DisableAccountDialog} from './DisableAccountDialog.jsx';
import React, {useEffect, useState} from 'react';
import {PageHeader, PageHeader as Heading} from './PageHeader.jsx';
import {selectors} from './enterprise-model.mjs';
import {parseWorkbook, downloadTemplate} from './xlsx-import.mjs';

const money = value => `¥${Number(value || 0).toFixed(2)}`;
const time = value => value ? new Date(value).toLocaleString('zh-CN', {timeZone:'Asia/Shanghai', hour12:false}) : '尚无数据';
const roleNames = {employee:'普通员工', departmentAdmin:'部门管理员', enterpriseAdmin:'企业管理员'};
const statusNames = {active:'已启用', pendingPassword:'待设置密码', disabled:'已禁用', inactive:'已停用', draft:'草稿', enabled:'已启用', untested:'未测', passed:'通过', failed:'失败', unknown:'未知', ready:'可下载', expired:'已过期', completed:'成功', cancelled:'取消', rejected:'预检拒绝', preflightRejected:'预检拒绝', pending:'待核对', reconciled:'已核对'};
function Badge({value, children}) {
 const tone = ['active','enabled','passed','ready','completed','reconciled'].includes(value) ? 'green' : ['disabled','failed'].includes(value) ? 'red' : ['pendingPassword','unknown','pending','expired','untested'].includes(value) ? 'amber' : '';
 return <span className={`badge ${tone}`}>{children || statusNames[value] || value}</span>;
}
function Result({s}) {
 const result = useEditorResult(s.lastResult);
 if (!result?.message) return null;
 return <div className={result.ok ? 'note' : 'error'} role={result.ok ? 'status' : 'alert'} aria-live="polite">{result.message}{result.objectId && <small className="block">对象 / 操作：{result.objectId}</small>}</div>;
}
function FieldError({s, field}) {
 const error = useEditorResult(s.lastResult)?.fieldErrors?.[field];
 return error ? <p className="field-error" role="alert">{Array.isArray(error) ? error.join('；') : error}</p> : null;
}
function Tabs({tabs, current, onChange}) {
 return <nav className="subtabs" aria-label="页面视图">{tabs.map(([id, label]) => <button key={id} className={id === current ? 'active' : ''} aria-current={id === current ? 'page' : undefined} onClick={() => onChange(id)}>{label}</button>)}</nav>;
}
function Metric({label, value, detail, onClick}) {
 return <button className="metric-card" onClick={onClick} disabled={!onClick}><small>{label}</small><strong>{value}</strong><span>{detail}</span></button>;
}
function downloadText(content, name, type='text/plain;charset=utf-8') {
 const url = URL.createObjectURL(new Blob([content], {type}));
 const link = document.createElement('a'); link.href = url; link.download = name; link.click();
 setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function useNavigationDirty(onDirtyChange, dirty) {
 useEffect(() => {onDirtyChange?.(dirty);return () => onDirtyChange?.(false);},[dirty,onDirtyChange]);
}

function allowedDepartments(s, role) {
 if (role === 'enterpriseAdmin') return s.departments;
 const actor = s.users.find(user => user.id === s.actorId);
 const roots = actor?.managementScopes || ['DA'];
 return s.departments.filter(department => {
  let code = department.code;
  while(code) {if(roots.includes(code)) return true; code = s.departments.find(item => item.code === code)?.parentCode;}
  return false;
 });
}
function descendants(s, code) {
 const codes = new Set([code]); let changed = true;
 while(changed) {changed=false; s.departments.forEach(item => {if(codes.has(item.parentCode) && !codes.has(item.code)) {codes.add(item.code);changed=true;}});}
 return codes;
}
function withinDate(createdAt, now, date) {
 if(!createdAt) return false;
 const day=86400000, start=Math.floor((now+8*3600000)/day)*day-8*3600000;
 const days=date === '30days' ? 30 : date === '7days' ? 7 : 1;
 return createdAt >= start-(days-1)*day && createdAt <= now;
}
function PageState({s, page, dispatch, children}) {
 const status = s.pageStatus?.[page] || 'ready';
 const messages = {
  loading:['正在加载','导航和当前条件已保留。','完成本次演示读取'],
  error:['加载失败',`模拟读取服务暂不可用。已有数据截至 ${time(s.now)}，请重试读取。`,'重试读取'],
  expired:['管理会话已失效','当前输入已保留，请重新登录。登录不会重新执行任务。','模拟重新授权会话'],
  empty:['当前范围没有数据','此状态来自隔离演示快照。','返回有数据快照']
 };
 const message = messages[status];
 return <>{message && <Heading title={{A01:'企业概览',A02:'组织与人员',A03:'人员详情',A04:'模型与 Provider',A05:'费用与预算'}[page]}/>}{message && <div className="empty" aria-busy={status === 'loading'}><h2>{message[0]}</h2><p>{message[1]}</p><button className="primary" onClick={() => dispatch({type:'SET_PAGE_STATUS',page,status:'ready'})}>{message[2]}</button></div>}<div hidden={!!message}>{children}</div></>;
}
function PresentationControls({page, dispatch}) {
 return <details className="demo-controls"><summary>演示控制 · 页面读取状态</summary><div className="actions">{[['loading','初次加载'],['empty','空数据'],['error','读取失败'],['expired','会话失效'],['ready','正常读取']].map(([status,label]) => <button key={status} onClick={() => dispatch({type:'SET_PAGE_STATUS',page,status})}>{label}</button>)}</div></details>;
}

export function FoundationPages({page, s, dispatch, navigate, role = s.role, selectedId, onDirtyChange}) {
 const [filters,setFilters] = useState({date:'today',department:'all',user:'all',model:'all',result:'all',period:'P1'});
 const [peopleFilters,setPeopleFilters] = useState({department:'all',includeChildren:true,search:'',status:'all',role:'all',page:1});
 if(page === 'A00') return <LoginPage s={s} dispatch={dispatch} navigate={navigate} onDirtyChange={onDirtyChange}/>;
 const authorized = ['enterpriseAdmin','departmentAdmin'].includes(role);
 if(!authorized || (role === 'departmentAdmin' && page === 'A04')) return <main><div className="page-content"><div className="error" role="alert">没有此页面的访问权限。请返回当前角色获准的首页。</div><button onClick={() => navigate(role === 'employee' ? 'E01' : 'A01')}>返回获准首页</button></div></main>;
 const props = {s,dispatch,navigate,role,selectedId,filters,setFilters,peopleFilters,setPeopleFilters,onDirtyChange};
 return <ResultScope key={page + role} result={s.lastResult}><main className="foundation-page"><PageState s={s} page={page} dispatch={dispatch}>
  {page === 'A01' ? <OverviewPage {...props}/> : page === 'A02' ? <PeoplePage {...props}/> : page === 'A03' ? <PersonPage {...props}/> : page === 'A04' ? <ModelsPage {...props}/> : <UsagePage {...props}/>}
 </PageState><div className="page-content"><PresentationControls page={page} dispatch={dispatch}/></div></main></ResultScope>;
}

function LoginPage({s,dispatch,navigate,onDirtyChange}) {
 const [mode,setMode] = useState('login'), [login,setLogin] = useState(''), [password,setPassword] = useState(''), [confirmation,setConfirmation] = useState(''), [show,setShow] = useState(false), [code,setCode] = useState('');
 const [localError,setLocalError] = useState('');
 const account = s.users.find(user => user.login.toLowerCase() === login.toLowerCase());
 const credential = account?.credential;
 useNavigationDirty(onDirtyChange,!!password || !!confirmation || !!code);
 useEffect(() => {if(s.adminSession?.status === 'restricted') {setMode('change');setLogin(s.adminSession.userId);}}, [s.adminSession?.status,s.adminSession?.userId]);
 useEffect(() => {if(s.lastResult?.ok && s.lastResult.message?.startsWith('改密完成')) {setPassword('');setConfirmation('');setCode('');setMode('login');}},[s.lastResult]);
 function submit(event) {
  event.preventDefault(); setLocalError('');
  if(!login.trim()) return setLocalError('请填写登录账号。');
  if(mode === 'login') {
   if(!password) return setLocalError('请填写密码。');
   dispatch({type:'ADMIN_LOGIN',login,password,demoValid:false}); setPassword('');
  } else {
   if(password.length < 15 || password.length > 128) return setLocalError('新密码须为 15–128 字符。输入已保留，请修改。');
   if(password !== confirmation) return setLocalError('两次输入的密码不一致。输入已保留，请核对。');
   if(mode === 'reset') {
    if(!code) return setLocalError('请填写受控交付的一次性重置码。');
    dispatch({type:'CLIENT_RECOVER_PASSWORD',login,password,confirmation,credentialVersion:credential?.version,demoValid:false});
   } else dispatch({type:'ADMIN_CHANGE_PASSWORD',password,confirmation});
  }
 }
 function simulatedLogin(id) {
  setLogin(id);setPassword('');setConfirmation('');setLocalError('');
  dispatch({type:'ADMIN_LOGIN',login:id,password:`ephemeral-${crypto.randomUUID()}`,demoValid:true});
 }
 return <main className="login-page"><section className="login-card"><PageHeader title={mode === 'login' ? '登录 dasCowork' : mode === 'change' ? '设置新密码' : '使用重置码改密'}/>
 <form onSubmit={submit}><label>登录账号<input autoComplete="username" value={login} onChange={event => setLogin(event.target.value)} disabled={mode === 'change'} placeholder="输入账号"/></label>
 {mode === 'reset' && <label>一次性重置码<input value={code} onChange={event => setCode(event.target.value)} autoComplete="off" type="password"/></label>}
 <label>{mode === 'login' ? '密码' : '新密码'}<input type={show ? 'text' : 'password'} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={event => setPassword(event.target.value)}/></label>
 <button className="plain" type="button" aria-label={show ? '隐藏密码' : '显示密码'} onClick={() => setShow(!show)}>{show ? '隐藏密码' : '显示密码'}</button>
 {mode !== 'login' && <><label>确认新密码<input type="password" autoComplete="new-password" value={confirmation} onChange={event => setConfirmation(event.target.value)}/></label><p className="helper">15–128 字符；允许空格和粘贴，须通过弱密码检查并与临时密码不同。{credential?.expiresAt && <> 凭据截止：{time(credential.expiresAt)}。</>}</p></>}
 {localError && <p className="error" role="alert">{localError}</p>}<Result s={s}/><button className="primary full" type="submit">{mode === 'login' ? '登录' : '提交新密码'}</button></form>
 <div className="actions"><button className="plain" onClick={() => {setMode(mode === 'reset' ? 'login' : 'reset');setPassword('');setConfirmation('');setLocalError('');}}>{mode === 'reset' ? '返回登录' : '管理员已交付重置码'}</button>{s.adminSession?.status === 'active' && <button onClick={() => navigate('A01')}>进入获准首页</button>}</div>{s.adminSession?.blockedUntil > s.now && <div className="note warning" role="alert">暂时限制登录，请等待 {Math.ceil((s.adminSession.blockedUntil-s.now)/1000)} 秒后重试。已保留账号，密码已清除。</div>}
 <p className="helper">没有凭据或凭据已过期，请联系企业管理员。全部管理员无法登录时，由获准运维按本机恢复流程处理。后台无公开注册。</p>
 <details className="demo-controls"><summary>演示控制 · 合成凭据验证</summary><p>本原型验证登录后的账号状态和权限；未连接生产身份服务。以下按钮在内存中生成一次模拟验证结果，密码不保存、不显示。</p><div className="actions"><button onClick={() => simulatedLogin('admin01')}>模拟企业管理员验证通过</button><button onClick={() => simulatedLogin('dept01')}>模拟部门管理员验证通过</button><button onClick={() => simulatedLogin('user01')}>模拟员工验证通过</button><button onClick={() => dispatch({type:'ADVANCE_TIME',milliseconds:72*3600000})}>推进 72 小时</button><button onClick={() => dispatch({type:'ADVANCE_TIME',milliseconds:30*60000})}>推进 30 分钟</button><button onClick={() => {for(let i=0;i<5;i++) {dispatch({type:'ADMIN_LOGIN',login:login || 'admin01',password:'invalid',demoValid:false});if(i<4) dispatch({type:'ADVANCE_TIME',milliseconds:5000});}}}>注入 5 次错误</button><button onClick={() => {for(let i=0;i<10;i++) {dispatch({type:'ADMIN_LOGIN',login:login || 'admin01',password:'invalid',demoValid:false});if(i<9) dispatch({type:'ADVANCE_TIME',milliseconds:5000});}}}>注入 10 次错误</button>{mode === 'reset' && <button onClick={() => {dispatch({type:'CLIENT_RECOVER_PASSWORD',login,password,confirmation,credentialVersion:credential?.version,demoValid:true});}}>模拟受控重置码核验并提交</button>}</div></details>
 </section></main>;
}

function ScopeFilters({s,role,filters,setFilters}) {
 const departments = allowedDepartments(s,role);
 return <div className="toolbar"><label>日期<select value={filters.date} onChange={event => setFilters({...filters,date:event.target.value})}><option value="today">今天</option><option value="7days">近 7 天</option><option value="30days">近 30 天</option></select></label><label>部门范围<select value={filters.department} onChange={event => setFilters({...filters,department:event.target.value})}><option value="all">{role === 'departmentAdmin' ? '全部授权范围' : '全企业'}</option>{departments.map(item => <option key={item.id} value={item.code}>{item.name} · {item.code}</option>)}</select></label><span className="helper">截至 {time(s.now)} · Asia/Shanghai</span></div>;
}
function OverviewPage({s,dispatch,navigate,role,filters,setFilters}) {
 const [cached,setCached] = useState(null);
 const cacheAuthorized=cached && cached.role === role && cached.actorId === s.actorId && cached.users.find(item => item.id === s.actorId)?.version === s.users.find(item => item.id === s.actorId)?.version;
 const delayed=!!cacheAuthorized, dataState=cacheAuthorized ? cached : s, budget=selectors.budgetFor(dataState);
 useEffect(() => setCached(null),[role]);
 const visibleUsers = selectors.visibleUsers(dataState).filter(user => filters.department === 'all' || descendants(dataState,filters.department).has(user.departmentCode));
 const requests = selectors.visibleRequests(dataState).filter(request => withinDate(request.createdAt,dataState.now,filters.date) && (filters.department === 'all' || descendants(dataState,filters.department).has(request.departmentCode)));
 const attempts = requests.reduce((sum,request) => sum + request.attemptIds.length,0);
 const results = requests.reduce((counts,request) => ({...counts,[request.status]:(counts[request.status] || 0)+1}), {});
 const transferred = requests.filter(request => request.status !== 'preflightRejected' && request.attemptIds.length);
 const ended = transferred.filter(request => ['completed','failed','cancelled','unknown'].includes(request.status));
 const completed = ended.filter(request => request.status === 'completed').length;
 const rate = ended.length ? `${Math.round(completed / ended.length * 100)}%` : '不适用';
 const pendingAttempts=dataState.attempts.filter(item => item.status === 'unknown');
 const pendingArtifacts=(dataState.operations?.artifacts || []).filter(item => !item.builtin && item.scan === 'passed' && item.approval === 'pending');
 const failedRuns=(dataState.operations?.runs || []).filter(item => item.tests.some(test => test.required && test.status === 'failed'));
 const openIncidents=(dataState.incidents || []).filter(item => item.status !== 'closed');
 function drill(result='all', selected) {setFilters({...filters,result});navigate('A05',selected);}
 return <><Heading title={role === 'departmentAdmin' ? '部门概览' : '企业概览'}/><div className="page-content"><ScopeFilters s={dataState} {...{role,filters,setFilters}}/>{delayed && <div className="note warning">汇总更新延迟。当前保留最近成功数据，截至 {time(dataState.now)}；处理结果请到原模块核对。</div>}
 {role === 'enterpriseAdmin' && <section className="panel"><div className="section-title"><h2>当前待办</h2><small>按源对象去重，不随历史日期切换</small></div><div className="todo-list">{!!pendingAttempts.length && <button onClick={() => drill('unknown',pendingAttempts[0].id)}><Badge value="pending">费用待核对</Badge><strong>{pendingAttempts.length} 个 attempt</strong><span>未知占用须依据可靠证据核对 →</span></button>}{!!pendingArtifacts.length && <button onClick={() => navigate('A07',pendingArtifacts[0].id)}><Badge value="pending">制品待批准</Badge><strong>{pendingArtifacts.length} 个版本</strong><span>必要检查通过，等待批准 →</span></button>}{!!failedRuns.length && <button onClick={() => navigate('A13',failedRuns[0].id)}><Badge value="failed">失败自检</Badge><strong>{failedRuns.length} 份报告</strong><span>查看必要检查失败证据 →</span></button>}{!!openIncidents.length && <button onClick={() => navigate('A10',openIncidents[0].eventId)}><Badge value="pending">未关闭事件</Badge><strong>{openIncidents.length} 个事件</strong><span>查看影响与处置证据 →</span></button>}{!pendingAttempts.length && !pendingArtifacts.length && !failedRuns.length && !openIncidents.length && <p className="helper">当前无待办。</p>}</div></section>}
 <h2>使用与请求</h2><div className="metric-grid"><Metric label="已启用人数" value={visibleUsers.filter(user => user.status === 'active').length} detail="当前账号状态" onClick={() => navigate('A02')}/><Metric label="活跃人数" value={new Set(transferred.map(request => request.userId)).size} detail="真实转发请求的去重员工" onClick={() => drill()}/><Metric label="逻辑请求" value={requests.length} detail="预检拒绝单独显示" onClick={() => drill()}/><Metric label="Provider 尝试" value={attempts} detail="包含失败重试 attempts" onClick={() => drill()}/></div>
 <h2>结果与费用</h2><div className="metric-grid"><Metric label="完成成功率" value={rate} detail={`${completed} / ${ended.length} 个已转发终结请求`} onClick={() => drill('completed')}/><Metric label="已结算" value={money(budget.settled)} detail="当前周期 P1 · CNY" onClick={() => drill()}/><Metric label="有效预留" value={money(budget.reserved)} detail={`其中待核对 ${money(budget.pending)}`} onClick={() => drill('unknown','U1')}/><Metric label="可用额度" value={money(budget.available)} detail="全部适用层共同限制" onClick={() => drill()}/></div>
 <div className="panel"><div className="section-title"><h2>请求结果分布</h2><small>{filters.date === 'today' ? '今天' : filters.date === '7days' ? '近 7 天' : '近 30 天'}</small></div><div className="table-wrap"><table><thead><tr><th>结果</th><th>逻辑请求数</th><th>核对</th></tr></thead><tbody>{[['completed','成功'],['failed','失败'],['cancelled','取消'],['unknown','未知'],['running','进行中'],['rejected','预检拒绝']].map(([id,label]) => <tr key={id}><td>{label}</td><td>{results[id] || 0}</td><td><button className="plain" onClick={() => drill(id)}>查看同范围明细</button></td></tr>)}</tbody></table></div><p className="helper">活跃排除登录与探针。预检拒绝不进入完成成功率分母。费用使用独立账本，统计样本不会再次扣费。</p></div>
 <div className="panel"><h2>部门与模型分布</h2><div className="table-wrap"><table><thead><tr><th>维度</th><th>逻辑请求</th><th>已确认 token</th><th>核对入口</th></tr></thead><tbody>{allowedDepartments(s,role).filter(item => requests.some(request => request.departmentCode === item.code)).map(item => <tr key={item.id}><td>{item.name} · {item.code}</td><td>{requests.filter(request => request.departmentCode === item.code).length}</td><td>未知部分单列</td><td><button className="plain" onClick={() => {setFilters({...filters,department:item.code});navigate('A05');}}>按此部门查看</button></td></tr>)}</tbody></table>{!requests.length && <div className="empty">当前条件没有请求。<button onClick={() => setFilters({...filters,department:'all',result:'all'})}>清除范围筛选</button></div>}</div></div>
 {role === 'enterpriseAdmin' && <section className="panel"><h2>当前治理与客户端</h2><div className="status-strip"><span>目标策略 <strong>{s.policies.targetVersion}</strong></span><span>客户端已加载 <strong>{s.client.policyVersion}</strong></span><Badge value={s.client.policyStatus === 'loaded' ? 'passed' : 'pending'}>{s.client.policyStatus === 'loaded' ? '已加载' : s.client.policyStatus === 'failed' ? '加载失败' : '待同步'}</Badge></div><div className="actions"><button onClick={() => navigate('A08')}>核对策略版本</button><button onClick={() => navigate('A09')}>查看执行与采集缺口</button><button onClick={() => navigate('A12')}>查看 Runtime 覆盖</button></div></section>}
 <details className="demo-controls"><summary>演示控制 · 汇总时效</summary><button onClick={() => setCached(delayed ? null : s)}>{delayed ? '恢复汇总新鲜度' : '注入汇总延迟'}</button><small>合成数据不代表生产统计或性能。</small></details>
 </div></>;
}

function PeoplePage({s,dispatch,navigate,role,peopleFilters:filters,setPeopleFilters:setFilters,onDirtyChange}) {
 const [editor,setEditor] = useState(null), [person,setPerson] = useState(null), [reason,setReason] = useState(''), [disableTarget,setDisableTarget] = useState(null);
 const [importOpen,setImportOpen] = useState(false), [kind,setKind] = useState('people'), [mode,setMode] = useState('create'), [file,setFile] = useState(null), [parseError,setParseError] = useState(''), [parsing,setParsing] = useState(false);
 const departments = allowedDepartments(s,role), write = role === 'enterpriseAdmin';
 useEffect(() => {
  if(filters.department !== 'all' && !departments.some(item => item.code === filters.department))
   setFilters({...filters,department:'all',page:1});
 },[role,filters.department,s.departments]);
 const users = selectors.visibleUsers(s).filter(user => {
  const codes = filters.includeChildren ? descendants(s,filters.department) : new Set([filters.department]);
  return (filters.department === 'all' || codes.has(user.departmentCode)) && (filters.status === 'all' || user.status === filters.status) && (filters.role === 'all' || user.role === filters.role) && (!filters.search || `${user.login} ${user.name}`.toLowerCase().includes(filters.search.toLowerCase()));
 }).sort((a,b) => a.login.localeCompare(b.login));
 const pageCount = Math.max(1,Math.ceil(users.length/20)), currentPage = Math.min(filters.page,pageCount), rows = users.slice((currentPage-1)*20,currentPage*20);
 const preview = s.importPreview;
 useEffect(() => {
  if(!s.lastResult?.ok) return;
  if(editor && !editor.id && s.departments.some(item => item.code === editor.code && item.name === editor.name)) setEditor(null);
  if(person && s.lastResult.objectId === (person.id || person.login)) setPerson(null);
 },[s.lastResult,s.departments,s.users]);
 const currentDepartment = editor && s.departments.find(item => item.id === editor.id);
 const departmentDirty = !!editor && (editor.id ? editor.name !== currentDepartment?.name || (editor.parentCode || '') !== (currentDepartment?.parentCode || '') : !!editor.code || !!editor.name || (editor.parentCode || '') !== (filters.department === 'all' ? '' : filters.department));
 const savedPerson = person?.id && s.users.find(item => item.id === person.id);
 const personDirty = !!person && (person.id ? ['name','departmentCode','jobNumber','email'].some(field => (person[field] || '') !== (savedPerson?.[field] || '')) || !!reason : !!person.login || !!person.name || !!person.jobNumber || !!person.email || person.departmentCode !== (filters.department === 'all' ? '' : filters.department));
 const importDirty = importOpen && !!file && !s.importBatches?.some(item => (item.id || item.batchId) === (preview?.id || preview?.batchId));
 useNavigationDirty(onDirtyChange,departmentDirty || personDirty || importDirty);
 function changeFilter(patch) {setFilters({...filters,...patch,page:1});}
 async function validateFile(selected=file) {
  if(!selected) return setParseError('请选择 .xlsx 文件后再校验。');
  setParsing(true);setParseError('');
  try {const rows = await parseWorkbook(selected,kind);dispatch({type:'PREVIEW_IMPORT',kind,mode,fileName:selected.name,rows});} catch(error) {setParseError(`文件校验失败：${error.message}。组织数据未改变，请修正后重试。`);} finally {setParsing(false);}
 }
 async function sample(name) {
  setParsing(true);setParseError('');
  try {const response = await fetch(`/fixtures/${name}.xlsx`);if(!response.ok) throw new Error('无法读取内置样本');const selected = new File([await response.blob()],`${name}.xlsx`,{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});setFile(selected);await validateFile(selected);} catch(error) {setParseError(error.message);} finally {setParsing(false);}
 }
 function previewRows() {return preview?.rows || preview?.results || [];}
 return <><Heading title="组织与人员">{write && <><button onClick={() => {setImportOpen(true);setParseError('');}}>批量导入</button><button className="primary" onClick={() => setPerson({login:'',name:'',departmentCode:filters.department === 'all' ? '' : filters.department,jobNumber:'',email:''})}>新建员工</button></>}</Heading><div className="page-content"><Result s={s}/><div className="split-layout people-layout"><DepartmentTree departments={departments} selected={filters.department} onSelect={department => changeFilter({department})} rootLabel={role === "departmentAdmin" ? "全部授权范围" : "全企业"} readOnly={!write} onCreate={() => {setEditor({id:null,code:"",name:"",parentCode:filters.department === "all" ? "" : filters.department});setReason("");}} onEdit={department => {setEditor({...department,parentCode:department.parentCode || ""});setReason("");}}/><section className="panel"><div className="toolbar"><label>搜索账号或姓名<input value={filters.search} onChange={event => changeFilter({search:event.target.value})} placeholder="输入账号或姓名"/></label><label>状态<select value={filters.status} onChange={event => changeFilter({status:event.target.value})}><option value="all">全部状态</option><option value="active">已启用</option><option value="pendingPassword">待设置密码</option><option value="disabled">已禁用</option></select></label><label>角色<select value={filters.role} onChange={event => changeFilter({role:event.target.value})}><option value="all">全部角色</option>{Object.entries(roleNames).map(([id,label]) => <option key={id} value={id}>{label}</option>)}</select></label><label className="check-label"><input type="checkbox" checked={filters.includeChildren} onChange={event => changeFilter({includeChildren:event.target.checked})}/>包含下级</label></div><p className="helper">当前范围：{filters.department === 'all' ? '全部获准部门' : filters.department}，{filters.includeChildren ? '含下级' : '不含下级'}。默认账号升序。</p><div className="table-wrap"><table><thead><tr><th>登录账号</th><th>姓名</th><th>主部门</th><th>角色</th><th>状态</th><th>版本</th>{write && <th>操作</th>}</tr></thead><tbody>{rows.map(user => <tr key={user.id}><td><button className="plain table-link" onClick={() => navigate('A03',user.id)}>{user.login}</button></td><td>{user.name}</td><td>{departments.find(item => item.code === user.departmentCode)?.name || user.departmentCode}</td><td>{roleNames[user.role]}</td><td><Badge value={user.status}/></td><td>v{user.version}</td>{write && <td><div className="people-row-actions"><button className="plain" aria-label={`编辑员工 ${user.name}`} onClick={() => {setPerson({...user,departmentCode:user.departmentCode || ""});setReason("");}}>编辑</button><button className="plain disable-link" disabled={user.status === "disabled"} aria-label={`禁用账号 ${user.login}`} title={user.status === "disabled" ? "账号已禁用" : "填写原因并确认后禁用"} onClick={() => setDisableTarget({...user})}>禁用</button></div></td>}</tr>)}</tbody></table>{!rows.length && <div className="empty"><strong>没有匹配的人员</strong><p>当前条件已保留。</p><button onClick={() => setFilters({department:'all',includeChildren:true,search:'',status:'all',role:'all',page:1})}>清空筛选</button></div>}</div><div className="pagination"><span>共 {users.length} 人 · 每页 20 · 第 {currentPage}/{pageCount} 页</span><button disabled={currentPage <= 1} onClick={() => setFilters({...filters,page:currentPage-1})}>上一页</button><button disabled={currentPage >= pageCount} onClick={() => setFilters({...filters,page:currentPage+1})}>下一页</button></div></section></div>
 {disableTarget && <DisableAccountDialog s={s} target={disableTarget} dispatch={dispatch} onClose={() => setDisableTarget(null)} onDirtyChange={onDirtyChange}/>}
 {editor && <EditDialog title={editor.id ? "编辑部门" : "新增部门"} onClose={() => {setEditor(null);setReason("");}} dirty={departmentDirty || !!reason} result={s.lastResult}><Result s={s}/><section className="panel" aria-label="部门编辑"><form onSubmit={event => {
    event.preventDefault();
    dispatch({
      type: editor.id ? 'UPDATE_DEPARTMENT' : 'CREATE_DEPARTMENT',
      ...editor,
      parentCode: editor.parentCode || null,
      version: editor.version,
      reason
    });
  }}><div className="form-row"><label>部门代码<input value={editor.code} disabled={!!editor.id} onChange={event => setEditor({
          ...editor,
          code: event.target.value
        })} /><FieldError s={s} field="code" /></label><label>部门名称<input value={editor.name} onChange={event => setEditor({
          ...editor,
          name: event.target.value
        })} /><FieldError s={s} field="name" /></label></div><label>上级部门<select value={editor.parentCode} onChange={event => setEditor({
        ...editor,
        parentCode: event.target.value
      })}><option value="">根节点</option>{departments.map(item => <option key={item.id} value={item.code}>{item.name} · {item.code}</option>)}</select></label>{editor.id && <><div className="note">移动保留稳定代码与历史归属；子树 {descendants(s, editor.code).size - 1} 个部门，当前人员 {s.users.filter(user => descendants(s, editor.code).has(user.departmentCode)).length} 人，历史关联 {editor.historyCount || 0} 条。</div><label>变更 / 停用原因<input value={reason} onChange={event => setReason(event.target.value)} /></label></>}<div className="actions"><button className="primary">{editor.id ? '保存部门变更' : '创建部门'}</button>{editor.id && <button type="button" className="danger" onClick={() => dispatch({
        type: 'DELETE_DEPARTMENT',
        id: editor.id,
        version: editor.version,
        reason
      })}>停用 / 删除部门</button>}</div></form></section></EditDialog>}
 {person && <EditDialog title={person.id ? "编辑员工" : "新建员工"} onClose={() => {setPerson(null);setReason("");}} dirty={personDirty} result={s.lastResult}><Result s={s}/><section className="panel" aria-label={person.id ? "编辑员工" : "新建员工"}><form onSubmit={event => {
    event.preventDefault();
    dispatch({
      type: person.id ? 'UPDATE_USER' : 'CREATE_USER',
      ...person,
      reason
    });
  }}><div className="form-row"><label>登录账号<input disabled={!!person.id} value={person.login} onChange={event => setPerson({
          ...person,
          login: event.target.value
        })} /><small>4–64 位，大小写不敏感，创建后不可修改</small><FieldError s={s} field="login" /></label><label>姓名<input value={person.name} onChange={event => setPerson({
          ...person,
          name: event.target.value
        })} /><FieldError s={s} field="name" /></label></div><label>主部门<select value={person.departmentCode} onChange={event => setPerson({
        ...person,
        departmentCode: event.target.value
      })}><option value="">请选择</option>{departments.filter(item => item.status === 'active').map(item => <option key={item.id} value={item.code}>{item.name} · {item.code}</option>)}</select><FieldError s={s} field="departmentCode" /></label><div className="form-row"><label>工号<input value={person.jobNumber} onChange={event => setPerson({
          ...person,
          jobNumber: event.target.value
        })} maxLength={64} /><small>作为文本保留前导零</small></label><label>联系邮箱<input type="email" value={person.email} onChange={event => setPerson({
          ...person,
          email: event.target.value
        })} maxLength={254} /><small>不是密码找回渠道</small></label></div><p className="helper">{person.id ? "账号保持稳定；主部门变更不迁移历史记录。" : "默认普通员工。创建后为待设置密码，凭据由详情页独立交付。"}</p>{person.id && person.departmentCode !== savedPerson?.departmentCode && <div className="note warning"><strong>调岗影响预览</strong><p>{savedPerson?.departmentCode || '未分配'} → {person.departmentCode || '未分配'}；有效模型：{selectors.effectiveModels(s,person.id).ids.join('、') || '无'} → {selectors.effectiveModels({...s,users:s.users.map(user => user.id === person.id ? {...user,departmentCode:person.departmentCode} : user)},person.id).ids.join('、') || '无'}。独立管理范围保持不变，历史请求和费用不迁移。</p></div>}{person.id && <label>变更原因<input value={reason} onChange={event => setReason(event.target.value)} /><FieldError s={s} field="reason" /></label>}<button className="primary">{person.id ? "保存人员变更" : "创建员工"}</button></form></section></EditDialog>}
 {importOpen && <EditDialog title="批量导入组织与员工" onClose={() => {setImportOpen(false);setFile(null);setParseError("");}} dirty={importDirty} result={s.lastResult} wide><Result s={s}/><section className="panel" aria-label="批量导入向导"><p className="helper">先导入部门，再导入员工。隔离原型容量：1 MiB、1000 行；任意错误整批零写入。仅接受真实 XLSX，编号按文本保留前导零。</p><div className="form-row"><label>模板类型<select value={kind} onChange={event => {
        setKind(event.target.value);
        setFile(null);
        setParseError('');
      }}><option value="departments">部门</option><option value="people">员工</option></select></label><label>导入模式<select value={mode} onChange={event => setMode(event.target.value)}><option value="create">新增</option><option value="update">更新</option></select></label></div><div className="actions"><button onClick={() => downloadTemplate(kind)}>下载 {kind === 'people' ? '员工' : '部门'} XLSX 模板</button><span className="helper">更新时空选填项保留旧值；清空在单条编辑完成。</span></div><label>选择 .xlsx 文件<input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={event => {
      setFile(event.target.files?.[0] || null);
      setParseError('');
    }} /></label>{file && <p className="helper">{file.name} · {file.size} 字节</p>}<button className="primary" disabled={parsing || !file} onClick={() => validateFile()}>{parsing ? '正在全量校验…' : '全量校验并预览'}</button>{parseError && <p className="error" role="alert">{parseError}</p>}
 {preview && <><h3>批次预览 {preview.batchId || preview.id}</h3><p className="helper">快照 v{preview.version || preview.revision} · {preview.fileName} · 新增 {preview.counts?.create ?? previewRows().filter(row => row.action === '新增').length}，更新 {preview.counts?.update ?? previewRows().filter(row => row.action === '更新').length}，错误 {preview.counts?.error ?? previewRows().filter(row => row.errors?.length).length}</p><div className="table-wrap"><table><thead><tr><th>行号</th><th>动作</th><th>对象 / 前后值</th><th>校验</th></tr></thead><tbody>{previewRows().map((row, index) => <tr key={row.rowNumber || row.row || index}><td>{row.rowNumber || row.row || index + 2}</td><td>{row.action || mode}</td><td><strong>{row.login || row.code || row.data?.login || row.data?.code || row.objectId}</strong><small className="block">{JSON.stringify(row.after || row.data || row.input || row)}</small></td><td>{row.errors?.length ? <span className="field-error">{row.errors.map(error => typeof error === 'string' ? error : error.message).join('；')}</span> : <Badge value="passed">可提交</Badge>}</td></tr>)}</tbody></table></div>{preview.errors?.length > 0 && <p className="error">{preview.errors.map(error => typeof error === 'string' ? error : `第 ${error.row || error.rowNumber || '?'} 行：${error.message}`).join('；')}</p>}<div className="actions"><button className="primary" disabled={preview.valid === false || !!preview.errors?.length || parsing} onClick={() => dispatch({
        type: 'COMMIT_IMPORT',
        batchId: preview.batchId || preview.id
      })}>确认整体提交</button><button onClick={() => dispatch({
        type: 'QUERY_OPERATION',
        operationId: preview.batchId || preview.id
      })}>查询原批次结果</button><button onClick={() => downloadText(JSON.stringify({
        fileName: preview.fileName,
        errors: preview.errors,
        rows: previewRows().map(row => ({
          row: row.rowNumber || row.row,
          errors: row.errors
        }))
      }, null, 2), 'import-errors.json')}>下载不含凭据的错误报告</button></div><p className="helper">并发变化或预览过期须重新校验；查询和再次提交沿用同一批次，不重复建号。</p></>}
 {!!s.importBatches?.length && <div className="note">最近批次：{s.importBatches.map(batch => <p key={batch.id || batch.batchId}>{batch.id || batch.batchId} · {batch.status === 'committed' ? '已提交' : batch.status || '等待提交'} · {batch.rows?.length || batch.count || batch.createdCount || batch.results?.length || 0} 个对象</p>)}</div>}
 <details className="demo-controls"><summary>演示控制 · 真实 XLSX 样本</summary><div className="actions">{(kind === 'people' ? ['people-valid', 'people-duplicate', 'people-missing-department'] : ['departments-valid', 'departments-cycle']).map(name => <button key={name} disabled={parsing} onClick={() => sample(name)}>加载并校验 {name}.xlsx</button>)}<button onClick={() => dispatch({
        type: 'ADVANCE_TIME',
        milliseconds: 31 * 60000
      })}>推进预览到期</button></div></details>
 </section></EditDialog>}
 </div></>;
}

function PersonPage({s,dispatch,navigate,role,selectedId,onDirtyChange}) {
 const id = selectedId || s.selectedUserId || s.client.userId;
 const user = s.users.find(item => item.id === id), canAccess = selectors.canAccessUser(s,id);
 const [tab,setTab] = useState('profile'), [draft,setDraft] = useState(null), [reason,setReason] = useState(''), [confirmLogin,setConfirmLogin] = useState(''), [disableTarget,setDisableTarget] = useState(null);
 const write = role === 'enterpriseAdmin';
 const dirty = !!draft && !!user && (['name','departmentCode','jobNumber','email','role'].some(key => draft[key] !== user[key]) || JSON.stringify(draft.managementScopes) !== JSON.stringify(user.managementScopes));
 useNavigationDirty(onDirtyChange,dirty);
 useEffect(() => {if(user) setDraft({...user,managementScopes:[...(user.managementScopes || [])]});setReason('');setConfirmLogin('');}, [id]);
 if(!user || !canAccess) return <div className="page-content"><div className="panel"><h2>人员不可访问</h2><p>对象不存在或超出当前管理授权范围。</p><button onClick={() => navigate('A02')}>返回人员列表</button></div></div>;
 if(!draft) return <div className="empty">正在读取人员资料。</div>;
 const models = selectors.effectiveModels(s,id), budget = selectors.budgetFor(s,id), departments = allowedDepartments(s,role);
 const tabs = [['profile','基础资料'],['roles','角色与管理范围'],['effective','有效模型与预算'],['usage','模型使用统计'],...(write ? [['history','管理操作历史']] : [])];
 const proposedState = {...s,users:s.users.map(item => item.id === id ? {...item,...draft} : item)};
 const proposedModels = selectors.effectiveModels(proposedState,id);
 return <><Heading title={user.name}><Badge value={user.status}/><Badge>v{user.version}</Badge><button onClick={() => navigate('A02')}>返回人员列表</button></Heading><div className="page-content"><Result s={s}/><Tabs tabs={tabs} current={tab} onChange={setTab}/>
 {disableTarget && <DisableAccountDialog s={s} target={disableTarget} dispatch={dispatch} onClose={() => setDisableTarget(null)} onDirtyChange={onDirtyChange}/>}
 {['profile','roles'].includes(tab) && <EditSurface title={tab === "profile" ? "编辑员工" : "编辑角色与管理范围"} enabled={write} trigger={tab === "profile" ? "编辑员工" : "编辑角色与管理范围"} dirty={dirty || !!reason} result={s.lastResult} onReset={() => {setDraft({...user,managementScopes:[...(user.managementScopes || [])]});setReason("");}} summary={<dl><dt>账号 / 姓名</dt><dd>{user.login} · {user.name}</dd><dt>主部门</dt><dd>{departments.find(item => item.code === user.departmentCode)?.name || "未分配"}</dd><dt>角色</dt><dd>{roleNames[user.role]}</dd><dt>管理范围</dt><dd>{user.managementScopes?.join("、") || "未设置"}</dd></dl>}><Result s={s}/><section className="panel"><form onSubmit={event => {
    event.preventDefault();
    dispatch({
      type: 'UPDATE_USER',
      ...draft,
      id,
      reason,
      version: draft.version
    });
  }}>{tab === 'profile' ? <><div className="form-row"><label>登录账号<input value={user.login} disabled /></label><label>姓名<input disabled={!write} value={draft.name} onChange={event => setDraft({
            ...draft,
            name: event.target.value
          })} /><FieldError s={s} field="name" /></label></div><label>主部门<select disabled={!write} value={draft.departmentCode || ""} onChange={event => setDraft({
          ...draft,
          departmentCode: event.target.value
        })}>{!draft.departmentCode && <option value="">未分配</option>}{departments.filter(item => item.status === 'active' || item.code === user.departmentCode).map(item => <option key={item.id} value={item.code}>{item.name} · {item.code}</option>)}</select></label><div className="form-row"><label>工号<input disabled={!write} value={draft.jobNumber || ''} onChange={event => setDraft({
            ...draft,
            jobNumber: event.target.value
          })} /></label><label>联系邮箱<input disabled={!write} type="email" value={draft.email || ''} onChange={event => setDraft({
            ...draft,
            email: event.target.value
          })} /></label></div>{draft.departmentCode !== user.departmentCode && <div className="note warning"><h3>调岗影响预览</h3><p>{user.departmentCode} → {draft.departmentCode}；有效模型 {models.ids.join('、') || '无'} → {proposedModels.ids.join('、') || '无'}。</p><p>独立管理范围 {user.managementScopes?.join('、') || '未设置'} 保持不变。既有请求、费用和事件仍按发生时部门及祖先快照查询，历史不迁移。</p></div>}</> : <><label>固定角色<select disabled={!write} value={draft.role} onChange={event => setDraft({
          ...draft,
          role: event.target.value
        })}>{Object.entries(roleNames).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>{draft.role === 'departmentAdmin' && <fieldset><legend>独立管理范围（必选，包含下级）</legend>{departments.map(item => <label className="check-label" key={item.id}><input type="checkbox" disabled={!write} checked={draft.managementScopes.includes(item.code)} onChange={event => setDraft({
            ...draft,
            managementScopes: event.target.checked ? [...draft.managementScopes, item.code] : draft.managementScopes.filter(code => code !== item.code)
          })} />{item.name} · {item.code}</label>)}<FieldError s={s} field="managementScopes" /></fieldset>}<div className="note">主部门、负责人和管理授权分别维护。最后可用企业管理员受到降级与禁用保护。</div></>}
 {write && <><label>变更原因<input value={reason} onChange={event => setReason(event.target.value)} /><FieldError s={s} field="reason" /></label><div className="actions"><button className="primary">保存人员变更</button><button type="button" onClick={() => setDraft({
          ...user,
          managementScopes: [...(user.managementScopes || [])]
        })}>重新读取 v{user.version}</button></div>{draft.version !== user.version && <div className="note warning">读取版本 v{draft.version}，当前对象 v{user.version}。本次输入已保留，请核对后重新读取，不自动合并角色或范围。</div>}</>}
 </form></section></EditSurface>}
 {tab === 'effective' && <><section className="panel"><h2>有效模型</h2><p>{models.ids.join('、') || '当前无获准模型'}</p><div className="table-wrap"><table><thead><tr><th>约束层</th><th>输入 / 继承</th><th>来源</th></tr></thead><tbody>{(models.layers || []).map((layer,index) => <tr key={index}><td>{layer.scope || layer.label || layer.id}</td><td>{layer.models === null ? '继承' : (layer.models || layer.ids || []).join('、') || '显式空集合'}</td><td>{layer.objectId || layer.source || '当前授权版本'}</td></tr>)}</tbody></table></div><p className="helper">{models.reason || '全部显式层取交集，拒绝优先。'} · 截至 {time(s.now)}</p>{write && <button onClick={() => navigate('A04',id)}>调整模型授权</button>}</section><section className="panel"><h2>有效预算 · P1 / CNY</h2><div className="table-wrap"><table><thead><tr><th>约束层</th><th>上限</th><th>已结算</th><th>有效预留</th><th>其中待核对</th><th>可用</th></tr></thead><tbody>{budget.rows.map(item => <tr key={item.id}><td>{item.scope} · {item.objectId}</td><td>{money(item.limit)}</td><td>{money(item.settled)}</td><td>{money(item.reserved)}</td><td>{money(item.pending)}</td><td>{money(item.limit-item.settled-item.reserved)}</td></tr>)}</tbody></table></div>{write && <button onClick={() => navigate('A05',id)}>调整预算</button>}</section></>}
 <div hidden={tab !== 'usage'}><PersonUsageStats key={id} s={s} user={user} active={tab === 'usage'} role={role}/></div>
 {tab === 'history' && write && <section className="panel"><h2>管理操作历史</h2><div className="table-wrap"><table><thead><tr><th>时间 / 编号</th><th>操作者</th><th>动作</th><th>脱敏变更 / 原因</th><th>结果</th></tr></thead><tbody>{s.managementLogs.filter(item => item.objectId === id).slice().sort((a,b) => b.time-a.time).map(item => <tr key={item.id}><td>{time(item.time)}<small className="block">{item.id}</small></td><td>{item.actorId}</td><td>{item.action}</td><td>{typeof item.changes === 'string' ? item.changes : JSON.stringify(item.changes || {})}<small className="block">{item.reason}</small></td><td>{item.result}</td></tr>)}</tbody></table></div></section>}
 {write && tab !== "usage" && <div className="split-layout"><section className="panel"><h2>凭据交付与密码恢复</h2><p className="helper">{user.status === 'pendingPassword' ? '初始凭据 72 小时有效。' : '已启用账号用一次性重置码，30 分钟有效。'} 新生成使旧凭据失效；普通页面只显示交付事实。</p><dl><dt>交付状态</dt><dd>{user.credential?.delivered ? '已一次交付，不可再次查看' : '尚未领取'}</dd><dt>凭据版本</dt><dd>v{user.credential?.version || 0}</dd><dt>截止时间</dt><dd>{time(user.credential?.expiresAt)}</dd></dl><div className="actions"><button disabled={user.status === 'disabled'} onClick={() => dispatch({type:'REGENERATE_CREDENTIAL',id,reason:reason || '管理员受控密码恢复'})}>{user.status === 'pendingPassword' ? '生成新初始凭据' : '生成一次性重置码'}</button><button disabled={user.status === 'disabled' || user.credential?.delivered} onClick={() => dispatch({type:'DELIVER_CREDENTIAL',id})}>受控一次交付</button><button onClick={() => dispatch({type:'QUERY_OPERATION',operationId:s.lastResult?.operationId || s.lastResult?.objectId})}>查询原生成操作</button></div>{user.status === 'disabled' && <div className="note warning">账号已禁用。密码恢复不能启用账号或恢复旧会话。</div>}</section><EditSurface title="账号状态操作" onOpen={user.status !== "disabled" ? () => setDisableTarget({...user}) : undefined} trigger={user.status === "disabled" ? "重新启用账号" : "禁用账号"} result={s.lastResult} dirty={!!reason || !!confirmLogin} onReset={() => {setReason("");setConfirmLogin("");}} summary={<><h2>账号状态</h2><p>{statusNames[user.status]} · 账号 {user.login}</p></>}><Result s={s}/><section className="panel"><label>操作原因<input value={reason} onChange={event => setReason(event.target.value)}/></label>{user.status !== 'disabled' && <label>确认账号<input value={confirmLogin} onChange={event => setConfirmLogin(event.target.value)} placeholder={`输入 ${user.login}`}/></label>}<div className="actions">{user.status === 'disabled' ? <button className="primary" onClick={() => dispatch({type:'ENABLE_USER',id,reason,version:user.version})}>重新启用账号</button> : <button className="danger" onClick={() => dispatch({type:'DISABLE_USER',id,reason,confirmLogin})}>确认禁用账号</button>}</div><p className="helper">禁用后拒绝新授权；在途执行分别显示取消中、停止或未知。重新启用不恢复旧会话与旧确认。</p>{s.tasks.filter(task => task.userId === id).map(task => <p key={task.id}>{task.id} · <Badge value={task.status}>{({cancelling:'取消中',unknown:'停止结果未知',cancelled:'已确认停止'})[task.status] || task.status}</Badge></p>)}</section></EditSurface></div>}
 </div></>;
}

function ModelsPage({s,dispatch,navigate,selectedId,onDirtyChange}) {
 const [modelEditorOpen,setModelEditorOpen] = useState(false);
 const [tab,setTab] = useState(selectedId ? 'grants' : 'models'), [search,setSearch] = useState(''), [providerFilter,setProviderFilter] = useState('all'), [modelId,setModelId] = useState('MODEL-A');
 const [providerDraft,setProviderDraft] = useState(null), [key,setKey] = useState(''), [modelDraft,setModelDraft] = useState(null), [reason,setReason] = useState('');
  const [grantScope,setGrantScope] = useState(selectedId ? 'user' : 'department'), [grantObject,setGrantObject] = useState(selectedId || s.departments[0]?.code || ''), [inherit,setInherit] = useState(true), [grantModels,setGrantModels] = useState([]), [grantVersion,setGrantVersion] = useState(s.grants.version);
 const model = s.models.find(item => item.id === modelId);
 const currentProvider = providerDraft && s.providers.find(item => item.id === providerDraft.id);
 const currentGrant = grantScope === 'enterprise' ? s.grants.enterprise : grantScope === 'department' ? s.grants.departments[grantObject] : s.grants.users[grantObject];
 const modelDirty = !!modelDraft && ['id','name','providerId','contextLimit','maxOutput','priceVersion'].some(field => String(modelDraft[field] || '') !== String(model?.[field] || ''));
 const providerDirty = !!providerDraft && ['name','protocol','address'].some(field => (providerDraft[field] || '') !== (currentProvider?.[field] || ''));
 const grantDirty = JSON.stringify(inherit && grantScope !== 'enterprise' ? null : grantModels) !== JSON.stringify(currentGrant ?? null);
 useNavigationDirty(onDirtyChange,tab === 'models' ? modelDirty : tab === 'providers' ? providerDirty || !!key : grantDirty);
 useEffect(() => {if(model) setModelDraft({...model});}, [modelId]);
 const grantUser = grantScope === 'user' ? grantObject : s.users.find(item => item.departmentCode === grantObject)?.id || s.client.userId;
 const effective = selectors.effectiveModels(s,grantUser);
 const canEnable = model?.checks === 'passed' && model?.priceVersion !== 'PRICE-BAD' && !!model?.priceVersion;
 function readGrant() {
  const current = grantScope === 'enterprise' ? s.grants.enterprise : grantScope === 'department' ? s.grants.departments[grantObject] : s.grants.users[grantObject];
  setInherit(current == null);setGrantModels(current || []);setGrantVersion(s.grants.version);
 }
 useEffect(readGrant,[grantScope,grantObject]);
 return <><Heading title="模型与 Provider"/><div className="page-content"><Result s={s}/><Tabs tabs={ [['models','模型目录'],['providers','Provider'],['grants','授权']]} current={tab} onChange={setTab}/>
 {tab === 'models' && <><div className="toolbar"><label>搜索模型名称或 ID<input value={search} onChange={event => setSearch(event.target.value)}/></label><label>Provider<select value={providerFilter} onChange={event => setProviderFilter(event.target.value)}><option value="all">全部 Provider</option>{s.providers.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><button onClick={() => {setModelEditorOpen(true);setModelId('');setModelDraft({id:'',name:'',providerId:s.providers[0]?.id || '',contextLimit:'',maxOutput:'',priceVersion:''});}}>新建模型草稿</button></div><section className="panel"><div className="table-wrap"><table><thead><tr><th>企业模型</th><th>Provider</th><th>映射 / 计价版本</th><th>配置状态</th><th>兼容检查</th><th>默认</th></tr></thead><tbody>{s.models.filter(item => (providerFilter === 'all' || item.providerId === providerFilter) && `${item.id} ${item.name}`.toLowerCase().includes(search.toLowerCase())).map(item => <tr key={item.id}><td><button className="plain table-link" onClick={() => {setModelEditorOpen(true);setModelId(item.id);setModelDraft({...item});}}>{item.name}<small className="block">{item.id}</small></button></td><td>{item.providerId}</td><td>{item.mappingVersion} / {item.priceVersion || '计价未知'}</td><td><Badge value={item.status}/></td><td><Badge value={item.checks}/></td><td>{item.default ? '企业默认' : '—'}</td></tr>)}</tbody></table></div></section>
 {modelDraft && modelEditorOpen && <EditDialog title={model ? "编辑企业模型" : "新建模型草稿"} onClose={() => {setModelEditorOpen(false);setModelDraft(model ? {...model} : null);}} dirty={model ? modelDirty : undefined} result={s.lastResult}><Result s={s}/><section className="panel"><div className="status-strip"><span>配置：{statusNames[model?.status] || '草稿'}</span><span>服务：{model?.checks === 'passed' ? '模拟检查通过' : '无可信探针，未知'}</span><span>授权：按各层交集</span></div><form onSubmit={event => {
    event.preventDefault();
    dispatch({
      type: 'SAVE_MODEL',
      ...modelDraft,
      contextLimit: Number(modelDraft.contextLimit),
      maxOutput: Number(modelDraft.maxOutput),
      version: modelDraft.version
    });
  }}><div className="form-row"><label>企业模型 ID<input value={modelDraft.id} disabled={!!model} onChange={event => setModelDraft({
          ...modelDraft,
          id: event.target.value
        })} /></label><label>显示名<input value={modelDraft.name} onChange={event => setModelDraft({
          ...modelDraft,
          name: event.target.value
        })} /></label></div><div className="form-row"><label>Provider<select value={modelDraft.providerId} onChange={event => setModelDraft({
          ...modelDraft,
          providerId: event.target.value
        })}><option value="">请选择</option>{s.providers.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label>计价版本<select value={modelDraft.priceVersion} onChange={event => setModelDraft({
          ...modelDraft,
          priceVersion: event.target.value
        })}><option value="">未配置</option><option value="PRICE-1">PRICE-1 · 测试计价与上界完整</option><option value="PRICE-BAD">PRICE-BAD · 缓存 / 推理上界缺失</option></select></label></div><div className="form-row"><label>上下文 token<input type="number" min="1" value={modelDraft.contextLimit} onChange={event => setModelDraft({
          ...modelDraft,
          contextLimit: event.target.value
        })} /></label><label>最大输出 token<input type="number" min="1" value={modelDraft.maxOutput} onChange={event => setModelDraft({
          ...modelDraft,
          maxOutput: event.target.value
        })} /><FieldError s={s} field="maxOutput" /></label></div><p className="helper">最大输出不得超过上下文。别名 / 路由变化生成新映射并重验；已使用计价版本不原地改写。</p><button className="primary">保存模型草稿</button></form>{model && <><h3>必要检查报告</h3><div className="table-wrap"><table><thead><tr><th>检查</th><th>结果</th><th>依据</th></tr></thead><tbody>{['连接与协议', '中文输入输出', '工具调用', '多轮上下文', '流式响应', '计费上界'].map((label, index) => <tr key={label}><td>{label}</td><td><Badge value={index === 5 && model.priceVersion === 'PRICE-BAD' ? 'failed' : model.checks} /></td><td>{index === 5 && model.priceVersion === 'PRICE-BAD' ? '缺少缓存 / 推理上界' : model.checks === 'passed' ? `合成检查报告 · ${model.mappingVersion}` : '尚无完整可信结果'}</td></tr>)}</tbody></table></div><label>启停 / 默认模型变更原因<input value={reason} onChange={event => setReason(event.target.value)} /></label><div className="actions"><button onClick={() => dispatch({
        type: 'CHECK_MODEL',
        id: model.id
      })}>执行必要检查</button>{model.status === 'enabled' ? <button className="danger" onClick={() => dispatch({
        type: 'DISABLE_MODEL',
        id: model.id,
        reason
      })}>停用模型</button> : <button className="primary" disabled={!canEnable} onClick={() => dispatch({
        type: 'ENABLE_MODEL',
        id: model.id,
        reason
      })}>启用模型</button>}<button disabled={model.status !== 'enabled' || !canEnable} onClick={() => dispatch({
        type: 'SET_DEFAULT_MODEL',
        id: model.id,
        reason
      })}>设为企业默认</button></div>{!canEnable && <div className="note warning">启用受阻：兼容检查未完整通过或计价上界不完整。连接成功不能代替全部必要检查。</div>}<p className="helper">在途请求保持原模型与价格归属。停用默认模型不会静默切换到另一模型。</p><details className="demo-controls"><summary>演示控制 · 检查服务</summary><div className="actions"><button onClick={() => dispatch({
          type: 'CHECK_MODEL',
          id: model.id,
          pass: true
        })}>完整检查通过样本</button><button onClick={() => dispatch({
          type: 'CHECK_MODEL',
          id: model.id,
          pass: false
        })}>检查失败样本</button></div></details></>}
 </section></EditDialog>}</>}
 {tab === 'providers' && <><section className="panel"><div className="section-title"><h2>Provider</h2><button onClick={() => {setProviderDraft({id:'',name:'',protocol:'responses',address:'',version:undefined});setKey('');}}>新建 Provider 草稿</button></div><div className="table-wrap"><table><thead><tr><th>名称</th><th>协议</th><th>地址</th><th>凭据状态</th><th>配置版本</th></tr></thead><tbody>{s.providers.map(item => <tr key={item.id}><td><button className="plain table-link" onClick={() => {setProviderDraft({...item});setKey('');}}>{item.name}</button></td><td>{item.protocol}</td><td>{item.address}</td><td>{item.credentialConfigured ? `已配置 · ${item.credentialMask || '••••'}` : '未配置'}</td><td>v{item.version}</td></tr>)}</tbody></table></div></section>{providerDraft && <EditDialog title={currentProvider ? "编辑 Provider" : "新建 Provider 草稿"} onClose={() => {setProviderDraft(null);setKey("");}} dirty={currentProvider ? providerDirty || !!key : undefined} result={s.lastResult}><Result s={s}/><section className="panel"><form onSubmit={event => {
    event.preventDefault();
    dispatch({
      type: 'SAVE_PROVIDER',
      ...providerDraft,
      key
    });
    setKey('');
  }}><div className="form-row"><label>名称<input value={providerDraft.name} onChange={event => setProviderDraft({
          ...providerDraft,
          name: event.target.value
        })} /><FieldError s={s} field="name" /></label><label>已支持协议<select value={providerDraft.protocol} onChange={event => setProviderDraft({
          ...providerDraft,
          protocol: event.target.value
        })}><option value="responses">Responses · 合成兼容样本</option><option value="chat-completions">Chat Completions · 合成兼容样本</option></select></label></div><label>服务地址<input value={providerDraft.address} onChange={event => setProviderDraft({
        ...providerDraft,
        address: event.target.value
      })} placeholder="https://provider.demo.invalid" /><FieldError s={s} field="address" /></label><label>{providerDraft.credentialConfigured ? '替换 API Key（留空保持旧凭据）' : '受控 API Key 输入'}<input type="password" value={key} autoComplete="off" onChange={event => setKey(event.target.value)} /></label><p className="helper">提交后立即清空本次输入。再次打开只见已配置状态和脱敏标识；不返回已保存 Key 或完整敏感 headers。合成服务地址不连接公网。</p><div className="actions"><button className="primary">保存 Provider 草稿</button></div></form></section></EditDialog>}</>}
 {tab === 'grants' && <EditSurface title="编辑模型授权" trigger="编辑模型授权" dirty={grantDirty || !!reason} result={s.lastResult} onReset={() => {readGrant();setReason("");}} summary={<><h2>模型授权</h2><p className="helper">授权版本 v{s.grants.version} · 当前对象 {grantObject}</p><p>有效模型：{effective.ids.join("、") || "无获准模型"}</p></>}><Result s={s}/><section className="panel"><div className="form-row"><label>授权层<select value={grantScope} onChange={event => {
        setGrantScope(event.target.value);
        setGrantObject(event.target.value === 'enterprise' ? 'DEMO' : event.target.value === 'department' ? s.departments[0]?.code || '' : s.client.userId);
      }}><option value="enterprise">企业</option><option value="department">部门</option><option value="user">用户</option></select></label><label>授权对象<select value={grantObject} onChange={event => setGrantObject(event.target.value)}>{grantScope === 'enterprise' ? <option value="DEMO">示例企业 DEMO</option> : grantScope === 'department' ? s.departments.map(item => <option key={item.id} value={item.code}>{item.name} · {item.code}</option>) : s.users.map(item => <option key={item.id} value={item.id}>{item.name} · {item.login}</option>)}</select></label></div>{grantScope !== 'enterprise' && <label className="check-label"><input type="checkbox" checked={inherit} onChange={event => setInherit(event.target.checked)} />未配置，继承上层授权</label>}<fieldset disabled={inherit && grantScope !== 'enterprise'}><legend>显式允许模型（全不选表示无权限）</legend>{s.models.map(item => <label key={item.id} className="check-label"><input type="checkbox" checked={grantModels.includes(item.id)} onChange={event => setGrantModels(event.target.checked ? [...grantModels, item.id] : grantModels.filter(id => id !== item.id))} />{item.name} · {item.id}</label>)}</fieldset><div className="note"><strong>当前有效结果：{effective.ids.join('、') || '无获准模型'}</strong><p>{effective.reason || '企业启用集合为上界，祖先部门、主部门和用户全部显式层取交集，拒绝优先。'}</p><p>DA 上层仅允许 MODEL-A，为其用户显式授权 MODEL-B 会被拒绝。默认模型失权后员工主动重选。</p></div><label>变更原因<input value={reason} onChange={event => setReason(event.target.value)} /></label><div className="actions"><button className="primary" onClick={() => dispatch({
      type: 'SAVE_GRANT',
      scope: grantScope,
      objectId: grantObject,
      models: inherit && grantScope !== 'enterprise' ? null : grantModels,
      version: grantVersion,
      reason
    })}>保存授权 v{grantVersion}</button><button onClick={readGrant}>重新读取当前 v{s.grants.version}</button></div>{grantVersion !== s.grants.version && <div className="note warning">当前授权版本 v{s.grants.version}，本次读取 v{grantVersion}。输入保留，请核对差异后重新读取。</div>}<details className="demo-controls"><summary>演示控制 · 并发版本</summary><button onClick={() => dispatch({
      type: 'SAVE_GRANT',
      scope: grantScope,
      objectId: grantObject,
      models: grantScope === 'enterprise' ? [...s.grants.enterprise] : null,
      version: s.grants.version,
      reason: '另一管理员基于当前版本提交'
    })}>另一窗口保存同版本</button></details></section></EditSurface>}
 </div></>;
}

function UsagePage({s,dispatch,navigate,role,selectedId,filters,setFilters,onDirtyChange}) {
 const [tab,setTab] = useState(selectedId === 'U1' ? 'pending' : selectedId && s.users.some(item => item.id === selectedId) ? 'budgets' : 'usage');
 const [editing,setEditing] = useState(null), [limit,setLimit] = useState(''), [reason,setReason] = useState(''), [attemptId,setAttemptId] = useState(selectedId === 'U1' ? 'U1' : null), [cost,setCost] = useState('3'), [evidence,setEvidence] = useState(''), [operationId,setOperationId] = useState(`ADJ-${crypto.randomUUID()}`), [exportRows,setExportRows] = useState(null);
 const write = role === 'enterpriseAdmin', budget = selectors.budgetFor(s,selectedId && s.users.some(item => item.id === selectedId) ? selectedId : s.client.userId,filters.period);
 const requests = selectors.visibleRequests(s).filter(request => withinDate(request.createdAt,s.now,filters.date) && (filters.department === 'all' || descendants(s,filters.department).has(request.departmentCode)) && (filters.user === 'all' || request.userId === filters.user) && (filters.model === 'all' || request.modelId === filters.model) && (filters.result === 'all' || request.status === filters.result));
 const visibleUserIds = new Set(selectors.visibleUsers(s).map(item => item.id));
 const attempts = s.attempts.filter(item => write || visibleUserIds.has(item.userId));
 const selectedAttempt = attempts.find(item => item.id === attemptId);
 useNavigationDirty(onDirtyChange,!!editing && Number(limit) !== s.budget.find(item => item.id === editing.id)?.limit || !!evidence && selectedAttempt?.status === 'unknown');
 const unknown = attempts.filter(item => item.status === 'unknown');
 const tabs = [['usage','用量统计'],['budgets','预算'],['pending','待核对'],...(write ? [['exports','导出任务']] : [])];
 useEffect(() => {if(selectedId === 'U1') {setTab('pending');setAttemptId('U1');} else if(selectedId && s.users.some(item => item.id === selectedId)) setTab('budgets');}, [selectedId]);
 useEffect(() => {if(s.lastResult?.download) downloadText(s.lastResult.download, s.lastResult.fileName || 'usage.csv','text/csv;charset=utf-8');}, [s.lastResult]);
 return <><Heading title="费用与预算"><Badge>{filters.period} · CNY</Badge><button onClick={() => navigate('A01')}>返回概览并保留条件</button></Heading><div className="page-content"><Result s={s}/><ScopeFilters {...{s,role,filters,setFilters}}/><Tabs tabs={tabs} current={tab} onChange={setTab}/><div className="metric-grid"><Metric label="已结算" value={money(budget.settled)} detail="账本已确认费用"/><Metric label="有效预留" value={money(budget.reserved)} detail={`其中待核对 ${money(budget.pending)}`}/><Metric label="总占用" value={money(budget.settled+budget.reserved)} detail="待核对不再重复相加"/><Metric label="可用额度" value={money(budget.available)} detail="最受限适用预算层"/></div>
 {tab === 'usage' && <section className="panel"><div className="toolbar"><label>用户<select value={filters.user} onChange={event => setFilters({...filters,user:event.target.value})}><option value="all">全部获准用户</option>{selectors.visibleUsers(s).map(item => <option key={item.id} value={item.id}>{item.name} · {item.id}</option>)}</select></label><label>模型<select value={filters.model} onChange={event => setFilters({...filters,model:event.target.value})}><option value="all">全部模型</option>{s.models.map(item => <option key={item.id} value={item.id}>{item.id}</option>)}</select></label><label>结果<select value={filters.result} onChange={event => setFilters({...filters,result:event.target.value})}><option value="all">全部结果</option>{['completed','failed','cancelled','unknown','rejected'].map(id => <option key={id} value={id}>{statusNames[id]}</option>)}</select></label></div><div className="table-wrap"><table><thead><tr><th>请求 / attempts</th><th>员工 / 发生时部门</th><th>模型 / 价格</th><th>结果</th><th>已结 / 预留 / 待核对</th><th>开始时间</th></tr></thead><tbody>{requests.map(request => {const rows = attempts.filter(item => request.attemptIds.includes(item.id));return <tr key={request.id}><td><details><summary>{request.id} · {request.attemptIds.length} 次</summary>{rows.map(item => <p key={item.id}>{item.id} · {statusNames[item.status] || item.status}<button className="plain" onClick={() => {setAttemptId(item.id);setTab('pending');}}>核对 attempt</button></p>)}</details></td><td>{request.userId} · {request.departmentCode}<small className="block">历史归属不因调岗迁移</small></td><td>{request.modelId}<small className="block">{request.priceVersion}</small></td><td><Badge value={request.status}/></td><td>{money(rows.reduce((sum,item) => sum+(item.cost || 0),0))} / {money(rows.filter(item => ['unknown','reserved','running'].includes(item.status)).reduce((sum,item) => sum+item.reservation,0))} / {money(rows.filter(item => item.status === 'unknown').reduce((sum,item) => sum+item.reservation,0))}</td><td>{time(request.createdAt)}</td></tr>;})}</tbody></table>{!requests.length && <div className="empty"><strong>当前筛选无请求</strong><p>无统计数据不释放未决账本。</p><button onClick={() => setFilters({...filters,user:'all',model:'all',result:'all',department:'all'})}>清空筛选</button></div>}</div><p className="helper">快照截至 {time(s.now)}。未知 usage 单列，不以 0 token 或免费代替；逻辑请求与重试 attempt 不混计。</p>{write && <button onClick={() => setTab('exports')}>按此筛选生成 CSV</button>}</section>}
 {tab === 'budgets' && <><section className="panel"><div className="toolbar"><label>预算周期<select value={filters.period} onChange={event => setFilters({...filters,period:event.target.value})}><option value="P1">P1 · 2026-10</option><option value="P2">P2 · 下一自然月</option></select></label><span className="helper">自然月 · Asia/Shanghai · 单币种 CNY</span></div><div className="table-wrap"><table><thead><tr><th>对象 / 版本</th><th>上限</th><th>已结算</th><th>有效预留</th><th>其中待核对</th><th>可用</th>{write && <th>操作</th>}</tr></thead><tbody>{budget.rows.map(item => <tr key={item.id}><td>{item.scope} · {item.objectId}<small className="block">v{item.version} · {item.period}</small></td><td>{money(item.limit)}</td><td>{money(item.settled)}</td><td>{money(item.reserved)}</td><td>{money(item.pending)}</td><td>{money(item.limit-item.settled-item.reserved)}</td>{write && <td><button onClick={() => {setEditing({...item});setLimit(String(item.limit));setReason('');}}>调整上限</button></td>}</tr>)}</tbody></table>{!budget.rows.length && <div className="empty">此周期没有适用预算，无法开始新请求；旧周期未决占用仍在原账本。</div>}</div></section>{editing && write && <EditDialog title="调整预算" onClose={() => {setEditing(null);setReason("");}} dirty={Number(limit) !== editing.limit || !!reason} result={s.lastResult}><Result s={s}/><section className="panel"><dl><dt>对象 / 周期</dt><dd>{editing.objectId} · {editing.period} · {editing.currency}</dd><dt>原上限</dt><dd>{money(editing.limit)}</dd><dt>当前占用</dt><dd>{money(editing.settled)} 已结算 + {money(editing.reserved)} 有效预留 = {money(editing.settled + editing.reserved)}</dd><dt>最低允许值</dt><dd>{money(editing.settled + editing.reserved)}</dd></dl><form onSubmit={event => {
    event.preventDefault();
    dispatch({
      type: 'ADJUST_BUDGET',
      id: editing.id,
      limit: Number(limit),
      reason,
      version: editing.version
    });
  }}><label>新上限（CNY，最多两位小数）<input type="number" min="0" step="0.01" value={limit} onChange={event => setLimit(event.target.value)} /><FieldError s={s} field="limit" /></label><label>变更原因<input value={reason} onChange={event => setReason(event.target.value)} /><FieldError s={s} field="reason" /></label><p className="helper">提交会重新核对所有适用层与版本。预算生效后，员工须主动重试；任务不会自动执行。</p><div className="actions"><button className="primary">确认调整</button><button type="button" onClick={() => {
        const current = s.budget.find(item => item.id === editing.id);
        setEditing({
          ...current
        });
      }}>重新读取占用和版本</button></div></form></section></EditDialog>}</>}
 {tab === 'pending' && <><section className="panel"><h2>待核对 attempts</h2><div className="table-wrap"><table><thead><tr><th>attempt / request</th><th>员工 / 周期</th><th>原预留</th><th>状态</th><th>操作</th></tr></thead><tbody>{unknown.map(item => <tr key={item.id}><td>{item.id}<small className="block">{item.requestId}</small></td><td>{item.userId} · {item.period}</td><td>{money(item.reservation)}</td><td><Badge value={item.status}/></td><td><button onClick={() => {setAttemptId(item.id);setOperationId(`ADJ-${crypto.randomUUID()}`);}}>打开核对详情</button></td></tr>)}</tbody></table>{!unknown.length && <p className="helper">当前无未解决的待核对 attempt。</p>}</div></section>{selectedAttempt && <section className="panel"><h2>attempt {selectedAttempt.id}</h2><dl><dt>请求 / 原归属</dt><dd>{selectedAttempt.requestId} · {selectedAttempt.userId} · {selectedAttempt.departmentCode} · {selectedAttempt.period}</dd><dt>计价版本</dt><dd>{selectedAttempt.priceVersion}</dd><dt>原预留</dt><dd>{money(selectedAttempt.reservation)}</dd><dt>当前状态</dt><dd><Badge value={selectedAttempt.status}/></dd><dt>现有调整</dt><dd>{selectedAttempt.adjustments?.length ? selectedAttempt.adjustments.map(item => <p key={item.id || item.operationId}>{item.id || item.operationId} · 费用 {money(item.cost)} · 依据 {item.evidence}</p>) : '尚无可靠证据；预留继续占用'}</dd></dl>{write && <EditSurface title="记录费用核对" trigger="记录费用核对" dirty={!!evidence || !!reason || Number(cost) !== 3} result={s.lastResult} onReset={() => {setEvidence("");setReason("");setCost("3");setOperationId(`ADJ-${crypto.randomUUID()}`);}} summary={<p className="helper">凭可靠证据核对当前 attempt，未知费用不会自动释放。</p>}><Result s={s}/><form onSubmit={event => {event.preventDefault();dispatch({type:'RECONCILE_ATTEMPT',id:selectedAttempt.id,cost:Number(cost),evidence,reason,operationId});}}><div className="form-row"><label>可核定最终费用（0 表示按证据全部释放）<input type="number" min="0" step="0.01" value={cost} onChange={event => setCost(event.target.value)}/></label><label>可靠证据引用<input value={evidence} onChange={event => setEvidence(event.target.value)} placeholder="如 EVIDENCE-U1-USAGE-3"/><FieldError s={s} field="evidence"/></label></div><label>核对原因<input value={reason} onChange={event => setReason(event.target.value)}/></label><div className="note"><strong>调整预览</strong><p>已结算增加 {money(cost)}；有效预留减少 {money(selectedAttempt.reservation)}；净释放 {money(selectedAttempt.reservation-Number(cost))}。</p><p>证据不足保持原占用。超过原预留转异常核对，本表不越界追加。各适用层使用同一调整号：{operationId}。</p></div><div className="actions"><button className="primary">按证据结算 / 释放</button><button type="button" onClick={() => dispatch({type:'QUERY_OPERATION',operationId})}>查询原调整</button></div></form></EditSurface>}{!write && <div className="note">部门管理员仅查看获准用量，无法执行账本核对。</div>}<p className="helper">跨期、正文到期与统计到期都不自动释放本 attempt。重复提交和迟到同一 usage 只核对现有调整，不二次扣费。</p></section>}</>}
 {tab === 'exports' && write && <section className="panel"><h2>CSV 导出任务</h2><p className="helper">沿用当前日期、范围、用户、模型和结果；仅统计字段，不含正文或密钥。最多 10000 行，超限拒绝整份导出，24 小时过期。</p><dl><dt>当前筛选</dt><dd>{JSON.stringify(filters)}</dd><dt>数据截至</dt><dd>{time(s.now)}</dd></dl><button className="primary" onClick={() => dispatch({type:'EXPORT_USAGE',filters:{...filters,...(exportRows ? {rowCount:exportRows} : {})}})}>生成同快照 CSV</button><div className="table-wrap"><table><thead><tr><th>任务 / 快照</th><th>行数</th><th>状态</th><th>截止</th><th>操作</th></tr></thead><tbody>{(s.exports || []).map(item => <tr key={item.id}><td>{item.id}<small className="block">{item.snapshotId}</small></td><td>{item.rows}</td><td><Badge value={item.status}/></td><td>{time(item.expiresAt)}</td><td><button disabled={item.status !== 'ready' || s.now >= item.expiresAt} onClick={() => dispatch({type:'DOWNLOAD_EXPORT',id:item.id})}>重新验权并下载</button></td></tr>)}</tbody></table></div><details className="demo-controls"><summary>演示控制 · 导出容量与有效期</summary><div className="actions"><button onClick={() => setExportRows(10001)}>模拟当前筛选 10001 行</button><button onClick={() => setExportRows(21)}>缩小范围为 21 行</button><button onClick={() => setExportRows(null)}>恢复真实演示请求数</button><button onClick={() => dispatch({type:'ADVANCE_TIME',milliseconds:24*3600000})}>推进 24 小时</button></div><p>当前导出样本行数：{exportRows || '依实际快照'}；此注入不改变业务账本。</p></details></section>}
 </div></>;
}
