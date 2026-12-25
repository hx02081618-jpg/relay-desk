// Short-lived, metadata-only connection, exclusively for serialized desktop picker reads.
// No project, session, account, or reply cache. Never shared with pairing or delivery.
import {performance} from 'node:perf_hooks'
const permitted=new Set(['getAuthStatus','project/list','project/read','thread/list','threadSection/list','thread/read'])
export function pickerRuntime(open){
 let client,started,timer,closed=false,serial=Promise.resolve()
 async function drop(){
  clearTimeout(timer)
  const old=client
  client=null
  if(old)await old.close()
 }
 function enqueue(fn){
  const next=serial.then(fn)
  serial=next.catch(()=>{})
  return next
 }
 function run(fn,force=false){
  return enqueue(async()=>{
   clearTimeout(timer)
   if(closed)throw Error('窗口已关闭')
   if(force||client?.closed||performance.now()-started>=1800000)await drop()
   try{
    if(!client){client=await open();started=performance.now()}
    const active=client
    const view={rpc(method,p){
     if(closed||client!==active||!permitted.has(method)||
      (method==='thread/read'&&p?.includeTurns!==false)||
      (method==='thread/list'&&(!p?.currentAccountOnly||!p.useStateDbOnly||p.archived!==false))||
      (method==='getAuthStatus'&&(p?.includeToken!==false||p?.refreshToken!==false||Object.keys(p).length!==2)))throw Error('超出选择窗口的查询范围')
     return active.rpc(method,p)
    }}
    const value=await fn(view)
    if(closed||active.closed)throw Error('连接已关闭，请刷新')
    timer=setTimeout(()=>{if(client===active)void enqueue(drop)},Math.max(0,Math.min(600000,1800000-(performance.now()-started))))
    timer.unref()
    return value
   }catch(e){await drop();throw e}
  })
 }
 return {run,close(){closed=true;return enqueue(drop)}}
}
