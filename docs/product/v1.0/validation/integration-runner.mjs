// Product adapters exercise actual isolated UI/API/runtime. No default mock implementation.
import assert from 'node:assert/strict'
import {readFile,writeFile,stat,rename} from 'node:fs/promises'
import {resolve} from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
import {randomUUID} from 'node:crypto'
const cases=JSON.parse(await readFile(new URL('./fixtures/integration-cases.json',import.meta.url),'utf8'))
const positional=[],requested=[];let argumentError
for(let i=2;i<process.argv.length;i++){
 const arg=process.argv[i]
 if(arg==='--cases'||arg.startsWith('--cases=')){
  const value=arg==='--cases'?process.argv[++i]:arg.slice('--cases='.length)
  if(!value)argumentError='--cases requires comma-separated case IDs'
  else requested.push(...value.split(','))
 }else if(arg.startsWith('--'))argumentError=`Unknown option: ${arg}`
 else positional.push(arg)
}
const adapterPath=positional[0]
const output=positional[1]?resolve(positional[1]):fileURLToPath(new URL('./evidence/integration-latest.json',import.meta.url))
const selectedIds=requested.length?[...new Set(requested)]:cases.map(c=>c.id)
const selected=new Set(selectedIds)
const report={runId:randomUUID(),startedAt:new Date().toISOString(),scope:requested.length?'isolated-product-integration-selection':'isolated-product-integration',selectedCaseIds:selectedIds,status:'running',results:cases.map(c=>({id:c.id,status:'not-run'}))}
const save=async()=>{const temporary=output+'.'+report.runId+'.tmp';await writeFile(temporary,JSON.stringify(report,null,2)+'\n');await rename(temporary,output)}
await save() // a crash or invalid adapter must never leave a stale green latest report
try {
 if(argumentError)throw Error(argumentError)
 assert.ok(positional.length<=2,'Expected adapter path and optional report path')
 assert.ok(selectedIds.length&&selectedIds.every(id=>cases.some(c=>c.id===id)),'Unknown or empty case selection')
 if(!adapterPath){report.status='blocked';report.reason='PRODUCT_ADAPTER_REQUIRED';process.exitCode=2}
 else {
  const adapter=await import(pathToFileURL(resolve(adapterPath)))
  report.info=await adapter.describe()
  assert.equal(report.info.isolated,true,'Never reset or inject faults against production')
  assert.equal(report.info.synthetic,false,'Mock adapters cannot produce product pass evidence')
  for(const field of ['build','platform','environmentId','protocolVersion','agtVersion','decisionVersion'])assert.ok(report.info[field],`Missing ${field}`)
  for(const method of ['setup','act','observe','teardown'])assert.equal(typeof adapter[method],'function',`Missing ${method}`)
  for(const [index,c] of cases.entries()){
   if(!selected.has(c.id))continue
   const result=report.results[index];result.status='running';result.completedActions=[];await save()
   try {
    await adapter.setup(c.id,new URL('./fixtures/',import.meta.url))
    for(const action of c.actions){result.currentAction=action;await save();await adapter.act(c.id,action);result.completedActions.push(action)}
    const actual=await adapter.observe(c.id)
    for(const [key,value] of Object.entries(c.expected))assert.deepEqual(actual.values[key],value,`${c.id}:${key}`)
    for(const kind of c.evidenceKinds){const file=actual.evidence?.[kind];assert.ok(file,`Missing evidence ${kind}`);assert.ok((await stat(resolve(file))).size>0)}
    result.status='passed';result.observed=actual
   }catch(e){result.status='failed';result.error=String(e)}
   finally {
    try{await adapter.teardown(c.id);result.cleanup='reconciled'}
    catch(e){result.status='failed';result.cleanup='unresolved';result.cleanupError=String(e);report.reason='CLEANUP_UNRESOLVED'}
    delete result.currentAction;await save()
   }
   if(report.reason==='CLEANUP_UNRESOLVED')break // never reset another case over unresolved effects
  }
  report.status=report.results.filter(x=>selected.has(x.id)).every(x=>x.status==='passed')?'passed':'failed'
  if(report.status!=='passed')process.exitCode=1
 }
}catch(e){report.status='failed';report.error=String(e);process.exitCode=1}
finally{report.finishedAt=new Date().toISOString();await save()}
console.log(JSON.stringify({runId:report.runId,status:report.status,reason:report.reason,results:report.results.map(({id,status})=>({id,status}))}))
