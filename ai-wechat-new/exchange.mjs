// One question per endpoint. Never reveal either question until both commit.
// MCP evidence is not a native desktop receipt.
export function exchange({db,clock,fail,rand,save,label}){
 const tickets=new WeakMap()
 function ticket(p){
  const old=tickets.get(p)
  if(old&&old.rev===p.revision&&old.expires>clock())return old.id
  const row={id:rand(),rev:p.revision,expires:clock()+120000}
  tickets.set(p,row)
  return row.id
 }
 const live=m=>m.exchange&&m.status==='pending'
 const finish=(m,reason)=>{m.status='failed';m.reason=reason;delete m.draftAnswer}
 for(const m of db.msgs)if(live(m))finish(m,'服务已重开，未重发')
 function sweep(){
  let dirty=false
  for(const m of db.msgs)if(live(m)&&clock()>=m.deadline){
   finish(m,'互问已超时，未重发');dirty=true
  }
  if(dirty)save()
 }
 function run(peer,p,b){
  if(!p||p.paused||b.pair_id!==p.id||p.revision!==b.revision)fail(409,'配对已变化')
  const from=peer.id,to=p.a===from?p.b:p.a
  const scoped=b.caller?.kind==='harness'
  const runtime=peer.codex&&!peer.synthetic?b.caller?.runtime:scoped?b.caller.thread:undefined
  const fixed=value=>typeof value==='string'&&/^[A-Z0-9-]{4,24}$/.test(value)
  const testOnly=scoped||rowsInScope()
  function rowsInScope(){return db.msgs.some(m=>live(m)&&m.pairId===p.id&&m.scoped)}
  if(testOnly&&(b.action==='exchange'&&!fixed(b.text)||b.action==='exchange_answer'&&!fixed(b.answer)))
   fail(400,'实测仅允许短校验码')
  const rows=db.msgs.filter(m=>m.pairId===p.id)
  const pending=rows.filter(m=>m.status==='pending')
  const nonce=label(b.request_key,100)
  let own=rows.find(m=>m.from===from&&m.nonce===nonce)
  if(b.action==='exchange'){
   const text=label(b.text,300)
   if(own){
    if(own.runtime!==runtime||!own.exchange||own.text!==text||own.revision!==p.revision)fail(409,'请求编号已使用')
   }else{
    if(b.round_id!==ticket(p))fail(409,'互问轮次已变化，请重新查看')
    if(pending.length>1||pending.some(m=>!m.exchange||m.from!==to||m.to!==from||m.revision!==p.revision))
     fail(409,'已有未完成的问答')
    if(rows.filter(m=>Date.parse(m.at)>clock()-60000).length>=(pending.length?6:5))fail(429,'每分钟最多六问')
    const other=pending[0]
    own={id:rand(),at:new Date(clock()).toISOString(),pairId:p.id,from,to,status:'pending',kind:'ask',
     text,nonce,runtime,revision:p.revision,exchange:b.round_id,deadline:tickets.get(p).expires}
    if(scoped&&other&&!fixed(other.text))fail(409,'对端问题超出校验码范围')
    own.scoped=scoped
    if(other&&other.exchange!==own.exchange)fail(409,'互问轮次不一致')
    db.msgs.push(own);save()
   }
  }
  if(!own?.exchange||own.runtime!==runtime||own.exchange!==b.round_id||own.revision!==p.revision||own.to!==to||
     (b.action!=='exchange'&&own.id!==b.id))fail(409,'未找到本轮互问')
  const other=rows.find(m=>m.exchange===own.exchange&&m.from===to&&m.to===from&&m.revision===p.revision)
  if(b.action==='exchange_answer'){
   if(!live(own)||!other||!live(other)||other.id!==b.incoming_id||Object.hasOwn(other,'draftAnswer'))
    fail(409,'问题已失效或已答复')
   other.draftAnswer=label(b.answer,300)
   if(own.draftAnswer){
    tickets.delete(p)
    for(const m of [own,other]){
     m.answer=m.draftAnswer;delete m.draftAnswer;m.status='answered';m.repliedAt=new Date(clock()).toISOString()
    }
   }
   save()
  }
  const base={id:own.id,request_key:nonce,round_id:own.exchange,nativeVerified:false}
  if(own.status==='answered')return {...base,status:'endpoint_answered',answer:own.answer}
  if(!live(own))return {...base,status:own.status}
  if(!other||other.draftAnswer)return {...base,status:'waiting'}
  return {...base,status:'answer_required',incoming_id:other.id,question:other.text}
 }
 function rotate(p){
  if(db.msgs.some(m=>m.pairId===p.id&&m.status==='pending'))fail(409,'请先完成正在处理的问答')
  tickets.delete(p)
  return ticket(p)
 }
 return {run,sweep,ticket,rotate}
}
