import React, {useReducer, useState, useEffect, useCallback} from 'react';
import {enterpriseInitial, enterpriseReducer} from './enterprise-model.mjs';
import {FoundationPages} from './FoundationPages.jsx';
import {GovernancePages} from './GovernancePages.jsx';
import {OperationsPages} from './OperationsPages.jsx';
import {EmployeePages} from './EmployeePages.jsx';
import {BusinessNavigation} from './BusinessNavigation.jsx';
import {PageHeader} from './PageHeader.jsx';
import './enterprise.css';

const groups=[
 {name:'企业基础',pages:[['A01','首页概览'],['A02','组织人员'],['A03','人员详情']]},
 {name:'模型与资源',pages:[['A04','模型与 Provider'],['A05','费用预算与统计']]},
 {name:'Agent 与能力',pages:[['A06','企业能力'],['A07','制品版本与扫描'],['A12','Runtime 与设备']]},
 {name:'治理与安全',pages:[['A08','治理策略'],['A10','事件与处置'],['A11','网关内容审查']]},
 {name:'任务与质量',pages:[['A09','任务追踪与 SLO']]},
 {name:'客户端与运维',pages:[['A12','Runtime 与设备'],['A13','自检与交付诊断']]},
 {name:'系统设置',directPage:'A14',pages:[['A14','系统设置']]}
];
const employeePages=[['E01','新建任务'],['E05','我的用量与模型'],['E06','企业能力'],['E07','设置与运行环境']];
const departmentPages=new Set(['A01','A02','A03','A05']);
function readRoute(){
 const match=window.location.hash.match(/^#((?:A\d\d|E\d\d|scope))(?:\/(.*))?$/);
 return match?{page:match[1],selectedId:match[2]?decodeURIComponent(match[2]):undefined}:{page:'A01'};
}
const labelFor=status=>({preparing:'准备中',running:'执行中',waiting:'等待确认',paused:'已暂停',completed:'已完成',failed:'失败',cancelling:'取消中',cancelled:'已停止',unknown:'待核对'})[status]||status;

export default function EnterpriseApp(){
 const [s,rawDispatch]=useReducer(enterpriseReducer,'onboarding',enterpriseInitial);
 const [route,setRoute]=useState(readRoute),[group,setGroup]=useState(()=>groups.findIndex(g=>g.pages.some(p=>p[0]===readRoute().page))),[notice,setNotice]=useState(null),[search,setSearch]=useState(''),[navigationDirty,setNavigationDirty]=useState(false),[pendingNavigation,setPendingNavigation]=useState(null);
 const dispatch=useCallback(a=>rawDispatch(a),[]);
 const performNavigation=useCallback((page,selectedId,afterAction,groupIndex)=>{
  setNavigationDirty(false);
  const hash='#'+page+(selectedId?'/'+encodeURIComponent(selectedId):'');
  if(window.location.hash!==hash)window.location.hash=hash;
  setRoute({page,selectedId});
  const nextGroup=groups.findIndex(g=>g.pages.some(p=>p[0]===page));
  if(groupIndex!==undefined)setGroup(groupIndex);
  else if(nextGroup!==-1)setGroup(previous=>groups[previous]?.pages.some(p=>p[0]===page)?previous:nextGroup);
  if(afterAction)dispatch(afterAction);
  return true;
 },[dispatch]);
 const navigate=useCallback((page,selectedId,afterAction,groupIndex)=>{
  if(navigationDirty){setPendingNavigation({page,selectedId,afterAction,groupIndex});return false}
  return performNavigation(page,selectedId,afterAction,groupIndex);
 },[navigationDirty,performNavigation]);
 useEffect(()=>{const onHash=()=>{const next=readRoute();if(navigationDirty&&(next.page!==route.page||next.selectedId!==route.selectedId)){setPendingNavigation(next);window.history.replaceState(null,'','#'+route.page+(route.selectedId?'/'+encodeURIComponent(route.selectedId):''));return}setRoute(next);const gi=groups.findIndex(g=>g.pages.some(p=>p[0]===next.page));if(gi!==-1)setGroup(previous=>groups[previous]?.pages.some(p=>p[0]===next.page)?previous:gi)};window.addEventListener('hashchange',onHash);return()=>window.removeEventListener('hashchange',onHash)},[navigationDirty,route]);
 useEffect(()=>{let previous=Date.now();const timer=setInterval(()=>{const current=Date.now();dispatch({type:'ADVANCE_TIME',milliseconds:current-previous});previous=current},1000);return()=>clearInterval(timer)},[dispatch]);
 useEffect(()=>{window.scrollTo({top:0,left:0})},[route.page]);
 useEffect(()=>{if(!s.lastResult?.message){setNotice(null);return}setNotice(s.lastResult);const t=setTimeout(()=>setNotice(null),6000);return()=>clearTimeout(t)},[s.lastResult]);
 useEffect(()=>{if(!s.operations?.lastResult?.message){setNotice(null);return}setNotice(s.operations.lastResult);const t=setTimeout(()=>setNotice(null),6000);return()=>clearTimeout(t)},[s.operations?.lastResult]);
 const role=s.role, employee=role==='employee';
 const switchRole=r=>navigate(r==='employee'?(s.client.session==='active'?'E01':'E00'):'A01',undefined,{type:'SET_ROLE',role:r});
 const reset=(mode,page)=>{navigate(page,undefined,{type:mode==='onboarding'?'RESET_ONBOARDING':'RESET_READY'});setSearch('')};
 const navigationGroups=groups.map((g,index)=>({...g,index,pages:g.pages.filter(([page])=>page!=='A03'&&(role!=='departmentAdmin'||departmentPages.has(page)))})).filter(g=>g.pages.length);
 const user=s.users.find(u=>u.id===s.client.userId);
 const props={page:route.page,s,dispatch,navigate,role,selectedId:route.selectedId,onDirtyChange:setNavigationDirty};
 const tasks=s.tasks.filter(t=>t.userId===s.client.userId&&(`${t.title||''} ${t.id}`).toLowerCase().includes(search.toLowerCase()));
 const forbidden=role==='departmentAdmin'&&route.page.startsWith('A')&&!departmentPages.has(route.page)&&route.page!=='A00';
 let body;
 if(route.page==='scope')body=<main className="scope"><PageHeader title="原型范围"/><div className="panel"><h2>本轮可操作流程</h2><p>F03：开通账号、交付临时凭据、首次改密、授权模型和首次任务。F04：预算占用、限制、调整与未知费用核对。F05：策略校验与发布、加载失败阻断、独立决定和结果、取消与处置。</p><p>能力制品、正文审查、Runtime 和恢复也提供交互状态，供页面合同走查。上传读取真实 XLSX / ZIP；业务服务、扫描、网关、执行、账本和停止回执使用合成数据。</p></div><div className="note">刷新会重置内存数据。此原型不连接身份服务、真实模型网关或 Codex app server，不构成生产集成验收。企业管理端只呈现脱敏任务元数据，正文审查仅展示合成网关记录。</div><div className="actions"><button className="primary" onClick={()=>reset('onboarding','A01')}>体验企业首次开通</button><button onClick={()=>reset('ready','A05')}>体验预算与待核对</button><button onClick={()=>reset('ready','A08')}>体验治理闭环</button></div></main>;
 else if(forbidden)body=<main className="scope"><h1>无权访问该页面</h1><p>部门管理员仅可查看授权范围内的人员、用量和概览。</p><button onClick={()=>navigate('A01')}>返回概览</button></main>;
 else if(route.page.startsWith('E'))body=<EmployeePages key={route.page+'/'+(route.selectedId||'')} {...props}/>;
 else if(['A00','A01','A02','A03','A04','A05'].includes(route.page))body=<FoundationPages {...props}/>;
 else if(['A08','A09','A10','A11'].includes(route.page))body=<GovernancePages key={route.page+'/'+(route.selectedId||'')} {...props}/>;
 else body=<OperationsPages key={route.page+'/'+(route.selectedId||'')} {...props}/>;

 return <div className="app enterprise-prototype">
  <div className="demo-bar"><span>v1.0 交互原型 · 合成数据 · 刷新重置</span><div className="role-control" aria-label="演示控制"><button aria-pressed={role==='enterpriseAdmin'} onClick={()=>switchRole('enterpriseAdmin')}>企业管理员</button><button aria-pressed={role==='departmentAdmin'} onClick={()=>switchRole('departmentAdmin')}>部门管理员</button><button aria-pressed={employee} onClick={()=>switchRole('employee')}>员工桌面端</button><details className="flow-picker"><summary>演示流程</summary><div><button onClick={()=>reset('onboarding','A01')}>F03 · 首次开通</button><button onClick={()=>reset('ready','A05')}>F04 · 预算闭环</button><button onClick={()=>reset('ready','A08')}>F05 · 治理闭环</button></div></details></div></div>
  <header className="topbar"><button className="brand" onClick={()=>navigate(employee?'E01':'A01')} aria-label="dasCowork 首页"><span className="wordmark"><img src="/assets/wordmark.png" alt="dasCowork"/></span></button><span className="brand-label">{employee?'工作台':'企业管理'}</span><span className="enterprise">示例企业</span>{employee?<nav aria-label="业务导航"><span className="muted">让目标变成可交付的结果</span></nav>:<BusinessNavigation key={role} groups={navigationGroups} activeGroup={group} currentPage={route.page} onNavigate={(page,index)=>navigate(page,undefined,undefined,index)}/>}<button className="plain" onClick={()=>navigate('scope')}>原型范围</button><span className="account">{employee?(user?.name||'未登录'):role==='departmentAdmin'?'陈睿 · 部门管理员':'周宁 · 管理员'}</span></header>
  {notice&&<div role={notice.ok?'status':'alert'} aria-live="polite" className={'toast '+(notice.ok?'':'toast-error')}>{notice.message}</div>}
  {pendingNavigation&&<div className="modal-backdrop"><section role="dialog" aria-modal="true" aria-labelledby="leave-title" className="modal" onKeyDown={e=>{if(e.key==='Escape')setPendingNavigation(null);if(e.key==='Tab'){const buttons=e.currentTarget.querySelectorAll('button');if(e.shiftKey&&document.activeElement===buttons[0]){e.preventDefault();buttons[buttons.length-1].focus()}else if(!e.shiftKey&&document.activeElement===buttons[buttons.length-1]){e.preventDefault();buttons[0].focus()}}}}><h2 id="leave-title">保留当前修改？</h2><p>这页有尚未保存的输入。继续编辑可保留输入，放弃后进入所选页面。</p><div className="actions"><button className="primary" autoFocus onClick={()=>setPendingNavigation(null)}>继续编辑</button><button className="danger" onClick={()=>{const next=pendingNavigation;setPendingNavigation(null);performNavigation(next.page,next.selectedId,next.afterAction,next.groupIndex)}}>放弃修改并离开</button></div></section></div>}
  {employee&&route.page!=='scope'?<div className="employee-shell"><aside className="sidebar"><button className="primary full" onClick={()=>navigate('E01')}>新建任务</button>{employeePages.slice(1).map(([page,name])=><button key={page} className={'nav-item '+(route.page===page?'selected':'')} onClick={()=>navigate(page)}>{name}</button>)}<h3 className="list-heading">最近任务</h3><label className="search-label">搜索我的任务<input placeholder="任务名称或编号" value={search} onChange={e=>setSearch(e.target.value)}/></label><div className="task-list">{tasks.length?tasks.map(t=><button key={t.id} className={'task-link '+(route.selectedId===t.id?'selected':'')} onClick={()=>{dispatch({type:'SELECT_TASK',id:t.id});navigate('E02',t.id)}}><strong>{t.title||'任务 '+t.id}</strong><span className={'badge '+(t.status==='completed'?'green':['waiting','unknown','cancelling'].includes(t.status)?'amber':t.status==='failed'?'red':'')}>{labelFor(t.status)}</span><small>{t.id} · 第 {t.generation} 轮</small></button>):<div className="empty"><strong>{search?'没有匹配任务':'还没有任务'}</strong><p>{search?'调整搜索条件。':'完成接入后，从具体目标开始。'}</p></div>}</div><div className="sidebar-bottom"><span className={'badge '+(s.client.policyStatus==='loaded'?'green':'amber')}>{s.client.policyStatus==='loaded'?'企业策略已加载':'企业策略未就绪'}</span><p>{s.client.policyVersion||'等待策略版本'} · 模拟执行环境</p></div></aside><main className="employee-main">{body}</main></div>:body}
 </div>;
}
