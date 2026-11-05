const { execFile } = require('node:child_process');
const { performance } = require('node:perf_hooks');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const root = '/Users/nallylin/Documents/code/dasCowork';
const esbuild = require(root + '/desktop-app/node_modules/esbuild');
const modulePath = '/tmp/daswork-unification-probe-channel.cjs';
esbuild.buildSync({entryPoints:[root+'/desktop-app/src/main/taskExecution/NativeCredentialChannel.ts'],outfile:modulePath,bundle:true,platform:'node',format:'cjs',logLevel:'silent'});
const { NativeCredentialChannel } = require(modulePath);
const executable = require(root + '/desktop-app/node_modules/electron');
(async()=>{
 const observations=[];
 for(let i=0;i<5;i++){
  const channel=await NativeCredentialChannel.createSession({authorityExpiresAt:new Date(Date.now()+60000).toISOString(),signal:new AbortController().signal,requireCurrent(){},onInvalidated:async()=>{},session:{enterpriseId:randomUUID(),subjectId:'1',sessionRef:randomUUID()}});
  const started=performance.now();
  try{
   observations.push(await new Promise(resolve=>execFile(executable,[root+'/desktop-app/resources/enterprise-native/credential-helper.mjs','--probe'],{env:{...process.env,...channel.launchEnvironment()},timeout:3000,maxBuffer:1024,windowsHide:true},(error,stdout,stderr)=>resolve({attempt:i+1,elapsedMs:Math.round(performance.now()-started),success:!error&&stdout==='READY\n'&&stderr==='',errorClass:error?.name??null,errorCode:typeof error?.code==='number'||typeof error?.code==='string'?error.code:null,signal:error?.signal??null,killed:error?.killed??false,readyOutput:stdout==='READY\n',stderrEmpty:stderr===''}))));
  }finally{await channel.close();}
 }
 const result={scope:'real Electron helper and in-memory authenticated channel only; no app-server, model or enterprise Key',outerDeadlineMs:3000,helperDeadlineMs:2000,observations};
 fs.writeFileSync(root+'/management/testing/results/native-execution-unification-20261104-evidence/local/helper-probe-diagnostic.json',JSON.stringify(result,null,2)+'\n');
 console.log(JSON.stringify(result));
})().catch(error=>{console.error(error.name);process.exitCode=1;});
