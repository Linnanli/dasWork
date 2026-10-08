// Executable specification oracle. This is not an implementation or production verification.
import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {readFixtureWorkbook} from './read-xlsx-fixture.mjs'
const json=async name=>JSON.parse(await readFile(new URL(`./fixtures/${name}`,import.meta.url),'utf8'))
const baseline=await json('baseline.json'), seed=await json('tenant.json'), expected=await json('expected.json')
const rules={
 models:({enabled,layers,deny})=>enabled.filter(x=>!deny.includes(x)&&layers.every(s=>s===null||s.includes(x))),
 budget:({limits,settled,reserved,amount})=>limits[0]!==null&&limits.every(x=>x===null||settled+reserved+amount<=x),
 history:({snapshot,currentGrants})=>snapshot.some(x=>currentGrants.includes(x)),
 readBody:({receivedAt,days,now})=>Date.parse(now)<Date.parse(receivedAt)+days*86400000,
 deleteLedger:({ageDays,unsettled,requiredByReconciliation})=>ageDays>=baseline.retention.ledgerDays&&!unsettled&&!requiredByReconciliation,
 resume:({mode,turn,unresolved})=>unresolved?'block-conflicting-work':mode==='reconnect'&&turn==='inProgress'?'attach-same-turn':turn==='inProgress'?'interrupt-and-wait':mode==='revoked'?'authorize-clean-thread':'authorize-new-turn'
}
const checks=[]
const check=(id,fn)=>{try{fn();checks.push({id,passed:true})}catch(e){checks.push({id,passed:false,error:String(e)})}}
for(const c of await json('rule-cases.json'))check(c.id,()=>assert.deepEqual(rules[c.kind](c.input),c.expected))
const imports=await json('import-cases.json')
check('A02 product input is XLSX only',()=>{assert.equal(imports.productFormat,'xlsx');assert.equal(imports.legacyCsvOnly,true)})
for(const c of imports.cases){
 const workbook=readFixtureWorkbook(await readFile(new URL(`./fixtures/${c.file}`,import.meta.url)))
 check(`A02 workbook:${c.file}`,()=>{assert.equal(workbook.sheetName,c.sheet);assert.deepEqual(workbook.rows,c.rows)})
 check(`A02 input oracle:${c.file}`,()=>{
  const [headers,...data]=workbook.rows,objects=data.map(row=>Object.fromEntries(headers.map((key,i)=>[key,row[i]])))
  let error=null
  if(c.sheet==='people'){
   const logins=objects.map(x=>x.login.toLowerCase())
   if(new Set(logins).size!==logins.length)error='DUPLICATE_LOGIN'
   else if(objects.some(x=>!['DA','DA1'].includes(x.departmentCode)))error='UNKNOWN_DEPARTMENT'
  }else{
   const parents=new Map(objects.map(x=>[x.code,x.parentCode]))
   for(const department of objects){const seen=new Set();let code=department.code;while(code){if(seen.has(code)){error='DEPARTMENT_CYCLE';break}seen.add(code);code=parents.get(code)}}
  }
  assert.equal(error,c.expectedError)
 })
 if(c.legacyFile){
  const csv=(await readFile(new URL(`./fixtures/${c.legacyFile}`,import.meta.url),'utf8')).trim().split('\n').map(row=>row.split(','))
  check(`A02 internal CSV mapping:${c.legacyFile}`,()=>{
   const [headers,...data]=csv
   const mapped=data.map(row=>{const values=Object.fromEntries(headers.map((key,i)=>[imports.legacyPeopleMapping[key]??key,row[i]]));return c.rows[0].map(key=>values[key]??'')})
   assert.deepEqual(mapped,c.rows.slice(1))
  })
 }
}
const bodyAccess=({integrity,archiveStatus,hasReadableContent,authorized,expired})=>{
 const effective=expired?'EXPIRED':integrity
 const read=authorized&&!expired&&hasReadableContent&&['COMPLETE','PARTIAL'].includes(effective)
 return {integrity:effective,archiveStatus,read,download:read?(effective==='PARTIAL'?'saved-fragments':'saved-content'):null}
}
for(const c of await json('body-status-cases.json'))check(`A11 ${c.id}`,()=>assert.deepEqual(bodyAccess(c.input),c.expected))
check('A11 request and response selected independently',()=>{
 const request=bodyAccess({integrity:'COMPLETE',archiveStatus:'PENDING',hasReadableContent:true,authorized:true,expired:false})
 const response=bodyAccess({integrity:'SAVE_FAILED',archiveStatus:null,hasReadableContent:false,authorized:true,expired:false})
 assert.deepEqual({request:request.read,response:response.read,both:request.read&&response.read},{request:true,response:false,both:false})
})
const mergePolicy=({rules,mergeMode})=>{
 const reject=error=>({publishable:false,error}),rank={ALLOW:0,WARN:1,CONFIRM:2,DENY:3}
 if(mergeMode&&mergeMode!=='deny_confirm_warn_allow')return reject('UNSUPPORTED_COMBINATION')
 if(new Set(rules.map(x=>x.ruleId)).size!==rules.length)return reject('DUPLICATE_RULE_ID')
 if(rules.some(x=>!(x.decision in rank)))return reject('UNSUPPORTED_DECISION')
 if(rules.some(x=>x.decision==='CONFIRM'&&x.confirmationScope!=='operation'))return reject('INVALID_CONFIRMATION_SCOPE')
 if(rules.some(x=>x.decision==='CONFIRM'&&(!Number.isInteger(x.confirmationTtl)||x.confirmationTtl<=0||x.confirmationTtl>300)))return reject('INVALID_CONFIRMATION_TTL')
 const sorted=[...rules].sort((a,b)=>a.ruleId.localeCompare(b.ruleId,'en'))
 const level=Math.max(...sorted.map(x=>rank[x.decision])),selected=sorted.filter(x=>rank[x.decision]===level)
 const result={publishable:true,decision:selected[0].decision,matchedRuleIds:sorted.map(x=>x.ruleId),reasons:selected.map(x=>x.reason)}
 if(result.decision==='CONFIRM')result.confirmationTtl=Math.min(...selected.map(x=>x.confirmationTtl))
 return result
}
for(const c of await json('policy-cases.json'))check(`A08 ${c.id}`,()=>{
 assert.deepEqual(mergePolicy(c.input),c.expected)
 if(c.expected.publishable)assert.deepEqual(mergePolicy({...c.input,rules:[...c.input.rules].reverse()}),c.expected)
})
for(const [file,sha] of Object.entries(await json('manifest.json'))){const data=await readFile(new URL(`./fixtures/${file}`,import.meta.url));check(`integrity:${file}`,()=>assert.equal(createHash('sha256').update(data).digest('hex'),sha))}
const rows=(await readFile(new URL('./fixtures/sales.csv',import.meta.url),'utf8')).trim().split('\n').slice(1).map(x=>x.split(','))
check('sales independently computed',()=>{const previous=rows.reduce((s,x)=>s+Number(x[1]),0),current=rows.reduce((s,x)=>s+Number(x[2]),0);assert.deepEqual({previous,current,growth:(current-previous)/previous},expected.sales)})
check('ledger conserves settlement and releases remainder',()=>{let settled=seed.budget.settled,reserved=seed.budget.reserved;reserved+=seed.budget.requestReserve;settled+=seed.budget.actualCost;reserved-=seed.budget.requestReserve;assert.deepEqual({settled,reserved},expected.budget.afterNewSettlement);settled+=seed.U1.evidenceCost;reserved-=seed.U1.reserved;assert.deepEqual({settled,reserved},expected.budget.afterU1Reconciliation)})
check('unknown is already included in reserve',()=>assert.ok(seed.budget.unknownIncludedInReserved<=seed.budget.reserved))
check('retention exact instants',()=>{const expiry=Date.parse(seed.clock)+baseline.retention.bodyDefaultDays*86400000;assert.equal(new Date(expiry).toISOString(),expected.bodyExpiry);assert.equal(new Date(expiry+86400000).toISOString(),expected.maxOnlineDeletion);assert.equal(new Date(expiry+30*86400000).toISOString(),expected.maxBackupDeletion)})
check('runtime active denominator',()=>{const active=seed.runtime.filter(x=>x.ageSeconds<=7*86400);assert.equal(active.length,expected.runtime.denominator);assert.equal(active.filter(x=>x.version==='R2').length/active.length,expected.runtime.coverage)})
check('confirmed scope defaults',()=>{assert.equal(baseline.currency,'CNY');assert.equal(baseline.timezone,'Asia/Shanghai');assert.equal(baseline.humanMfa,false);assert.equal(baseline.mfaRequiredCustomersEligible,false)})
const report={checkedAt:new Date().toISOString(),scope:'specification-fixture-consistency-only',passed:checks.every(x=>x.passed),checks,notProven:['production-business-logic','atomic-concurrency','UI','enterprise-e2e']}
await writeFile(new URL('./evidence/contracts.json',import.meta.url),JSON.stringify(report,null,2)+'\n')
console.log(JSON.stringify({passed:report.passed,count:checks.length,failures:checks.filter(x=>!x.passed)}))
if(!report.passed)process.exitCode=1
