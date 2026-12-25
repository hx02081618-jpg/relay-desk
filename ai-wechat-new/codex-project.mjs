import {pickerRuntime} from './picker-runtime.mjs'
import {protocol,sameHome} from './runtime-check.mjs'
// Native adapter. No RPC accepting a method, filename, or command from a peer.
import {localScope,probeLocalScope} from './desktop-route/identity.mjs'
import {spawn,execFileSync} from 'node:child_process';
import {createInterface} from 'node:readline';
import {realpathSync, statSync} from 'node:fs';
import {join} from 'node:path';
import {once} from 'node:events';
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const safe=s=>String(s??'').replace(/[\p{Cc}\p{Cf}]/gu,' ').slice(0,64);
const problem=msg=>Object.assign(new Error(msg),{status:409});
function need(ok,msg='项目或会话不匹配，已停止'){if(!ok)throw problem(msg)}
const offline='无法核对 Codex，请打开本机官方桌面版并检查版本和账号';
export async function connect(binary,env,home,options=[],localVersion=null){
 const proc=spawn(binary,['app-server',...options.flatMap(x=>['-c',x])],{env,cwd:home,shell:false,windowsHide:true,stdio:['pipe','pipe','pipe']});
 let denied=false
 proc.stderr.on('data',buf=>{if(/os error 5\b|permission denied|access is denied/i.test(buf.toString()))denied=true})
 const end=new Promise(done=>proc.once('close',done));
 const events=[],pending=new Map();
 let id=0,closed=false;
 function close(){
  if(!closed){
   closed=true;
   for(const cb of [...pending.values()])cb({error:true});
   proc.kill()
  }
  return end
 }
 proc.once('error',close);proc.once('close',close);proc.stdin.on('error',close);
 function write(m){if(!closed)proc.stdin.write(JSON.stringify(m)+'\n')}
 createInterface({input:proc.stdout}).on('line',line=>{
  try{
   const m=JSON.parse(line,(k,v)=>k==='preview'||k==='turns'?undefined:v)
   if(!m.method)pending.get(m.id)?.(m);
   else if(m.id!=null)write({id:m.id,error:{code:-32601,message:'Denied'}});
   else if(!localVersion&&['item/completed','turn/completed','thread/project/updated'].includes(m.method))events.push(m)
  }catch{close()}
 })
 function rpc(method,params){
  need(!closed,offline)
  return new Promise((resolve,reject)=>{
   const key=++id,timer=setTimeout(()=>{pending.delete(key);reject(problem('读取 Codex 超时，已停止，请刷新'));close()},8000);
   pending.set(key,m=>{
    clearTimeout(timer);pending.delete(key)
    if(m.error&&method==='initialize')reject(problem(denied?'Codex 初始化时访问被拒绝。请用平时的 Windows 账号启动。':'Codex 初始化失败，未查询项目'))
    else if(m.error?.code===-32601||m.error?.code===-32602)reject(Object.assign(problem('当前版本不支持所需的项目接口'),{rpcCode:m.error.code}))
    else if([401,403].includes(m.error?.code)||/unauthorized|forbidden|permission denied|access denied/i.test(m.error?.message||''))reject(problem('没有读取权限，请核对当前账号'))
    else if(m.error&&/not supported|unsupported|unknown method/i.test(m.error.message||''))reject(problem('此版本不支持所需的列表接口'))
    else if(m.error)reject(problem(({'project/list':'读取项目列表失败，请刷新或检查版本','thread/list':'读取会话列表失败，请刷新或检查权限','project/read':'项目不存在或无法读取','thread/resume':'原会话无法恢复','turn/start':'原会话拒绝投递'})[method]||offline))
    else resolve(m.result)
   })
   write({method,params,id:key})
  })
 }
 try{
  const hello=await rpc('initialize',{clientInfo:{name:'aiw_project',version:'0.3.12'},capabilities:{experimentalApi:true}})
  need(sameHome(hello.codexHome,home),'Codex 返回的数据目录与启动目录不一致，已停止')
  const version=/^aiw_project\/([0-9.]+(?:-(?:alpha|beta|rc)\.\d+(?:\.\d+)*)?)(?: |$)/.exec(hello.userAgent)?.[1]
  need(version,'Codex 握手标识不符，已停止')
  need(localVersion?version===localVersion:['0.172.0-alpha.2','0.178.0-alpha.5'].includes(version),'Codex 运行版本与核验版本不一致，已停止')
  write({method:'initialized'})
  return {rpc,events,close,get closed(){return closed},version:hello.userAgent.split(' ')[0]}
 }catch(e){await close();throw e}
}
import {findVerifiedCodexBinary, rememberCodexVersion, invalidateCodexBinaryCache} from './codex-bin.mjs'
// Only the already-running signed Windows installation. No PATH lookup or user-supplied executable.
async function local(){
 try{
  const found=findVerifiedCodexBinary()
  const verifiedVersion=found.version||protocol(found.exe,found.env)
  if(!found.version)rememberCodexVersion(found.exe,verifiedVersion)
  return await connect(found.exe,found.fullEnv,found.home,['analytics.enabled=false','check_for_update_on_startup=false'],verifiedVersion)
 }catch(e){invalidateCodexBinaryCache();throw e.status===409?e:problem(offline)}
}
export function projects(open=local,fixture=null){
 const synthetic=!!fixture
 const browse=!synthetic&&open===local?pickerRuntime(open):null
 function lookup(fn,force=false){
  if(!browse)return use(fn)
  return browse.run(async c=>{
   const {authMethod}=await c.rpc('getAuthStatus',{includeToken:false,refreshToken:false})
   need(authMethod==='chatgpt','请先在本机 Codex 确认当前账号')
   return fn(c)
  },force)
 }
 async function use(fn){
  const c=await open()
  try{
   if(!synthetic){
    const {authMethod}=await c.rpc('getAuthStatus',{includeToken:false,refreshToken:false})
    need(authMethod==='chatgpt','请先在本机 Codex 确认当前账号')
   }
   return await fn(c)
  }finally{await c.close()}
 }
 async function list(c,method,params={}){
  let cursor,rows=[],seen=new Set()
  for(let page=0;page<100;page++){
   const r=await c.rpc(method,{...params,limit:fixture?.pageSize??100,cursor})
   need(Array.isArray(r?.data)&&('nextCursor' in r||method==='threadSection/list'),'列表格式不受支持')
   rows.push(...r.data);cursor='nextCursor' in r?r.nextCursor:null
   need(cursor===null||typeof cursor==='string'&&cursor.length>0&&!seen.has(cursor),'分页异常，请刷新列表')
   seen.add(cursor)
   if(!cursor)return rows
  }
  throw problem('列表过长，已停止')
 }
 const filters={currentAccountOnly:!synthetic,useStateDbOnly:true,archived:false,sourceKinds:[],modelProviders:[]}
 const ordinary=t=>uuid.test(t.id)&&!t.ephemeral&&!t.parentThreadId&&!t.attachedToThreadId
 // Scope section metadata to one refresh. A failed page never yields partial results.
 const inventories=new WeakMap()
 async function sections(c){
  if(!inventories.has(c)){
   let ids
   try{
    const rows=await list(c,'threadSection/list')
    need(rows.every(x=>uuid.test(x?.id)),'分组标识异常，已停止')
    ids=[...new Set(rows.map(x=>x.id))]
   }catch(e){if(e.rpcCode!==-32601)throw e;ids=null}
   inventories.set(c,{ids,unassigned:ids!==null})
  }
  return inventories.get(c)
 }
 function notice(c){
  const state=inventories.get(c)
  return state?.ids===null?' 此版本不支持分组，仅显示已核实的基础列表。':
    state&&!state.unassigned?' 此版本无法单独查询未分组会话。':''
 }
 async function members(c,p,session){
  const query={...filters,projectId:p.id,...(session?{includedThreadIds:[session]}:{})}
  const get=extra=>list(c,'thread/list',{...query,...extra})
  const rows=await get({})
  const state=await sections(c)
  // Bound outstanding RPCs. Do not submit a page after a failed request.
  const ids=state.ids??[]
  for(let i=0;i<ids.length;i+=8){
   const pages=await Promise.all(ids.slice(i,i+8).map(sectionId=>get({sectionId})))
   for(const page of pages)rows.push(...page)
  }
  if(state.unassigned){
   try{rows.push(...await get({sectionId:null}))}
   catch(e){if(e.rpcCode!==-32602)throw e;state.unassigned=false}
  }
  // A directory is only a query bound. Only thread/read can confirm membership.
  const roots=p.roots.map(r=>r.path)
  need(roots.length&&roots.every(r=>typeof r==='string'&&r.length),'项目没有可核实的本机目录')
  const candidates=await list(c,'thread/list',{...filters,cwd:roots,...(session?{includedThreadIds:[session]}:{})})
  const byId=new Map(), rejected=new Set()
  for(const row of [...rows,...candidates]){
   if(session)need(row.id===session,'返回了不同的会话编号，已停止')
   if(!uuid.test(row.id))continue
   if(!ordinary(row)||!roots.includes(row.cwd)||(row.projectId!=null&&row.projectId!==p.id)||
      (byId.has(row.id)&&byId.get(row.id).cwd!==row.cwd)){
    if(session)throw problem('会话归属或目录已改变，已停止')
    rejected.add(row.id);continue
   }
   byId.set(row.id,row)
  }
  const verified=[],pending=[]
  let unknown=0,other=0
  const entries=[...byId].filter(([id])=>!rejected.has(id))
  for(let i=0;i<entries.length;i+=12){
   const batch=entries.slice(i,i+12)
   const results=await Promise.all(batch.map(([threadId])=>c.rpc('thread/read',{threadId,includeTurns:false})))
   for(const [j,[threadId,row]] of batch.entries()){
    const t=results[j]?.thread
    need(t?.id===threadId,'返回的会话标识不匹配，已停止')
    // Only accept explicit nulls on both indexed and canonical metadata.
    // This list is for local review only, never for verify(), pairing or delivery.
    if(!session&&!synthetic&&ordinary(t)&&t.ephemeral===false&&t.cwd===row.cwd&&
       t.projectId===null&&row.projectId===null&&
       !rows.some(r=>r.id===threadId)&&candidates.some(r=>r.id===threadId)){
     pending.push({id:threadId,name:safe(t.name||row.name)||'未命名',root:t.cwd})
    }
    if(!ordinary(t)||t.projectId!==p.id||t.cwd!==row.cwd){
     if(session)throw problem('未核实原项目归属，已停止')
     if(t.projectId==null)unknown++
     else other++
     continue
    }
    verified.push(t)
   }
  }
  return {verified,pending,unknown,other,excluded:rejected.size,direct:new Set(rows.map(r=>r.id)).size,
   indexed:new Set(candidates.map(r=>r.id)).size}
 }
 async function read(c,x,probe=false){
  if(!synthetic&&x.hostId!==undefined)localScope(x)
  need(uuid.test(x.session)&&uuid.test(x.project))
  const {project}=await c.rpc('project/read',{projectId:x.project})
  need(project.id===x.project)
  const {verified}=await members(c,project,x.session)
  need(verified.length===1,'当前账号找不到该项目会话或归属已改变')
  const t=verified[0]
  need(project.roots.some(r=>r.path===t.cwd)&&(!x.root||x.root===t.cwd),'项目目录不匹配，已停止')
  return probe?probeLocalScope(x,t):t.cwd
 }
 return {
  synthetic,
  catalog:(force=false)=>lookup(async c=>{
   const all=await list(c,'project/list')
   // The local project catalog is not account scoped. It confers no peer rights.
   const unique=new Map()
   for(const p of all){
    if(!uuid.test(p.id)||!p.roots?.some(r=>typeof r.path==='string'&&r.path))continue
    need(!unique.has(p.id),'项目编号重复，请刷新')
    unique.set(p.id,{id:p.id,name:safe(p.name)||'未命名项目'})
   }
   const projects=[...unique.values()]
   const hint=projects.length?'本机项目 '+projects.length+' 个。请选择项目，再核对当前账号的会话。':
    all.length?'项目缺少有效编号或本机目录。':'本机接口未列出项目。'
   return {synthetic,projects,hint}
  },force),
  closePicker:()=>browse?.close(),
  threads:project=>lookup(async c=>{
   need(uuid.test(project))
   const {project:p}=await c.rpc('project/read',{projectId:project})
   need(p?.id===project&&Array.isArray(p.roots))
   const {verified,pending,unknown,other,excluded,direct,indexed}=await members(c,p)
   const hint='项目查询 '+direct+'，目录候选 '+indexed+'，已核实 '+verified.length+'。'+
    (unknown?'缺项目编号 '+unknown+'。':'')+((other+excluded)?'不符或排除 '+(other+excluded)+'。':'')+
    (verified.length?'请选择原会话。':(direct||indexed)?'未确认归属，不可配对。':'当前账号索引未列出会话。')+notice(c)
   return {hint,pending,threads:verified.map(t=>({id:t.id,name:safe(t.name)||'未命名'}))}
  }),
  reviewCandidate:({project,session,root,name})=>lookup(async c=>{
   need(!synthetic&&uuid.test(project)&&uuid.test(session))
   const {project:p}=await c.rpc('project/read',{projectId:project})
   need(p?.id===project&&p.roots.some(r=>r.path===root),'项目目录已变化')
   const options={...filters,includedThreadIds:[session]}
   const rows=await list(c,'thread/list',options)
   need(rows.length===1&&rows[0].id===session&&ordinary(rows[0])&&rows[0].cwd===root&&
    rows[0].projectId===null,'会话已变化，请刷新')
   const {thread:t}=await c.rpc('thread/read',{threadId:session,includeTurns:false})
   need(t?.id===session&&ordinary(t)&&t.ephemeral===false&&t.projectId===null&&t.cwd===root&&
    (name===undefined||(safe(t.name||rows[0].name)||'未命名')===name),'会话已变化，请刷新')
   return true
  }),
  verify:x=>lookup(c=>read(c,x)),
  probe:x=>use(c=>{need(!synthetic);return read(c,x,true)}),
  accepts:(a,b)=>synthetic&&fixture.allowed(a,b),
  async run({source,target,question,check,signal}){
   need(this.accepts(source,target)&&/^LAB-[A-Z0-9]{1,16}$/.test(question),'仅允许隔离测试短码')
   return use(async c=>{
    const abort=()=>{if(!fixture.finishLate)void c.close()}
    signal.addEventListener('abort',abort,{once:true})
    try{
     const threadId=target.session
     check();await read(c,target);check()
     const r=await c.rpc('thread/resume',{threadId,excludeTurns:true})
     need(r.thread.id===threadId&&r.thread.projectId===target.project&&r.thread.cwd===target.root)
     need(r.modelProvider==='lab'&&r.sandbox.type==='readOnly'&&r.sandbox.networkAccess===false,'权限不符合测试要求')
     await read(c,target);check()
     const {turn}=await c.rpc('turn/start',{threadId,input:[{type:'text',text:question}],approvalPolicy:'never',sandboxPolicy:{type:'readOnly',networkAccess:false}})
     need(uuid.test(turn.id))
     for(let i=0;i<240;i++){
      const done=c.events.find(e=>e.method==='turn/completed'&&e.params.threadId===threadId&&e.params.turn.id===turn.id)
      if(done){
       need(done.params.turn.status==='completed','会话未完成，已停止')
       const msg=c.events.filter(e=>e.method==='item/completed'&&e.params.threadId===threadId&&e.params.turnId===turn.id&&e.params.item.type==='agentMessage')
       need(msg.length===1&&msg[0].params.item.text===(fixture.expected?.(target,question)??'ACK-'+question),'回复与请求不一致')
       await fixture.beforeReturn?.(c,threadId,question)
       await read(c,target)
       need(!c.events.some(e=>e.method==='thread/project/updated'&&e.params.threadId===threadId&&e.params.projectId!==target.project),'会话归属已改变，已停止')
       check()
       return {project:target.project,session:threadId,turnId:turn.id,answer:msg[0].params.item.text}
      }
      if(!fixture.finishLate)check()
      await new Promise(done=>setTimeout(done,50))
     }
     throw problem('会话超时，未重发')
    }finally{signal.removeEventListener('abort',abort)}
   })
  }
 }
}
