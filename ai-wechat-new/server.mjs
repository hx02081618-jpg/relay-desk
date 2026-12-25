import {normalizeLang, t} from './i18n.mjs';
import {
 senderLabel as makeSenderLabel,
 formatIncomingMessage,
 textReplyNote,
 formatUnreadReminder,
 formatWatcherNote,
 formatArmWatcherReminder,
 formatFileApprovedText,
 getToolCatalog,
} from './protocol.mjs';
import {antigravityBroker} from './antigravity-broker.mjs';
import {createCodexQueueDriver} from './codex-queue.mjs';
import {harnessBroker} from './harness-broker.mjs';
import {exchange} from './exchange.mjs';
import {permissions} from './permissions.mjs';
import {profile,persist,persistFast} from './profile.mjs';
import {EventEmitter} from 'node:events';
import http from 'node:http';
import {randomBytes, timingSafeEqual, createHmac} from 'node:crypto';
import {existsSync, readFileSync, mkdirSync, unlinkSync} from 'node:fs';
import {basename, dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const here=dirname(fileURLToPath(import.meta.url));
const rand=()=>randomBytes(24).toString('hex'), now=()=>new Date().toISOString();
const fail=(status,message)=>{throw Object.assign(new Error(message),{status})};
const eq=(x,y)=>typeof x==='string'&&typeof y==='string'&&x.length===y.length&&timingSafeEqual(Buffer.from(x),Buffer.from(y));
const label=(s,n=2000)=>{if(typeof s!=='string'||!s.trim()||s.length>n)fail(400,'文字为空或超长');return s.trim()};
const stripStatusSuffix=s=>typeof s==='string'?s.replace(/(?:\s*·\s*(?:待挂监听|监听中|已加载|未加载))+$/gu,'').trim():'';
export function start({clock=Date.now,codex=null,lab=null,port=19768,stateDir,uiKey=rand(),enableHarnessBridge=false,enableAntigravityBridge=false}={}){
 const persistent=stateDir===undefined;
 if(persistent)stateDir=profile();
 const file=resolve(stateDir,'state.json');
 mkdirSync(stateDir,{recursive:true,mode:0o700});
 let db;
 try{db=JSON.parse(readFileSync(file,'utf8'))}catch(e){if(e.code!=='ENOENT')throw e;db={peers:[],pairs:[],msgs:[],files:[]}}
 const changes=new EventEmitter();changes.setMaxListeners(64);
 const currentLang=()=>normalizeLang(db.lang);
 const save=()=>{persistFast(file,JSON.stringify(db));changes.emit('change')};
 const find=(id)=>db.peers.find(x=>x.id===id)??fail(404,'会话不存在');
 const pair=(id)=>db.pairs.find(x=>x.active&&(x.a===id||x.b===id));
 const pub=({key,...x})=>x;
 const msg=(x)=>{db.msgs.push(x);save();return x};
 const attachment=(id)=>db.files.find(x=>x.id===id)??fail(404,'附件不存在');
 const meta=({data,...x})=>x;
 // In-memory only. Normal launches never receive a driver or a grant.
 const grants=new Map(), jobs=new Map();
 const codexQueue=createCodexQueueDriver();
 const harness=harnessBroker({stateDir,port:()=>server.address()?.port,writeBootstrap:persistent||enableHarnessBridge,rand,fail,clock});
 const antigravity=antigravityBroker({stateDir,port:()=>server.address()?.port,writeBootstrap:persistent||enableAntigravityBridge,rand,clock});
 const codexBridgeKey=rand();
 const codexBridgeFile=(persistent||enableHarnessBridge)?resolve(stateDir,'codex-bridge.json'):null;
 const publishCodexBridge=()=>{if(!codexBridgeFile)return;const p=server.address()?.port;if(Number.isInteger(p)&&p>1023)persist(codexBridgeFile,JSON.stringify({port:p,key:codexBridgeKey,createdAt:clock()}))};
 const removeCodexBridge=()=>{if(!codexBridgeFile)return;try{if(!existsSync(codexBridgeFile))return;const cur=JSON.parse(readFileSync(codexBridgeFile,'utf8'));if(cur?.key===codexBridgeKey)unlinkSync(codexBridgeFile)}catch{}};
 function syncHarnessPair(p){
  if(!p)return;
  for(const endpoint of [p.a,p.b]){
   const x=db.peers.find(y=>y.id===endpoint);
   if(!x)continue;
   if(x.antigravity&&!x.codex&&(!p.active||p.paused)){antigravity.notify(x.session);continue}
   if(!harness.connected||!x.harness||x.codex)continue;
   if(p.active&&!p.paused)void harness.mount({pairId:p.id,revision:p.revision??null,peerId:x.id,sessionId:x.session,project:x.project,tools:getToolCatalog('harness',currentLang())}).catch(()=>{});
   else void harness.unmount({sessionId:x.session}).catch(()=>{});
  }
 }
 function enableLab(pairId,source,target){
  if(!lab)fail(403,'真实自动唤醒未开放');
  const p=pair(source.id);
  if(!p||p.id!==pairId||source.id===target.id||pair(target.id)!==p)fail(409,'配对不匹配');
  const rev=p.revision;
  const identity=x=>JSON.stringify([x.id,x.host,x.project,x.session]);
  const a=identity(source), b=identity(target);
  const valid=()=>!p.paused&&p.revision===rev&&pair(source.id)===p&&pair(target.id)===p&&identity(find(source.id))===a&&identity(find(target.id))===b;
  if(!valid()||!lab.accepts(pub(find(source.id)),pub(find(target.id))))fail(403,'仅限指定的合成项目及会话');
  grants.set(source.id,{pairId,valid,to:target.id});
 }
 const senderLabel=peer=>makeSenderLabel(peer,currentLang());
 function deliver(m){
  const p=pair(m.from),src=find(m.from),dst=find(m.to);
  const fromLabel=senderLabel(src);
  if(dst.antigravity&&!dst.codex){
   // Persisted queue + instant reactive background watcher wakeup for Antigravity.
   antigravity.notify(dst.session);
   return;
  }
  const realHarness=!dst.codex&&dst.harness===true&&!lab&&harness.connected;
  const realCodex=!realHarness&&dst.codex===true&&!dst.synthetic&&!lab&&!codex?.synthetic;
  const auto=!realHarness&&!realCodex&&p?.syntheticTo===dst.id&&dst.codex&&dst.synthetic;
  const driver=auto?codex:lab;
  if(auto&&!codex?.accepts(pub(src),pub(dst)))fail(409,'测试身份无效');
  const rev=p?.revision;
  const g=realHarness
   ?{pairId:p.id,to:dst.id,valid:()=>p.active&&!p.paused&&p.revision===rev&&pair(dst.id)===p&&harness.connected}
   :realCodex
   ?{pairId:p.id,to:dst.id,valid:()=>p.active&&!p.paused&&p.revision===rev&&pair(dst.id)===p&&(!dst.localBinding||pinned(dst))}
   :auto?{pairId:p.id,to:dst.id,valid:()=>p.active&&!p.paused&&p.revision===rev&&p.syntheticTo===dst.id}:grants.get(m.from);
  if(!g)return;
  if(!g.valid()||g.pairId!==m.pairId||g.to!==m.to||jobs.has(m.pairId))fail(409,'配对已变化或正在处理');
  const controller=new AbortController();
  const check=()=>{
   if(controller.signal.aborted||!g.valid()||(!auto&&!realHarness&&!realCodex&&grants.get(m.from)!==g)||m.status!=='pending')throw Error('revoked')
  };
  jobs.set(m.pairId,controller);
  m.automatic=true;
  const timeout=setTimeout(()=>controller.abort(),realHarness?95000:realCodex?65000:20000);
  setImmediate(async()=>{
   try{
    check();
    if(realHarness){
     const framedText=formatIncomingMessage({fromLabel,question:m.text,note:textReplyNote(currentLang()),lang:currentLang()});
     const result=await harness.deliver({pairId:p.id,revision:rev??null,requestId:m.id,sessionId:dst.session,project:dst.project,question:m.text,fromLabel,framedText,signal:controller.signal});
     check();
     if(!result?.ok||result.nativeVerified!==true||result.completed!==true||result.requestId!==m.id||result.sessionId!==find(m.to).session||result.project!==find(m.to).project||!result.turnId||typeof result.answer!=='string'||!result.answer.trim()){
      throw Object.assign(Error(result?.reason||'DeepSeek Harness 未返回有效回执'),{status:409})
     }
     m.receipt={project:result.project,sessionId:result.sessionId,turnId:result.turnId,requestId:result.requestId,nativeVerified:true};
     m.answer=result.answer.slice(0,2000);m.status='answered';m.repliedAt=now();
     return;
    }
    if(realCodex){
     const marker=`AIW-${m.id.slice(0,12)}`;
     const framedText=formatIncomingMessage({fromLabel,marker,question:m.text,lang:currentLang()});
     const result=await codexQueue.deliver({threadId:dst.session,project:dst.project,root:dst.root,localBinding:dst.localBinding===true,requestId:m.id,question:m.text,fromLabel,framedText,signal:controller.signal});
     check();
     if(!result?.ok||result.nativeVerified!==true||result.completed!==true||result.requestId!==m.id||result.threadId!==find(m.to).session||result.project!==find(m.to).project||!result.turnId||typeof result.answer!=='string'||!result.answer.trim()){
      throw Object.assign(Error(result?.reason||'Codex 未返回有效回执'),{status:409})
     }
     m.receipt={project:result.project,threadId:result.threadId,turnId:result.turnId,queuedId:result.queuedId,requestId:result.requestId,nativeVerified:true};
     m.answer=result.answer.slice(0,2000);m.status='answered';m.repliedAt=now();
     return;
    }
    const result=await driver.run({source:pub(find(m.from)),target:pub(find(m.to)),question:m.text,check,signal:controller.signal});
    check();
    if(result.session!==find(m.to).session||result.project!==find(m.to).project||!((auto||dst.codex)?result.turnId&&typeof result.answer==='string'&&result.answer.length>0&&result.answer.length<=2000:result.answer==='42'))throw Error('wrong identity');
    if(auto||dst.codex){await verifyPair(p);check();m.receipt={project:result.project,threadId:result.session,turnId:result.turnId}}
    m.answer=result.answer;m.status='answered';m.repliedAt=now()
   }catch(e){
    if(m.status==='pending'){
     m.status='failed';
     m.reason=realHarness?(e.status===409?e.message:'DeepSeek Harness 自动投递失败，未重发'):realCodex?(e.status===409||e.status===504?e.message:'Codex 自动投递失败，未重发'):auto&&e.status===409?e.message:e.message==='NO_LOGIN'?'未登录，已停止':e.message==='DENIED'?'权限被拒，已停止':'自动投递失败，未改投其他会话'
    }
   }finally{
    clearTimeout(timeout);jobs.delete(m.pairId);save()
   }
  })
 }
 // Live local challenge. A key proves only the MCP endpoint, never a native thread.
 async function verifyPeer(x){
  if(!x.codex)return;
  if(!codex||!!x.synthetic!==codex.synthetic)fail(409,'缺少原 Codex 连接，请用小窗口启动');
  if(x.localBinding){
   if(!pinned(x)||lab)fail(409,'本地关联已失效，请重新选择')
   await codex.reviewCandidate({project:x.project,session:x.session,root:x.root})
   if(!pinned(x))fail(409,'本地关联已变更')
   return
  }
  await codex.verify(pub(x))
 }
 async function verifyPair(p){
  if(!p||p.paused)return;
  const rev=p.revision;
  for(const id of [p.a,p.b])await verifyPeer(find(id));
  if(!p.active||p.paused||rev!==p.revision)fail(409,'配对已变更或暂停')
 }
 // A remembered choice alone never registers a peer. Registration requires
 // a fresh panel ticket, explicit local consent and a second native read.
 function pinned(x){
  const links=(db.localChoices??[]).filter(y=>y.hostId==='local'&&y.session===x.session)
  return x.hostId==='local'&&!x.synthetic&&links.length===1&&links[0].project===x.project&&
   links[0].root===x.root&&links[0].peerId===x.id&&db.peers.includes(x)
 }
 let review=null
 async function selectCodex({action,project,session,name,force=false,ticket}){
  if(!codex)fail(409,'请用小窗口启动');
  if(action==='projects'){review=null;return codex.catalog(force)}
  if(action==='threads'){
   review=null
   const {pending=[],...page}=await codex.threads(project)
   if(lab||codex.synthetic)return page
   const list=pending.map(row=>{
    const saved=(db.localChoices??[]).find(x=>x.session===row.id&&x.hostId==='local')
    const match=saved?.project===project&&saved.root===row.root
    const blocked=!!saved&&!match||db.peers.some(x=>x.codex&&x.session===row.id&&!x.synthetic&&
      (!x.localBinding||!pinned(x)||x.project!==project||x.root!==row.root))
    return {...row,saved:match,blocked,ticket:rand()}
   })
   // Stale links are removable but can never become selectable by a stale ticket.
   for(const old of db.localChoices??[]){
    if(old.hostId!=='local'||old.project!==project||list.some(x=>x.id===old.session&&x.saved))continue
    list.push({id:old.session,root:old.root,name:'原关联已变化，仅可忘记',saved:true,blocked:true,ticket:rand()})
   }
   if(!list.length)return page
   review={project,list,expires:performance.now()+120000}
   return {...page,candidates:list.map(({root,...item})=>item)}
  }
  if(['registerLocal','rememberLocal','forgetLocal'].includes(action)){
   const current=review
   review=null
   const item=current?.list.find(x=>x.id===session&&x.ticket===ticket)
   const registering=action==='registerLocal',forget=action==='forgetLocal'
   if(!item||current.project!==project||performance.now()>current.expires||codex.synthetic||lab||
      (!registering&&item.saved!==forget))fail(409,'选择已过期，请重新选择项目')
   if(item.blocked&&!forget)fail(409,'原关联不一致。请先核对原项目，不能自动更换')
   if(!forget)await codex.reviewCandidate({project,session,root:item.root,name:item.name})
   const existing=db.peers.filter(x=>x.codex&&!x.synthetic&&x.session===session&&(!forget||x.localBinding&&x.project===project))
   const known=existing[0]
   if(existing.length>1||known&&(!known.localBinding||!pinned(known)||known.project!==project||known.root!==item.root))
    fail(409,'会话已关联其他项目或原生登记，不能覆盖')
   if(known&&registering)return pub(known)
   if(known&&pair(known.id))fail(409,'请先解除当前配对，再忘记关联')
   if(registering){
    const before=db.localChoices
    const links=(before??[]).filter(x=>x.hostId==='local'&&x.session===session)
    if(links.length>1||links.some(x=>x.project!==project||x.root!==item.root||x.peerId))fail(409,'本地关联冲突')
    const peer={id:rand(),key:rand(),name:label(item.name,90),host:'Codex · 本机确认',hostId:'local',
     project,session,root:item.root,codex:true,localBinding:true,synthetic:false}
    db.localChoices=[...(before??[]).filter(x=>!links.includes(x)),{hostId:'local',project,session,root:item.root,peerId:peer.id}]
    db.peers.push(peer)
    try{save()}catch(e){db.peers.pop();db.localChoices=before;throw e}
    return pub(peer)
   }
   const previous=db.localChoices
   const list=(previous??[]).filter(x=>x.session!==session||x.hostId!=='local')
   if(action==='rememberLocal'){
    if(list.length!==(previous??[]).length)fail(409,'这条会话已有其他本地关联，不能覆盖')
    list.push({hostId:'local',project,session,root:item.root})
   }
   db.localChoices=list
   const peers=db.peers
   if(known&&forget)db.peers=peers.filter(x=>x!==known)
   try{save()}catch(e){db.localChoices=previous;db.peers=peers;throw e}
   return {saved:action==='rememberLocal',canSend:false}
  }
  if(action!=='selectCodex')fail(400,'未知操作');
  const root=await codex.verify({project,session});
  if(!codex.synthetic&&db.peers.some(x=>x.localBinding&&x.session===session))fail(409,'请先解绑，再从原项目的管理关联中忘记本地登记');
  const host=codex.synthetic?'Codex · 模拟':'Codex · 项目';
  const known=db.peers.find(x=>x.codex&&x.session===session&&x.project===project&&x.synthetic===codex.synthetic);
  if(known?.localBinding)fail(409,'原生项目归属已更新，请先解绑并核对原本地关联');
  if(known){if(root!==known.root)fail(409,'原目录已改变，已停止');return pub(known)}
  const item={id:rand(),key:rand(),name:label(name,90),host,session,project,root,synthetic:codex.synthetic,codex:true};
  db.peers.push(item);save();return pub(item)
 }
 async function selectHarness({action,project,session,name}){
  const l=currentLang();
  if(!harness.connected)return action==='projects'?{projects:[],unsupported:true,hint:t(l,'harnessOfflineHint')}:fail(409,t(l,'probeDshOffline'));
  if(action==='projects'){
   const {projects}=await harness.list();
   return {projects,hint:t(l,'harnessProjectsHint',{count:projects.length})};
  }
  if(action==='threads'){
   if(typeof project!=='string'||!project)fail(400,'请先选择 DeepSeek Harness 项目');
   const out=await harness.threads(project);
   return {
    threads:(out.threads||[]).map(x=>({id:x.id,name:x.name.replace(' · 已加载',' · '+t(l,'dshLoaded')).replace(' · 未加载',' · '+t(l,'dshUnloaded'))})),
    hint:(out.threads?.length?t(l,'harnessThreadsHint',{count:out.threads.length}):t(l,'harnessThreadsEmpty')),
   };
  }
  if(action!=='selectHarness')fail(400,'未知 DeepSeek Harness 操作');
  const st=await harness.status({sessionId:session,project});
  if(!st?.exists||st.status==='project_mismatch')fail(409,'指定 DeepSeek Harness 会话不存在或项目目录不匹配');
  const known=db.peers.find(x=>x.harness&&!x.codex&&x.session===session&&x.project===project);
  const cleanName=stripStatusSuffix(name)||name;
  if(known){
   const cleaned=stripStatusSuffix(known.name);
   if(cleaned&&cleaned!==known.name){known.name=label(cleaned,90);save()}
   return pub(known);
  }
  const item={id:rand(),key:rand(),name:label(cleanName,90),host:'DeepSeek Harness · 桌面',session,project,harness:true};
  db.peers.push(item);save();return pub(item);
 }
 async function selectAntigravity({action,project,session,name}){
  const l=currentLang();
  const list=db.peers.filter(x=>x.antigravity&&!x.codex);
  if(action==='projects'){
   const byProj=new Map();
   for(const x of list){
    if(!byProj.has(x.project))byProj.set(x.project,0);
    byProj.set(x.project,byProj.get(x.project)+1);
   }
   const projects=[...byProj.entries()].map(([id,count])=>({id,name:`${id} (${count})`}));
   if(!projects.length)return {projects:[],unsupported:true,hint:t(l,'agEmptyHint')};
   return {projects,hint:t(l,'agProjectsHint',{count:projects.length})};
  }
  if(action==='threads'){
   const threads=list.filter(x=>x.project===project).map(x=>({
    id:x.session,
    name:`${stripStatusSuffix(x.name)||x.name} · ${antigravity.isWatcherActive(x.session)?t(l,'agWatching'):t(l,'agIdle')}`,
   }));
   return {threads,hint:t(l,'agThreadsHint',{count:threads.length})};
  }
  if(action!=='selectAntigravity')fail(400,'未知 Antigravity 操作');
  const known=list.find(x=>x.session===session&&x.project===project);
  if(!known)fail(409,'指定 Antigravity 会话尚未登记');
  const cleanExisting=stripStatusSuffix(known.name)||known.name;
  const cleanIncoming=stripStatusSuffix(name);
  const nextName=(cleanIncoming&&cleanIncoming!=='Antigravity 会话')?cleanIncoming:cleanExisting;
  if(nextName&&nextName!==known.name){
   known.name=label(nextName,90);save();
  }
  return pub(known);
 }
 const listeners=new Set(), checks=new Map();
 function proof(key,x){return createHmac('sha256',key).update(JSON.stringify(x)).digest('hex')}
 async function probe(id){
  const p=db.pairs.find(x=>x.active&&x.id===id)??fail(409,'配对已变化');
  const rev=p.revision;
  const l=currentLang();
  const results=await Promise.all([p.a,p.b].map(async endpoint=>{
   const x=find(endpoint),challenge=[rand(),p.id,x.id,x.host,x.project,x.session];
   if(x.codex){
    if(x.localBinding){
     try{await verifyPeer(x);return t(l,'probeLocalOk')}
     catch(e){return e.status?e.message:t(l,'probeLocalErr')}
    }
    try{await verifyPeer(x)}catch(e){return e.status?e.message:t(l,'probeProjErr')}
    return (x.synthetic?'[sim] ':'')+t(l,'probeProjOk')
   }
   if(x.antigravity&&!x.codex){
    return antigravity.isWatcherActive(x.session)?t(l,'probeAgActive'):t(l,'probeAgIdle');
   }
   if(x.harness&&!x.codex){
    if(!harness.connected)return t(l,'probeDshOffline');
    try{
     const st=await harness.status({sessionId:x.session,project:x.project});
     if(!st?.exists)return t(l,'probeDshMissing');
     if(st.status==='project_mismatch')return t(l,'probeDshMismatch');
     if(st.status==='idle')return t(l,'probeDshIdle');
     if(st.status==='running')return t(l,'probeDshRunning');
     return t(l,'probeDshSaved');
    }catch(e){return e.status?e.message:t(l,'probeDshError')}
   }
   const token=proof(x.key,['listen']);
   const send=[...listeners].filter(li=>li.token===token);
   if(!send.length)return t(l,'probeOffline');
   return new Promise(done=>{
    const finish=ok=>{clearTimeout(timer);checks.delete(challenge[0]);done(ok?t(l,'probeTokenOk'):t(l,'probeTimeout'))};
    const timer=setTimeout(()=>finish(false),1500);
    checks.set(challenge[0],{expected:proof(x.key,challenge),finish});
    for(const li of send)li.end(challenge)
   })
  }));
  if(!p.active||p.revision!==rev)fail(409,'配对状态变化');
  return [p.a,p.b].map((key,i)=>({...pub(find(key)),result:lab?'模拟环境 · '+results[i]:results[i]}))
 }
 function summary(p){
  const l=currentLang();
  if(p.paused)return t(l,'sumPaused');
  let latest=null,pending=null;
  for(let i=db.msgs.length-1;i>=0;i--){
   const x=db.msgs[i];
   if(x.pairId!==p.id||x.status==='revoked')continue;
   if(!latest)latest=x;
   if(x.status==='pending'){pending=x;break}
  }
  const m=pending??latest;
  return !m?t(l,'sumEmpty'):m.status==='answered'?(m.exchange?t(l,'sumAnsweredDuplex'):m.receipt?.nativeVerified?t(l,'sumAnsweredVerified'):t(l,'sumAnswered')):m.status==='failed'?m.reason:clock()-Date.parse(m.at)>=25000?t(l,'sumTimeout'):t(l,'sumWaiting')
 }
 for(const m of db.msgs)if(m.automatic&&m.status==='pending'){m.status='failed';m.reason='服务已重启，未重发'}
 const duplex=exchange({db,clock,fail,rand,save,label});
 const policy=permissions({db,find,pair,rand,fail,save,clock,filesDir:resolve(stateDir,'files')});
 const formatBytes=n=>n>=1048576?(n/1048576).toFixed(2)+' MB':n>=1024?(n/1024).toFixed(1)+' KB':n+' B';
 const notifyFileApproved=info=>{
  if(!info?.id||!info.to||!info.from)return;
  const p=pair(info.from);if(!p||p.paused)return;
  const text=formatFileApprovedText({name:info.name,sizeText:formatBytes(info.bytes),id:info.id,path:info.path,lang:currentLang()});
  const m={id:rand(),at:now(),pairId:p.id,from:info.from,to:info.to,status:'pending',kind:'ask',text,nonce:rand(),fileId:info.id};
  msg(m);deliver(m);
 };
 const authorizeFileWithNotify=b=>{
  const out=policy.desktop(b);
  if((b.action==='commit'||b.action==='directSend')&&out?.id)notifyFileApproved(out);
  return out;
 };
 const listFilesFor=peer=>{
  const p=pair(peer.id);
  if(!p||p.paused)return {files:[],scopes:[]};
  return {
   files:db.files.filter(x=>canRead(x,peer)).map(x=>({id:x.id,name:x.name,bytes:x.bytes,hash:x.hash??null,path:policy.pathOf(x),at:x.at,from:senderLabel(db.peers.find(y=>y.id===x.from))})),
   scopes:policy.list(peer.id),
  };
 };
 const readFileFor=(peer,id,includeBase64=false)=>{
  const f=attachment(id);
  if(!canRead(f,peer))fail(404,'没有已批准的附件');
  const p=policy.pathOf(f);
  const wantB64=includeBase64===true||(!p&&f.bytes<=262144);
  return {id:f.id,name:f.name,bytes:f.bytes,hash:f.hash??null,path:p,...(wantB64?{base64:policy.read(f)}:{})};
 };
 const revoke=p=>{policy.clear(p.id);p.active=false;find(p.a).key=rand();find(p.b).key=rand();grants.delete(p.a);grants.delete(p.b);jobs.get(p.id)?.abort();for(const x of db.msgs)if(x.pairId===p.id&&x.status==='pending'){x.status='revoked';delete x.draftAnswer}for(const x of db.files)if(x.pairId===p.id){x.status='revoked';delete x.data}};
 const canRead=(x,peer)=>policy.valid(x)&&x.to===peer.id&&x.status==='approved'&&pair(peer.id)?.id===x.pairId;
 function agent(peer,b){
  duplex.sweep();policy.sweep();

  const action=b.action, p=pair(peer.id);
  if(p?.paused&&action!=='inbox')fail(409,'已暂停');
  if(p?.revision&&['ask','propose_file'].includes(action)&&b.revision!==p.revision)fail(409,'请刷新配对版本');
  if(action==='propose_file')return policy.propose(peer,b);
  if(p?.paused)return {endpoint:pub(peer),pair:p,requests:[],files:[],scopes:[]};
  if(['exchange','exchange_wait','exchange_answer'].includes(action))return duplex.run(peer,p,b)
  if(action==='ask'){
   if(p&&db.msgs.some(m=>m.pairId===p.id&&m.exchange&&m.status==='pending'))fail(409,'请先完成本轮互问')
   if(!p||b.pair_id!==p.id)fail(409,'配对已变更，请重新查看收件箱');
   if(!p)fail(409,'此会话尚未由用户配对');
   const nonce=label(b.request_key,100), text=label(b.text), to=p.a===peer.id?p.b:p.a;
   const same=db.msgs.find(x=>x.pairId===p.id&&x.from===peer.id&&x.nonce===nonce);
   if(same){if(same.text!==text)fail(409,'同一请求编号不能用于不同内容');return same}
   if(db.msgs.filter(x=>x.pairId===p.id&&x.from===peer.id&&x.status==='pending').length>=3)fail(429,'请先处理未完成的请求');
   if(db.msgs.some(x=>x.pairId===p.id&&x.to===peer.id&&x.status==='pending'))fail(409,'请先回答，禁止转问');
   if(db.msgs.filter(x=>x.pairId===p.id&&Date.parse(x.at)>Date.now()-60000).length>=6)fail(429,'每对会话每分钟最多六问');
   const m={id:rand(),at:now(),pairId:p.id,from:peer.id,to,status:'pending',kind:'ask',text,nonce};msg(m);deliver(m);return m
  }
  if(action==='inbox')return {scopes:policy.list(peer.id),endpoint:pub(peer),pair:p??null,round_id:p?duplex.ticket(p):null,requests:p?db.msgs.filter(x=>x.pairId===p.id&&x.to===peer.id&&!x.exchange&&!x.automatic&&x.status==='pending').slice(-30):[],files:p?db.files.filter(x=>canRead(x,peer)).map(meta):[]};
  if(action==='status'||action==='reply'){
   const m=db.msgs.find(x=>x.id===b.id);
   if(!m||m.exchange||(action==='reply'?m.to!==peer.id:m.from!==peer.id))fail(404,'请求不存在');
   if(action==='status'&&m.pairId!==p?.id)return {id:m.id,status:'revoked'};if(action==='status')return m;
   if(m.automatic||m.pairId!==p?.id||m.status!=='pending')fail(409,'请求已处理或已撤回');
   m.answer=label(b.text);m.status='answered';m.repliedAt=now();save();
   // For app-generated file delivery notifications, nobody is blocked waiting on m.id,
   // so actively deliver the reply back to the original sender.
   if(m.fileId&&m.from&&m.from!==peer.id){
    const forward={id:rand(),at:now(),pairId:p.id,from:peer.id,to:m.from,status:'pending',kind:'ask',text:m.answer,nonce:rand(),replyTo:m.id};
    msg(forward);deliver(forward);
   }
   return m
  }
  if(action==='file'){
   const f=attachment(b.id);
   if(!canRead(f,peer))fail(404,'没有已批准的附件');
   return {...meta(f),base64:policy.read(f)};
  }
  fail(400,'未知操作')
 }
 async function admin(b){
  duplex.sweep();policy.sweep();
  if(b.action==='probe')return probe(b.id);
  if(b.action==='pause'||b.action==='resume'){
   const p=db.pairs.find(x=>x.active&&x.id===b.id)??fail(409,'配对不存在');
   const pause=b.action==='pause';
   if(!!p.paused===pause)return p;
   if(!pause&&[p.a,p.b].some(id=>find(id).localBinding)){
    const rev=p.revision
    await verifyPeer(find(p.a));await verifyPeer(find(p.b))
    if(!p.active||!p.paused||p.revision!==rev)fail(409,'配对已变化')
   }
   p.paused=pause;p.revision=rand();
   if(pause){
    jobs.get(p.id)?.abort();
    for(const m of db.msgs)if(m.pairId===p.id&&m.status==='pending'){m.status='revoked';delete m.draftAnswer}
    for(const f of db.files)if(f.pairId===p.id){f.status='revoked';delete f.data}
   }
   save();syncHarnessPair(p);return p
  }
  if(b.action==='setAllowFiles'){
   const p=db.pairs.find(x=>x.active&&x.id===b.id)??fail(409,'配对不存在');
   p.allowFiles=b.allowFiles===true;save();return p;
  }
  if(b.action==='setLang'){
   db.lang=normalizeLang(b.lang);save();publishToolsCache();
   for(const p of db.pairs)if(p.active&&!p.paused)syncHarnessPair(p);
   return {lang:db.lang};
  }
  if(b.action==='summary')return {lang:currentLang(),pairs:db.pairs.filter(p=>p.active).map(p=>({id:p.id,paused:!!p.paused,allowFiles:p.allowFiles!==false,summary:summary(p)}))};
  if(b.action==='report')return {lang:currentLang(),filesDir:policy.filesDir,scopes:policy.list(),connector:persistent?resolve(stateDir,'mcp.mjs'):resolve(here,'mcp.mjs'),peers:db.peers,pairs:db.pairs.map(p=>({...p,allowFiles:p.allowFiles!==false,summary:summary(p)})),msgs:db.msgs.map(({draftAnswer,...row})=>row),files:db.files.map(x=>({...meta(x),path:policy.pathOf(x)}))};
  if(b.action==='add'){
   const item={id:rand(),key:rand(),name:label(b.name,90),host:label(b.host,70),session:label(b.session,256),project:label(b.project,256)};
   if(db.peers.some(x=>x.host===item.host&&x.session===item.session&&x.project===item.project))fail(409,'已登记这个会话');
   if(/^Codex · (项目|模拟|本机确认)$/.test(item.host)||item.host==='DeepSeek Harness · 桌面'||item.host==='Antigravity · 桌面')fail(400,'请使用项目选择入口');
   db.peers.push(item);save();return item
  }
  if(b.action==='pair'){
   const first=find(b.a),second=find(b.b);
   if(first.codex||second.codex){
    await verifyPeer(first);await verifyPeer(second);
    if([first,second].some(x=>x.localBinding&&!pinned(x)))fail(409,'关联已变更，请重新选择');
    if(first.codex&&second.codex&&first.session===second.session)fail(409,'不能重复绑定同一线程')
   }
   if(b.syntheticTo&&(!codex?.synthetic||b.syntheticTo!==second.id||!second.synthetic||!codex.accepts(pub(first),pub(second))))fail(403,'仅限指定隔离配对');
   if(b.a===b.b)fail(400,'请选两个不同的会话');
   if(pair(b.a)||pair(b.b))fail(409,'请先解除原配对');
   const p={id:rand(),a:b.a,b:b.b,active:true,at:now()};if(b.syntheticTo)p.syntheticTo=b.syntheticTo;db.pairs.push(p);save();syncHarnessPair(p);return p
  }
  if(b.action==='unpair'){const p=db.pairs.find(x=>x.id===b.id&&x.active)??fail(404,'无有效配对');revoke(p);save();syncHarnessPair(p);return p}
  if(b.action==='say'){
   const peer=find(b.to),p=pair(peer.id);if(!p||p.paused||b.revision!==p.revision||b.pairId!==p.id)fail(409,'配对已变更或暂停');
   if(db.msgs.filter(x=>x.to===peer.id&&x.from===null&&x.status==='pending').length>=10)fail(429,'待处理留言已满');
   return msg({id:rand(),at:now(),pairId:p.id,from:null,to:peer.id,status:'pending',kind:'ask',text:label(b.text)})
  }
  if(b.action==='propose'){
   const from=find(b.from),to=find(b.to),p=pair(from.id);
   if(!p||p.paused||b.revision!==p.revision||!(p.a===to.id||p.b===to.id)||from.id===to.id)fail(409,'收件人必须是已配对会话');
   const name=label(b.name,150);
   if(/[\\/\x00-\x1f]/.test(name)||name==='.'||name==='..')fail(400,'文件名无效');
   if(p.id!==b.pairId||b.data!==undefined||!Number.isSafeInteger(b.bytes)||b.bytes<1||b.bytes>2097152)fail(400,'请仅提交当前配对的文件信息');
   const f={id:rand(),at:now(),pairId:p.id,from:from.id,to:to.id,status:'staged',name,bytes:b.bytes};db.files.push(f);save();return meta(f)
  }
  if(b.action==='decide'){
   const f=attachment(b.id);
   if(b.approve!==true){f.status='revoked';delete f.data;save();return meta(f)}
   if(f.proposal||f.status!=='staged'||pair(f.from)?.id!==f.pairId)fail(409,'该附件不能批准');
   if(typeof b.data!=='string'||b.data.length>2_800_000||!/^[A-Za-z0-9+/]+={0,2}$/.test(b.data))fail(400,'附件无效或超过 2 MB');
   const bytes=Buffer.from(b.data,'base64').length;
   if(bytes<1||bytes>2*1024*1024)fail(400,'附件为空或超过 2 MB');
   if(policy.used()+bytes>30*1024*1024)fail(409,'附件空间已满，请先撤回旧附件');
   if(bytes!==f.bytes)fail(400,'文件大小变化');
   f.status='approved';f.data=b.data;
   save();return meta(f)
  }
  fail(400,'未知操作')
 }
 // Internal launcher capability. Never available via /ui, /agent or MCP.
 const scopes=new Map()
 async function grantHarness({peerId,sessionId,project,codexId,threadId,projectId,signal}){
  const peer=find(peerId),other=find(codexId),p=pair(peerId)
  const valid=()=>signal&&!signal.aborted&&p&&!p.paused&&p===pair(peerId)&&p===pair(codexId)&&
    !peer.codex&&peer.session===sessionId&&peer.project===project&&other.codex&&!other.synthetic&&
    other.session===threadId&&other.project===projectId&&peer!==other
  if(lab||!valid()||scopes.has(peerId)||scopes.has(codexId))fail(403,'当前配对不可授权')
  const revision=p.revision
  await verifyPair(p)
  if(!valid()||revision!==p.revision||scopes.has(peerId)||scopes.has(codexId))fail(409,'配对已变化')
  const key=rand(),roundId=duplex.rotate(p),deadline=performance.now()+120000
  const lease={key,peer,roundId,ok:()=>scopes.get(peerId)===lease&&valid()&&revision===p.revision&&performance.now()<deadline}
  const codexLease={key:rand(),peer:other,roundId,ok:()=>scopes.get(codexId)===codexLease&&lease.ok()}
  function close(){
   clearTimeout(timer);signal.removeEventListener('abort',close);changes.off('change',check)
   if(scopes.get(peerId)!==lease)return
   scopes.delete(peerId);scopes.delete(codexId)
   let dirty=false
   for(const m of db.msgs)if(m.pairId===p.id&&m.exchange===roundId&&m.status==='pending'){
    m.status='revoked';delete m.draftAnswer;dirty=true
   }
   if(dirty)save()
  }
  function check(){if(!lease.ok())close()}
  const timer=setTimeout(close,120000);timer.unref()
  scopes.set(peerId,lease);scopes.set(codexId,codexLease);signal.addEventListener('abort',close,{once:true});changes.on('change',check)
  const shared={roundId,revision,expires:Date.now()+Math.floor(deadline-performance.now()),pairId:p.id,port:server.address().port}
  return Object.freeze({close,fish:Object.freeze({...shared,peerId,project,sessionId,key}),
   codex:Object.freeze({...shared,threadId,token:codexLease.key})})
 }
 const host='127.0.0.1';
 const getBody=async req=>{if(req.headers['content-type']!=='application/json')fail(415,'请求类型无效');let chunks=[],len=0;for await(const c of req){len+=c.length;if(len>15_000_000)fail(413,'请求太大');chunks.push(c)}try{const b=JSON.parse(Buffer.concat(chunks));if(!b||typeof b!=='object'||Array.isArray(b))throw Error();return b}catch{fail(400,'JSON 无效')}};
 const dispatch=async(req,res)=>{
  const addr=server.address(),origin='http://'+host+':'+addr.port;
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Cache-Control','no-store');res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'");
  if(req.headers.host!==origin.slice(7))fail(403,'仅允许本机访问');
  const route=req.url, bearer=req.headers.authorization?.slice(7);
  if(req.method==='GET'&&route==='/'){res.setHeader('Content-Type','text/plain; charset=utf-8');return res.end('AI 微信本地服务运行中，请使用原生小窗（启动.cmd）管理。')}
  if(req.method==='POST'&&route==='/presence'&&!req.headers.origin){
   const b=await getBody(req);
   if(b.nonce){
    const c=checks.get(b.nonce);if(c&&eq(c.expected,b.mac))c.finish(true);
    return res.end('{}')
   }
   if(listeners.size>=64||!db.peers.some(x=>eq(proof(x.key,['listen']),b.token)))fail(403,'未登记');
   const l={token:b.token,end:challenge=>{clearTimeout(timer);listeners.delete(l);res.end(JSON.stringify({challenge}))}};
   const timer=setTimeout(()=>l.end(null),20000);listeners.add(l);
   res.on('close',()=>{clearTimeout(timer);listeners.delete(l)});return
  }
  if(req.method==='POST'&&['/codex/tools','/codex/invoke','/codex/ask','/codex/inbox','/codex/reply','/codex/send_file','/codex/propose_file','/codex/list_files','/codex/read_file'].includes(route)){
   if(req.headers.origin||!req.headers.authorization?.startsWith('Bearer ')||!eq(bearer,codexBridgeKey))fail(403,'需要 Codex 桥授权');
   const b=await getBody(req);
   if(route==='/codex/tools'){
    res.setHeader('Content-Type','application/json; charset=utf-8');
    return res.end(JSON.stringify({tools:getToolCatalog('codex',currentLang())}));
   }
   const invokeArgs=route==='/codex/invoke'?(b.args??{}):b;
   const actionKey=route==='/codex/invoke'?String(b.tool||'').replace(/^ai_wechat_/,''):route.slice('/codex/'.length);
   const threadId=typeof b.threadId==='string'?b.threadId.trim():'';
   const matches=db.peers.filter(x=>x.codex&&!x.synthetic&&x.session===threadId);
   if(matches.length!==1)fail(403,'当前 Codex 线程尚未在 AI 微信小窗登记配对');
   const peer=matches[0];
   const bound=pair(peer.id);
   if(!bound||bound.paused)fail(409,'当前 Codex 会话尚未配对或已暂停');
   let out;
   if(actionKey==='inbox'){
    out=agent(peer,{action:'inbox'});
   }else if(actionKey==='reply'){
    out=agent(peer,{action:'reply',id:invokeArgs.id,text:invokeArgs.text});
   }else if(actionKey==='send_file'){
    out=policy.sendDirect(peer,{pair_id:bound.id,path:invokeArgs.path});
    notifyFileApproved(out);
   }else if(actionKey==='propose_file'){
    out=policy.propose(peer,{action:'propose_file',pair_id:bound.id,revision:bound.revision,name:invokeArgs.name,scope_id:invokeArgs.scope_id});
   }else if(actionKey==='list_files'){
    out=listFilesFor(peer);
   }else if(actionKey==='read_file'){
    out=readFileFor(peer,invokeArgs.id,invokeArgs.includeBase64);
   }else if(actionKey==='ask'){
    const rev=bound.revision;
    const reqText=route==='/codex/invoke'?invokeArgs.question:invokeArgs.text;
    const reqKey=invokeArgs.request_key||rand();
    const created=agent(peer,{action:'ask',pair_id:bound.id,revision:rev,request_key:reqKey,text:reqText});
    out=created;
    if(created.status==='pending'){
     await new Promise(done=>{
      const stop=()=>{clearTimeout(timer);changes.off('change',check);res.off('close',stop);done()};
      const check=()=>{
       const cur=db.msgs.find(x=>x.id===created.id);
       if(!cur||cur.status!=='pending'||pair(peer.id)!==bound||bound.paused||bound.revision!==rev)stop();
      };
      const timer=setTimeout(stop,60000);
      changes.on('change',check);res.on('close',stop);check();
     });
     const latest=db.msgs.find(x=>x.id===created.id);
     if(!latest||pair(peer.id)?.id!==bound.id||pair(peer.id)?.revision!==rev||pair(peer.id)?.paused)out={id:created.id,status:'revoked',reason:'配对已变化或暂停'};
     else out=latest;
    }
   }else fail(400,'未知工具');
   if(res.destroyed||res.writableEnded)return;
   res.setHeader('Content-Type','application/json; charset=utf-8');return res.end(JSON.stringify(out));
  }
  if(req.method==='POST'&&['/antigravity/tools','/antigravity/invoke','/antigravity/register','/antigravity/inspect','/antigravity/inbox','/antigravity/wait','/antigravity/ask','/antigravity/reply','/antigravity/send_file','/antigravity/propose_file','/antigravity/list_files','/antigravity/read_file'].includes(route)){
   if(req.headers.origin||!req.headers.authorization?.startsWith('Bearer ')||!eq(bearer,antigravity.key))fail(403,'需要 Antigravity 桥授权');
   const b=await getBody(req);
   if(route==='/antigravity/tools'){
    res.setHeader('Content-Type','application/json; charset=utf-8');
    return res.end(JSON.stringify({tools:getToolCatalog('antigravity',currentLang())}));
   }
   const invokeArgs=route==='/antigravity/invoke'?(b.args??{}):b;
   const actionKey=route==='/antigravity/invoke'?String(b.tool||'').replace(/^aiw_ag_/,''):route.slice('/antigravity/'.length);
   const sessionId=typeof (b.sessionId??invokeArgs.sessionId)==='string'?String(b.sessionId??invokeArgs.sessionId).trim():'';
   if(!sessionId||sessionId.length>256)fail(400,'会话编号无效');
   const agPending=peer=>{
    const p=pair(peer.id);
    if(!p||p.paused)return {revoked:!p,paused:!!p?.paused,messages:[],note:formatWatcherNote('aiw_ag',currentLang())};
    const rows=db.msgs.filter(x=>x.pairId===p.id&&x.to===peer.id&&!x.exchange&&x.status==='pending').slice(-20);
    const messages=rows.map(x=>({
     id:x.id,
     pairId:x.pairId,
     from:x.from?senderLabel(db.peers.find(y=>y.id===x.from)):t(currentLang(),'senderUser'),
     text:x.text,
     at:x.at,
    }));
    return {revoked:false,paused:false,messages,note:formatWatcherNote('aiw_ag',currentLang())};
   };
   let out;
   if(actionKey==='register'){
    const proj=label(invokeArgs.project||'local',256),rawTitle=stripStatusSuffix(invokeArgs.name)||'Antigravity 会话';
    const title=label(rawTitle,90);
    let peer=db.peers.find(x=>x.antigravity&&!x.codex&&x.session===sessionId);
    if(peer){
     const existing=stripStatusSuffix(peer.name);
     if(title!=='Antigravity 会话'||!existing)peer.name=title;
     else if(existing!==peer.name)peer.name=label(existing,90);
     if(!pair(peer.id))peer.project=proj;
     save();
    }else{
     peer={id:rand(),key:rand(),name:title,host:'Antigravity · 桌面',session:sessionId,project:proj,antigravity:true};
     db.peers.push(peer);save();
    }
    out={registered:true,peerId:peer.id,name:peer.name,project:peer.project,sessionId:peer.session,paired:!!pair(peer.id)};
   }else{
    const peer=db.peers.find(x=>x.antigravity&&!x.codex&&x.session===sessionId);
    if(!peer)out={registered:false,paired:false,paused:false,pendingCount:0,watcherActive:false,messages:[],revoked:true};
    else if(actionKey==='inspect'){
     const p=pair(peer.id);
     const pending=p&&!p.paused?db.msgs.filter(x=>x.pairId===p.id&&x.to===peer.id&&!x.exchange&&x.status==='pending'):[];
     const version=pending.length?pending.map(x=>x.id).join(','):null;
     out={
      registered:true,name:peer.name,paired:!!p,paused:!!p?.paused,
      pendingCount:pending.length,version,watcherActive:antigravity.isWatcherActive(sessionId),
      unreadText:pending.length?formatUnreadReminder(pending.length,'aiw_ag',currentLang()):null,
      armWatcherText:b.watcherPath?formatArmWatcherReminder(String(b.watcherPath),currentLang()):null,
     };
    }else if(actionKey==='inbox'){
     out=agPending(peer);
    }else if(actionKey==='wait'){
     out=await antigravity.wait(sessionId,res,()=>agPending(peer),{waitMs:Number(invokeArgs.waitMs)||25000});
    }else if(actionKey==='reply'){
     const replied=agent(peer,{action:'reply',id:invokeArgs.id,text:invokeArgs.text});
     out={id:replied.id,status:replied.status,repliedAt:replied.repliedAt};
    }else if(actionKey==='send_file'){
     const bound=pair(peer.id);if(!bound||bound.paused)fail(409,'此 Antigravity 会话尚未配对或已暂停');
     out=policy.sendDirect(peer,{pair_id:bound.id,path:invokeArgs.path});
     notifyFileApproved(out);
    }else if(actionKey==='propose_file'){
     const bound=pair(peer.id);if(!bound||bound.paused)fail(409,'此 Antigravity 会话尚未配对或已暂停');
     out=policy.propose(peer,{action:'propose_file',pair_id:bound.id,revision:bound.revision,name:invokeArgs.name,scope_id:invokeArgs.scope_id});
    }else if(actionKey==='list_files'){
     out=listFilesFor(peer);
    }else if(actionKey==='read_file'){
     out=readFileFor(peer,invokeArgs.id,invokeArgs.includeBase64);
    }else if(actionKey==='ask'){
     const bound=pair(peer.id);
     if(!bound||bound.paused)fail(409,'此 Antigravity 会话尚未配对或已暂停');
     const rev=bound.revision;
     const reqText=route==='/antigravity/invoke'?invokeArgs.question:invokeArgs.text;
     const reqKey=invokeArgs.request_key||rand();
     const created=agent(peer,{action:'ask',pair_id:bound.id,revision:rev,request_key:reqKey,text:reqText});
     out=created;
     if(created.status==='pending'){
      await new Promise(done=>{
       const stop=()=>{clearTimeout(timer);changes.off('change',check);res.off('close',stop);done()};
       const check=()=>{
        const cur=db.msgs.find(x=>x.id===created.id);
        if(!cur||cur.status!=='pending'||pair(peer.id)!==bound||bound.paused||bound.revision!==rev)stop();
       };
       const timer=setTimeout(stop,25000);
       changes.on('change',check);res.on('close',stop);check();
      });
      const latest=db.msgs.find(x=>x.id===created.id);
      if(!latest||pair(peer.id)?.id!==bound.id||pair(peer.id)?.revision!==rev||pair(peer.id)?.paused)out={id:created.id,status:'revoked',reason:'配对已变化或暂停'};
      else out=latest;
     }
    }else fail(400,'未知工具');
   }
   if(res.destroyed||res.writableEnded)return;
   res.setHeader('Content-Type','application/json; charset=utf-8');return res.end(JSON.stringify(out));
  }
  if(req.method==='POST'&&['/harness/poll','/harness/result','/harness/invoke','/harness/ask','/harness/send_file','/harness/propose_file','/harness/list_files','/harness/read_file'].includes(route)){
   if(req.headers.origin||!req.headers.authorization?.startsWith('Bearer ')||!eq(bearer,harness.key))fail(403,'需要 DeepSeek Harness 桌面桥授权');
   const b=await getBody(req);
   let out;
   if(route==='/harness/poll'){
    const firstOrReconnect=!harness.connected;
    if(firstOrReconnect){
     setImmediate(()=>{for(const p of db.pairs)if(p.active&&!p.paused)syncHarnessPair(p)});
    }
    out=await harness.poll(res);
   }
   else if(route==='/harness/result')out=harness.result(b);
   else if(route==='/harness/invoke'){
    const peer=db.peers.find(x=>x.harness&&!x.codex&&x.id===b.peerId&&x.session===b.sessionId&&x.project===b.project);
    if(!peer)fail(403,'DeepSeek Harness 会话未登记或归属不符');
    const bound=pair(peer.id);if(!bound||bound.paused)fail(409,'配对已变化或已暂停');
    const invokeArgs=b.args??{};
    const actionKey=String(b.tool||'').replace(/^ai_wechat_/,'');
    if(actionKey==='send_file'){out=policy.sendDirect(peer,{pair_id:bound.id,path:invokeArgs.path});notifyFileApproved(out)}
    else if(actionKey==='propose_file')out=policy.propose(peer,{action:'propose_file',pair_id:bound.id,revision:bound.revision,name:invokeArgs.name,scope_id:invokeArgs.scope_id});
    else if(actionKey==='list_files')out=listFilesFor(peer);
    else if(actionKey==='read_file')out=readFileFor(peer,invokeArgs.id,invokeArgs.includeBase64);
    else if(actionKey==='ask'){
     const rev=bound.revision;
     const created=agent(peer,{action:'ask',pair_id:bound.id,revision:rev,request_key:invokeArgs.request_key||rand(),text:invokeArgs.question});
     out=created;
     if(created.status==='pending'){
      await new Promise(done=>{
       const stop=()=>{clearTimeout(timer);changes.off('change',check);res.off('close',stop);done()};
       const check=()=>{
        const cur=db.msgs.find(x=>x.id===created.id);
        if(!cur||cur.status!=='pending'||pair(peer.id)!==bound||bound.paused||bound.revision!==rev)stop();
       };
       const timer=setTimeout(stop,60000);
       changes.on('change',check);res.on('close',stop);check();
      });
      const latest=db.msgs.find(x=>x.id===created.id);
      if(!latest||pair(peer.id)?.id!==bound.id||pair(peer.id)?.revision!==rev||pair(peer.id)?.paused)out={id:created.id,status:'revoked',reason:'配对已变化或暂停'};
      else out=latest;
     }
    }else fail(400,'未知工具');
   }
   else if(['/harness/propose_file','/harness/list_files','/harness/read_file'].includes(route)){
    const peer=db.peers.find(x=>x.harness&&!x.codex&&x.id===b.peerId&&x.session===b.sessionId&&x.project===b.project);
    if(!peer)fail(403,'DeepSeek Harness 会话未登记或归属不符');
    const bound=pair(peer.id);if(!bound||bound.paused)fail(409,'配对已变化或已暂停');
    if(route==='/harness/propose_file')out=policy.propose(peer,{action:'propose_file',pair_id:bound.id,revision:bound.revision,name:b.name,scope_id:b.scope_id});
    else if(route==='/harness/list_files')out=listFilesFor(peer);
    else out=readFileFor(peer,b.id,b.includeBase64);
   }
   else{
    const peer=db.peers.find(x=>x.harness&&!x.codex&&x.id===b.peerId&&x.session===b.sessionId&&x.project===b.project);
    if(!peer)fail(403,'DeepSeek Harness 会话未登记或归属不符');
    const bound=pair(peer.id);
    if(!bound||bound.paused||bound.id!==b.pair_id)fail(409,'配对已变化或已暂停');
    const rev=bound.revision;
    if(rev&&b.revision!==rev)fail(409,'请刷新配对版本');
    const created=agent(peer,{action:'ask',pair_id:b.pair_id,revision:b.revision,request_key:b.request_key,text:b.text});
    out=created;
    if(created.status==='pending'){
     await new Promise(done=>{
      const stop=()=>{clearTimeout(timer);changes.off('change',check);res.off('close',stop);done()};
      const check=()=>{
       const cur=db.msgs.find(x=>x.id===created.id);
       if(!cur||cur.status!=='pending'||pair(peer.id)!==bound||bound.paused||bound.revision!==rev)stop();
      };
      const timer=setTimeout(stop,25000);
      changes.on('change',check);res.on('close',stop);check();
     });
     const latest=db.msgs.find(x=>x.id===created.id);
     if(!latest||pair(peer.id)?.id!==bound.id||pair(peer.id)?.revision!==rev||pair(peer.id)?.paused)out={id:created.id,status:'revoked',reason:'配对已变化或暂停'};
     else out=latest;
    }
   }
   if(res.destroyed||res.writableEnded)return;
   res.setHeader('Content-Type','application/json; charset=utf-8');return res.end(JSON.stringify(out));
  }
  if(req.method!=='POST'||!['/ui','/agent'].includes(route))fail(404,'页面不存在');
  if(!req.headers.authorization?.startsWith('Bearer '))fail(403,'需要授权');
  let result;
  if(route==='/ui'){
   if(req.headers.origin!==origin||!eq(bearer,uiKey))fail(403,'请从启动器打开管理页面');result=await admin(await getBody(req))
  }else{
   if(req.headers.origin)fail(403,'浏览器不能调用会话工具');
   const lease=[...scopes.values()].find(g=>eq(bearer,g.key))
   const peer=lease?.peer??db.peers.find(x=>eq(bearer,x.key));if(!peer)fail(403,'无有效会话凭证');
   const b=await getBody(req);
   const authorized=()=>lease?lease.ok()&&b.round_id===lease.roundId&&
    ['exchange','exchange_wait','exchange_answer'].includes(b.action)&&b.caller?.kind===(peer.codex?'codex':'harness'):
    eq(bearer,peer.key)&&b.caller?.kind!=='harness'&&!scopes.has(peer.id)
   if(!authorized())fail(403,'凭证已撤销');
   if(lease){
    const field=b.action==='exchange'?'text':b.action==='exchange_answer'?'answer':null
    if(field&&(typeof b[field]!=='string'||!/^[A-Z0-9-]{4,24}$/.test(b[field])))fail(403,'仅允许短校验码')
    if(!/^[0-9a-f]{48}$/.test(b.request_key)||b.pair_id!==pair(peer.id)?.id)fail(403,'配对或请求不符')
    if(lease.nonce&&lease.nonce!==b.request_key)fail(403,'本端只允许一次互问')
    lease.nonce=b.request_key
   }
   // An endpoint token alone does not bind a global MCP client to a thread.
   // These are routing constraints, not a signed desktop receipt.
   if(peer.codex&&!peer.synthetic){
    const origin=b.caller;
    if(origin?.kind!=='codex'||origin.thread!==peer.session||typeof origin.runtime!=='string'||
       !/^[a-zA-Z0-9_-]{1,128}$/.test(origin.runtime))fail(403,'缺少原 Codex 会话标识或会话不符');
   }else if(b.caller?.kind==='codex')fail(403,'请用项目选择器绑定原 Codex 会话');
   if(b.caller?.kind==='harness'){
    const {thread,peerId,project}=b.caller;
    if(peer.codex||peer.id!==peerId||peer.session!==thread||peer.project!==project||
       !['exchange','exchange_wait','exchange_answer'].includes(b.action))fail(403,'DeepSeek Harness 会话或请求范围不匹配');
   }
   const bound=pair(peer.id),guarded=bound&&[bound.a,bound.b].some(id=>find(id).codex);
   if(guarded&&!bound.paused){
    await verifyPair(bound);
    if(!authorized()||pair(peer.id)!==bound)fail(409,'配对已变更')
   }
   result=agent(peer,b);
   if(bound&&b.wait===true&&['inbox','status','exchange_wait'].includes(b.action)){
    const pid=pair(peer.id)?.id,rev=pair(peer.id)?.revision;
    if(!pid)fail(409,'尚未配对');
    if(changes.listenerCount('change')>=48)fail(429,'等待连接已满');
    await new Promise(done=>{
     const stop=()=>{clearTimeout(timer);changes.off('change',check);res.off('close',stop);done()};
     const check=()=>{
      if(b.action==='exchange_wait'){
       if(!authorized()||pair(peer.id)!==bound||bound.paused||bound.revision!==rev)return stop()
       try{if(duplex.run(peer,bound,b).status!=='waiting')stop()}catch{stop()}
       return
      }
      if(pair(peer.id)?.paused||pair(peer.id)?.revision!==rev||pair(peer.id)?.id!==pid||(b.action==='status'?result.status!=='pending':db.msgs.some(x=>x.pairId===pid&&x.to===peer.id&&!x.exchange&&x.status==='pending')))stop()};
     const timer=setTimeout(stop,25000);
     changes.on('change',check);res.on('close',stop);check()
    });
    if(guarded&&bound.active&&!bound.paused&&bound.revision===rev)await verifyPair(bound);
    result=authorized()&&pair(peer.id)?.id===pid&&pair(peer.id)?.revision===rev?agent(peer,b):{status:'revoked'}
   }
  }
  res.setHeader('Content-Type','application/json; charset=utf-8');res.end(JSON.stringify(result));
 };
 const server=http.createServer((req,res)=>dispatch(req,res).catch(e=>{
  res.statusCode=e.status??500;res.setHeader('Content-Type','application/json; charset=utf-8');
  res.end(JSON.stringify({error:e.status?e.message:'本地服务出错，请查看终端'}));if(!e.status)console.error(e)
 }));
 const publishToolsCache=()=>{try{persistFast(resolve(stateDir,'tools-cache.json'),JSON.stringify({codex:getToolCatalog('codex',currentLang()),antigravity:getToolCatalog('antigravity',currentLang())}))}catch{}};
 server.on('listening',()=>{harness.publishBootstrap();antigravity.publishBootstrap();publishCodexBridge();publishToolsCache()});
 server.on('close',()=>{harness.close();antigravity.close();codexQueue.close?.();removeCodexBridge()});
 server.listen(port,host);
 return {server,uiKey,selectCodex,selectHarness,selectAntigravity,harness,antigravity,enableLab,grantHarness,authorizeFile:authorizeFileWithNotify};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const {server,uiKey}=start({port:Number(process.env.AI_WECHAT_PORT||19768)});
 server.on('listening',()=>console.log('\nAI 微信已启动。请复制到本机浏览器（不要转发）：\nhttp://127.0.0.1:'+server.address().port+'/#'+uiKey+'\n\n关闭此窗口即可停止。'));
}

