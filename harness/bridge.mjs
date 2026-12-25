// Local loopback bridge for DeepSeek Harness Desktop (dsh-v0.2.2-rc.5).
// Ultra-thin generic forwarder: all message framing, wording, and tool schemas come
// from the main AI-WeChat server (protocol.mjs) so updates never require reinstalling
// this plugin. Never creates new sessions or calls tools.setExecutor on reusable sessions.
import {lstatSync, readFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {isAbsolute, join} from 'node:path'

const SESSION_ID = /^session-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const HEX48 = /^[0-9a-f]{48}$/
const DENY_ANSWER_TURN = '当前正在回复已配对会话的提问，本轮禁止调用工具'
const DENY_ASK = '当前会话未授权互问或配对已变更'
const MAX_TEXT = 2000
const MAX_FRAMED = 2600

function defaultBootstrapPath(){
 const base = process.platform === 'win32'
  ? process.env.LOCALAPPDATA
  : join(homedir(), '.local', 'state')
 if (!base || !isAbsolute(base) || base.startsWith('\\\\')) return null
 return join(base, 'AI-WeChat', 'harness-bridge.json')
}

function readBootstrap(file){
 if (!file) return null
 try {
  const st = lstatSync(file)
  if (st.isSymbolicLink() || !st.isFile() || st.nlink !== 1) return null
  if (process.platform !== 'win32' && st.uid !== process.getuid()) return null
  const cfg = JSON.parse(readFileSync(file, 'utf8'))
  if (!cfg || !Number.isInteger(cfg.port) || cfg.port <= 1023 || cfg.port > 65535) return null
  if (typeof cfg.key !== 'string' || !HEX48.test(cfg.key)) return null
  if (!Number.isSafeInteger(cfg.createdAt)) return null
  return Object.freeze({port: cfg.port, key: cfg.key, createdAt: cfg.createdAt})
 } catch {
  return null
 }
}

function isOrdinaryHeader(header){
 return !!(
  header &&
  typeof header.id === 'string' &&
  SESSION_ID.test(header.id) &&
  typeof header.cwd === 'string' &&
  header.cwd.length > 0 &&
  !header.parentSession &&
  header.origin !== 'subagent'
 )
}

function safeTitle(ctx, header){
 const clean = raw => typeof raw === 'string' && raw.trim()
  ? raw.replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, 80)
  : ''
 try {
  const live = ctx.sessions?.get?.(header.id)
  if (live) {
   const snap = ctx.get?.('sessionProjections')?.snapshot?.(live, ['title'])
   const t = clean(snap?.values?.title)
   if (t) return t
  }
 } catch {}
 try {
  const cache = ctx.get?.('sessionProjectionCache')
  const snap = cache?.cachedSnapshot?.(header, ['title'])
  const t = clean(snap?.values?.title)
  if (t) return t
 } catch {}
 return clean(header.title)
}

function verifyExactAgent(ctx, agent, sessionId, project){
 return !!(
  agent &&
  agent.id === sessionId &&
  agent.session &&
  agent.session.header?.id === sessionId &&
  agent.session.header.cwd === project &&
  ctx.agents.get(sessionId) === agent &&
  ctx.sessions.get(sessionId) === agent.session &&
  agent.ctx !== ctx &&
  isOrdinaryHeader(agent.session.header)
 )
}

function isIdle(agent){
 return agent.status === 'idle' &&
  !(agent.inbox?.nextTurn?.length) &&
  !(agent.inbox?.nextStep?.length)
}

function extractText(blocks){
 if (!Array.isArray(blocks)) return ''
 return blocks
  .filter(b => b && b.type === 'text' && typeof b.text === 'string')
  .map(b => b.text)
  .join('\n')
  .trim()
}

function validToolDef(def){
 return !!(
  def &&
  typeof def.name === 'string' &&
  /^[a-zA-Z0-9_]{3,64}$/.test(def.name) &&
  typeof def.description === 'string' &&
  def.inputSchema &&
  typeof def.inputSchema === 'object'
 )
}

export function startBridge(ctx, {
 bootstrapPath = defaultBootstrapPath(),
 fetchImpl = globalThis.fetch,
 idlePollMs = 2000,
 deliverTimeoutMs = 90000,
} = {}){
 const stopCtrl = new AbortController()
 const mounted = new Map() // sessionId -> { pairId, revision, peerId, project, dispose() }
 const activeDeliveries = new Set() // sessionId
 let activeCfg = null
 let loopDone = false

 async function post(cfg, route, body, signal){
  const res = await fetchImpl(`http://127.0.0.1:${cfg.port}${route}`, {
   method: 'POST',
   redirect: 'error',
   signal,
   headers: {
    'Authorization': 'Bearer ' + cfg.key,
    'Content-Type': 'application/json',
   },
   body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `HTTP_${res.status}`)
  return data
 }

 async function listSessions(signal){
  const records = await ctx.sessionQuery.listSessions(signal)
  const sessions = []
  for (const record of records) {
   const h = record?.header
   if (!isOrdinaryHeader(h)) continue
   const live = ctx.agents.get(h.id)
   const loaded = !!(live && live.session?.header?.id === h.id)
   sessions.push({
    id: h.id,
    cwd: h.cwd,
    updatedAt: Number.isFinite(h.createdAt) ? h.createdAt : 0,
    title: safeTitle(ctx, h) || '未命名会话',
    loaded,
    status: loaded ? live.status : 'unloaded',
   })
  }
  sessions.sort((a, b) => b.updatedAt - a.updatedAt)
  return {sessions}
 }

 async function sessionStatus({sessionId, project}, signal){
  if (!SESSION_ID.test(sessionId || '') || typeof project !== 'string' || !project) {
   return {exists: false, loaded: false, status: 'invalid'}
  }
  const records = await ctx.sessionQuery.listSessions(signal)
  const match = records.find(r => r?.header?.id === sessionId)
  if (!match || !isOrdinaryHeader(match.header)) return {exists: false, loaded: false, status: 'not_found'}
  if (match.header.cwd !== project) return {exists: true, loaded: false, cwd: match.header.cwd, status: 'project_mismatch'}
  const live = ctx.agents.get(sessionId)
  const loaded = !!(live && verifyExactAgent(ctx, live, sessionId, project))
  return {exists: true, cwd: match.header.cwd, loaded, status: loaded ? live.status : 'unloaded'}
 }

 async function resolveExact(sessionId, project){
  if (!SESSION_ID.test(sessionId || '') || typeof project !== 'string' || !project) {
   throw new Error('会话编号或项目路径无效')
  }
  // resolveAgent reuses live agents or resumes an existing persisted session.
  // Verified against dsh-api-session-controller 0.2.2-rc.5: never auto-creates.
  const found = await ctx.sessionController.resolveAgent(sessionId)
  if (!found || 'error' in found || !found.agent) {
   const code = found?.error?.code
   if (code === 'session/not-found') throw new Error('指定 DeepSeek Harness 会话不存在（未新建会话）')
   if (code === 'session/writer-held') throw new Error('DeepSeek Harness 会话正被其他窗口独占')
   if (code === 'session/agent-busy') throw new Error('不能接入子代理会话')
   throw new Error('无法恢复指定 DeepSeek Harness 会话')
  }
  const agent = found.agent
  if (!verifyExactAgent(ctx, agent, sessionId, project)) {
   throw new Error('DeepSeek Harness 会话归属、目录或对象校验不通过')
  }
  return agent
 }

 async function unmountSession(sessionId){
  const entry = mounted.get(sessionId)
  if (!entry) return {unmounted: false}
  mounted.delete(sessionId)
  await entry.dispose()
  return {unmounted: true}
 }

 async function unmountAll(){
  const ids = [...mounted.keys()]
  for (const id of ids) await unmountSession(id)
 }

 async function mountSession(params, cfg){
  const {pairId, revision, peerId, sessionId, project, tools: rawTools} = params || {}
  if (!HEX48.test(pairId || '') || !HEX48.test(peerId || '') || !SESSION_ID.test(sessionId || '') || typeof project !== 'string' || !project) {
   throw new Error('挂载参数无效')
  }
  const toolDefs = Array.isArray(rawTools) ? rawTools.filter(validToolDef) : []
  if (!toolDefs.length) throw new Error('主程序未下发工具目录')
  const toolsSig = JSON.stringify(toolDefs)
  const existing = mounted.get(sessionId)
  if (existing && existing.pairId === pairId && existing.revision === revision && existing.peerId === peerId && existing.project === project && existing.cfg === cfg && existing.toolsSig === toolsSig) {
   return {mounted: true, reused: true, sessionId, project}
  }
  if (existing) await unmountSession(sessionId)

  const agent = await resolveExact(sessionId, project)
  const tools = agent.ctx.tools
  for (const def of toolDefs) {
   if (tools.get(def.name, agent)) throw new Error(`目标会话已存在同名工具：${def.name}`)
  }

  let closed = false
  let pendingUnreg = false
  const releases = []
  const life = new AbortController()

  function doUnregister(){
   if (closed) return
   closed = true
   life.abort()
   for (const off of releases.reverse()) {
    try { off() } catch {}
   }
   releases.length = 0
   if (mounted.get(sessionId)?.life === life) mounted.delete(sessionId)
  }

  function requestDispose(){
   if (closed) return
   life.abort()
   if (verifyExactAgent(ctx, agent, sessionId, project) && agent.status === 'running') {
    pendingUnreg = true
    return
   }
   doUnregister()
  }

  const registeredDefs = toolDefs.map(def => {
   const timeoutMs = Math.min(Math.max(Number(def.timeoutMs) || 15000, 1000), 90000)
   return Object.freeze({
    name: def.name,
    description: def.description,
    parameters: def.inputSchema,
    output: {
     schema: {type: 'string'},
     render: (_, v) => [{type: 'text', text: v}],
    },
    async execute(args, e){
     if (closed || pendingUnreg || life.signal.aborted || !verifyExactAgent(ctx, agent, sessionId, project)) {
      throw new Error(DENY_ASK)
     }
     if (!e || e.agent !== agent || e.name !== def.name || e.parent || !e.callId || e.rootCallId !== e.callId) {
      throw new Error(DENY_ASK)
     }
     if (def.key === 'ask' && activeDeliveries.has(sessionId)) {
      throw new Error('正在回复对方提问，禁止反向转问')
     }
     const signal = AbortSignal.any([life.signal, stopCtrl.signal, e.signal, AbortSignal.timeout(timeoutMs)])
     const out = await post(cfg, '/harness/invoke', {
      peerId,
      sessionId,
      project,
      tool: def.name,
      args: args && typeof args === 'object' ? args : {},
     }, signal)
     if (typeof out === 'string') return out
     if (out && typeof out.display === 'string') return out.display
     if (def.key === 'ask') {
      if (out?.status === 'answered' && typeof out.answer === 'string') return out.answer
      if (out?.status === 'pending' && out.id) return `[PENDING:${out.id}] 对方尚未回复，请稍后告知用户或重试查询。`
      throw new Error(out?.reason || '对端未返回有效答案')
     }
     return JSON.stringify(out)
    },
   })
  })
  try {
   releases.push(agent.ctx.on('agent/status', ev => {
    if (ev.agent === agent && ev.status === 'idle' && pendingUnreg) doUnregister()
   }))
   releases.push(agent.ctx.on('agent/disposed', ev => {
    if (ev.agent === agent) doUnregister()
   }))
   const guardFn = ({agent: a}) => a === agent && !closed && !pendingUnreg && !activeDeliveries.has(sessionId) && verifyExactAgent(ctx, agent, sessionId, project)
   for (const rd of registeredDefs) {
    releases.push(tools.register(rd, {when: guardFn}))
   }
   const record = {pairId, revision, peerId, project, cfg, toolsSig, life, dispose: async () => requestDispose()}
   mounted.set(sessionId, record)
   return {mounted: true, reused: false, sessionId, project}
  } catch (err) {
   doUnregister()
   throw err
  }
 }

 async function deliver(params){
  const {sessionId, project, requestId, question, framedText} = params || {}
  const deliveryText = typeof framedText === 'string' && framedText.trim() ? framedText : question
  if (!SESSION_ID.test(sessionId || '') || !HEX48.test(requestId || '') || typeof project !== 'string' || !project || typeof deliveryText !== 'string' || !deliveryText.trim() || deliveryText.length > MAX_FRAMED) {
   throw new Error('投递参数无效')
  }
  if (activeDeliveries.has(sessionId)) {
   return {ok: false, busy: true, reason: 'DeepSeek Harness 会话正在处理另一条配对请求'}
  }
  const agent = await resolveExact(sessionId, project)
  if (!isIdle(agent)) {
   return {ok: false, busy: true, reason: 'DeepSeek Harness 会话正在运行中，未打断'}
  }

  activeDeliveries.add(sessionId)
  const abort = new AbortController()
  const onStop = () => abort.abort(new Error('bridge stopped'))
  stopCtrl.signal.addEventListener('abort', onStop, {once: true})
  const timer = setTimeout(() => abort.abort(new Error('timeout')), deliverTimeoutMs)

  // Reversible protections ONLY — never call tools.setExecutor() on a reusable session.
  const toolReleases = []
  const eventReleases = []
  let toolsReleased = false
  let eventsReleased = false
  let claimedTurn = null
  const startedTurns = new Set()
  let toolCalled = false
  let answerText = ''
  let settled = false
  let resolveDone, rejectDone
  const done = new Promise((res, rej) => { resolveDone = res; rejectDone = rej })

  function releaseEvents(){
   if (eventsReleased) return
   eventsReleased = true
   for (const off of eventReleases.reverse()) { try { off() } catch {} }
   eventReleases.length = 0
  }

  function releaseTools(){
   if (toolsReleased) return
   toolsReleased = true
   for (const off of toolReleases.reverse()) { try { off() } catch {} }
   toolReleases.length = 0
  }

  function settleOk(value){
   if (settled) return
   settled = true
   resolveDone(value)
  }

  function settleErr(err){
   if (settled) return
   settled = true
   rejectDone(err)
  }

  try {
   toolReleases.push(agent.ctx.tools.restrict({allow: []}))
   toolReleases.push(agent.ctx.tools.guard(() => DENY_ANSWER_TURN))
   toolReleases.push(agent.ctx.on('tools/pre-execute', async () => ({kind: 'deny', reason: DENY_ANSWER_TURN})))

   eventReleases.push(agent.ctx.on('agent/inbox/claimed', ev => {
    if (ev.agent !== agent) return
    const rpcId = ev.message?.source?.rpcId
    if (rpcId === requestId && ev.message?.source?.kind === 'user') {
     claimedTurn = ev.turn
    }
   }))

   eventReleases.push(agent.ctx.on('session/event', (session, ev) => {
    if (session !== agent.session || settled) return
    // In dsh-agent-loop 0.2.2-rc.5, turn/start is appended BEFORE inbox.claim().
    if (ev.type === 'turn/start' && ev.data?.turn !== undefined) {
     startedTurns.add(ev.data.turn)
     return
    }
    if (claimedTurn === null) return
    if (ev.type === 'assistant/message' && ev.data?.turn === claimedTurn) {
     if (ev.data.interrupted) {
      settleErr(new Error('DeepSeek Harness 回复被中断'))
      return
     }
     const txt = extractText(ev.data.message?.content)
     if (txt) answerText = answerText ? answerText + '\n' + txt : txt
    } else if (typeof ev.type === 'string' && ev.type.startsWith('tool/')) {
     toolCalled = true
     settleErr(new Error('回复轮触发了工具调用，已拒绝结果'))
    } else if (ev.type === 'turn/end' && ev.data?.turn === claimedTurn) {
     if (ev.data.reason?.kind !== 'completed') {
      settleErr(new Error('DeepSeek Harness 轮次未正常完成'))
     } else if (toolCalled) {
      settleErr(new Error('回复轮触发了工具调用，已拒绝结果'))
     } else if (!startedTurns.has(claimedTurn) || !answerText) {
      settleErr(new Error('DeepSeek Harness 未返回有效文本答复'))
     } else {
      settleOk({
       ok: true,
       sessionId,
       project,
       requestId,
       turnId: String(claimedTurn),
       answer: answerText.slice(0, MAX_TEXT),
       completed: true,
       nativeVerified: true,
      })
     }
    }
   }))

   eventReleases.push(agent.ctx.on('agent/disposed', ev => {
    if (ev.agent === agent) settleErr(new Error('DeepSeek Harness 会话已关闭'))
   }))

   eventReleases.push(agent.ctx.on('agent/status', ev => {
    if (ev.agent === agent && ev.status === 'idle' && settled) {
     releaseTools()
    }
   }))

   abort.signal.addEventListener('abort', () => {
    settleErr(abort.signal.reason || new Error('投递超时或已取消'))
   }, {once: true})

   const accepted = await ctx.sessionController.prompt({
    sessionId,
    requestId,
    mode: 'queue',
    content: [{type: 'text', text: deliveryText}],
   }, abort.signal)
   if (!accepted?.accepted) throw new Error('DeepSeek Harness 未接受提问')

   return await done
  } finally {
   clearTimeout(timer)
   stopCtrl.signal.removeEventListener('abort', onStop)
   releaseEvents()
   // Wait to lift tool restrictions until the target agent is no longer running.
   if (!verifyExactAgent(ctx, agent, sessionId, project) || agent.status !== 'running') {
    releaseTools()
    activeDeliveries.delete(sessionId)
   } else {
    const offIdle = agent.ctx.on('agent/status', ev => {
     if (ev.agent === agent && ev.status === 'idle') {
      offIdle()
      releaseTools()
      activeDeliveries.delete(sessionId)
     }
    })
    const offDisp = agent.ctx.on('agent/disposed', ev => {
     if (ev.agent === agent) {
      offDisp()
      offIdle()
      releaseTools()
      activeDeliveries.delete(sessionId)
     }
    })
   }
  }
 }

 async function handleCommand(cmd, cfg){
  const {action, params} = cmd || {}
  if (action === 'list') return await listSessions(stopCtrl.signal)
  if (action === 'status') return await sessionStatus(params || {}, stopCtrl.signal)
  if (action === 'mount') return await mountSession(params || {}, cfg)
  if (action === 'unmount') return await unmountSession(params?.sessionId)
  if (action === 'deliver') return await deliver(params || {})
  throw new Error('不支持的桥指令')
 }

 async function run(){
  while (!stopCtrl.signal.aborted) {
   const cfg = readBootstrap(bootstrapPath)
   if (!cfg) {
    if (activeCfg) { activeCfg = null; await unmountAll() }
    await sleep(idlePollMs, stopCtrl.signal)
    continue
   }
   if (activeCfg && (activeCfg.port !== cfg.port || activeCfg.key !== cfg.key)) {
    await unmountAll()
   }
   activeCfg = cfg
   try {
    const poll = await post(cfg, '/harness/poll', {
     pid: process.pid,
     mounted: [...mounted.keys()],
    }, AbortSignal.any([stopCtrl.signal, AbortSignal.timeout(25000)]))
    if (poll && poll.cmd) {
     const {cmdId} = poll.cmd
     try {
      const data = await handleCommand(poll.cmd, cfg)
      await post(cfg, '/harness/result', {cmdId, ok: true, data}, AbortSignal.any([stopCtrl.signal, AbortSignal.timeout(10000)]))
     } catch (err) {
      await post(cfg, '/harness/result', {cmdId, ok: false, error: err?.message || '执行失败'}, AbortSignal.any([stopCtrl.signal, AbortSignal.timeout(10000)])).catch(() => {})
     }
    }
   } catch {
    if (stopCtrl.signal.aborted) break
    await sleep(idlePollMs, stopCtrl.signal)
   }
  }
  await unmountAll()
  loopDone = true
 }

 void run()
 return Object.freeze({
  stop(){
   stopCtrl.abort()
   void unmountAll()
  },
  get done(){ return loopDone },
 })
}

function sleep(ms, signal){
 return new Promise(resolve => {
  if (signal.aborted) return resolve()
  const t = setTimeout(() => { signal.removeEventListener('abort', onAbort); resolve() }, ms)
  t.unref?.()
  const onAbort = () => { clearTimeout(t); resolve() }
  signal.addEventListener('abort', onAbort, {once: true})
 })
}
