import {selectors} from './enterprise-model.mjs';

const DAY = 86400000, OFFSET = 8 * 3600000;
export const usageResults = {completed:'成功',failed:'失败',cancelled:'取消',unknown:'结果未知',preflightRejected:'预检拒绝',active:'进行中'};
const valid = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
export const dayStart = now => Math.floor((now + OFFSET) / DAY) * DAY - OFFSET;
const dateKey = now => new Date(now + OFFSET).toISOString().slice(0,10);
const outcome = status => ['rejected','preflightRejected'].includes(status) ? 'preflightRejected' : Object.hasOwn(usageResults,status) ? status : 'active';
const uniqueRecords = records => [...new Map(records.map(record=>[record.id,record])).values()];

export function attemptUsage(attempt) {
  const usage = attempt.usage || {};
  const total = valid(usage.totalTokens) ? usage.totalTokens : valid(usage.inputTokens) && valid(usage.outputTokens) ? usage.inputTokens + usage.outputTokens : null;
  return {total,input:valid(usage.inputTokens)?usage.inputTokens:null,output:valid(usage.outputTokens)?usage.outputTokens:null,cache:valid(usage.cacheReadInputTokens)?usage.cacheReadInputTokens:null,reasoning:valid(usage.reasoningOutputTokens)?usage.reasoningOutputTokens:null};
}

function summarize(rows) {
  const attempts = rows.flatMap(row => row.attempts);
  const usage = attempts.map(attemptUsage);
  const forwarded = rows.filter(row => row.attempts.length > 0);
  const terminal = forwarded.filter(row => ['completed','failed','cancelled','unknown'].includes(row.result));
  const completed = forwarded.filter(row => row.result === 'completed');
  const durations = completed.filter(row => valid(row.durationMs)).map(row => row.durationMs).sort((a,b)=>a-b);
  const results = Object.fromEntries(Object.keys(usageResults).map(key => [key,rows.filter(row => row.result === key).length]));
  const tokenSum = field => usage.reduce((sum,item)=>sum+(item[field]??0),0);
  const tokenCoverage = field => usage.filter(item=>item[field]!==null).length;
  const costs = attempts.filter(item=>valid(item.cost));
  return {
    requests:rows.length,forwarded:forwarded.length,attempts:attempts.length,retries:rows.reduce((sum,row)=>sum+Math.max(0,row.attempts.length-1),0),
    completed:completed.length,terminal:terminal.length,successRate:terminal.length?completed.length/terminal.length*100:null,results,
    tokens:tokenSum('total'),tokenReports:tokenCoverage('total'),unknownUsage:attempts.length-tokenCoverage('total'),
    inputTokens:tokenSum('input'),outputTokens:tokenSum('output'),cacheTokens:tokenSum('cache'),reasoningTokens:tokenSum('reasoning'),
    inputReports:tokenCoverage('input'),outputReports:tokenCoverage('output'),cacheReports:tokenCoverage('cache'),reasoningReports:tokenCoverage('reasoning'),
    cost:costs.reduce((sum,item)=>sum+item.cost,0),costReports:costs.length,unknownCost:attempts.length-costs.length,
    reserved:attempts.filter(item=>!valid(item.cost)).reduce((sum,item)=>sum+(valid(item.reservation)?item.reservation:0),0),
    p95:durations.length?durations[Math.ceil(durations.length*.95)-1]:null,latencySamples:durations.length,
    activeDays:new Set(forwarded.map(row=>dateKey(row.createdAt))).size,
  };
}

export function usageForRow(row) {
  const summary = summarize([row]);
  return {tokens:summary.tokenReports?summary.tokens:null,cost:summary.costReports?summary.cost:null,missing:summary.unknownUsage,pending:summary.unknownCost};
}

export function personUsageModels(s, userId) {
  if (!selectors.canAccessUser(s,userId)) return [];
  return [...new Set(selectors.visibleRequests(s).filter(row=>row.userId===userId).map(row=>row.modelId))];
}

export function buildPersonUsage(s, userId, {date='7days',model='all',result='all'}={}) {
  const days = date === 'today' ? 1 : date === '30days' ? 30 : 7;
  const start = dayStart(s.now)-(days-1)*DAY;
  const allowed = selectors.canAccessUser(s,userId);
  const requests = allowed ? uniqueRecords(selectors.visibleRequests(s).filter(row=>row.userId===userId && row.createdAt>=start && row.createdAt<=s.now && (model==='all'||row.modelId===model))) : [];
  const rows = requests.map(row=>({...row,result:outcome(row.status),attempts:uniqueRecords(s.attempts.filter(attempt=>attempt.requestId===row.id && attempt.userId===userId && row.attemptIds.includes(attempt.id)))})).filter(row=>result==='all'||row.result===result).sort((a,b)=>b.createdAt-a.createdAt);
  const models = [...new Set(rows.map(row=>row.modelId))].map(id=>({id,name:s.models.find(model=>model.id===id)?.name||id,...summarize(rows.filter(row=>row.modelId===id))})).sort((a,b)=>b.requests-a.requests||a.id.localeCompare(b.id));
  const daily = Array.from({length:days},(_,index)=>{const day=start+index*DAY;return {date:dateKey(day),...summarize(rows.filter(row=>dayStart(row.createdAt)===day))};});
  return {forbidden:!allowed,start,end:s.now,rows,models,daily,summary:summarize(rows)};
}

// Separate preview records; never inserted into the shared requests, accounts or ledger.
export function personUsageSample(s, userId) {
  const requests=[],attempts=[];
  const departmentCode=s.users.find(user=>user.id===userId)?.departmentCode;
  const departmentSnapshot=[],seen=new Set();
  let ancestor=departmentCode;
  while(ancestor&&!seen.has(ancestor)){seen.add(ancestor);departmentSnapshot.unshift(ancestor);ancestor=s.departments.find(department=>department.code===ancestor)?.parentCode;}
  for(let day=0;day<14;day++) {
    const count=[5,8,4,10,6,9,7][day%7];
    for(let index=0;index<count;index++) {
      const modelId=index%3===0?'MODEL-B':'MODEL-A';
      const status=index===count-1&&day%3===0?'unknown':index===count-2&&day%2===0?'failed':index===0&&day%4===0?'preflightRejected':'completed';
      const createdAt=dayStart(s.now)-day*DAY+9*3600000+index*60000;
      const id=`SIM-USAGE-${day}-${index}`,attemptIds=status==='preflightRejected'?[]:[`${id}-A1`,...(index===2?[`${id}-A2`]:[])];
      requests.push({id,userId,modelId,status,createdAt,departmentCode,departmentSnapshot,priceVersion:'PRICE-1',period:'P1',attemptIds,durationMs:status==='completed'?1250+day*130+index*300:undefined});
      attemptIds.forEach((attemptId,retry)=>{
        const missing=status==='unknown',input=900+day*80+index*40,output=180+index*60;
        attempts.push({id:attemptId,requestId:id,userId,modelId,status:retry===0&&attemptIds.length>1?'failed':status,createdAt,cost:missing?null:Math.round((input+output)*.002*100)/100,reservation:missing?5:0,usage:missing?null:{inputTokens:input,outputTokens:output,cacheReadInputTokens:index%2?0:200,reasoningOutputTokens:modelId==='MODEL-B'?80:0},priceVersion:'PRICE-1'});
      });
    }
  }
  return {...s,requests,attempts};
}
