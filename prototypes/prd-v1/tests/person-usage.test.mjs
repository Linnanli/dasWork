import test from 'node:test';
import assert from 'node:assert/strict';
import {enterpriseInitial, enterpriseReducer} from '../src/enterprise-model.mjs';
import {buildPersonUsage, dayStart, personUsageModels, personUsageSample, usageForRow} from '../src/person-usage.mjs';

const act = (s,type,payload={}) => enterpriseReducer(s,{type,...payload});
const request = (s,id,status='completed',extra={}) => ({id,userId:'user01',modelId:'MODEL-A',departmentCode:'DA',departmentSnapshot:['DA'],status,createdAt:s.now-1000,attemptIds:[`${id}-A`],...extra});
const attempt = (id,extra={}) => ({id:`${id}-A`,requestId:id,userId:'user01',modelId:'MODEL-A',cost:null,reservation:0,...extra});

test('current person totals keep requests, retries, unknown usage and reservations separate',()=>{
  const s=enterpriseInitial('ready');
  s.requests.push(structuredClone(s.requests[0]));
  s.attempts.push(structuredClone(s.attempts[0]));
  const data=buildPersonUsage(s,'user01');
  assert.equal(data.summary.requests,6);
  assert.equal(data.summary.forwarded,5);
  assert.equal(data.summary.attempts,6);
  assert.equal(data.summary.retries,1);
  assert.equal(data.summary.successRate,40);
  assert.equal(data.summary.cost,10);
  assert.equal(data.summary.unknownCost,1);
  assert.equal(data.summary.reserved,5);
  assert.equal(data.summary.tokenReports,0);
  assert.equal(data.summary.unknownUsage,6);
  assert.equal(data.summary.p95,null);
});

test('reported zero, partial usage, invalid values and token subsets remain distinguishable',()=>{
  const s=enterpriseInitial('ready');
  s.requests=['one','two','three','four'].map(id=>request(s,id));
  s.attempts=[attempt('one',{cost:0,usage:{inputTokens:100,outputTokens:20,cacheReadInputTokens:30,reasoningOutputTokens:5}}),attempt('two',{cost:2,usage:{totalTokens:0,inputTokens:0,outputTokens:0}}),attempt('three',{usage:{inputTokens:7}}),attempt('four',{cost:-1,usage:{totalTokens:NaN,inputTokens:-10,outputTokens:Infinity}})];
  const data=buildPersonUsage(s,'user01');
  assert.equal(data.summary.tokens,120);
  assert.equal(data.summary.tokenReports,2);
  assert.equal(data.summary.unknownUsage,2);
  assert.equal(data.summary.inputTokens,107);
  assert.equal(data.summary.cacheTokens,30);
  assert.equal(data.summary.reasoningTokens,5);
  assert.equal(data.summary.cost,2);
  assert.equal(data.summary.costReports,2);
  assert.equal(data.summary.unknownCost,2);
  assert.deepEqual(usageForRow(data.rows.find(row=>row.id==='two')),{tokens:0,cost:2,missing:0,pending:0});
  assert.deepEqual(usageForRow(data.rows.find(row=>row.id==='four')),{tokens:null,cost:null,missing:1,pending:1});
});

test('Shanghai date boundaries, model and result filters apply to every representation',()=>{
  const s=enterpriseInitial('ready'),start=dayStart(s.now);
  s.requests=[request(s,'midnight','completed',{createdAt:start,modelId:'MODEL-B'}),request(s,'yesterday','failed',{createdAt:start-1}),request(s,'future','completed',{createdAt:s.now+1}),request(s,'old','completed',{createdAt:start-7*86400000}),request(s,'reject','rejected',{attemptIds:[]})];
  s.attempts=s.requests.filter(row=>row.attemptIds.length).map(row=>attempt(row.id,{cost:1}));
  const today=buildPersonUsage(s,'user01',{date:'today'});
  assert.deepEqual(today.rows.map(row=>row.id).sort(),['midnight','reject']);
  assert.equal(today.daily[0].requests,2);
  const filtered=buildPersonUsage(s,'user01',{model:'MODEL-B',result:'completed'});
  assert.equal(filtered.summary.requests,1);
  assert.equal(filtered.models.length,1);
  assert.equal(filtered.daily.reduce((sum,day)=>sum+day.requests,0),1);
  assert.equal(buildPersonUsage(s,'user01',{result:'preflightRejected'}).summary.requests,1);
});

test('permissions include current person scope and historical request scope, including model choices',()=>{
  const s=act(enterpriseInitial('ready'),'SET_ROLE',{role:'departmentAdmin'});
  s.requests=[request(s,'allowed'),request(s,'historical','completed',{departmentCode:'DB',departmentSnapshot:['DB'],modelId:'SECRET-MODEL'}),request(s,'other','completed',{userId:'user02'})];
  s.attempts=[attempt('allowed',{cost:1}),attempt('allowed',{id:'stray',cost:100}),attempt('allowed',{id:'allowed-A',userId:'user02',cost:1000}),attempt('historical',{cost:50})];
  const data=buildPersonUsage(s,'user01');
  assert.deepEqual(data.rows.map(row=>row.id),['allowed']);
  assert.equal(data.summary.cost,1);
  assert.deepEqual(personUsageModels(s,'user01'),['MODEL-A']);
  assert.equal(buildPersonUsage(s,'user02').forbidden,true);
  assert.deepEqual(personUsageModels(s,'user02'),[]);
});

test('P95 uses successful forwarded requests with valid duration and never invents a sample',()=>{
  const s=enterpriseInitial('ready');
  s.requests=[request(s,'one','completed',{durationMs:1000}),request(s,'two','completed',{durationMs:2000}),request(s,'three','failed',{durationMs:90000}),request(s,'four','completed',{durationMs:NaN}),request(s,'no-attempt','completed',{durationMs:99999,attemptIds:[]})];
  s.attempts=['one','two','three','four'].map(id=>attempt(id));
  const summary=buildPersonUsage(s,'user01').summary;
  assert.equal(summary.latencySamples,2);
  assert.equal(summary.p95,2000);
  assert.equal(summary.successRate,75);
  assert.equal(buildPersonUsage(s,'user01',{result:'failed'}).summary.p95,null);
});

test('chart preview is isolated from accounts and ledger and works within authorized descendants',()=>{
  const s=act(enterpriseInitial('ready'),'SET_ROLE',{role:'departmentAdmin'}),before=structuredClone(s);
  s.users=s.users.map(user=>user.id==='user01'?{...user,departmentCode:'DA1'}:user);
  const preview=personUsageSample(s,'user01'),data=buildPersonUsage(preview,'user01');
  assert.ok(data.summary.requests>0);
  assert.equal(data.models.length,2);
  assert.ok(data.summary.unknownUsage>0);
  assert.ok(data.summary.tokenReports>0);
  assert.deepEqual(preview.users,s.users);
  assert.deepEqual(preview.budget,s.budget);
  assert.deepEqual(s.requests,before.requests);
  assert.deepEqual(s.attempts,before.attempts);
  assert.ok(preview.requests.every(row=>row.departmentSnapshot.includes('DA')));
});

test('quick disable validates reason, account and read version before any business write',()=>{
  const s=enterpriseInitial('ready'),target=s.users.find(user=>user.id==='user02');
  for(const payload of [{reason:''},{reason:'验证',confirmLogin:'wrong'},{reason:'验证',confirmLogin:target.login,version:0}]){
    const next=act(s,'DISABLE_USER',{id:target.id,version:target.version,...payload});
    assert.equal(next.lastResult.ok,false);
    assert.deepEqual(next.users,s.users);
    assert.deepEqual(next.tasks,s.tasks);
    assert.deepEqual(next.budget,s.budget);
    assert.deepEqual(next.managementLogs,s.managementLogs);
  }
});

test('repeat disable is idempotent and re-enable restores pending credential state',()=>{
  let s=enterpriseInitial('ready');
  s.users=s.users.map(user=>user.id==='user02'?{...user,status:'pendingPassword'}:user);
  const target=s.users.find(user=>user.id==='user02'),action={id:target.id,version:target.version,reason:'验证快捷禁用',confirmLogin:target.login};
  s=act(s,'DISABLE_USER',action);
  assert.equal(s.lastResult.ok,true);
  const disabled=s.users.find(user=>user.id===target.id),logs=s.managementLogs.length;
  const repeated=act(s,'DISABLE_USER',action);
  assert.equal(repeated.lastResult.ok,true);
  assert.deepEqual(repeated.users,s.users);
  assert.equal(repeated.managementLogs.length,logs);
  s=act(repeated,'ENABLE_USER',{id:target.id,version:disabled.version,reason:'验证资格恢复'});
  assert.equal(s.users.find(user=>user.id===target.id).status,'pendingPassword');
});

test('last available administrator and read-only department roles cannot disable accounts',()=>{
  let s=enterpriseInitial('ready');
  s.users=s.users.map(user=>user.id==='admin02'?{...user,status:'disabled'}:user);
  let next=act(s,'DISABLE_USER',{id:'admin01',confirmLogin:'admin01',reason:'验证保护',version:1});
  assert.equal(next.lastResult.ok,false);
  assert.match(next.lastResult.message,/最后一个/);
  assert.deepEqual(next.users,s.users);
  s=act(enterpriseInitial('ready'),'SET_ROLE',{role:'departmentAdmin'});
  next=act(s,'DISABLE_USER',{id:'user01',confirmLogin:'user01',reason:'越权验证',version:1});
  assert.equal(next.lastResult.ok,false);
  assert.deepEqual(next.users,s.users);
});
