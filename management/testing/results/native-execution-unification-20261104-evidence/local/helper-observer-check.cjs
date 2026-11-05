const fs=require('node:fs');
const fsp=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const root='/Users/nallylin/Documents/code/dasCowork';
const {_electron}=require(root+'/management/frontend/node_modules/@playwright/test');
const esbuild=require(root+'/desktop-app/node_modules/esbuild');
const executablePath=require(root+'/desktop-app/node_modules/electron');
const source=fs.readFileSync(root+'/management/frontend/tests/e2e/desktop-native-session.spec.ts','utf8');
const match=source.match(/await client\.evaluate\((\(\) => \{\s+const \{ syncBuiltinESMExports \}[\s\S]*?\n          \})\);/);
if(!match)throw Error('Observer source not found');
const code=esbuild.transformSync('const observe = '+match[1]+';', {loader:'ts',target:'es2022',platform:'node'}).code;
const observe=new Function(code+'; return observe;')();
(async()=>{
 const dir=await fsp.mkdtemp(path.join(os.tmpdir(),'daswork-observer-check-'));
 await fsp.writeFile(path.join(dir,'main.cjs'),"const {app,BrowserWindow}=require('electron'); app.whenReady().then(()=>{const window=new BrowserWindow({show:false});window.loadURL('data:text/html,probe');});");
 const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
 const client=await _electron.launch({executablePath,args:[path.join(dir,'main.cjs')],env});
 const observations=[];let buffer='';
 client.process().stdout.on('data',chunk=>{buffer+=chunk.toString('utf8');let i;while((i=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,i);buffer=buffer.slice(i+1);if(line.startsWith('DASWORK_TEST_HELPER_PROBE '))observations.push(JSON.parse(line.slice('DASWORK_TEST_HELPER_PROBE '.length)));}});
 try{
  await client.evaluate(observe);
  const result=await client.evaluate(async(_,input)=>{
   const module=process.getBuiltinModule('node:module');
   const require=module.createRequire(input.root+'/desktop-app/package.json');
   const {NativeCredentialChannel}=require('/tmp/daswork-unification-probe-channel.cjs');
   const crypto=process.getBuiltinModule('node:crypto');
   const child=process.getBuiltinModule('node:child_process');
   const channel=await NativeCredentialChannel.createSession({authorityExpiresAt:new Date(Date.now()+60000).toISOString(),signal:new AbortController().signal,requireCurrent(){},onInvalidated:async()=>{},session:{enterpriseId:crypto.randomUUID(),subjectId:'1',sessionRef:crypto.randomUUID()}});
   try{
    const probe=await new Promise(resolve=>child.execFile(process.execPath,[input.root+'/desktop-app/resources/enterprise-native/credential-helper.mjs','--probe'],{env:{...process.env,...channel.launchEnvironment()},timeout:3000,maxBuffer:1024,windowsHide:true},(error,stdout,stderr)=>resolve({success:!error&&stdout==='READY\n'&&stderr===''})));
    const output=await process.getBuiltinModule('node:util').promisify(child.execFile)(process.execPath,['-e','process.stdout.write("OK")'],{env:{...process.env,ELECTRON_RUN_AS_NODE:'1'},timeout:3000});
    return {probe,promisifyPreserved:output.stdout==='OK'&&output.stderr===''};
   }finally{await channel.close();}
  },{root});
  await client.close();
  const record={scope:'minimal Electron Main, exact test observer source, authenticated helper only; no model or enterprise Key',...result,observations};
  fs.writeFileSync(root+'/management/testing/results/native-execution-unification-20261104-evidence/local/helper-observer-check.json',JSON.stringify(record,null,2)+'\n');
  console.log(JSON.stringify(record));
  if(!result.probe.success||!result.promisifyPreserved||observations.length!==1||!observations[0].success)throw Error('Observer check failed');
 }finally{await client.close().catch(()=>{});await fsp.rm(dir,{recursive:true,force:true});}
})().catch(error=>{console.error(error.name+': '+error.message);process.exitCode=1;});
