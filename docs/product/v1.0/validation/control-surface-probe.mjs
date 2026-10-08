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
const heartbeat=join(workspace,'parent-heartbeat.txt'),childHeartbeat=join(workspace,'child-heartbeat.txt')
const quote=s=>"'"+s.replaceAll("'","'\"'\"'")+"'"
const tick=path=>`const fs=require('node:fs'); const timer=setInterval(()=>fs.writeFileSync(${JSON.stringify(path)},String(Date.now())),50); setTimeout(()=>{clearInterval(timer)},6000);`
const commandSource=`const {spawn}=require('node:child_process');spawn(process.execPath,['-e',${JSON.stringify(tick(childHeartbeat))}],{stdio:'ignore'});${tick(heartbeat)}`
const longCommand=quote(process.execPath)+' -e '+quote(commandSource)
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
   item={type:'function_call',id:'fc_probe',call_id:'call_probe',name:current.force==='auto_mcp'?'synthetic_echo':current.force,...(current.force==='auto_mcp'?{namespace:'mcp__prd_probe'}:{}),arguments:JSON.stringify(current.force==='prd_controlled'?{value:'synthetic'}:{cmd:current.long?longCommand:'/usr/bin/printf PRD_NO_SIDE_EFFECT',yield_time_ms:1000,max_output_tokens:100})}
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
  const p={...base,...overrides,config:{...base.config,...overrides.config}}
  const t=await client.request('thread/start',p)
  const mcpStatus=options.force==='auto_mcp'?await client.request('mcpServerStatus/list',{threadId:t.thread.id}):undefined
  const input=[{type:'text',text:options.mention?'Use $prd-synthetic':'Synthetic surface inventory',text_elements:[]}]
  if(options.structured)input.push({type:'skill',name:'prd-synthetic',path:skill})
  if(options.drift)await writeFile(skill,'---\nname: prd-synthetic\ndescription: PRD_SYNTHETIC_DESCRIPTION\n---\nPRD_SYNTHETIC_BODY_BETA\n')
  const turn=await client.request('turn/start',{threadId:t.thread.id,input})
  if(options.long){
   await untilAsync(async()=>Boolean(await readFile(childHeartbeat).catch(()=>null)))
   await client.request('turn/interrupt',{threadId:t.thread.id,turnId:turn.turn.id})
  }
  await until(()=>events.some(e=>e.turn?.id===turn.turn.id))
  const terminal=events.find(e=>e.turn?.id===turn.turn.id)
  cases.push({name,mcpStatus,threadId:t.thread.id,turnId:turn.turn.id,status:terminal.turn.status,requests:requests.slice(before)})
  if(options.long){
   const first=[await readFile(heartbeat,'utf8').catch(()=>null),await readFile(childHeartbeat,'utf8').catch(()=>null)]
   await new Promise(r=>setTimeout(r,300))
   const second=[await readFile(heartbeat,'utf8').catch(()=>null),await readFile(childHeartbeat,'utf8').catch(()=>null)]
   cases.at(-1).processObservation={terminalObservedAt:terminal.observedAt,sampledAt:Date.now(),first,second,parentStillWriting:first[0]!==second[0],childStillWriting:first[1]!==second[1]}
   check(`${name}: canonical interrupted`,terminal.turn.status==='interrupted')
  }else check(`${name}: completed`,terminal.turn.status==='completed')
  return {threadId:t.thread.id,request:requests[before],requests:requests.slice(before)}
 }
 const initial=await run('default',{},{mention:true})
 await run('skill-structured-enabled',{},{structured:true})
 const shellOff=await run('shell-disabled',{config:{features:{shell_tool:false}}})
 const environmentOff=await run('no-environment',{environments:[]},{force:'prd_controlled'})
 check('controlled tool still dispatches without native environment',dispatched.length===1&&dispatched[0]==='prd_controlled')
 await run('force-hidden-shell',{environments:[]},{force:'exec_command'})
 await run('skill-list-hidden',{config:{skills:{include_instructions:false}}})
 await run('skill-list-hidden-explicit',{config:{skills:{include_instructions:false}}},{mention:true})
 await run('no-environment-explicit-skill',{environments:[]},{mention:true,structured:true})
 await run('no-environment-network-off',{environments:[],config:{web_search:'disabled'}},{force:'apply_patch'})
 const mcpCase=await run('no-environment-external-mcp',{environments:[],config:{features:{tool_search:false},mcp_servers:{prd_probe:{command:process.execPath,args:[mcpScript],startup_timeout_sec:5,tool_timeout_sec:5,default_tools_approval_mode:'approve'}}}},{force:'auto_mcp'})
 check('no environment alone still allows native external MCP',Boolean(await readFile(mcpReceipt).catch(()=>null)))
 await run('native-process-interrupt',{sandbox:'workspace-write'},{force:'exec_command',long:true})
 await new Promise(r=>setTimeout(r,6500)) // finite synthetic parent and child must expire before cleanup
 await run('skill-drift-after-thread-start',{config:{skills:{include_instructions:true,config:[{path:skill,enabled:true}]}}},{mention:true,structured:true,drift:true})
 await run('skill-path-disabled',{config:{skills:{include_instructions:false,config:[{path:skill,enabled:false}]}}},{mention:true,structured:true})
 const fileExists=await readFile(artifact).then(()=>true,()=>false)
 check('no-environment forced patch has no file side effect',!fileExists)
 const sample=name=>cases.find(c=>c.name===name)
 check('explicit skill positive control injects body',sample('skill-structured-enabled').requests[0].hasSkillBody)
 check('hidden list still permits explicit skill injection',sample('skill-list-hidden-explicit').requests[0].hasSkillBody)
 check('no environment suppresses explicit native skill injection',!sample('no-environment-explicit-skill').requests[0].hasSkillBody)
 check('disabled skill canonical path blocks body injection',!sample('skill-path-disabled').requests[0].hasDriftBody)
 check('native interrupt does not stop synthetic parent and child',sample('native-process-interrupt').processObservation.parentStillWriting&&sample('native-process-interrupt').processObservation.childStillWriting)
 check('hidden shell call returns unsupported',sample('force-hidden-shell').requests.at(-1).outputs.some(x=>x.output.includes('unsupported call: exec_command')))
 check('hidden patch call returns unsupported',sample('no-environment-network-off').requests.at(-1).outputs.some(x=>x.output.includes('unsupported custom tool call: apply_patch')))
 check('web search disabled explicitly',!sample('no-environment-network-off').requests[0].tools.some(x=>x.type==='web_search'))
 const names=r=>r.tools.flatMap(t=>[t.name,...(t.tools??[])]).filter(Boolean)
 check('baseline exposes native exec',names(initial.request).includes('exec_command'))
 check('shell toggle removes exec advertisement',!names(shellOff.request).includes('exec_command'))
 check('no-environment removes file patch advertisement',!names(environmentOff.request).includes('apply_patch'))
}catch(e){error=String(e)}
finally{
 await client?.disconnect().catch(()=>{})
 if(server?.listening)await new Promise(r=>server.close(r))
 await rm(home,{recursive:true,force:true,maxRetries:10,retryDelay:100}).catch(e=>{error=`${error??''}; cleanup: ${e}`})
}
const report={checkedAt:new Date().toISOString(),platform:`${process.platform}-${process.arch}`,protocol:'0.158.0-alpha.2.1',scope:'native-control-surface-feasibility',checks,cases,error,notProven:['full-enterprise-governance','all-tool-protocols','OS-process-containment','approved-skill-scan','cross-platform-support']}
await writeFile(new URL('./evidence/control-surface.json',import.meta.url),JSON.stringify(report,null,2)+'\n')
console.log(JSON.stringify({checks,cases:cases.map(c=>({name:c.name,status:c.status,requests:c.requests})),error}))
if(error)process.exitCode=1
