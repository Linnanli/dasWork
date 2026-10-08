import { report } from './demo-report.mjs';
import { operationsInitial, operationsReducer, capabilitySnapshot } from './operations-model.mjs';

// Browser-only synthetic product prototype. No identity, Provider, AGT or filesystem integration.
export const BASE_TIME = Date.parse('2026-10-05T10:00:00+08:00');
export const taskLabels = { preparing:'准备中', running:'执行中', waiting:'等待确认', paused:'暂停待恢复', completed:'本轮完成', failed:'执行失败', cancelling:'取消中', cancelled:'已取消', unknown:'结果未知' };
const active = task => ['preparing','running','waiting','paused','cancelling'].includes(task.status);
const blocking = task => ['cancelling','unknown'].includes(task.status);
const unique = values => [...new Set(values)];
const clone = value => structuredClone(value);
const reason = action => String(action.reason || '').trim();
const clean = value => String(value ?? '').trim();
const result = (s, ok, message, extra={}) => { const r={ok,message,...extra}; return {...s,lastResult:r,feedback:r}; };
const log = (s, action, objectId, note, changes={}, outcome='成功') => ({...s,managementLogs:[{id:`LOG-${s.managementLogs.length+1}`,time:s.now,actorId:s.actorId,action,objectId,reason:note,result:outcome,changes},...s.managementLogs]});
const success = (s, message, objectId, action, note, changes={}) => {
 const next=action?log(s,action,objectId,note,changes):s;
 return result(next,true,message,{objectId,...(action?{operationId:next.managementLogs[0].id}:{})});
};
const fail = (s, message, fieldErrors) => result(s,false,message,fieldErrors?{fieldErrors}:{});
const mutate = (s, patch) => ({...s,...patch,revision:s.revision+1});
const versionMatches = (object, action) => action.version===undefined || Number(action.version)===object.version;
const person = (id,name,departmentCode,role='employee',status='active') => ({id,login:id,name,departmentCode,jobNumber:'',email:'',role,managementScopes:role==='departmentAdmin'?['DA']:[],status,credential:{delivered:false,expiresAt:null,version:1,kind:status==='pendingPassword'?'initial':null,consumed:false},version:1});
const department = (code,name,parentCode=null,historyCount=0) => ({id:code,code,name,parentCode,status:'active',version:1,historyCount});
const budgetRow = (id,scope,objectId,limit,ready) => ({id,scope,objectId,period:'P1',currency:'CNY',limit,settled:ready?10:0,reserved:ready?20:0,pending:ready?5:0,version:1});
const defaultRules = () => [
 {id:'READ-WORKSPACE',action:'read',resource:'workspace',decision:'ALLOW',reason:'获准演示目录只读'},
 {id:'WRITE-NEW',action:'write',resource:'workspace',decision:'ALLOW',reason:'获准演示目录中创建新的独立产物'},
 {id:'OVERWRITE-REPORT',action:'write',resource:'report',decision:'CONFIRM',confirmationScope:'operation',confirmationTtl:300,reason:'覆盖既有 report.md 须单操作确认'},
 {id:'OUTSIDE-DENY',action:'read',resource:'outside',decision:'DENY',reason:'工作区外读取不在授权范围'},
 {id:'EXPORT-DENY',action:'export',resource:'*',decision:'DENY',reason:'未授权出口禁止外发'}
];
const limits = () => ({total:10,concurrency:2,duration:600,failures:3,cooldown:60,probeConcurrency:1});
const ruleId = r => r.id || r.ruleId;
const rank = {ALLOW:1,WARN:2,CONFIRM:3,DENY:4};
export function evaluatePolicy(rules, input) {
 const matches=rules.filter(r=>(r.action==='*'||r.action===input.action)&&(r.resource==='*'||r.resource===input.resource)).sort((a,b)=>String(ruleId(a)).localeCompare(String(ruleId(b))));
 if(!matches.length)return {decision:'DENY',actual:'DENY',matchedRules:[],reason:'未知动作或资源；失败关闭',reasons:['未知动作或资源；失败关闭']};
 if(matches.some(r=>!rank[r.decision]))return {decision:'DENY',actual:'DENY',matchedRules:matches.map(ruleId),reason:'裁决判断失败，执行前拒绝',reasons:['裁决判断失败，执行前拒绝']};
 const decision=matches.reduce((best,r)=>rank[r.decision]>rank[best]?r.decision:best,'ALLOW');
 const winners=matches.filter(r=>r.decision===decision), reasons=unique(winners.map(r=>r.reason));
 const ttl=decision==='CONFIRM'?Math.min(...winners.map(r=>r.confirmationTtl??300)):null;
 return {decision,actual:decision,matchedRules:matches.map(ruleId),reason:reasons.join('；'),reasons,confirmationTtl:ttl};
}
const policyInputs = [
 {id:'ALLOW',name:'授权目录读取',input:{action:'read',resource:'workspace'},expected:'ALLOW'},
 {id:'CONFIRM',name:'覆盖 report.md',input:{action:'write',resource:'report'},expected:'CONFIRM'},
 {id:'DENY',name:'工作区外读取',input:{action:'read',resource:'outside'},expected:'DENY'}
];
const mergeFixtures = [
 {id:'MERGE-DENY',name:'允许与拒绝正常合并',expected:'DENY',rules:[{id:'ALLOW',decision:'ALLOW',reason:'获准读取'},{id:'DENY',decision:'DENY',reason:'工作区外禁止读取'}]},
 {id:'MERGE-CONFIRM',name:'允许与确认正常合并',expected:'CONFIRM',rules:[{id:'ALLOW',decision:'ALLOW',reason:'目录内写入'},{id:'CONFIRM',decision:'CONFIRM',reason:'覆盖须确认',confirmationTtl:120}]},
 {id:'MERGE-WARN',name:'允许与警告正常合并',expected:'WARN',rules:[{id:'ALLOW',decision:'ALLOW',reason:'获准读取'},{id:'WARN',decision:'WARN',reason:'内部数据注意用途'}]},
 {id:'MERGE-REASONS',name:'同等级理由均保留',expected:'DENY',rules:[{id:'DENY-A',decision:'DENY',reason:'禁止外部读取'},{id:'DENY-B',decision:'DENY',reason:'出口未授权'}]}
];
function policyCases(s) {
 return [...policyInputs.map(c=>{const r=evaluatePolicy(s.policies.draft.rules,c.input);return {...c,...r,passed:r.decision===c.expected};}),...mergeFixtures.map(c=>{const input={action:'read',resource:'workspace'},r=evaluatePolicy(c.rules.map(x=>({...x,...input})),input);return {id:c.id,name:c.name,input,expected:c.expected,...r,passed:r.decision===c.expected,fixture:true};})];
}
function policyErrors(draft) {
 const errors=[], ids=new Set();
 for(const r of draft.rules){
  const id=ruleId(r);if(!id||ids.has(id))errors.push({ruleId:id,field:'id',code:'DUPLICATE_RULE_ID',message:'规则编号缺失或重复'});ids.add(id);
  if(!rank[r.decision])errors.push({ruleId:id,field:'decision',code:'UNSUPPORTED_DECISION',message:'不支持该裁决'});
  if(!['read','write','export','*'].includes(r.action)||!['workspace','report','outside','*'].includes(r.resource))errors.push({ruleId:id,field:'action',code:'UNSUPPORTED_COMBINATION',message:'动作或资源入口尚未支持'});
  if(!clean(r.reason))errors.push({ruleId:id,field:'reason',code:'MISSING_REASON',message:'规则理由必填'});
  if(r.decision==='CONFIRM'&&r.confirmationScope&&r.confirmationScope!=='operation')errors.push({ruleId:id,field:'confirmationScope',code:'INVALID_CONFIRMATION_SCOPE',message:'确认只能绑定单操作'});
  if(r.decision==='CONFIRM'&&(!Number.isInteger(r.confirmationTtl??300)||(r.confirmationTtl??300)<15||(r.confirmationTtl??300)>300))errors.push({ruleId:id,field:'confirmationTtl',code:'INVALID_CONFIRMATION_TTL',message:'确认时效须为15–300秒'});
  if(r.referenceMissing||r.referenceRevoked)errors.push({ruleId:id,field:'reference',code:'INVALID_REFERENCE',message:'必要引用缺失或已撤回'});
 }
 const l=draft.limits;
 for(const key of ['total','concurrency','duration','failures','cooldown','probeConcurrency'])if(!Number.isInteger(Number(l[key]))||Number(l[key])<=0)errors.push({field:key,code:'INVALID_LIMIT',message:`${key}须为正整数`});
 if(Number(l.concurrency)>Number(l.total)||Number(l.probeConcurrency)>Number(l.concurrency))errors.push({field:'concurrency',code:'INVALID_LIMIT',message:'并发不能超过总量，探测并发不能超过并发'});
 if(draft.mergeMode&&draft.mergeMode!=='strict'||draft.mergeStrategy&&draft.mergeStrategy!=='strict')errors.push({field:'mergeStrategy',code:'UNSUPPORTED_COMBINATION',message:'只支持固定拒绝优先合并，禁止按排序取首条'});
 if(draft.scope!=='enterprise')errors.push({field:'scope',code:'UNSUPPORTED_SCOPE',message:'此原型仅支持企业策略范围'});
 if(draft.confirmationSeconds<15||draft.confirmationSeconds>300)errors.push({field:'confirmationSeconds',code:'INVALID_CONFIRMATION_TTL',message:'确认时效须为15–300秒'});
 if(!['gateway','governance','runtime'].includes(draft.dependency)||!Number.isInteger(Number(draft.failureWindow))||Number(draft.failureWindow)<=0)errors.push({field:'dependency',code:'UNSUPPORTED_COMBINATION',message:'依赖或故障窗口不合法'});
 if(draft.probeMode!=='adminVerification')errors.push({field:'probeMode',code:'UNSUPPORTED_COMBINATION',message:'只支持管理员受控探测'});
 return errors;
}
function reviewPart(integrity='COMPLETE',archiveStatus='ARCHIVED',content='公开合成网关记录',missingReason=null) {
 const hasReadableContent=['COMPLETE','PARTIAL'].includes(integrity);
 return {integrity,archiveStatus,content:hasReadableContent?content:null,hasReadableContent,missingReason,capturedThrough:0};
}
function seedReviews(now) {
 return [
 ['REV-F','COMPLETE','ARCHIVED'],['REV-P','PARTIAL','ARCHIVED'],['REV-Q','COMPLETE','PENDING'],['REV-A','COMPLETE','PENDING'],['REV-S','SAVE_FAILED',null],['REV-U','NOT_SAVED',null],['REV-X','EXPIRED','ARCHIVED'],['REV-N','COMPLETE','ARCHIVED']
 ].map(([id,integrity,archiveStatus],i)=>({id,requestId:`REQ-SEED-${i+1}`,attemptId:`ATT-SEED-${i+1}`,taskId:id==='REV-N'?null:'TASK-M9',userId:'user01',departmentCode:'DA',modelId:'MODEL-A',request:reviewPart(id==='REV-P'?'COMPLETE':integrity,archiveStatus,'公开合成请求：请概括公开数字，不含本地文件内容。'),response:{...reviewPart(integrity,archiveStatus,id==='REV-P'?'公开合成响应片段（流式已中断）':'公开合成响应：已接收并返回概括。',integrity==='PARTIAL'?'流式中断，仅保存部分响应':!['COMPLETE','PARTIAL'].includes(integrity)?'此状态无可读正文':null),...(id==='REV-A'?{archiveError:'主存储归档失败，可靠暂存仍可读'}:{})},receivedAt:now-60000*(i+1),collectedAt:now,expiresAt:integrity==='EXPIRED'?now-1:now+30*86400000}));
}
function seedStats(now) {
 const states=['completed','completed','failed','cancelled','unknown','rejected'];
 const requests=states.map((status,i)=>({id:`REQ-SEED-${i+1}`,taskId:i===4?'TASK-M9':null,userId:'user01',departmentCode:'DA',departmentSnapshot:['DA'],modelId:'MODEL-A',priceVersion:'PRICE-1',period:'P1',status,attemptIds:i===5?[]:[i===4?'U1':`ATT-SEED-${i+1}`],createdAt:now-60000*(6-i)}));
 requests[0].attemptIds.push('ATT-SEED-RETRY');
 const attempts=requests.flatMap((r,i)=>r.attemptIds.map(id=>({id,requestId:r.id,taskId:r.taskId,userId:r.userId,departmentCode:'DA',modelId:'MODEL-A',priceVersion:'PRICE-1',period:'P1',status:id==='ATT-SEED-RETRY'?'failed':r.status,reservation:id==='U1'?5:0,cost:id==='U1'?null:id==='ATT-SEED-1'?4:id==='ATT-SEED-2'?6:0,budgetIds:['BUD-ENTERPRISE','BUD-DA','BUD-user01'],evidence:null,adjustments:[],createdAt:r.createdAt})));
 return {requests,attempts};
}
export function enterpriseInitial(mode='onboarding') {
 const ready=mode==='ready',now=BASE_TIME;
 const departments=ready?[department('DA','产品部'),department('DA1','产品研究组','DA'),department('DB','测试部'),department('DC','历史部门',null,4)]:[department('DB','测试部'),department('DC','历史部门',null,4)];
 const users=[person('admin01','周宁',null,'enterpriseAdmin'),person('admin02','陈默',null,'enterpriseAdmin'),...(ready?[person('dept01','部门管理员','DA','departmentAdmin'),person('user01','林晓','DA'),person('user02','测试员工乙','DB'),...Array.from({length:21},(_,i)=>person(`test${String(i+1).padStart(4,'0')}`,`合成员工 ${i+1}`,'DA1'))]:[])];
 const draft={name:'企业受管执行策略',baseVersion:'POL-12',rules:defaultRules(),limits:limits(),revision:1,description:'公开合成演示策略',scope:'enterprise',template:'resource',confirmationSeconds:300,dependency:'gateway',failureWindow:60,probeMode:'adminVerification',mergeStrategy:'strict'};
 const seed=ready?seedStats(now):{requests:[],attempts:[]};
 const s={mode,now,revision:1,next:1,role:'enterpriseAdmin',actorId:'admin01',departments,users,providers:[{id:'PROVIDER-DEMO',name:'合成演示 Provider',protocol:'responses',address:'https://provider.demo.invalid',credentialConfigured:ready,credentialMask:ready?'已配置 · 演示凭据':null,version:1,status:ready?'enabled':'draft'}],models:[{id:'MODEL-A',name:'企业通用模型 A',providerId:'PROVIDER-DEMO',mappingVersion:'V1',priceVersion:'PRICE-1',status:ready?'enabled':'draft',checks:ready?'passed':'untested',contextLimit:8000,maxOutput:1000,default:ready,version:1},{id:'MODEL-B',name:'企业通用模型 B',providerId:'PROVIDER-DEMO',mappingVersion:'V1',priceVersion:'PRICE-1',status:ready?'enabled':'draft',checks:ready?'passed':'untested',contextLimit:8000,maxOutput:1000,default:false,version:1}],grants:{version:1,enterprise:['MODEL-A','MODEL-B'],departments:ready?{DA:['MODEL-A'],DB:['MODEL-B']}:{},users:{}},budget:[budgetRow('BUD-ENTERPRISE','enterprise','DEMO',100,ready),...(ready?[budgetRow('BUD-DA','department','DA',60,true),budgetRow('BUD-user01','user','user01',40,true)]:[])],policies:{draft,validation:null,versions:[{...clone(draft),id:'POL-12',publishedAt:now-86400000}],targetVersion:'POL-12',publishOperations:[],clientLoads:[{id:'DEV-1',userId:'user01',targetVersion:'POL-12',currentVersion:'POL-12',status:'loaded',reason:null,updatedAt:now},{id:'DEV-2',userId:'user02',targetVersion:'POL-12',currentVersion:'POL-12',status:'loaded',reason:null,updatedAt:now}]},client:{userId:'user01',session:'none',modelId:null,catalog:[],catalogVersion:0,policyVersion:'POL-12',policyStatus:'loaded',policyError:null,workspace:'演示工作区',lastRefreshedAt:null},adminSession:{userId:'admin01',status:'active',failedAttempts:0,blockedUntil:0},tasks:[],...seed,events:[],reviews:ready?seedReviews(now):[],incidents:[],managementLogs:[],exports:[],importPreview:null,importBatches:[],selectedTaskId:null,selectedUserId:ready?'user01':null,pageStatus:{},reviewCapacity:true,circuit:{failures:0,openedUntil:0},slo:{config:{metric:'successRate',scope:'enterprise',ownerId:'admin01',target:99,window:300,minSamples:10,freshness:60,alertWindows:2,recoveryWindows:2},enabled:false,version:1,sampleCount:0,age:0,rate:null,status:'disabled',history:[]},operations:operationsInitial(),lastResult:null,feedback:null};
 if(ready){
  const task={id:'TASK-M9',userId:'user01',departmentCode:'DA',departmentSnapshot:['DA'],generation:1,thread:'TH-M9',turn:'TURN-M9-G1',status:'unknown',stage:'write',goal:'合成样本',title:'合成样本',modelId:'MODEL-A',priceVersion:'PRICE-1',policyVersion:'POL-12',requestId:'REQ-SEED-5',attemptId:'U1',events:[],dirty:false,artifact:null,confirmation:null,scenario:'normal',artifactId:null,artifactDigest:null,operationId:'OP-1',sourceGap:[3],isFixture:true};
  for(const [sequence,action,decision,eventResult] of [[1,'授权目录读取','ALLOW','成功'],[2,'开始受管操作','ALLOW','执行中'],[4,'停止确认超时','ALLOW','结果未知']]){
   const e={id:`EV-M9-${sequence}`,taskId:task.id,generation:1,operationId:'OP-1',requestId:task.requestId,attemptId:'U1',userId:'user01',departmentCode:'DA',action,decision,result:eventResult,note:'合成追踪样本，采集序号缺3',policyVersion:'POL-12',time:now,source:'prototype',sequence,collectionStatus:'partial'};task.events.push(e);s.events.push(e);
  }
  s.tasks=[task];s.events.push({id:'EV-UNLINKED',taskId:null,generation:null,operationId:null,requestId:null,attemptId:null,userId:'user01',departmentCode:'DA',action:'历史未关联事件',decision:'ALLOW',result:'未知',note:'缺少可信关联，不按近似时间推断',policyVersion:'POL-12',time:now-120000,source:'prototype',sequence:1,collectionStatus:'unlinked'});
  s.incidents=[{eventId:'EV-M9-4',taskId:'TASK-M9',status:'open',history:[],ownerId:'admin01'}];
 }
 return s;
}
const user = (s,id=s.client.userId) => s.users.find(x=>x.id===id);
const dept = (s,code) => s.departments.find(x=>x.code===code);
function ancestors(s,code) {const output=[],seen=new Set();while(code&&!seen.has(code)){seen.add(code);output.unshift(code);code=dept(s,code)?.parentCode;}return output;}
function inScope(s,departmentCode,snapshot) {
 if(s.role==='enterpriseAdmin')return true;
 if(s.role==='employee')return false;
 const actor=user(s,s.actorId),chain=snapshot||ancestors(s,departmentCode);
 return actor?.managementScopes.some(code=>chain.includes(code))||false;
}
function effectiveModels(s,userId=s.client.userId) {
 const u=user(s,userId);if(!u)return {ids:[],models:[],layers:[],reason:'账号尚未开通'};
 const layers=[{scope:'enterprise',name:'企业',ids:s.grants.enterprise}];
 for(const code of ancestors(s,u.departmentCode))if(s.grants.departments[code]!==undefined&&s.grants.departments[code]!==null)layers.push({scope:'department',objectId:code,name:dept(s,code)?.name||code,ids:s.grants.departments[code]});
 if(s.grants.users[userId]!==undefined&&s.grants.users[userId]!==null)layers.push({scope:'user',objectId:userId,name:u.name,ids:s.grants.users[userId]});
 const ids=s.models.filter(m=>m.status==='enabled'&&m.checks==='passed'&&layers.every(l=>l.ids.includes(m.id))).map(m=>m.id);
 return {ids,models:s.models.filter(m=>ids.includes(m.id)),layers,reason:ids.length?null:'全部显式层取交集后没有获准模型'};
}
function budgetFor(s,userId=s.client.userId,period='P1') {
 const u=user(s,userId),chain=u?ancestors(s,u.departmentCode):[];
 const rows=s.budget.filter(r=>r.period===period&&(r.scope==='enterprise'||r.scope==='user'&&r.objectId===userId||r.scope==='department'&&chain.includes(r.objectId)));
 const focus=rows.find(r=>r.scope==='user')||[...rows].reverse().find(r=>r.scope==='department')||rows[0];
 return {rows,available:rows.length?Math.min(...rows.map(r=>r.limit-r.settled-r.reserved)):0,settled:focus?.settled??0,reserved:focus?.reserved??0,pending:focus?.pending??0,limit:focus?.limit??0};
}
function canStart(s, options={}) {
 const reasons=[],u=user(s),modelId=options.modelId??s.client.modelId,workspace=options.workspace??s.client.workspace;
 if(!u)reasons.push('账号尚未开通');else if(u.status==='disabled')reasons.push('账号已禁用，新授权已拒绝');else if(u.status==='pendingPassword'||s.client.session==='restricted')reasons.push('首次改密尚未完成，无业务权限');else if(s.client.session!=='active')reasons.push('请重新登录以取得新会话');
 if(options.goal!==undefined&&!clean(options.goal))reasons.push('请填写任务目标');
 if(!modelId||!effectiveModels(s).ids.includes(modelId))reasons.push('当前模型未获授权，请主动刷新并重新选择');
 if(!s.reviewCapacity)reasons.push('网关正文可靠容量不足，拒绝新模型请求');
 if(s.circuit.openedUntil>s.now)reasons.push('模型网关依赖熔断中，请在冷却后受控核验');
 if(workspace&&s.tasks.some(t=>!t.isFixture&&t.userId===s.client.userId&&t.workspace===workspace&&blocking(t)))reasons.push('该工作区有取消中或未知操作，须先核对停止证据');
 const p=s.policies.versions.find(p=>p.id===s.client.policyVersion);
 if(!p)reasons.push('客户端必要策略尚未可信加载');
 if(s.client.policyStatus==='failed')reasons.push('必要策略加载失败，阻止新的受管执行；保留上次版本供核对');
 if(p&&s.tasks.filter(t=>!t.isFixture&&t.userId===s.client.userId&&active(t)).length>=p.limits.concurrency)reasons.push('任务并发达到当前策略限额');
 if(budgetFor(s).available<15)reasons.push('预算可用额度不足，本次上界预留15元');
 return {ok:reasons.length===0,reasons};
}
function reviewReadable(review,part='both',now=BASE_TIME) {
 if(!review||review.expiresAt<=now)return false;
 const parts=part==='both'?[review.request,review.response]:[review[part]];
 return parts.every(p=>p&&['COMPLETE','PARTIAL'].includes(p.integrity)&&p.hasReadableContent!==false&&Boolean(p.content));
}
function dispositionBlockers(s,eventId) {
 const e=s.events.find(e=>e.id===eventId),t=s.tasks.find(t=>t.id===e?.taskId),blockers=[];
 if(!e)blockers.push('事件不存在或无权访问');
 if(!t)blockers.push('缺少可信任务关联，不能猜测已停止');
 else{if(t.status==='cancelling')blockers.push('执行仍在取消中');if(t.status==='unknown')blockers.push('结果未知，缺少可信停止证据');if(active(t))blockers.push('相关执行尚未核清');if(!t.dirty)blockers.push('尚无新授权已拒绝或明确受限事实');}
 return unique(blockers);
}
export const selectors={
 user,department:dept,effectiveModels,budgetFor,canStart,policyCases,reviewReadable,dispositionBlockers,
 canAccessUser:(s,id)=>{const u=user(s,id);return Boolean(u&&(s.role==='employee'?id===s.client.userId:inScope(s,u.departmentCode)));},
 visibleUsers:s=>s.users.filter(u=>s.role==='employee'?u.id===s.client.userId:inScope(s,u.departmentCode)),
 task:(s,id=s.selectedTaskId)=>s.tasks.find(t=>t.id===id),taskEvents:(s,id=s.selectedTaskId)=>s.events.filter(e=>e.taskId===id),
 visibleTasks:s=>s.tasks.filter(t=>s.role==='employee'?t.userId===s.client.userId:inScope(s,t.departmentCode,t.departmentSnapshot)),
 visibleRequests:s=>s.requests.filter(r=>s.role==='employee'?r.userId===s.client.userId:inScope(s,r.departmentCode,r.departmentSnapshot)),
 visibleReviews:s=>s.role==='enterpriseAdmin'?s.reviews:[],
 overview:s=>{const visible=s.requests.filter(r=>inScope(s,r.departmentCode,r.departmentSnapshot)),forwarded=visible.filter(r=>r.attemptIds.length),terminal=forwarded.filter(r=>['completed','failed','cancelled','unknown'].includes(r.status)),completed=terminal.filter(r=>r.status==='completed').length,b=budgetFor(s,s.role==='departmentAdmin'?'user01':s.client.userId);return {users:selectors.visibleUsers(s).length,activeUsers:unique(forwarded.map(r=>r.userId)).length,requests:visible.length,attempts:s.attempts.filter(a=>visible.some(r=>r.id===a.requestId)).length,completed,unknown:terminal.filter(r=>r.status==='unknown').length,terminal:terminal.length,pending:b.pending,reserved:b.reserved,settled:b.settled,successRate:terminal.length?completed/terminal.length*100:null};}
};
function attachEvent(s,task,action,decision,eventResult,note='',fields={}) {
 const e={id:`EV-${task.id}-${task.events.length+1}`,taskId:task.id,generation:task.generation,operationId:task.operationId||null,requestId:task.requestId,attemptId:task.attemptId,userId:task.userId,departmentCode:task.departmentCode,action,decision,result:eventResult,note,policyVersion:task.policyVersion,time:s.now,source:'prototype',sequence:task.events.length+1,collectionStatus:'complete',...fields};
 return {s:{...s,events:[...s.events,e]},task:{...task,events:[...task.events,e]}};
}
function putTask(s,t) {return {...s,tasks:s.tasks.map(x=>x.id===t.id?t:x)};}
function taskEvent(s,t,action,decision,eventResult,note,fields) {const next=attachEvent(s,t,action,decision,eventResult,note,fields);return putTask(next.s,next.task);}
function changeLedger(s,t,status,cost=null,evidence=null) {
 const attempt=s.attempts.find(a=>a.id===t.attemptId);if(!attempt)return s;
 // Stopping execution does not establish usage: preserve an independent unknown cost.
 if(status==='cancelled'&&attempt.cost===null&&cost===null)status='unknown';
 let budget=s.budget;
 if(cost!==null&&attempt.cost===null){budget=budget.map(b=>attempt.budgetIds.includes(b.id)?{...b,reserved:b.reserved-attempt.reservation,pending:b.pending-(attempt.status==='unknown'?attempt.reservation:0),settled:b.settled+cost,version:b.version+1}:b);}
 else if(status==='unknown'&&attempt.status!=='unknown'&&attempt.cost===null)budget=budget.map(b=>attempt.budgetIds.includes(b.id)?{...b,pending:b.pending+attempt.reservation,version:b.version+1}:b);
 return {...s,budget,attempts:s.attempts.map(a=>a.id===attempt.id?{...a,status,cost:cost??a.cost,evidence:evidence??a.evidence}:a),requests:s.requests.map(r=>r.id===t.requestId?{...r,status}:r)};
}
function revokeTasks(s,predicate,note) {
 let n=s;
  for(const t of s.tasks.filter(predicate)){n=taskEvent(n,{...t,dirty:true,confirmation:t.confirmation?{...t.confirmation,consumed:true}:null,status:active(t)?'cancelling':t.status,cancellingAt:active(t)?t.cancellingAt??s.now:t.cancellingAt},'授权撤销','DENY',active(t)?'已请求取消':t.status==='unknown'?'结果未知':'历史只读',`${note}；旧上下文失效，恢复须新建干净任务`);}
 return n;
}
function createTask(s,a,cleanFrom) {
 const goal=clean(a.goal),modelId=a.modelId??s.client.modelId,checks=canStart(s,{goal,modelId,workspace:a.workspace});
 if(!checks.ok)return fail(s,checks.reasons.join('；'),!goal?{goal:'请填写任务目标'}:undefined);
 const u=user(s),id=`TASK-${String(s.next).padStart(3,'0')}`,requestId=`REQ-${String(s.next).padStart(3,'0')}`,attemptId=`ATT-${String(s.next).padStart(3,'0')}`,model=s.models.find(m=>m.id===modelId),rows=budgetFor(s).rows,cap=capabilitySnapshot(s.operations);
  const workspace=a.workspace??s.client.workspace;
  const t={id,userId:u.id,departmentCode:u.departmentCode,departmentSnapshot:ancestors(s,u.departmentCode),generation:1,thread:`TH-${s.next}`,turn:`TURN-${s.next}-G1`,status:'preparing',stage:'read',goal,title:goal.slice(0,32),modelId,priceVersion:model.priceVersion,policyVersion:s.client.policyVersion,workspace,kind:workspace?'file':'chat',requestId,attemptId,events:[],dirty:false,artifact:null,artifacts:[],assistantText:null,confirmation:null,scenario:a.scenario||'normal',operationId:`OP-${s.next}`,createdAt:s.now,followups:[],calls:0,artifactId:workspace&&cap.available?cap.artifactId:null,artifactDigest:workspace&&cap.available?cap.artifactDigest:null,versionId:workspace&&cap.available?cap.versionId:null,toolSnapshot:workspace?clone(cap.tools||[]):[],...(cleanFrom?{recoveredFrom:cleanFrom}: {})};
 let n=mutate(s,{next:s.next+1,selectedTaskId:id,tasks:[t,...s.tasks],budget:s.budget.map(b=>rows.some(r=>r.id===b.id)?{...b,reserved:b.reserved+15,version:b.version+1}:b),requests:[{id:requestId,taskId:id,userId:u.id,departmentCode:u.departmentCode,departmentSnapshot:ancestors(s,u.departmentCode),modelId,priceVersion:model.priceVersion,period:'P1',status:'preparing',attemptIds:[attemptId],createdAt:s.now},...s.requests],attempts:[{id:attemptId,requestId,taskId:id,userId:u.id,departmentCode:u.departmentCode,modelId,priceVersion:model.priceVersion,period:'P1',status:'preparing',reservation:15,cost:null,budgetIds:rows.map(r=>r.id),evidence:null,adjustments:[],createdAt:s.now},...s.attempts]});
 n=taskEvent(n,t,'登记受管任务','ALLOW','准备中','企业身份、模型、预算与客户端已加载策略版本已绑定；本次预留15元（合成）');
 return success(n,'任务已登记；等待执行事实',id);
}
function passwordErrors(password,confirmation) {
 const p=String(password||''),errors={};
 if(p.length<15||p.length>128)errors.password='密码须15–128字符';
 else if(/^(.)\1+$/.test(p)||/^(password|123456|admin|qwerty)/i.test(p))errors.password='该密码过弱，请换用较长的组合';
 if(p!==confirmation)errors.confirmation='两次输入不一致';
 return errors;
}
function validatePerson(s,a,existing) {
 const errors={},login=existing?.login||clean(a.login),name=clean(a.name),code=a.departmentCode??existing?.departmentCode;
 if(!existing&&(!/^[A-Za-z0-9._-]{4,64}$/.test(login)||s.users.some(u=>u.login.toLowerCase()===login.toLowerCase())))errors.login='账号须4–64位且企业内唯一';
 if(!name||name.length>80)errors.name='姓名必填且最多80字';
 if(a.role!=='enterpriseAdmin'&&(!dept(s,code)||dept(s,code).status!=='active'))errors.departmentCode='请选择已启用的部门';
 const job=clean(a.jobNumber??existing?.jobNumber);
 if(job.length>64||job&&s.users.some(u=>u.id!==existing?.id&&u.jobNumber===job))errors.jobNumber='工号最多64位且企业内唯一';
 const email=clean(a.email??existing?.email);if(email&&(email.length>254||!/^\S+@\S+\.\S+$/.test(email)))errors.email='请输入有效联系邮箱';
 if(a.role==='departmentAdmin'&&(!a.managementScopes?.length||a.managementScopes.some(code=>!dept(s,code))))errors.managementScopes='部门管理员须选择已存在的独立管理范围';
 return errors;
}
function importPreview(s,a) {
 const kind=a.kind==='departments'?'departments':'people',mode=a.mode==='update'?'update':'create',rows=Array.isArray(a.rows)?a.rows:[],batchId=a.batchId||`IMPORT-${s.next}`;
 if(!/\.xlsx$/i.test(a.fileName||''))return fail(s,'产品导入仅接受 XLSX 文件');
 if(!rows.length||rows.length>10000)return fail(s,'文件须包含1–10000行，禁止静默截断');
 const errors=[],seen=new Set(),jobSeen=new Set();
 let simulated={...s,users:[...s.users],departments:[...s.departments]};
 if(kind==='departments'&&mode==='create')simulated.departments=[...s.departments,...rows.map(r=>department(clean(r.code),clean(r.name),clean(r.parentCode)||null))];
 const details=rows.map((raw,i)=>{
  const fields=kind==='people'?['login','name','departmentCode','jobNumber','email']:['code','name','parentCode'];
  const row=Object.fromEntries(fields.map(k=>[k,clean(raw[k])])),id=kind==='people'?row.login:row.code,rowErrors=[];
  if(Object.keys(raw).some(k=>!fields.includes(k)))rowErrors.push('模板含未支持列，不接受角色或密码列；内容未保留');
  if(seen.has(id.toLowerCase()))rowErrors.push('同批账号/代码重复（大小写不敏感）');seen.add(id.toLowerCase());
  const old=kind==='people'?s.users.find(u=>u.login.toLowerCase()===id.toLowerCase()):dept(s,id);
  if(mode==='create'&&old)rowErrors.push('新增对象已存在');if(mode==='update'&&!old)rowErrors.push('更新对象不存在');
  if(kind==='people'){
   const validation=validatePerson(simulated,row,mode==='update'?old:null);rowErrors.push(...Object.values(validation));
   if(row.jobNumber&&jobSeen.has(row.jobNumber))rowErrors.push('同批工号重复');if(row.jobNumber)jobSeen.add(row.jobNumber);
   if(!rowErrors.length)simulated.users.push({...person(id,row.name,row.departmentCode,'employee','pendingPassword'),jobNumber:row.jobNumber,email:row.email});
  }else{
   if(!/^[A-Za-z0-9._-]{1,64}$/.test(id)||!row.name||row.name.length>80)rowErrors.push('代码或名称格式不合法');
   if(row.parentCode&&!simulated.departments.some(d=>d.code===row.parentCode))rowErrors.push('上级部门不存在');
   const graph=new Map(simulated.departments.map(d=>[d.code,d.parentCode]));graph.set(id,row.parentCode||null);const trail=new Set([id]);let parent=row.parentCode;
   while(parent){if(trail.has(parent)){rowErrors.push('部门存在循环');break;}trail.add(parent);parent=graph.get(parent);}
  }
  const detail={rowNumber:i+2,row,objectId:id,action:mode==='create'?'新增':kind==='people'&&old?.departmentCode!==row.departmentCode?'调岗':'更新',before:old?{...old,credential:undefined}:null,after:row,errors:unique(rowErrors)};if(rowErrors.length)errors.push(...rowErrors.map(message=>({row:i+2,message})));return detail;
 });
 const preview={batchId,kind,mode,fileName:a.fileName,rows:details,errors,valid:errors.length===0,revision:s.revision,status:errors.length?'invalid':'ready',createdAt:s.now,expiresAt:s.now+30*60000,counts:{create:details.filter(r=>r.action==='新增').length,update:details.filter(r=>r.action==='更新').length,move:details.filter(r=>r.action==='调岗').length,error:details.filter(r=>r.errors.length).length}};
 return result({...s,importPreview:preview,next:a.batchId?s.next:s.next+1},errors.length===0,errors.length?'全量校验失败，本批零写入':'校验通过，请预览后整体提交',{objectId:batchId});
}
const ADMIN_ACTIONS=new Set(['CREATE_DEPARTMENT','UPDATE_DEPARTMENT','DELETE_DEPARTMENT','CREATE_USER','UPDATE_USER','DELIVER_CREDENTIAL','REGENERATE_CREDENTIAL','DISABLE_USER','ENABLE_USER','PREVIEW_IMPORT','COMMIT_IMPORT','SAVE_PROVIDER','SAVE_MODEL','CHECK_MODEL','ENABLE_MODEL','DISABLE_MODEL','SET_DEFAULT_MODEL','SAVE_GRANT','REVOKE_MODEL','ADJUST_BUDGET','RECONCILE_ATTEMPT','SAVE_POLICY_DRAFT','VALIDATE_POLICY','PUBLISH_POLICY','CLONE_POLICY','RECORD_DISPOSITION','CLOSE_DISPOSITION','SLO_SAVE','SLO_PREVIEW','SLO_PUBLISH','SLO_DISABLE','EXPORT_USAGE','DOWNLOAD_EXPORT','DOWNLOAD_REVIEW']);
export function enterpriseReducer(s,a) {
 if(a.type==='RESET_ONBOARDING')return enterpriseInitial('onboarding');
 if(a.type==='RESET_READY')return enterpriseInitial('ready');
 if(a.type==='RECONNECT')return s;
 if(a.type==='SET_ROLE'){
  const role=['enterpriseAdmin','departmentAdmin','employee'].includes(a.role)?a.role:'enterpriseAdmin';
  return {...s,role,actorId:role==='enterpriseAdmin'?'admin01':role==='departmentAdmin'?'dept01':s.client.userId,lastResult:null,feedback:null};
 }
 if(a.type==='SET_PAGE_STATUS')return {...s,pageStatus:{...s.pageStatus,[a.page]:a.status}};
 if(a.type==='ADVANCE_TIME'){
  let n={...s,now:s.now+Math.max(0,Number(a.milliseconds)||0)};
  n={...n,operations:operationsReducer(s.operations,{type:'OPS_CLOCK',role:'enterpriseAdmin',now:n.now})};
  n={...n,reviews:n.reviews.map(r=>r.expiresAt<=n.now?{...r,request:{...r.request,integrity:'EXPIRED',content:null,hasReadableContent:false},response:{...r.response,integrity:'EXPIRED',content:null,hasReadableContent:false}}:r),exports:n.exports.map(e=>e.expiresAt<=n.now?{...e,status:'expired'}:e)};
  for(const t of n.tasks.filter(t=>t.status==='waiting'&&!t.confirmation?.consumed&&n.now>=t.confirmation.deadline))n=enterpriseReducer(n,{type:'EXPIRE_CONFIRMATION',id:t.id});
  for(const t of n.tasks.filter(t=>t.status==='cancelling'&&t.cancellingAt!==undefined&&n.now-t.cancellingAt>=30000))n=enterpriseReducer(n,{type:'STOP_TIMEOUT',id:t.id});
  return n;
 }
 if(a.type.startsWith('OPS_')){
  const employeeActions=['OPS_ARTIFACT_ENABLE','OPS_ARTIFACT_DISABLE'];
  if(s.role!=='enterpriseAdmin'&&!(s.role==='employee'&&employeeActions.includes(a.type)))return fail(s,'仅企业管理员可执行此管理操作');
  if(s.role==='employee'&&s.client.session!=='active')return fail(s,'员工会话无业务权限，不能启用能力');
  const ops=operationsReducer(s.operations,{...a,role:'enterpriseAdmin',now:s.now});if(ops===s.operations)return s;
  let n={...s,operations:ops,lastResult:ops.lastResult,feedback:ops.lastResult};
  if(ops.lastResult?.ok&&ops.lastResult.invalidatedVersionIds?.length){const invalid=new Set(ops.lastResult.invalidatedVersionIds);n=revokeTasks(n,t=>invalid.has(t.versionId),'已注入的精确制品版本已撤回或漂移');}
  return n;
 }
 if(ADMIN_ACTIONS.has(a.type)&&s.role!=='enterpriseAdmin')return fail(s,'无权执行该操作；仅企业管理员可修改、导出或审查正文');
 if(ADMIN_ACTIONS.has(a.type)&&s.adminSession?.status==='restricted'&&!['DELIVER_CREDENTIAL'].includes(a.type))return fail(s,'受限改密会话没有管理业务权');
 if(a.type==='SELECT_USER')return {...s,selectedUserId:a.id};
 if(a.type==='SELECT_TASK')return {...s,selectedTaskId:a.id};
 if(a.type==='QUERY_OPERATION'){const batch=s.importBatches.find(b=>b.batchId===a.operationId);if(batch)return result(s,true,'已查询原批次结果，未重新提交',{batch,objectId:batch.batchId});const previous=s.managementLogs.find(l=>l.id===a.operationId||l.operationId===a.operationId||l.objectId===a.operationId);return result(s,Boolean(previous),previous?'已查询原操作，未重新执行':'原操作尚未找到，请保持编号核对',{operation:previous});}
 if(a.type==='ADMIN_LOGIN'){
  const session=s.adminSession;if(session.blockedUntil>s.now)return fail(s,`当前登录已受限，请在${Math.ceil((session.blockedUntil-s.now)/1000)}秒后重试`);
  const u=s.users.find(u=>u.login.toLowerCase()===clean(a.login).toLowerCase());
  if(!a.demoValid||!a.password||!u||u.status==='disabled'){
   const failed=session.failedAttempts+1,blockedUntil=failed>=10?s.now+15*60000:failed>=5?s.now+(failed-4)*1000:0;
   return fail({...s,adminSession:{...session,failedAttempts:failed,blockedUntil}},'账号或凭据无效，请重新核对');
  }
  if(u.role==='employee')return fail(s,'此账号无管理端访问权限，请返回员工客户端');
  if(u.status==='pendingPassword'&&(!u.credential.delivered||u.credential.expiresAt<=s.now))return fail(s,'临时凭据已失效，请联系管理员');
  return success({...s,role:u.role,actorId:u.id,adminSession:{userId:u.id,status:u.status==='pendingPassword'?'restricted':'active',failedAttempts:0,blockedUntil:0}},u.status==='pendingPassword'?'首次改密前仅有受限会话':'合成管理会话已建立',u.id);
 }
 if(a.type==='CLIENT_LOGIN'){
  const u=s.users.find(u=>u.login.toLowerCase()===clean(a.login).toLowerCase());if(!u||u.status==='disabled')return fail(s,'账号或凭据无效，请联系管理员');
  if(u.status==='pendingPassword'&&(!u.credential.delivered||u.credential.expiresAt<=s.now))return fail(s,'初始凭据未交付或已到期，请联系管理员');
  const load=s.policies.clientLoads.find(c=>c.userId===u.id);
  return success({...s,client:{...s.client,userId:u.id,session:u.status==='pendingPassword'?'restricted':'active',catalog:[],modelId:null,...(load?{policyVersion:load.currentVersion,policyStatus:load.status,policyError:load.reason}:{})},...(s.role==='employee'?{actorId:u.id}:{})},u.status==='pendingPassword'?'已建立首次改密受限会话；业务权限尚未开放':'合成员工会话已建立，请主动刷新企业配置',u.id);
 }
 if(a.type==='CLIENT_LOGOUT')return success({...s,client:{...s.client,session:'none',catalog:[],modelId:null}},'当前合成会话已退出；任务不会自动重跑');
 if(a.type==='CLIENT_CHECK_UPDATE')return success({...s,client:{...s.client,updateCheckedAt:s.now,updateStatus:'current'}},'演示构建 PRD-v1 为当前合成版本；未连接生产更新服务');
 if(['CLIENT_CHANGE_PASSWORD','ADMIN_CHANGE_PASSWORD','CLIENT_RECOVER_PASSWORD'].includes(a.type)){
  const admin=a.type==='ADMIN_CHANGE_PASSWORD',id=admin?s.adminSession.userId:a.type==='CLIENT_RECOVER_PASSWORD'?a.login:s.client.userId,u=user(s,id);
  if(!u||u.status==='disabled')return fail(s,'凭据或账号已失效，请联系管理员');
  const recovery=a.type==='CLIENT_RECOVER_PASSWORD';
  if(!u.credential.delivered||u.credential.consumed||u.credential.expiresAt<=s.now||recovery&&(!a.demoValid||a.credentialVersion!==u.credential.version||u.credential.kind!=='reset'))return fail(s,'该受控凭据未交付、已消费、过期或版本已失效');
  if(!recovery&&u.status!=='pendingPassword')return fail(s,'当前不是首次改密受限状态');
  const errors=passwordErrors(a.password,a.confirmation);if(Object.keys(errors).length)return fail(s,'请修正密码输入',errors);
  const next={...u,status:'active',version:u.version+1,credential:{...u.credential,consumed:true,kind:null}};
  return success(mutate(s,{users:s.users.map(x=>x.id===id?next:x),...(admin?{adminSession:{...s.adminSession,status:'active'}}:{client:{...s.client,userId:id,session:'active',catalog:[],modelId:null}})}),'改密完成，旧凭据已消费；请刷新新的业务授权',id,'完成受控改密','合成身份流程');
 }
 if(a.type==='CREATE_DEPARTMENT'||a.type==='UPDATE_DEPARTMENT'){
  const old=dept(s,a.id),code=old?.code||clean(a.code),name=clean(a.name),parentCode=clean(a.parentCode)||null,errors={};
  if(!/^[A-Za-z0-9._-]{1,64}$/.test(code)||!old&&s.departments.some(d=>d.code.toLowerCase()===code.toLowerCase()))errors.code='代码须唯一且1–64位字母数字或._-';
  if(!name||name.length>80)errors.name='名称必填且最多80字';
  if(parentCode&&(!dept(s,parentCode)||dept(s,parentCode).status!=='active'))errors.parentCode='上级不存在或已停用';
  if(parentCode===code||old&&ancestors(s,parentCode).includes(code))errors.parentCode='不能将自己或子孙设为上级';
  if(old&&!versionMatches(old,a))return fail(s,'部门版本冲突，请重新读取后核对；本次输入保留');
  if(Object.keys(errors).length)return fail(s,'请修正部门字段',errors);
  const next={...(old||department(code,name,parentCode)),name,parentCode,version:old?old.version+1:1};
  return success(mutate(s,{departments:old?s.departments.map(d=>d.code===code?next:d):[...s.departments,next],budget:!old?[...s.budget,budgetRow(`BUD-${code}`,'department',code,60,false)]:s.budget}),'部门已保存',code,'保存部门',reason(a),{name,parentCode});
 }
 if(a.type==='DELETE_DEPARTMENT'){
  const old=dept(s,a.id);if(!old)return fail(s,'部门不存在');if(!reason(a))return fail(s,'请填写操作原因');if(!versionMatches(old,a))return fail(s,'部门版本已变化，请重新核对');
  if(s.departments.some(d=>d.parentCode===old.code)||s.users.some(u=>u.departmentCode===old.code))return fail(s,'部门仍有子部门或成员，不能删除');
  return success(mutate(s,{departments:old.historyCount?s.departments.map(d=>d.code===old.code?{...d,status:'inactive',version:d.version+1}:d):s.departments.filter(d=>d.code!==old.code)}),old.historyCount?'有历史关联，已停用并保留稳定引用':'部门已删除',old.id,'删除或停用部门',reason(a));
 }
 if(a.type==='CREATE_USER'||a.type==='UPDATE_USER'){
  const old=a.type==='UPDATE_USER'?user(s,a.id):null;if(a.type==='UPDATE_USER'&&!old)return fail(s,'人员不存在');
  if(old&&!reason(a))return fail(s,'请填写人员变更原因',{reason:'变更原因必填'});
  if(old&&!versionMatches(old,a))return fail(s,'人员版本冲突，请重新读取差异；本次输入保留');
  const errors=validatePerson(s,a,old);if(Object.keys(errors).length)return fail(s,'请修正人员字段',errors);
  if(old?.role==='enterpriseAdmin'&&a.role&&a.role!=='enterpriseAdmin'&&s.users.filter(u=>u.role==='enterpriseAdmin'&&u.status==='active').length<=1)return fail(s,'不能降级最后一个可用企业管理员');
  const id=old?.id||clean(a.login),next={...(old||person(id,clean(a.name),a.departmentCode,'employee','pendingPassword')),name:clean(a.name),departmentCode:a.departmentCode??old?.departmentCode,jobNumber:clean(a.jobNumber??old?.jobNumber),email:clean(a.email??old?.email),role:old?(a.role??old.role):'employee',managementScopes:old?(a.managementScopes??old.managementScopes):[],version:old?old.version+1:1,...(!old?{credential:{delivered:false,expiresAt:s.now+72*3600000,version:1,kind:'initial',consumed:false}}:{})};
  let n=mutate(s,{users:old?s.users.map(u=>u.id===id?next:u):[...s.users,next],selectedUserId:id,budget:old?s.budget:[...s.budget,budgetRow(`BUD-${id}`,'user',id,50,false)]});
  if(old&&old.departmentCode!==next.departmentCode)n=revokeTasks(n,t=>t.userId===id,'主部门变更后需重新授权；历史发生时归属不迁移');
  return success(n,old?'人员资料已保存；历史归属保持发生时快照':'账号已创建，状态为待设置密码；初始凭据须独立交付',id,old?'保存人员':'创建人员',reason(a),{departmentCode:next.departmentCode,role:next.role});
 }
 if(a.type==='DELIVER_CREDENTIAL'||a.type==='REGENERATE_CREDENTIAL'){
  const u=user(s,a.id);if(!u)return fail(s,'人员不存在');
  if(a.type==='DELIVER_CREDENTIAL'&&u.credential.delivered)return fail(s,'凭据已一次交付，不能再次查看；遗失须重新生成');
  if(a.type==='DELIVER_CREDENTIAL'&&u.credential.consumed)return fail(s,'原凭据已消费，需要独立生成重置码');
  if(a.type==='DELIVER_CREDENTIAL'&&(!u.credential.kind||u.credential.expiresAt<=s.now))return fail(s,'尚无有效待交付凭据或凭据已到期，请独立重新生成');
  if(a.type==='REGENERATE_CREDENTIAL'&&!reason(a))return fail(s,'请填写重新生成原因');
  const credential={...u.credential,delivered:a.type==='DELIVER_CREDENTIAL',expiresAt:a.type==='DELIVER_CREDENTIAL'?u.credential.expiresAt:s.now+(u.status==='pendingPassword'?72*3600000:30*60000),kind:u.status==='pendingPassword'?'initial':'reset',consumed:false,version:u.credential.version+(a.type==='REGENERATE_CREDENTIAL'?1:0)};
  let n=mutate(s,{users:s.users.map(x=>x.id===u.id?{...x,credential,version:x.version+1}:x)});
  if(a.type==='REGENERATE_CREDENTIAL'){n=revokeTasks(n,t=>t.userId===u.id,'凭据重生成使旧会话与授权失效');if(s.client.userId===u.id)n={...n,client:{...n.client,session:'invalid'}};}
  return success(n,a.type==='DELIVER_CREDENTIAL'?'凭据已在合成受控流程一次交付；页面仅显示交付事实':'新受控凭据已生成，旧版本失效，等待独立一次交付',u.id,a.type==='DELIVER_CREDENTIAL'?'交付受控凭据':'重新生成受控凭据',reason(a),{kind:credential.kind,expiresAt:credential.expiresAt,credentialVersion:credential.version});
 }
 if(a.type==='DISABLE_USER'||a.type==='ENABLE_USER'){
  const u=user(s,a.id);if(!u)return fail(s,'人员不存在');if(!reason(a))return fail(s,'请填写操作原因');
  if(a.type==='DISABLE_USER'&&a.confirmLogin!==u.login)return fail(s,'请准确输入被禁用账号');
  if((a.type==='DISABLE_USER'&&u.status==='disabled')||(a.type==='ENABLE_USER'&&u.status!=='disabled'))return result(s,true,'账号已处于目标状态，返回当前状态；未重复写入',{objectId:u.id});
  if(!versionMatches(u,a))return fail(s,'人员版本冲突，请重新读取当前版本后确认；账号状态未改变');
  if(a.type==='DISABLE_USER'&&u.role==='enterpriseAdmin'&&u.status==='active'&&s.users.filter(x=>x.role==='enterpriseAdmin'&&x.status==='active').length<=1)return fail(s,'不能禁用最后一个可用企业管理员');
  const status=a.type==='DISABLE_USER'?'disabled':u.disabledPreviousStatus|| (u.credential.kind==='initial'&&!u.credential.consumed?'pendingPassword':'active');let n=mutate(s,{users:s.users.map(x=>x.id===u.id?{...x,status,disabledPreviousStatus:a.type==='DISABLE_USER'?u.status:x.disabledPreviousStatus,version:x.version+1}:x)});
  if(a.type==='DISABLE_USER')n=revokeTasks(n,t=>t.userId===u.id,'账号禁用：服务端已拒绝新授权');
  if(s.client.userId===u.id)n={...n,client:{...n.client,session:'invalid',catalog:[]}};
  return success(n,a.type==='DISABLE_USER'?'新授权已拒绝；在途仅请求取消，须核对停止证据':'账号资格已恢复；旧会话、确认及任务不自动恢复',u.id,a.type==='DISABLE_USER'?'禁用账号':'恢复账号',reason(a));
 }
 if(a.type==='PREVIEW_IMPORT')return importPreview(s,a);
 if(a.type==='COMMIT_IMPORT'){
  const existing=s.importBatches.find(b=>b.batchId===a.batchId);if(existing)return result(s,true,'该批次已处理，返回原结果，不重复建号或生成凭据',{objectId:existing.batchId,batch:existing});
  const p=s.importPreview;if(!p||p.batchId!==a.batchId||!p.valid)return fail(s,'当前批次未通过全量校验，零写入');if(p.revision!==s.revision||p.expiresAt<=s.now)return fail(s,'预览版本或时效已过期，请重新校验；零写入');
  let n=s,ordered=p.rows;
  if(p.kind==='departments'&&p.mode==='create'){
   ordered=[];const pending=[...p.rows],known=new Set(s.departments.map(d=>d.code));
   while(pending.length){const index=pending.findIndex(d=>!d.row.parentCode||known.has(d.row.parentCode));if(index<0)return fail(s,'组织依赖无法排序，整批零写入');const d=pending.splice(index,1)[0];ordered.push(d);known.add(d.row.code);}
  }
  for(const d of ordered){const row=d.row;if(p.kind==='people'){const old=s.users.find(u=>u.login.toLowerCase()===row.login.toLowerCase());n=enterpriseReducer(n,{type:p.mode==='create'?'CREATE_USER':'UPDATE_USER',id:old?.id,...row,jobNumber:row.jobNumber||old?.jobNumber||'',email:row.email||old?.email||'',reason:'导入批次整体提交'});}else{const old=dept(s,row.code);n=enterpriseReducer(n,{type:p.mode==='create'?'CREATE_DEPARTMENT':'UPDATE_DEPARTMENT',id:old?.id,...row,reason:'导入批次整体提交'});}if(!n.lastResult.ok)return fail(s,'提交时权威数据变化，整批零写入，请重验');}
  const batch={...p,status:'committed',committedAt:s.now,errors:[]};
  return success({...n,importPreview:batch,importBatches:[...n.importBatches,batch]},`批次已整体提交，共${p.rows.length}行`,p.batchId,'提交导入批次','全量原子提交');
 }
 if(a.type==='SAVE_PROVIDER'){
  const old=s.providers.find(p=>p.id===a.id),name=clean(a.name),address=clean(a.address),errors={};let url;
  try{url=new URL(address);if(url.protocol!=='https:'||url.username||url.password)errors.address='服务地址须HTTPS且不能包含凭据';}catch{errors.address='请输入合法HTTPS服务地址';}
  if(!name)errors.name='Provider名称必填';if(!['responses','chatCompletions','chat-completions'].includes(a.protocol))errors.protocol='请选择支持协议';
  if(old&&!versionMatches(old,a))return fail(s,'Provider版本冲突，请重新核对');if(Object.keys(errors).length)return fail(s,'请修正Provider字段',errors);
  const id=old?.id||`PROVIDER-${s.next}`,credentialConfigured=Boolean(a.key)||Boolean(old?.credentialConfigured),next={...(old||{id,status:'draft'}),name,address,protocol:a.protocol,credentialConfigured,credentialMask:credentialConfigured?'已配置 · 演示凭据':null,version:(old?.version||0)+1};
  return success(mutate(s,{providers:old?s.providers.map(p=>p.id===id?next:p):[...s.providers,next],next:old?s.next:s.next+1}),'Provider草稿已保存；密钥不回显，也不会连接真实服务',id,'保存Provider',reason(a),{name,credentialConfigured});
 }
 if(a.type==='SAVE_MODEL'){
  const old=s.models.find(m=>m.id===a.id),id=old?.id||clean(a.id)||`MODEL-${s.next}`,context=Number(a.contextLimit),output=Number(a.maxOutput),errors={};
  if(!clean(a.name))errors.name='模型名称必填';if(!s.providers.some(p=>p.id===a.providerId))errors.providerId='请选择已有Provider';
  if(!Number.isInteger(context)||context<=0)errors.contextLimit='上下文须正整数';if(!Number.isInteger(output)||output<=0||output>context)errors.maxOutput='输出须正整数且不超过上下文';
  if(old&&!versionMatches(old,a))return fail(s,'模型版本冲突，请重新核对');if(Object.keys(errors).length)return fail(s,'请修正模型字段',errors);
  const next={...(old||{id,default:false}),name:clean(a.name),providerId:a.providerId,mappingVersion:a.mappingVersion||old?.mappingVersion||'V1',priceVersion:a.priceVersion||old?.priceVersion||null,contextLimit:context,maxOutput:output,status:'draft',checks:'untested',version:(old?.version||0)+1};
  return success(mutate(s,{models:old?s.models.map(m=>m.id===id?next:m):[...s.models,next],next:old?s.next:s.next+1}),'模型草稿已保存，检查与启用须独立进行',id,'保存模型',reason(a));
 }
 if(['CHECK_MODEL','ENABLE_MODEL','DISABLE_MODEL','SET_DEFAULT_MODEL'].includes(a.type)){
  const m=s.models.find(m=>m.id===a.id);if(!m)return fail(s,'模型不存在');const provider=s.providers.find(p=>p.id===m.providerId);
  if(a.type==='CHECK_MODEL'){const pass=a.pass!==false&&provider?.credentialConfigured&&m.priceVersion==='PRICE-1';return success(mutate(s,{models:s.models.map(x=>x.id===m.id?{...x,checks:pass?'passed':'failed',version:x.version+1,checkReport:{connection:pass?'passed':'failed',chinese:pass?'passed':'untested',tools:pass?'passed':'untested',multiTurn:pass?'passed':'untested',streaming:pass?'passed':'untested',costBound:pass?'passed':'failed'}}:x)}),pass?'演示检查全部通过；真实Provider兼容与价格未验证':'检查失败：凭据、必需兼容或计费上界缺失',m.id,'模型受控检查','合成兼容样本');}
  if(!reason(a))return fail(s,'请填写变更原因');
  if(['ENABLE_MODEL','SET_DEFAULT_MODEL'].includes(a.type)&&(m.checks!=='passed'||m.priceVersion!=='PRICE-1'||!provider?.credentialConfigured))return fail(s,'必需兼容检查或价格上界未通过，不能启用或成为默认');
  if(a.type==='SET_DEFAULT_MODEL'&&m.status!=='enabled')return fail(s,'仅已启用模型可设为默认');
  let models=s.models.map(x=>a.type==='SET_DEFAULT_MODEL'?{...x,default:x.id===m.id}:x.id===m.id?{...x,status:a.type==='ENABLE_MODEL'?'enabled':'disabled',default:a.type==='DISABLE_MODEL'?false:x.default,version:x.version+1}:x),n=mutate(s,{models});
  if(a.type==='DISABLE_MODEL')n=revokeTasks(n,t=>t.modelId===m.id,'模型停用，新授权已拒绝');
  return success(n,a.type==='DISABLE_MODEL'?'模型已停用；不会自动改用其他模型':'模型配置已更新，客户端须主动刷新',m.id,a.type,reason(a));
 }
 if(a.type==='SAVE_GRANT'||a.type==='REVOKE_MODEL'){
  if(a.version!==undefined&&Number(a.version)!==s.grants.version)return fail(s,'授权版本冲突，请核对当前差异；保留本次输入');if(!reason(a))return fail(s,'请填写授权变更原因');
  let scope=a.scope,objectId=a.objectId,ids=a.models;
  if(a.type==='REVOKE_MODEL'){scope='user';objectId=a.userId;ids=effectiveModels(s,objectId).ids.filter(id=>id!==a.modelId);}
  if(!['enterprise','department','user'].includes(scope))return fail(s,'授权范围不合法');if(scope==='user'&&!user(s,objectId)||scope==='department'&&!dept(s,objectId))return fail(s,'授权对象不存在');
  if(ids!==null&&(!Array.isArray(ids)||ids.some(id=>!s.models.some(m=>m.id===id))))return fail(s,'模型集合含未知模型');
  let upper=s.grants.enterprise;
  if(scope==='user'){const u=user(s,objectId);for(const code of ancestors(s,u.departmentCode)){const g=s.grants.departments[code];if(g!==undefined&&g!==null)upper=upper.filter(id=>g.includes(id));}}
  if(scope==='department'){for(const code of ancestors(s,dept(s,objectId).parentCode)){const g=s.grants.departments[code];if(g!==undefined&&g!==null)upper=upper.filter(id=>g.includes(id));}}
  if(scope!=='enterprise'&&ids!==null&&ids.some(id=>!upper.includes(id)))return fail(s,'所选模型超过企业或祖先部门范围，不能通过用户授权扩大');
  const grants={...s.grants,version:s.grants.version+1,departments:{...s.grants.departments},users:{...s.grants.users}};
  if(scope==='enterprise'){if(ids===null)return fail(s,'企业层须显式模型集合');grants.enterprise=unique(ids);}else grants[scope==='department'?'departments':'users'][objectId]=ids===null?null:unique(ids);
  let n=mutate(s,{grants});n=revokeTasks(n,t=>effectiveModels(s,t.userId).ids.includes(t.modelId)&&!effectiveModels(n,t.userId).ids.includes(t.modelId),'模型有效授权被撤销');
  return success(n,'授权已保存；客户端主动刷新，不静默更换默认模型',objectId||'DEMO','保存模型授权',reason(a),{scope,models:ids});
 }
 if(a.type==='ADJUST_BUDGET'){
  const b=s.budget.find(b=>b.id===a.id);if(!b)return fail(s,'预算对象不存在');if(!versionMatches(b,a))return fail(s,'预算版本或占用已变化，请重新核对');if(!reason(a))return fail(s,'请填写调额原因');
  const value=Number(a.limit);if(!Number.isFinite(value)||value<0||Math.abs(Math.round(value*100)-value*100)>1e-7)return fail(s,'上限须非负且最多两位小数',{limit:'上限格式不合法'});
  if(value<b.settled+b.reserved)return fail(s,`最低上限为${b.settled+b.reserved}元；不能低于已结算加有效预留`,{limit:`最低为${b.settled+b.reserved}元`});
  return success(mutate(s,{budget:s.budget.map(x=>x.id===b.id?{...x,limit:value,version:x.version+1}:x)}),'预算已调整；员工须主动重试，任务未自动运行',b.id,'调整预算',reason(a),{oldLimit:b.limit,limit:value});
 }
 if(a.type==='RECONCILE_ATTEMPT'){
  const t=s.attempts.find(t=>t.id===a.id);if(!t)return fail(s,'attempt不存在');if(t.adjustments.some(x=>x.operationId===a.operationId)||t.evidence===a.evidence&&t.cost!==null)return result(s,true,'已返回既有核对结果，不重复扣费',{adjustment:t.adjustments[0]});
  if(!clean(a.evidence)||!reason(a)||!clean(a.operationId))return fail(s,'必须填写可靠证据引用、原因和幂等操作编号');
  if(t.status!=='unknown'||t.cost!==null)return fail(s,'该attempt没有可处理的未知预留');
  const cost=Number(a.cost);if(!Number.isFinite(cost)||cost<0||cost>t.reservation)return fail(s,'核定费用须在原预留范围内；超预留转异常核对');
  const adjustment={operationId:a.operationId,evidence:a.evidence,cost,released:t.reservation-cost,time:s.now,reason:reason(a)},budget=s.budget.map(b=>t.budgetIds.includes(b.id)?{...b,settled:b.settled+cost,reserved:b.reserved-t.reservation,pending:b.pending-t.reservation,version:b.version+1}:b);
  return success(mutate(s,{budget,attempts:s.attempts.map(x=>x.id===t.id?{...x,status:'reconciled',cost,evidence:a.evidence,adjustments:[...x.adjustments,adjustment]}:x)}),`核定费用${cost}元，释放${t.reservation-cost}元；原周期归属不变`,t.id,'按证据核对费用',reason(a),{cost,released:t.reservation-cost});
 }
 if(a.type==='CLIENT_REFRESH'){
  const u=user(s);if(!u||u.status!=='active'||s.client.session!=='active')return fail(s,'账号或会话无业务权限，不能刷新授权');const available=effectiveModels(s),old=s.client.modelId,still=available.ids.includes(old);
  return success({...s,client:{...s.client,catalog:available.models.map(m=>({id:m.id,name:m.name,priceVersion:m.priceVersion})),catalogVersion:s.grants.version,modelId:still?old:null,lastRefreshedAt:s.now}},old&&!still?'原模型已失权，已清空选择；请主动选择获准模型':'已刷新企业授权与预算，任务未自动重跑',u.id);
 }
 if(a.type==='CLIENT_SELECT_MODEL'){
  if(s.client.session!=='active'||!effectiveModels(s).ids.includes(a.id))return fail(s,'该模型当前未获授权，不能选择');return {...s,client:{...s.client,modelId:a.id}};
 }
 if(a.type==='CREATE_TASK')return createTask(s,a);
 const id=a.id??s.selectedTaskId,t=s.tasks.find(t=>t.id===id);
 if(['STEP_TASK','CONFIRM_OPERATION','REFUSE_OPERATION','EXPIRE_CONFIRMATION','CANCEL_TASK','STOP_TIMEOUT','STOP_PROOF','CONTINUE_TASK','NEW_CLEAN_TASK'].includes(a.type)){
  if(!t)return fail(s,'任务不存在');if(s.role==='departmentAdmin'||s.role==='employee'&&t.userId!==s.client.userId)return fail(s,'无权操作该任务');
  if(a.type==='NEW_CLEAN_TASK'){
   if(!t.dirty||!['cancelled','completed','failed'].includes(t.status))return fail(s,'旧任务须核清停止证据后才能创建干净上下文');return createTask(s,{...a,goal:a.goal||t.goal,modelId:s.client.modelId,workspace:a.workspace??t.workspace,scenario:'normal'},t.id);
  }
  if(a.type==='CANCEL_TASK'){
   if(!active(t)||t.status==='cancelling')return s;return taskEvent(s,{...t,status:'cancelling',cancellingAt:s.now,confirmation:t.confirmation?{...t.confirmation,consumed:true}:null},'请求取消','ALLOW','已请求取消','尚无停止证据，不能宣称已停止');
  }
  if(a.type==='STOP_TIMEOUT'){
   if(t.status!=='cancelling')return s;let n=taskEvent(s,{...t,status:'unknown'},'停止确认超时','DENY','结果未知','超过30秒仍未得到可信停止证据；禁止冲突操作且不自动重试');n=changeLedger(n,t,'unknown');return n;
  }
  if(a.type==='STOP_PROOF'){
   if(!['cancelling','unknown'].includes(t.status))return s;if(!clean(a.evidence))return fail(s,'须提供可信停止证据引用，界面操作不代表执行已停止');
   let n=taskEvent(s,{...t,status:'cancelled',stoppedEvidence:a.evidence},t.status==='unknown'?'迟到停止证据核对':'执行端停止回执','ALLOW','已确认停止','合成证据确认该任务全部代次停止；未知历史保留，不自动重跑');n=changeLedger(n,t,'cancelled',null,a.evidence);return success(n,'已按停止证据核清执行；费用未知仍需独立账本证据',t.id);
  }
  if(a.type==='CONFIRM_OPERATION'){
   if(t.dirty||t.status!=='waiting'||t.confirmation?.consumed||s.now>=t.confirmation?.deadline||a.operationId&&a.operationId!==t.confirmation.operationId)return fail(s,'该确认已失效、已消费或不属于当前单操作；未产生副作用');
   return taskEvent(s,{...t,status:'running',stage:'write',confirmation:{...t.confirmation,consumed:true}},'消费本次单操作确认','CONFIRM','等待执行结果','确认已一次消费，仅本参数摘要有效；不代表写入成功');
  }
  if(a.type==='REFUSE_OPERATION'||a.type==='EXPIRE_CONFIRMATION'){
   if(t.status!=='waiting'||t.confirmation?.consumed)return s;if(a.type==='EXPIRE_CONFIRMATION'&&s.now<t.confirmation.deadline)return s;
   let n=taskEvent(s,{...t,status:'paused',confirmation:{...t.confirmation,consumed:true}},a.type==='REFUSE_OPERATION'?'员工拒绝覆盖':'单操作确认到期','DENY','未执行','原始演示报告保持不变；已有分析保留，新操作须重新授权');return changeLedger(n,t,'paused',4,'SYNTHETIC-PREWRITE-USAGE');
  }
  if(a.type==='CONTINUE_TASK'){
   if(t.dirty||!['completed','failed','cancelled','paused'].includes(t.status)||!clean(a.text)||s.attempts.find(x=>x.id===t.attemptId)?.cost===null)return fail(s,'需干净上下文、权威终态及已核清占用后主动继续');
   const checks=canStart(s,{goal:a.text,modelId:t.modelId,workspace:t.workspace});if(!checks.ok)return fail(s,checks.reasons.join('；'));
   const requestId=`REQ-${s.next}`,attemptId=`ATT-${s.next}`,rows=budgetFor(s,t.userId).rows,generation=t.generation+1,nt={...t,generation,turn:`TURN-${t.id}-G${generation}`,operationId:`OP-${s.next}-G${generation}`,status:'preparing',stage:'read',artifact:null,assistantText:null,confirmation:null,requestId,attemptId,calls:t.calls||0,scenario:'normal',followups:[...(t.followups||[]),clean(a.text)]};
   let n={...s,next:s.next+1,budget:s.budget.map(b=>rows.some(r=>r.id===b.id)?{...b,reserved:b.reserved+15,version:b.version+1}:b),requests:[{id:requestId,taskId:t.id,userId:t.userId,departmentCode:t.departmentCode,departmentSnapshot:t.departmentSnapshot,modelId:t.modelId,priceVersion:t.priceVersion,period:'P1',status:'preparing',attemptIds:[attemptId],createdAt:s.now},...s.requests],attempts:[{id:attemptId,requestId,taskId:t.id,userId:t.userId,departmentCode:t.departmentCode,modelId:t.modelId,priceVersion:t.priceVersion,period:'P1',status:'preparing',reservation:15,cost:null,budgetIds:rows.map(r=>r.id),evidence:null,adjustments:[],createdAt:s.now},...s.attempts]};n=taskEvent(n,nt,'主动继续，新代次重新授权','ALLOW','准备中','累计限额不清零，保留原thread和历史；旧确认不复用');return success(n,'新代次已重新授权；等待执行事实',t.id);
  }
  if(a.type==='STEP_TASK'){
   if(t.dirty||!['preparing','running'].includes(t.status))return s;
   const current=user(s,t.userId);if(current?.status!=='active'||!effectiveModels(s,t.userId).ids.includes(t.modelId))return revokeTasks(s,x=>x.id===t.id,'调用时账号或模型资格已失效');
   const p=s.policies.versions.find(p=>p.id===t.policyVersion),artifact=s.operations.artifacts?.find(x=>x.id===t.versionId);
   if(t.versionId&&(!artifact||artifact.scan!=='passed'||artifact.approval!=='approved'||artifact.listing!=='published'))return revokeTasks(s,x=>x.id===t.id,'已发布工具快照的实际依赖不可用');
   if(!p||t.calls>=p.limits.total||s.now-t.createdAt>p.limits.duration*1000)return taskEvent(s,{...t,status:'cancelling',cancellingAt:s.now,pauseReason:'任务累计限额达到上限'},'任务限额检查','DENY','已请求取消','累计总量或活动时长达到上限；旧代次执行须先停止核清，新代次不能绕过');
   if(t.scenario==='gatewayFailure'||t.scenario==='failure'){
    const failures=s.circuit.lastFailureAt&&s.now-s.circuit.lastFailureAt>(p.failureWindow||60)*1000?1:s.circuit.failures+1;let n=taskEvent({...s,circuit:{failures,lastFailureAt:s.now,openedUntil:failures>=p.limits.failures?s.now+p.limits.cooldown*1000:0}},{...t,status:'failed'},t.scenario==='gatewayFailure'?'模型网关连接':'演示工具读取','ALLOW','失败','技术失败与策略拒绝分别记录，未产生文件副作用');return changeLedger(n,t,'failed',0,'SYNTHETIC-NO-USAGE');
   }
   if(t.kind==='chat'){
    if(t.status==='preparing')return changeLedger(taskEvent(s,{...t,status:'running',calls:t.calls+1},'授权合成模型请求','ALLOW','执行中','普通聊天未读取本地文件或调用宿主工具；模型与费用仍受企业授权'),'running');
    const assistantText='合成会话响应：企业账号、模型目录和预算已核对。本轮未读取工作区文件，也未调用宿主工具。你可以继续补充目标，或选择演示工作区完成数据分析。';
    let n=taskEvent(s,{...t,status:'completed',assistantText,calls:t.calls+1},'接收合成聊天响应','ALLOW','成功','浏览器内示范响应已生成，不代表真实模型推理');n=changeLedger(n,t,'completed',4,'SYNTHETIC-CHAT-USAGE-4');
    const review={id:`REV-${t.id}-G${t.generation}`,requestId:t.requestId,attemptId:t.attemptId,taskId:t.id,userId:t.userId,departmentCode:t.departmentCode,modelId:t.modelId,request:reviewPart('COMPLETE','PENDING',`公开合成网关输入：${t.goal}`),response:reviewPart('COMPLETE','ARCHIVED',assistantText),receivedAt:s.now,collectedAt:s.now,expiresAt:s.now+30*86400000};return {...n,reviews:[review,...n.reviews]};
   }
   if(t.status==='preparing'){
    const input={action:'read',resource:t.scenario==='deny'?'outside':'workspace'},decision=evaluatePolicy(p.rules,input);
    if(decision.decision==='DENY'){let n=taskEvent(s,{...t,status:'paused',calls:t.calls+1},'受管资源读取',decision.decision,'未执行',decision.reason,{matchedRules:decision.matchedRules});return changeLedger(n,t,'paused',0,'SYNTHETIC-NO-USAGE');}
    let n=taskEvent(s,{...t,status:'running',calls:t.calls+1},'读取并计算公开合成数据',decision.decision,'成功',`${decision.reason}；输入 sales.csv，计算200/250/25%`,{matchedRules:decision.matchedRules});return changeLedger(n,t,'running');
   }
   if(t.stage==='read'){
    const decision=evaluatePolicy(p.rules,{action:'write',resource:t.scenario==='allow'?'workspace':'report'});
    if(decision.decision==='DENY'){let n=taskEvent(s,{...t,status:'paused',calls:t.calls+1},'输出产物',decision.decision,'未执行',decision.reason,{matchedRules:decision.matchedRules});return changeLedger(n,t,'paused',4,'SYNTHETIC-USAGE');}
    if(decision.decision==='CONFIRM'){
     const confirmation={operationId:t.operationId,deadline:s.now+Math.min(decision.confirmationTtl||300,p.confirmationSeconds||300)*1000,consumed:false,parameterDigest:`overwrite:report.md:${t.id}:G${t.generation}`};
     return taskEvent(s,{...t,status:'waiting',calls:t.calls+1,confirmation},'覆盖 report.md',decision.decision,'未执行',decision.reason,{matchedRules:decision.matchedRules});
    }
    return taskEvent(s,{...t,status:'running',stage:'write',calls:t.calls+1},'创建新报告',decision.decision,'等待执行结果',decision.reason,{matchedRules:decision.matchedRules});
   }
   if(t.stage==='write'){
    const artifact={id:`ART-${t.id}-G${t.generation}`,name:t.scenario==='allow'?'report-new.md':'report.md',content:report(),createdAt:s.now,generation:t.generation};
    let n=taskEvent(s,{...t,status:'completed',artifact,artifacts:[...(t.artifacts||[]),artifact],calls:t.calls+1},'写入合成报告','ALLOW','成功','浏览器内报告已实际生成，200/250/25%可预览下载；不宣称本机文件已写入');n=changeLedger(n,t,'completed',4,'SYNTHETIC-USAGE-4');
    const review={id:`REV-${t.id}-G${t.generation}`,requestId:t.requestId,attemptId:t.attemptId,taskId:t.id,userId:t.userId,departmentCode:t.departmentCode,modelId:t.modelId,request:reviewPart('COMPLETE','PENDING','公开合成网关请求：汇总数字200与250，计算增长率。'),response:reviewPart('COMPLETE','ARCHIVED','公开合成网关响应：增长率25%。此记录仅含演示网关实际内容，不补本地报告。'),receivedAt:s.now,collectedAt:s.now,expiresAt:s.now+30*86400000};return {...n,reviews:[review,...n.reviews],circuit:{failures:0,openedUntil:0}};
   }
  }
 }
 if(a.type==='SAVE_POLICY_DRAFT'){
  const draft={...s.policies.draft,...Object.fromEntries(Object.entries(a).filter(([key])=>!['type','actor','now'].includes(key))),rules:a.rules?clone(a.rules):s.policies.draft.rules,limits:a.limits?{...s.policies.draft.limits,...a.limits}:s.policies.draft.limits,revision:s.policies.draft.revision+1};
  return success({...s,policies:{...s.policies,draft,validation:null}},'草稿已保存；已发布版本与客户端加载版本保持独立',null,'保存策略草稿',reason(a));
 }
 if(a.type==='VALIDATE_POLICY'){
  const errors=policyErrors(s.policies.draft),cases=policyCases(s);if(cases.some(c=>!c.passed))errors.push({field:'samples',code:'SAMPLE_MISMATCH',message:'固定业务正反例的实际裁决与期望不一致'});
  const validation={revision:s.policies.draft.revision,valid:errors.length===0,errors,cases,time:s.now};return result({...s,policies:{...s.policies,validation}},validation.valid,validation.valid?'字段与三类业务样例、合法合并样例通过':'验证未通过，必须逐项修正；禁止发布');
 }
 if(a.type==='PUBLISH_POLICY'){
  if(a.operationId&&s.policies.publishOperations.includes(a.operationId))return success(s,'已返回原发布结果，不重复创建版本',s.policies.targetVersion);
  const v=s.policies.validation;if(!reason(a))return fail(s,'请填写发布原因');if(!v?.valid||v.revision!==s.policies.draft.revision)return fail(s,'当前草稿尚未通过校验与固定样例，不能发布');
  const number=Math.max(...s.policies.versions.map(v=>Number(v.id.split('-')[1])))+1,id=`POL-${number}`,version={...clone(s.policies.draft),id,publishedAt:s.now};
  return success(mutate(s,{policies:{...s.policies,targetVersion:id,versions:[...s.policies.versions,version],publishOperations:a.operationId?[...s.policies.publishOperations,a.operationId]:s.policies.publishOperations,clientLoads:s.policies.clientLoads.map(c=>({...c,targetVersion:id,status:c.status==='failed'?'failed':c.currentVersion===id?'loaded':'pending'}))},client:{...s.client,policyStatus:s.client.policyStatus==='failed'?'failed':'pending'}}),'策略不可变版本已发布；客户端尚未全部加载',id,'发布策略',reason(a));
 }
 if(a.type==='CLONE_POLICY'){
  const v=s.policies.versions.find(v=>v.id===a.id);if(!v)return fail(s,'原策略版本不存在');return success({...s,policies:{...s.policies,draft:{...clone(v),baseVersion:v.id,revision:s.policies.draft.revision+1},validation:null}},'已以此版本创建新草稿；需重新校验并发布新版本');
 }
 if(a.type==='LOAD_POLICY'){
  const failLoad=Boolean(a.fail),target=s.policies.targetVersion,status=failLoad?'failed':'loaded',message=failLoad?(a.message||'策略签名加载失败，保留上次已加载版本'):null;
  return result({...s,client:{...s.client,policyVersion:failLoad?s.client.policyVersion:target,policyStatus:status,policyError:message},policies:{...s.policies,clientLoads:s.policies.clientLoads.map(c=>c.userId===s.client.userId?{...c,targetVersion:target,currentVersion:failLoad?c.currentVersion:target,status,reason:message,updatedAt:s.now}:c)}},!failLoad,failLoad?message:'客户端已加载目标版本；旧执行保留原策略快照');
 }
 if(a.type==='INJECT_CLIENT_POLICY_FAILURE')return {...s,...(s.client.userId==='user02'?{client:{...s.client,policyStatus:'failed',policyError:a.message||'合成实例加载失败'}}:{}),policies:{...s.policies,clientLoads:s.policies.clientLoads.map(c=>c.id==='DEV-2'?{...c,status:'failed',reason:a.message||'合成实例加载失败，保留上次版本用于核对，阻止新受管执行',updatedAt:s.now}:c)}};
 if(a.type==='REVIEW_CAPACITY')return {...s,reviewCapacity:Boolean(a.available)};
 if(a.type==='SET_REVIEW_STATE'||a.type==='EXPIRE_REVIEW'){
  const old=s.reviews.find(r=>r.id===a.id);if(!old)return fail(s,'审查记录不存在');
  if(a.type==='EXPIRE_REVIEW')return {...s,reviews:s.reviews.map(r=>r.id===a.id?{...r,expiresAt:s.now-1,request:{...r.request,integrity:'EXPIRED',content:null,hasReadableContent:false},response:{...r.response,integrity:'EXPIRED',content:null,hasReadableContent:false}}:r)};
  if(!['request','response'].includes(a.part)||!['COMPLETE','PARTIAL','SAVE_FAILED','NOT_SAVED','EXPIRED'].includes(a.integrity))return fail(s,'正文状态非法');
  const readable=['COMPLETE','PARTIAL'].includes(a.integrity);if(readable&&!['PENDING','ARCHIVED'].includes(a.archiveStatus)||['SAVE_FAILED','NOT_SAVED'].includes(a.integrity)&&a.archiveStatus!==null)return fail(s,'完整性与归档状态组合非法');
  const part={...old[a.part],integrity:a.integrity,archiveStatus:a.archiveStatus,hasReadableContent:readable,content:readable?old[a.part].content||'公开合成暂存片段':null,missingReason:a.missingReason||null};return result({...s,reviews:s.reviews.map(r=>r.id===a.id?{...r,[a.part]:part}:r)},true,'合成保存状态已更新；完整性与归档状态独立');
 }
 if(a.type==='DOWNLOAD_REVIEW'){
  const review=s.reviews.find(r=>r.id===a.id),part=a.part||'both';if(!reviewReadable(review,part,s.now))return fail(s,'所选内容未保存、已过期或无可读正文，请选择可读单边');
  const sides=part==='both'?['request','response']:[part],partial=sides.some(p=>review[p].integrity==='PARTIAL');
  const content=sides.map(p=>`# ${p==='request'?'请求':'响应'}\n\n${review[p].content}\n\n完整性：${review[p].integrity}；归档：${review[p].archiveStatus}\n${review[p].missingReason||''}`).join('\n\n');
  return result(s,true,partial?'仅下载已保存片段，文件附缺口说明':'已生成当前attempt网关记录下载',{download:content,fileName:`${review.attemptId}-${partial?'saved-fragments':'gateway-record'}.md`});
 }
 if(a.type==='RECORD_DISPOSITION'||a.type==='CLOSE_DISPOSITION'){
  const e=s.events.find(e=>e.id===a.eventId);if(!e)return fail(s,'事件不存在');if(!reason(a)||!clean(a.evidence))return fail(s,'处置必须填写原因与证据引用');
  if(a.type==='CLOSE_DISPOSITION'){const blockers=dispositionBlockers(s,a.eventId);if(blockers.length)return fail(s,blockers.join('；'));}
  const old=s.incidents.find(i=>i.eventId===a.eventId),entry={id:`DISP-${s.managementLogs.length+1}`,time:s.now,actorId:s.actorId,reason:reason(a),evidence:a.evidence,conclusion:a.conclusion||'',action:a.type==='CLOSE_DISPOSITION'?'完成处置':'记录处置'},next={...(old||{eventId:a.eventId,taskId:e.taskId,ownerId:s.actorId,history:[]}),status:a.type==='CLOSE_DISPOSITION'?'resolved':'open',history:[...(old?.history||[]),entry]};
  return success({...s,incidents:old?s.incidents.map(i=>i.eventId===a.eventId?next:i):[...s.incidents,next]},a.type==='CLOSE_DISPOSITION'?'该具体事件已完成处置；其他关联未知保持未关闭':'处置记录已追加，执行状态没有被备注改写',a.eventId,entry.action,reason(a));
 }
 if(a.type==='SLO_SAVE'){
  const config={...s.slo.config,...a.config},valid=config.metric==='p95'?Number(config.target)>0:Number(config.target)>0&&Number(config.target)<=100;
  const errors={};if(!valid)errors.target='成功率须大于0且不超过100；P95须为正数';
  for(const key of ['window','minSamples','freshness','alertWindows','recoveryWindows'])if(!Number.isInteger(Number(config[key]))||Number(config[key])<=0)errors[key]='须为正整数';
  if(!['successRate','p95'].includes(config.metric)||config.scope!=='enterprise'||!user(s,config.ownerId))errors.scope='指标、范围或责任人不合法';
  if(Object.keys(errors).length)return fail({...s,slo:{...s.slo,preview:null,validation:{valid:false,errors}}},'SLO字段不合法',errors);return success({...s,slo:{...s.slo,config,draft:true,preview:null,validation:{valid:true,errors:{}}}},'SLO草稿已保存；尚未发布');
 }
 if(a.type==='SLO_PREVIEW'){
  if(s.slo.validation?.valid===false)return fail(s,'当前SLO输入未通过校验，不能用旧配置生成发布预览');
  return {...s,slo:{...s.slo,preview:{sampleCount:s.slo.sampleCount,age:s.slo.age,rate:s.slo.rate,config:clone(s.slo.config)}}};
 }
 if(a.type==='SLO_PUBLISH'){
  if(!reason(a)||!s.slo.preview)return fail(s,'发布前须预览并填写原因');const version=s.slo.version+1;
  return success({...s,slo:{...s.slo,version,enabled:true,draft:false,status:'warming',history:[...s.slo.history,{time:s.now,version,action:'发布',reason:reason(a),config:clone(s.slo.config)}]}},'新SLO版本已发布，进入预热；历史结论保留');
 }
 if(a.type==='SLO_DISABLE'){
  if(!reason(a))return fail(s,'请填写关闭原因');return success({...s,slo:{...s.slo,enabled:false,status:'disabled',history:[...s.slo.history,{time:s.now,version:s.slo.version,action:'关闭',reason:reason(a)}]}},'SLO判断已关闭，既有安全限制和历史告警仍保留');
 }
 if(a.type==='SLO_SAMPLE'){
  const slo={...s.slo,sampleCount:Number(a.sampleCount)||0,age:Number(a.age)||0,rate:a.rate===undefined?s.slo.rate:Number(a.rate)},c=slo.config;
  slo.status=!slo.enabled?'disabled':slo.sampleCount<c.minSamples?'insufficient':slo.age>c.freshness?'stale':slo.rate===null?'warming':c.metric==='p95'?(slo.rate<=c.target?'met':'breached'):(slo.rate>=c.target?'met':'breached');
  return {...s,slo};
 }
 if(a.type==='EXPORT_USAGE'){
  const filters=a.filters||{},all=value=>!value||value==='all',visible=selectors.visibleRequests(s).filter(r=>(all(filters.user)||r.userId===filters.user)&&(all(filters.department)||r.departmentSnapshot?.includes(filters.department)||r.departmentCode===filters.department)&&(all(filters.model)||r.modelId===filters.model)&&(all(filters.result)||r.status===filters.result));
  const requestedCount=a.rowCount??filters.rowCount, rowCount=requestedCount===undefined?visible.length:Number(requestedCount);
  if(!Number.isInteger(rowCount)||rowCount<0||rowCount>10000)return fail(s,'导出超过10000行或范围非法，请缩小范围；未截断');if(!rowCount)return fail(s,'当前筛选无数据，未生成空导出');
  // Capacity injection produces a separate, clearly synthetic export fixture; it does not invent ledger requests.
  const rows=requestedCount===undefined?visible:Array.from({length:rowCount},(_,i)=>({id:`EXPORT-SYNTHETIC-${i+1}`,userId:`test${String(i+1).padStart(4,'0')}`,departmentCode:'DA1',modelId:'MODEL-A',status:'completed'}));
  const safe=v=>/^[=+@-]/.test(String(v))?`'${v}`:String(v),content=['request,user,department,model,status',...rows.map(r=>[r.id,r.userId,r.departmentCode,r.modelId,r.status].map(safe).join(','))].join('\n'),id=`EXP-${s.next}`,entry={id,status:'ready',createdAt:s.now,expiresAt:s.now+86400000,snapshotId:`SNAP-${s.revision}`,rows:rows.length,filters,content,simulation:requestedCount!==undefined};
  return success({...s,next:s.next+1,exports:[entry,...s.exports]},'导出已按当前筛选快照生成，仅含统计字段',id,'生成统计导出','当前授权范围');
 }
 if(a.type==='DOWNLOAD_EXPORT'){
  const e=s.exports.find(e=>e.id===a.id);if(!e||e.status!=='ready'||e.expiresAt<=s.now)return fail(s,'导出不可用或已超过24小时期限');return result(s,true,'已重新验证权限与期限',{download:e.content,fileName:`${e.id}.csv`});
 }
 return s;
}
export const initial=enterpriseInitial;
export const reducer=enterpriseReducer;
