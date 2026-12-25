import {projects} from './codex-project.mjs';
import {start} from './server.mjs';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {appendFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,join,resolve} from 'node:path';
import {once} from 'node:events';
const here=dirname(fileURLToPath(import.meta.url));
function log(code){
 try{appendFileSync(join(here,'desktop.log'),new Date().toISOString()+' '+code+'\n',{mode:0o600})}catch{}
}
// Only the parent process knows the bearer. No arbitrary paths or API methods on IPC.
export function panel({server,uiKey,authorizeFile,selectCodex,selectHarness,selectAntigravity}){
 const base='http://127.0.0.1:'+server.address().port;
 async function api(body){
  const r=await fetch(base+'/ui',{method:'POST',redirect:'error',headers:{Origin:base,Authorization:'Bearer '+uiKey,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const result=await r.json();if(!r.ok)throw Error(result.error);return result
 }
 return async input=>{
  const {action,a,b,id,name,host,project,session}=input;
  let selectedId
  if(['projects','threads','selectCodex','selectHarness','selectAntigravity'].includes(action)&&input.platform&&input.platform!=='codex'){
   if(input.platform==='harness'&&selectHarness){
    if(action==='projects'||action==='threads')return selectHarness({action,project});
    selectedId=(await selectHarness({action:'selectHarness',project,session,name})).id;
   }else if(input.platform==='antigravity'&&selectAntigravity){
    if(action==='projects'||action==='threads')return selectAntigravity({action,project});
    selectedId=(await selectAntigravity({action:'selectAntigravity',project,session,name})).id;
   }else{
    const hint=input.platform==='antigravity'?'Antigravity · 此版无法列出桌面会话。需先核验专用 Sidecar 的会话归属与回传。':
     input.platform==='harness'?'DeepSeek Harness · 未接入桌面会话列表。需官方桌面宿主提供可授权的会话接口。':'不支持此平台'
    if(action!=='projects')throw Error(hint)
    return {projects:[],unsupported:true,hint}
   }
  }
  if(!selectedId&&['projects','threads'].includes(action))return selectCodex({action,project,force:input.force===true});
  if(['rememberLocal','forgetLocal'].includes(action)&&input.platform==='codex')
   return selectCodex({action,project,session,ticket:input.ticket})
  if(action==='summary')return api({action:'summary'});
  if(selectedId&&(input.platform==='harness'||input.platform==='antigravity')){
   // Already registered via selectHarness above; fall through to report.
  }else if(action==='probe')return {results:await api({action,id})};
  else if(action==='permit')return authorizeFile(input);
  else if(action==='registerLocal'&&input.platform==='codex'&&input.confirmLocal===true)
   selectedId=(await selectCodex({action,project,session,ticket:input.ticket})).id
  else if(action==='selectCodex')selectedId=(await selectCodex({action,project,session,name})).id;
  else if(action==='commit'||action==='closeScope'||action==='directSend'||action==='deleteFile')authorizeFile(input);
  else if(action==='setAllowFiles')await api({action,id,allowFiles:input.allowFiles===true});
  else if(action==='setLang')await api({action,lang:input.lang});
  else if(action==='pair')await api({action,a,b,syntheticTo:input.syntheticTo});
  else if(['pause','resume','unpair'].includes(action))await api({action,id});
  else if(action==='add'){
   if([name,host,project,session].some(v=>typeof v!=='string'||/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(v)))throw Error('请检查输入');
   await api({action,name,host,project,session})
  }else if(action!=='report')throw Error('操作不可用');
  const r=await api({action:'report'});
  return {...(selectedId?{selectedId}:{}),lang:r.lang||'zh',filesDir:r.filesDir,scopes:r.scopes,sentFiles:r.files.filter(f=>f.status==='approved'),requests:r.files.filter(f=>f.proposal&&f.status==='staged'),peers:r.peers.map(({id,name,host,session,project})=>({id,name,host,session,project})),pairs:r.pairs.filter(p=>p.active).map(({id,a,b,paused,allowFiles,summary})=>({id,a,b,paused,allowFiles:allowFiles!==false,summary}))}
 }
}
async function main(){
 if(process.platform!=='win32')throw Error('Windows required');
 const codex=projects();const bridge=start({codex});const {server}=bridge;
 try{
  await once(server,'listening');
  const handle=panel(bridge);
  const exe=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
  const proc=spawn(exe,['-NoProfile','-NonInteractive','-STA','-File',join(here,'pair.ps1')],{cwd:here,windowsHide:false,env:{...process.env,PSModulePath:join(process.env.SystemRoot,"System32","WindowsPowerShell","v1.0","Modules")},stdio:'pipe',shell:false});
  setTimeout(()=>void codex.catalog(false).catch(()=>{}),1500).unref();
  const end=once(proc,'close');
  proc.stderr.on('data',()=>log('WINDOW_ERROR'));
  proc.stdin.on('error',()=>log('PIPE_CLOSED'));
  for await(const line of createInterface({input:proc.stdout})){
   try{proc.stdin.write(JSON.stringify(await handle(JSON.parse(line)))+'\n')}
   catch(e){log('REQUEST_REJECTED');proc.stdin.write(JSON.stringify({error:e.message})+'\n')}
  }
  const [code]=await end;if(code!==0)throw Error('Window failed')
 }finally{bridge.harness?.close();bridge.antigravity?.close();server.close();server.closeAllConnections();await codex.closePicker()}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(e=>{
 const privacy=e.code?.startsWith('PROFILE_PRIVATE_'),busy=e.code==='EADDRINUSE';
 log(privacy?e.code:busy?'PORT_BUSY':'START_FAILED');
 console.error(privacy?e.message:busy?'服务端口已占用，请先关闭另一个 AI 微信窗口。':'小窗口启动失败，请检查 Windows PowerShell 和 desktop.log。');process.exitCode=1
})
