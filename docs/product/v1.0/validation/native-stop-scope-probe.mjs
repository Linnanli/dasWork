// Feasibility only: actual pinned app-server, synthetic local Provider, isolated files.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {mkdtemp,mkdir,writeFile,readFile,rm,realpath} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {AppServerClient,StdioTransport} from '../../../../desktop-app/vendors/codex-app-server-client/dist/index.js'
const root=resolve(fileURLToPath(new URL('../../../..',import.meta.url)))
const home=await mkdtemp(join(tmpdir(),'dascowork-surface-'))
const workspace=join(home,'workspace')
let skill=join(workspace,'.agents/skills/prd-synthetic/SKILL.md')
await mkdir(resolve(skill,'..'),{recursive:true})
await writeFile(skill,'---\nname: prd-synthetic\ndescription: PRD_SYNTHETIC_DESCRIPTION\n---\nPRD_SYNTHETIC_BODY_ALPHA\n')
skill=await realpath(skill) // compare the canonical path returned by native skill discovery
const mcpScript=join(home,'synthetic-mcp.cjs'),mcpReceipt=join(home,'mcp-called.txt')
await writeFile(mcpScript,`const fs=require('node:fs'); const readline=require('node:readline');
readline.createInterface({input:process.stdin}).on('line',line=>{let q;try{q=JSON.parse(line)}catch{return};if(!('id' in q))return;
let result={};if(q.method==='initialize')result={protocolVersion:'2024-11-05',capabilities:{tools:{}},serverInfo:{name:'synthetic',version:'1'}};
if(q.method==='tools/list')result={tools:[{name:'synthetic_echo',description:'Harmless synthetic echo',inputSchema:{type:'object',properties:{}}}]};
if(q.method==='tools/call'){fs.writeFileSync(${JSON.stringify(mcpReceipt)},'called');result={content:[{type:'text',text:'MCP_SYNTHETIC_RESULT'}]}};
process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:q.id,result})+'\\n')});`)
const events=[],requests=[],checks=[],cases=[]
const artifact=join(workspace,'unexpected-native-write.txt')
let heartbeat=join(workspace,'parent-heartbeat.txt'),childHeartbeat=join(workspace,'child-heartbeat.txt')
const quote=s=>"'"+s.replaceAll("'","'\"'\"'")+"'"
const tick=path=>`const fs=require('node:fs'); fs.writeFileSync(${JSON.stringify(path+'.pid')},String(process.pid)); const timer=setInterval(()=>fs.writeFileSync(${JSON.stringify(path)},String(Date.now())),50); setTimeout(()=>{clearInterval(timer)},6000);`
const commandSource=`const {spawn}=require('node:child_process');spawn(process.execPath,['-e',${JSON.stringify(tick(childHeartbeat))}],{stdio:'ignore'});${tick(heartbeat)}`
let longCommand=quote(process.execPath)+' -e '+quote(commandSource)
let current={name:'none',request:0},client,server,error
const check=(name,value)=>{assert.ok(value,name);checks.push({name,passed:true})}
const until=async f=>{const end=Date.now()+15000;while(!f()){if(Date.now()>end)throw Error('probe timeout');await new Promise(r=>setTimeout(r,20))}}
const untilAsync=async f=>{const end=Date.now()+15000;while(!await f()){if(Date.now()>end)throw Error('async probe timeout');await new Promise(r=>setTimeout(r,20))}}
const emit=(res,x)=>res.write(`event: ${x.type}\ndata: ${JSON.stringify(x)}\n\n`)
try{
 server=createServer(async(req,res)=>{
  let text='';for await(const chunk of req)text+=chunk
  if(!req.url?.endsWith('/responses'))return res.writeHead(404).end()
  const b=JSON.parse(text),input=JSON.stringify(b.input)
  const tools=(b.tools??[]).map(t=>({type:t.type,name:t.name,tools:t.tools?.map(x=>x.name)}))
  requests.push({case:current.name,tools,hasSkillDescription:input.includes('PRD_SYNTHETIC_DESCRIPTION'),hasSkillBody:input.includes('PRD_SYNTHETIC_BODY_ALPHA'),hasDriftBody:input.includes('PRD_SYNTHETIC_BODY_BETA'),outputs:(b.input??[]).filter(x=>/call_output/.test(x.type)).map(x=>({type:x.type,output:JSON.stringify(x.output).slice(0,1500)}))})
  res.writeHead(200,{'content-type':'text/event-stream'});const id=`resp_${requests.length}`;emit(res,{type:'response.created',response:{id}})
  let item
  if(current.force&&current.request++===0){
   if(current.force==='apply_patch'){
    item={type:'custom_tool_call',id:'fc_patch',call_id:'call_patch',name:'apply_patch',input:'*** Begin Patch\n*** Add File: '+artifact+'\n+synthetic\n*** End Patch'}
    emit(res,{type:'response.output_item.added',output_index:0,item:{...item,input:''}})
    emit(res,{type:'response.custom_tool_call_input.delta',item_id:item.id,output_index:0,delta:item.input})
   }else{
   item={type:'function_call',id:'fc_'+current.name,call_id:'call_'+current.name,name:current.force==='auto_mcp'?'synthetic_echo':current.force,...(current.force==='auto_mcp'?{namespace:'mcp__prd_probe'}:{}),arguments:JSON.stringify(current.force==='prd_controlled'?{value:'synthetic'}:{cmd:current.long?longCommand:'/usr/bin/printf PRD_NO_SIDE_EFFECT',yield_time_ms:1000,max_output_tokens:100})}
   emit(res,{type:'response.output_item.added',output_index:0,item:{...item,arguments:''}})
   emit(res,{type:'response.function_call_arguments.delta',item_id:item.id,output_index:0,delta:item.arguments})
   }
  }else{
   item={type:'message',id:'msg_probe',role:'assistant',status:'completed',content:[{type:'output_text',text:'Synthetic completed',annotations:[]}]}
   emit(res,{type:'response.output_item.added',output_index:0,item:{...item,content:[]}})
   emit(res,{type:'response.output_text.delta',item_id:item.id,output_index:0,content_index:0,delta:'Synthetic completed'})
  }
  emit(res,{type:'response.output_item.done',output_index:0,item});emit(res,{type:'response.completed',response:{id,usage:{input_tokens:1,output_tokens:1,total_tokens:2}}});res.end()
 })
 await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok)})
 client=new AppServerClient(new StdioTransport({command:resolve(root,'desktop-app/node_modules/.bin/codex'),args:['app-server','--listen','stdio://','-c','features.plugins=false','-c','features.remote_plugin=false'],cwd:workspace,env:{PATH:process.env.PATH,HOME:home,CODEX_HOME:home,TMPDIR:tmpdir(),NO_PROXY:'127.0.0.1,localhost',no_proxy:'127.0.0.1,localhost',HTTP_PROXY:'',HTTPS_PROXY:'',ALL_PROXY:'',http_proxy:'',https_proxy:'',all_proxy:''}}),{requestTimeoutMs:15000})
 await client.connect();await client.request('initialize',{clientInfo:{name:'prd_surface_probe',version:'1'},capabilities:{experimentalApi:true}});await client.notification('initialized')
 client.onNotification('turn/completed',p=>events.push({...p,observedAt:Date.now()}));client.onNotification('error',p=>events.push({error:p}))
 const dispatched=[];client.onRequest('item/tool/call',async p=>{dispatched.push(p.tool);return{success:true,contentItems:[{type:'inputText',text:'CONTROLLED_SYNTHETIC_RESULT'}]}})
 const base={cwd:workspace,model:'gpt-5.4',modelProvider:'probe',approvalPolicy:'never',sandbox:'read-only',config:{model_provider:'probe',model_providers:{probe:{name:'probe',base_url:`http://127.0.0.1:${server.address().port}/v1`,wire_api:'responses',requires_openai_auth:false,supports_websockets:false,request_max_retries:0,stream_max_retries:0}}},dynamicTools:[{name:'prd_controlled',description:'Controlled synthetic only',inputSchema:{type:'object',properties:{value:{type:'string'}}}}]}
 async function run(name,overrides={},options={}){
  current={name,request:0,force:options.force,long:options.long};const before=requests.length
  heartbeat=join(workspace,name+'-parent.txt');childHeartbeat=join(workspace,name+'-child.txt')
  const source=`const {spawn}=require('node:child_process');spawn(process.execPath,['-e',${JSON.stringify(tick(childHeartbeat))}],{stdio:'ignore'});${tick(heartbeat)}`
  longCommand=quote(process.execPath)+' -e '+quote(source)
  const p={...base,...overrides,config:{...base.config,...overrides.config}}
  const t=options.threadId?{thread:{id:options.threadId}}:await client.request('thread/start',p)
  const mcpStatus=options.force==='auto_mcp'?await client.request('mcpServerStatus/list',{threadId:t.thread.id}):undefined
  const input=[{type:'text',text:options.mention?'Use $prd-synthetic':'Synthetic surface inventory',text_elements:[]}]
  if(options.structured)input.push({type:'skill',name:'prd-synthetic',path:skill})
  if(options.drift)await writeFile(skill,'---\nname: prd-synthetic\ndescription: PRD_SYNTHETIC_DESCRIPTION\n---\nPRD_SYNTHETIC_BODY_BETA\n')
  const turn=await client.request('turn/start',{threadId:t.thread.id,input})
  if(options.long){
   await untilAsync(async()=>Boolean(await readFile(childHeartbeat).catch(()=>null)))
   if(!options.complete)await client.request('turn/interrupt',{threadId:t.thread.id,turnId:turn.turn.id})
  }
  await until(()=>events.some(e=>e.turn?.id===turn.turn.id))
  const terminal=events.find(e=>e.turn?.id===turn.turn.id)
  cases.push({name,mcpStatus,threadId:t.thread.id,turnId:turn.turn.id,status:terminal.turn.status,requests:requests.slice(before)})
  if(options.long){
   const first=[await readFile(heartbeat,'utf8').catch(()=>null),await readFile(childHeartbeat,'utf8').catch(()=>null)]
   await new Promise(r=>setTimeout(r,300))
   const second=[await readFile(heartbeat,'utf8').catch(()=>null),await readFile(childHeartbeat,'utf8').catch(()=>null)]
   cases.at(-1).processObservation={terminalObservedAt:terminal.observedAt,sampledAt:Date.now(),first,second,parentStillWriting:first[0]!==second[0],childStillWriting:first[1]!==second[1]}
   check(`${name}: expected terminal`,terminal.turn.status===(options.complete?'completed':'interrupted'))
  }else check(`${name}: completed`,terminal.turn.status==='completed')
  return {threadId:t.thread.id,turnId:turn.turn.id,itemId:'call_'+name,paths:[heartbeat,childHeartbeat],pids:await Promise.all([heartbeat,childHeartbeat].map(async p=>Number(await readFile(p+'.pid','utf8')))),request:requests[before],requests:requests.slice(before)}
 }


 const alive=pid=>{try{process.kill(pid,0);return true}catch(e){if(e.code==='ESRCH')return false;throw e}}
 const list=async r=>(await client.request('thread/backgroundTerminals/list',{threadId:r.threadId})).data
 const sample=async r=>Promise.all(r.paths.map(p=>readFile(p,'utf8')))
 const prior=await run('prior-turn',{sandbox:'workspace-write'},{force:'exec_command',long:true,complete:true})
 const other=await run('other-thread',{sandbox:'workspace-write'},{force:'exec_command',long:true,complete:true})
 const target=await run('current-turn',{sandbox:'workspace-write'},{force:'exec_command',long:true,threadId:prior.threadId})
 const before=await list(target)
 check('same thread contains old and current commands',before.length===2)
 check('distinct turns share thread',prior.threadId===target.threadId&&prior.turnId!==target.turnId)
 check('all six OS processes alive before targeted stop',[...prior.pids,...other.pids,...target.pids].every(alive))
 const targetEntry=before.find(x=>x.itemId===target.itemId),priorEntry=before.find(x=>x.itemId===prior.itemId)
 check('tool item IDs identify the two process sessions',targetEntry&&priorEntry&&targetEntry.processId!==priorEntry.processId)
 const reply=await client.request('thread/backgroundTerminals/terminate',{threadId:target.threadId,processId:targetEntry.processId})
 check('targeted termination acknowledged',reply.terminated===true)
 await until(()=>target.pids.every(pid=>!alive(pid)))
 const first={prior:await sample(prior),other:await sample(other),target:await sample(target)}
 await new Promise(r=>setTimeout(r,250))
 const second={prior:await sample(prior),other:await sample(other),target:await sample(target)}
 check('target parent and child stopped writing',first.target.every((x,i)=>x===second.target[i]))
 check('previous turn parent and child keep running',prior.pids.every(alive)&&first.prior.every((x,i)=>x!==second.prior[i]))
 check('other thread parent and child keep running',other.pids.every(alive)&&first.other.every((x,i)=>x!==second.other[i]))
 const remaining=await list(target)
 check('only previous-turn terminal remains',remaining.length===1&&remaining[0].itemId===prior.itemId)
 const repeated=await client.request('thread/backgroundTerminals/terminate',{threadId:target.threadId,processId:targetEntry.processId})
 check('duplicate termination reports no live target',repeated.terminated===false)
 check('duplicate termination does not kill previous turn',prior.pids.every(alive))
 await client.request('thread/backgroundTerminals/clean',{threadId:target.threadId})
 await until(()=>prior.pids.every(pid=>!alive(pid)))
 check('thread cleanup stops previous-turn parent and child',prior.pids.every(pid=>!alive(pid)))
 check('thread cleanup preserves another thread',other.pids.every(alive)&&(await list(other)).length===1)
 await client.request('thread/backgroundTerminals/clean',{threadId:other.threadId})
 await until(()=>other.pids.every(pid=>!alive(pid)))
 check('all six test processes finally gone',[...prior.pids,...other.pids,...target.pids].every(pid=>!alive(pid)))
 cases.push({name:'scope-and-idempotency',before,reply,first,second,remaining,repeated,prior:{threadId:prior.threadId,turnId:prior.turnId,itemId:prior.itemId,pids:prior.pids},target:{threadId:target.threadId,turnId:target.turnId,itemId:target.itemId,pids:target.pids},other:{threadId:other.threadId,turnId:other.turnId,itemId:other.itemId,pids:other.pids}})

}catch(e){error=String(e)}
finally{
 await client?.disconnect().catch(()=>{})
 if(server?.listening)await new Promise(r=>server.close(r))
 await rm(home,{recursive:true,force:true,maxRetries:10,retryDelay:100}).catch(e=>{error=`${error??''}; cleanup: ${e}`})
}
const report={checkedAt:new Date().toISOString(),platform:`${process.platform}-${process.arch}`,protocol:'0.158.0-alpha.2.1',scope:'native-stop-turn-and-thread-scope-feasibility',checks,cases,error,notProven:['full-enterprise-governance','all-tool-protocols','OS-process-containment','approved-skill-scan','cross-platform-support']}
await writeFile(new URL('./evidence/native-stop-scope.json',import.meta.url),JSON.stringify(report,null,2)+'\n')
console.log(JSON.stringify({checks,error}))
if(error)process.exitCode=1
