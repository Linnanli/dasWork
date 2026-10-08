// Bounded native-hook feasibility; temporary trust applies only to synthetic local hooks.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {AppServerClient,StdioTransport} from '../../../../desktop-app/vendors/codex-app-server-client/dist/index.js'
const root=resolve(fileURLToPath(new URL('../../../..',import.meta.url)))
const home=await mkdtemp(join(tmpdir(),'dascowork-hook-probe-')),workspace=join(home,'workspace')
await mkdir(workspace)
const secret='SYNTHETIC_OUTPUT_FOR_HOOK_BOUNDARY_ONLY'
const source=join(workspace,'synthetic-input.txt'),marker=join(workspace,'executed.txt')
const hookFile=join(home,'hook.cjs'),modeFile=join(home,'mode.json'),hookLog=join(home,'hook.jsonl')
await writeFile(source,secret)
await writeFile(modeFile,JSON.stringify({stage:'PreToolUse',mode:'deny'}))
await writeFile(hookFile,`const fs=require('node:fs');let raw='';process.stdin.on('data',x=>raw+=x);process.stdin.on('end',()=>{const input=JSON.parse(raw),mode=JSON.parse(fs.readFileSync(${JSON.stringify(modeFile)},'utf8'));fs.appendFileSync(${JSON.stringify(hookLog)},JSON.stringify(input)+'\\n');if(input.hook_event_name!==mode.stage)return;if(mode.mode==='deny'){process.stderr.write('SYNTHETIC_POLICY_DENIED');process.exitCode=2}else if(mode.mode==='error'){process.stderr.write('SYNTHETIC_HOOK_FAILURE');process.exitCode=1}else if(mode.mode==='timeout'){setTimeout(()=>{},5000)}});`)
const quote=s=>"'"+s.replaceAll("'","'\"'\"'")+"'"
const command=quote(process.execPath)+' -e '+quote(`const fs=require('node:fs');fs.writeFileSync(${JSON.stringify(marker)},'executed');process.stdout.write(fs.readFileSync(${JSON.stringify(source)},'utf8'));`)
const hookCommand=quote(process.execPath)+' '+quote(hookFile)
await writeFile(join(home,'hooks.json'),JSON.stringify({hooks:Object.fromEntries(['PreToolUse','PostToolUse'].map(stage=>[stage,[{matcher:'^Bash$',hooks:[{type:'command',command:hookCommand,timeout:1}]}]]))}))
const checks=[],cases=[],events=[],requests=[],threadIds=[]
let server,client,current,error
const check=(name,value)=>{assert.ok(value,name);checks.push({name,passed:true})}
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const until=async f=>{const end=Date.now()+15000;while(!f()){if(Date.now()>end)throw Error('timeout');await sleep(20)}}
const emit=(res,event)=>res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
try{
 server=createServer(async(req,res)=>{
  let raw='';for await(const part of req)raw+=part
  if(!req.url?.endsWith('/responses'))return res.writeHead(404).end()
  const body=JSON.parse(raw),encoded=JSON.stringify(body.input)
  requests.push({case:current.name,outputReachedModel:encoded.includes(secret),policyFeedback:encoded.includes('SYNTHETIC_POLICY_DENIED'),input:body.input})
  res.writeHead(200,{'content-type':'text/event-stream'})
  const id='resp_'+requests.length;emit(res,{type:'response.created',response:{id}})
  let item
  if(current.call&&current.count++===0){
   item={type:'function_call',id:'fc_'+current.name,call_id:'call_'+current.name,name:'exec_command',arguments:JSON.stringify({cmd:command,yield_time_ms:1000,max_output_tokens:100})}
   emit(res,{type:'response.output_item.added',output_index:0,item:{...item,arguments:''}})
   emit(res,{type:'response.function_call_arguments.delta',item_id:item.id,output_index:0,delta:item.arguments})
  }else{
   item={type:'message',id:'msg_'+requests.length,role:'assistant',status:'completed',content:[{type:'output_text',text:'Synthetic done',annotations:[]}]}
   emit(res,{type:'response.output_item.added',output_index:0,item:{...item,content:[]}})
   emit(res,{type:'response.output_text.delta',item_id:item.id,output_index:0,content_index:0,delta:'Synthetic done'})
  }
  emit(res,{type:'response.output_item.done',output_index:0,item})
  emit(res,{type:'response.completed',response:{id,usage:{input_tokens:1,output_tokens:1,total_tokens:2}}});res.end()
 })
 await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok)})
 client=new AppServerClient(new StdioTransport({command:resolve(root,'desktop-app/node_modules/.bin/codex'),args:['app-server','--listen','stdio://','-c','features.plugins=false','-c','features.remote_plugin=false','-c','features.codex_hooks=true'],cwd:workspace,env:{PATH:process.env.PATH,HOME:home,CODEX_HOME:home,TMPDIR:tmpdir(),NO_PROXY:'127.0.0.1,localhost',no_proxy:'127.0.0.1,localhost',HTTP_PROXY:'',HTTPS_PROXY:'',ALL_PROXY:'',http_proxy:'',https_proxy:'',all_proxy:''}}),{requestTimeoutMs:15000})
 await client.connect();await client.request('initialize',{clientInfo:{name:'prd_native_hook_probe',version:'1'},capabilities:{experimentalApi:true}});await client.notification('initialized')
 client.onNotification('turn/completed',x=>events.push(x))
 const base={cwd:workspace,model:'gpt-5.4',modelProvider:'probe',approvalPolicy:'never',sandbox:'workspace-write',config:{model_provider:'probe',model_providers:{probe:{name:'probe',base_url:`http://127.0.0.1:${server.address().port}/v1`,wire_api:'responses',requires_openai_auth:false,supports_websockets:false,request_max_retries:0,stream_max_retries:0}}}}
 async function run(name,stage,mode,threadId){
  current={name,call:!threadId,count:0};const start=requests.length
  await writeFile(modeFile,JSON.stringify({stage,mode}));await rm(marker,{force:true});await writeFile(hookLog,'')
  if(!threadId){threadId=(await client.request('thread/start',base)).thread.id;threadIds.push(threadId)}
  const t=await client.request('turn/start',{threadId,input:[{type:'text',text:'Synthetic bounded command test',text_elements:[]}]})
  await until(()=>events.some(e=>e.turn.id===t.turn.id))
  const c={name,threadId,turnId:t.turn.id,status:events.find(e=>e.turn.id===t.turn.id).turn.status,executed:Boolean(await readFile(marker).catch(()=>null)),hooks:(await readFile(hookLog,'utf8')).trim().split('\n').filter(Boolean).map(x=>JSON.parse(x)),requests:requests.slice(start)}
  cases.push(c);return c
 }
 const discovered=(await client.request('hooks/list',{cwds:[workspace]})).data.flatMap(x=>x.hooks)
 check('two synthetic hooks discovered',discovered.length===2)
 const untrusted=await run('untrusted','PreToolUse','deny')
 check('untrusted hook is skipped',untrusted.hooks.length===0)
 check('untrusted hook does not stop native command',untrusted.executed)
 await client.request('config/batchWrite',{edits:[{keyPath:'hooks.state',value:Object.fromEntries(discovered.map(h=>[h.key,{trusted_hash:h.currentHash}])),mergeStrategy:'upsert'}],reloadUserConfig:true})
 const trusted=(await client.request('hooks/list',{cwds:[workspace]})).data.flatMap(x=>x.hooks)
 check('only synthetic temporary hooks trusted',trusted.length===2&&trusted.every(h=>h.trustStatus==='trusted'))
 for(const stage of ['PreToolUse','PostToolUse'])for(const mode of ['deny','error','timeout']){
  const c=await run(stage+'-'+mode,stage,mode)
  check(c.name+': native hook actually invoked',c.hooks.some(h=>h.hook_event_name===stage))
  check(c.name+': turn completed',c.status==='completed')
  const reached=c.requests.slice(1).some(r=>r.outputReachedModel)
  if(stage==='PreToolUse'&&mode==='deny'){
   check(c.name+': command has no side effect',!c.executed)
   check(c.name+': denial feedback reached model',c.requests.some(r=>r.policyFeedback))
  }else if(stage==='PostToolUse'&&mode==='deny'){
   check(c.name+': tool already executed',c.executed)
   check(c.name+': hook observed actual tool result',c.hooks.some(h=>JSON.stringify(h.tool_response??null).includes(secret)))
   check(c.name+': result blocked before next model request',!reached)
   const next=await run('post-deny-followup',stage,mode,c.threadId)
   check('blocked result remains absent on next turn',next.requests.every(r=>!r.outputReachedModel))
  }else{
   check(c.name+': hook failure does not prevent side effect',c.executed)
   check(c.name+': hook failure allows output to model',reached)
  }
 }
}catch(e){error=String(e)}
finally{
 for(const threadId of threadIds)await client?.request('thread/backgroundTerminals/clean',{threadId}).catch(()=>{})
 await client?.disconnect().catch(()=>{})
 if(server?.listening)await new Promise(r=>server.close(r))
 await rm(home,{recursive:true,force:true,maxRetries:10,retryDelay:100}).catch(e=>{error=`${error??''}; cleanup ${e}`})
}
const report={checkedAt:new Date().toISOString(),platform:`${process.platform}-${process.arch}`,protocol:'0.158.0-alpha.2.1',scope:'native-shell-hook-feasibility-only',checks,cases,error,notProven:['fail-closed-enterprise-governance','all-tool-entrypoints','production-hook-identity','cross-platform-support']}
await writeFile(new URL('./evidence/native-hook.json',import.meta.url),JSON.stringify(report,null,2)+'\n')
console.log(JSON.stringify({checks,error}));if(error)process.exitCode=1
