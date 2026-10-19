// Failure-path tests of the runner only. Never generates successful product evidence.
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
const directory=await mkdtemp(join(tmpdir(),'prd-runner-selftest-'))
const runner=fileURLToPath(new URL('./integration-runner.mjs',import.meta.url)),checks=[]
try{
 const adapter=join(directory,'adapter.mjs'),report=join(directory,'report.json')
 const run=()=>{const result=spawnSync(process.execPath,[runner,adapter,report],{encoding:'utf8'});return {exit:result.status}}
 await writeFile(report,JSON.stringify({status:'passed',runId:'old'}))
 await writeFile(adapter,"export async function describe(){throw Error('fixture connection failed')}")
 assert.equal(run().exit,1);let r=JSON.parse(await readFile(report));assert.equal(r.status,'failed');assert.notEqual(r.runId,'old');checks.push('startup failure replaces stale success')
 await writeFile(adapter,"export async function describe(){return {isolated:false,synthetic:false}}");assert.equal(run().exit,1);r=JSON.parse(await readFile(report));assert.match(r.error,/Never reset/);assert.ok(r.results.every(x=>x.status==='not-run'));checks.push('non-isolated environment rejected before setup')
 await writeFile(adapter,`export async function describe(){return {isolated:true,synthetic:false,build:'runner-fixture',platform:'fixture',environmentId:'fixture',protocolVersion:'fixture',agtVersion:'fixture',decisionVersion:'fixture'}}
 export async function setup(){throw Error('fixture setup failure')}
 export async function act(){throw Error('must not be reached')}
 export async function observe(){throw Error('must not be reached')}
 export async function teardown(){throw Error('fixture unresolved operation')}`)
 assert.equal(run().exit,1);r=JSON.parse(await readFile(report));assert.equal(r.reason,'CLEANUP_UNRESOLVED');assert.equal(r.results[0].status,'failed');assert.equal(r.results[0].cleanup,'unresolved');assert.ok(r.results.slice(1).every(x=>x.status==='not-run'));checks.push('unresolved cleanup stops later cases and saves evidence')
 let selectedRun=spawnSync(process.execPath,[runner,adapter,report,'--cases=I02'],{encoding:'utf8'})
 assert.equal(selectedRun.status,1);r=JSON.parse(await readFile(report));assert.equal(r.scope,'isolated-product-integration-selection');assert.deepEqual(r.selectedCaseIds,['I02']);assert.equal(r.results.find(x=>x.id==='I02').status,'failed');assert.ok(r.results.filter(x=>x.id!=='I02').every(x=>x.status==='not-run'));checks.push('selected case failure leaves other cases not-run')
 selectedRun=spawnSync(process.execPath,[runner,adapter,report,'--cases=I99'],{encoding:'utf8'})
 assert.equal(selectedRun.status,1);r=JSON.parse(await readFile(report));assert.ok(r.results.every(x=>x.status==='not-run'));checks.push('unknown selection rejected before setup')
 console.log(JSON.stringify({scope:'runner-failure-paths-only',passed:true,checks}))
 await writeFile(new URL('./evidence/runner-selftest.json',import.meta.url),JSON.stringify({checkedAt:new Date().toISOString(),scope:'runner-failure-paths-only',passed:true,checks},null,2)+'\n')
}finally{await rm(directory,{recursive:true,force:true})}
