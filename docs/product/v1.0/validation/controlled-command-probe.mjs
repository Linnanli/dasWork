// Protocol feasibility only: synthetic host decisions, real app-server command execution.
// This is not the product Registry, enterprise policy service, or a production adapter.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {mkdtemp,mkdir,writeFile,readFile,rm,realpath} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {AppServerClient,StdioTransport} from '../../../../desktop-app/vendors/codex-app-server-client/dist/index.js'
const root=resolve(fileURLToPath(new URL('../../../..',import.meta.url)))
const home=await realpath(await mkdtemp(join(tmpdir(),'dascowork-command-probe-')))
const workspace=join(home,'workspace');await mkdir(workspace)
const marker=join(workspace,'executed.txt'),heartbeat=join(workspace,'heartbeat.json')
const secret='SYNTHETIC_COMMAND_OUTPUT_ONLY'
const checks=[],cases=[],requests=[],events=[],threadIds=[]
const check=(name,value)=>{assert.ok(value,name);checks.push({name,passed:true})}
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const until=async f=>{const end=Date.now()+15000;while(!(await f())){if(Date.now()>end)throw Error('timeout');await sleep(20)}}
const emit=(res,event)=>res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
const readBeat=()=>readFile(heartbeat,'utf8').then(JSON.parse).catch(()=>null)
const alive=pid=>{try{process.kill(pid,0);return true}catch(e){if(e.code==='ESRCH')return false;throw e}}
let server,client,current,error
try{
 server=createServer(async(req,res)=>{
  let raw='';for await(const part of req)raw+=part
  if(!req.url?.endsWith('/responses'))return res.writeHead(404).end()
  const body=JSON.parse(raw)
  requests.push({case:current.name,tools:body.tools,input:body.input,outputReachedModel:JSON.stringify(body.input).includes(secret)})
  res.writeHead(200,{'content-type':'text/event-stream'})
  const id='resp_'+requests.length;emit(res,{type:'response.created',response:{id}})
  let item
  if(current.count++===0){
   item={type:'function_call',id:'fc_'+current.name,call_id:'call_'+current.name,name:'prd_controlled_command',arguments:'{}'}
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
 client=new AppServerClient(new StdioTransport({command:resolve(root,'desktop-app/node_modules/.bin/codex'),args:['app-server','--listen','stdio://','-c','features.plugins=false','-c','features.remote_plugin=false'],cwd:workspace,env:{PATH:process.env.PATH,HOME:home,CODEX_HOME:home,TMPDIR:tmpdir(),NO_PROXY:'127.0.0.1,localhost',no_proxy:'127.0.0.1,localhost',HTTP_PROXY:'',HTTPS_PROXY:'',ALL_PROXY:'',http_proxy:'',https_proxy:'',all_proxy:''}}),{requestTimeoutMs:15000})
 await client.connect();await client.request('initialize',{clientInfo:{name:'prd_controlled_command_probe',version:'1'},capabilities:{experimentalApi:true}});await client.notification('initialized')
 client.onNotification('turn/completed',x=>events.push(x))
 const reply=(text,success)=>({success,contentItems:[{type:'inputText',text}]})
 client.onRequest('item/tool/call',async p=>{
  const c=current;c.calls.push(p)
  // Synthetic failure injected outside native Hooks; no enterprise enforcement claim.
  if(c.name==='pre-unavailable')return reply('SYNTHETIC_DEPENDENCY_UNAVAILABLE',false)
  const script=c.name==='terminate'
   ?`const fs=require('node:fs');const f=()=>fs.writeFileSync(${JSON.stringify(heartbeat)},JSON.stringify({pid:process.pid,at:Date.now()}));f();const i=setInterval(f,30);setTimeout(()=>{clearInterval(i)},6000)`
   :`const fs=require('node:fs');fs.writeFileSync(${JSON.stringify(marker)},'executed');process.stdout.write(${JSON.stringify(secret)})`
  c.processId='probe-'+c.name;c.commandStartedAt=Date.now()
  try{
   c.result=await client.request('command/exec',{command:[process.execPath,'-e',script],cwd:workspace,processId:c.processId,timeoutMs:8000,outputBytesCap:4096,sandboxPolicy:c.name==='read-only'?{type:'readOnly',networkAccess:false}:{type:'workspaceWrite',writableRoots:[workspace],networkAccess:false,excludeTmpdirEnvVar:true,excludeSlashTmp:true}})
   c.commandCompletedAt=Date.now()
   if(c.name==='post-unavailable')return reply('SYNTHETIC_RESULT_INSPECTION_UNAVAILABLE',false)
   return reply(JSON.stringify(c.result),c.result.exitCode===0)
  }catch(e){c.commandError=String(e);return reply('SYNTHETIC_EXECUTION_ERROR',false)}
 })
 const base={cwd:workspace,model:'gpt-5.4',modelProvider:'probe',approvalPolicy:'never',sandbox:'read-only',environments:[],config:{web_search:'disabled',model_provider:'probe',model_providers:{probe:{name:'probe',base_url:`http://127.0.0.1:${server.address().port}/v1`,wire_api:'responses',requires_openai_auth:false,supports_websockets:false,request_max_retries:0,stream_max_retries:0}}},dynamicTools:[{name:'prd_controlled_command',description:'Bounded synthetic command only',inputSchema:{type:'object',properties:{},additionalProperties:false}}]}
 for(const name of ['allow','pre-unavailable','post-unavailable','read-only','terminate']){
  current={name,count:0,calls:[]};const c=current,start=requests.length
  await rm(marker,{force:true});await rm(heartbeat,{force:true})
  c.threadId=(await client.request('thread/start',base)).thread.id;threadIds.push(c.threadId)
  c.turnId=(await client.request('turn/start',{threadId:c.threadId,input:[{type:'text',text:'Run bounded synthetic command',text_elements:[]}]})).turn.id
  if(name==='terminate'){
   await until(async()=>Boolean(await readBeat()));c.beforeClean=await readBeat()
   c.backgroundList=await client.request('thread/backgroundTerminals/list',{threadId:c.threadId})
   await client.request('thread/backgroundTerminals/clean',{threadId:c.threadId})
   await sleep(150);c.afterClean=await readBeat()
   check('thread clean does not stop standalone command',c.afterClean.at>c.beforeClean.at&&alive(c.beforeClean.pid))
   c.terminateResponse=await client.request('command/exec/terminate',{processId:c.processId})
   await until(()=>!alive(c.beforeClean.pid));c.stoppedAt=Date.now()
   check('command terminate stops before finite natural deadline',c.stoppedAt-c.commandStartedAt<5000)
  }
  await until(()=>events.some(e=>e.turn.id===c.turnId))
  c.status=events.find(e=>e.turn.id===c.turnId).turn.status
  c.executed=Boolean(await readFile(marker).catch(()=>null));c.requests=requests.slice(start);cases.push(c)
  check(name+': host dynamic tool dispatched exactly once',c.calls.length===1)
  check(name+': same connection finishes turn without deadlock',c.status==='completed')
  const reached=c.requests.slice(1).some(r=>r.outputReachedModel)
  if(name==='allow'){
   check('allow: native sandboxed command actually writes file',c.executed&&c.result?.exitCode===0)
   check('allow: inspected output can reach model',reached)
   check('no builtin exec or patch advertised',!JSON.stringify(c.requests[0].tools).match(/"name":"(?:exec_command|write_stdin|apply_patch)"/))
  }else if(name==='pre-unavailable'){
   check('pre-unavailable: no native command submitted',!c.commandStartedAt&&!c.executed)
   check('pre-unavailable: failure feedback reaches model',JSON.stringify(c.requests.slice(1)).includes('SYNTHETIC_DEPENDENCY_UNAVAILABLE'))
  }else if(name==='post-unavailable'){
   check('post-unavailable: host receives actual executed output',c.executed&&c.result.stdout===secret)
   check('post-unavailable: withheld output absent from model requests',!reached)
  }else if(name==='read-only'){
   check('read-only: write denied by native sandbox',!c.executed&&c.result?.exitCode!==0&&Boolean(c.result?.stderr))
  }else{
   check('terminate: native command reports terminal nonzero',c.result?.exitCode!==0&&!c.commandError)
   const stopped=await readBeat();await sleep(100)
   check('terminate: no subsequent heartbeat or live process',(await readBeat()).at===stopped.at&&!alive(c.beforeClean.pid))
  }
 }
}catch(e){error=String(e)}finally{
 if(current?.processId)await client?.request('command/exec/terminate',{processId:current.processId}).catch(()=>{})
 for(const threadId of threadIds)await client?.request('thread/backgroundTerminals/clean',{threadId}).catch(()=>{})
 await client?.disconnect().catch(()=>{})
 if(server?.listening)await new Promise(r=>server.close(r))
 await rm(home,{recursive:true,force:true,maxRetries:10,retryDelay:100}).catch(e=>{error=`${error??''}; cleanup ${e}`})
}
const report={checkedAt:new Date().toISOString(),platform:`${process.platform}-${process.arch}`,protocol:'0.158.0-alpha.2.1',scope:'host-dynamic-tool-to-native-sandboxed-command-protocol-only',checks,cases,error,notProven:['product-Registry-integration','enterprise-policy-identity-or-service','all-eight-capabilities','remote-MCP-enforcement','crash-recovery','cross-platform-support']}
await writeFile(new URL('./evidence/controlled-command.json',import.meta.url),JSON.stringify(report,null,2)+'\n')
console.log(JSON.stringify({checks,error}));if(error)process.exitCode=1
