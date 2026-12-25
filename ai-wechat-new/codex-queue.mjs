// Official CLI queue + app-server turn verification adapter for Codex (0.179.0-alpha.5.1).
// Never reads private ports, tokens, SQLite DBs, clipboard, or simulates UI input.
// Allows paired local sessions to call tools (read files, view images, inspect code)
// during reply turns and returns the final completed assistant answer.
import {spawn, execFile, execFileSync} from 'node:child_process'
import {createInterface} from 'node:readline'
import {realpathSync, statSync} from 'node:fs'
import {join} from 'node:path'

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
const MAX_TEXT = 2000

function sleep(ms, signal){
 return new Promise(resolve => {
  if (signal?.aborted) return resolve()
  const t = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve() }, ms)
  t.unref?.()
  const onAbort = () => { clearTimeout(t); resolve() }
  signal?.addEventListener('abort', onAbort, {once: true})
 })
}

import {findVerifiedCodexBinary} from './codex-bin.mjs'

function findSignedCodex(){
 const {exe, home, fullEnv} = findVerifiedCodexBinary()
 return {exe, home, env: fullEnv}
}

function openRpc(exe, env, home){
 const proc = spawn(exe, ['app-server', '-c', 'analytics.enabled=false', '-c', 'check_for_update_on_startup=false'], {
  cwd: home, env, shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'],
 })
 const pending = new Map()
 let id = 0, closed = false
 function close(){
  if (closed) return
  closed = true
  for (const cb of [...pending.values()]) cb({error: {message: 'closed'}})
  pending.clear()
  try { proc.kill() } catch {}
 }
 proc.once('error', close)
 proc.once('close', close)
 proc.stdin.on('error', close)
 createInterface({input: proc.stdout}).on('line', line => {
  try {
   const m = JSON.parse(line)
   if (!m.method && m.id != null) pending.get(m.id)?.(m)
  } catch {}
 })
 function rpc(method, params, timeoutMs = 10000){
  if (closed) return Promise.reject(Object.assign(new Error('Codex 连接已关闭'), {status: 409}))
  return new Promise((resolve, reject) => {
   const k = ++id
   const timer = setTimeout(() => { pending.delete(k); reject(Object.assign(new Error(`Codex ${method} 超时`), {status: 504})) }, timeoutMs)
   pending.set(k, m => {
    clearTimeout(timer); pending.delete(k)
    if (m.error) reject(Object.assign(new Error(m.error.message || `Codex ${method} 失败`), {status: 409}))
    else resolve(m.result)
   })
   proc.stdin.write(JSON.stringify({id: k, method, params}) + '\n')
  })
 }
 return {
  async init(){
   await rpc('initialize', {clientInfo: {name: 'aiw_queue', version: '0.4.0'}, capabilities: {experimentalApi: true}})
   proc.stdin.write(JSON.stringify({method: 'initialized'}) + '\n')
  },
  rpc,
  close,
  get isClosed(){ return closed },
 }
}

function queueCli(exe, env, home, threadId, message, signal){
 return new Promise((resolve, reject) => {
  const child = execFile(exe, ['queue', '--thread', threadId, '--resume', '--message', message], {
   cwd: home, env, windowsHide: true, timeout: 20000, encoding: 'utf8',
  }, (err, stdout, stderr) => {
   if (signal) signal.removeEventListener('abort', onAbort)
   if (err) {
    return reject(Object.assign(new Error((stderr || stdout || err.message || 'codex queue 失败').trim().slice(0, 200)), {status: 409}))
   }
   const match = /Queued message ([0-9a-f-]{36}) for thread/i.exec(stdout || '')
   resolve({queuedId: match?.[1] || null, stdout: (stdout || '').trim()})
  })
  const onAbort = () => { try { child.kill() } catch {} }
  if (signal) signal.addEventListener('abort', onAbort, {once: true})
 })
}

import {formatIncomingMessage} from './protocol.mjs'

export function createCodexQueueDriver({resolveBinary = findSignedCodex} = {}){
 let observer = null
 let observerKey = null
 let observerTimer = null
 let observerOpening = null

 function dropObserver(target){
  if (target && observer !== target) return
  clearTimeout(observerTimer)
  observerTimer = null
  const old = observer
  observer = null
  observerKey = null
  try { old?.close() } catch {}
 }

 function touchObserverIdle(){
  clearTimeout(observerTimer)
  if (!observer) return
  observerTimer = setTimeout(() => dropObserver(), 600000)
  observerTimer.unref?.()
 }

 async function getObserver(exe, env, home){
  const key = `${exe}|${home}`
  if (observer && !observer.isClosed && observerKey === key) {
   clearTimeout(observerTimer)
   return observer
  }
  if (observerOpening) {
   try {
    const opened = await observerOpening
    if (opened && !opened.isClosed && observerKey === key) return opened
   } catch {}
  }
  dropObserver()
  const p = (async () => {
   const rpc = openRpc(exe, env, home)
   try {
    await rpc.init()
    observer = rpc
    observerKey = key
    return rpc
   } catch (err) {
    try { rpc.close() } catch {}
    throw err
   } finally {
    if (observerOpening === p) observerOpening = null
   }
  })()
  observerOpening = p
  return p
 }

 return {
  async deliver({threadId, project, root, localBinding = false, requestId, question, fromLabel, framedText, signal, timeoutMs = 60000}){
   if (!UUID.test(threadId || '') || !UUID.test(project || '') || typeof question !== 'string' || !question.trim() || question.length > MAX_TEXT) {
    throw Object.assign(new Error('Codex 投递参数无效'), {status: 409})
   }
   signal?.throwIfAborted?.()
   const {exe, home, env} = resolveBinary()
   const rpc = await getObserver(exe, env, home)
   try {
    const [read, before] = await Promise.all([
     rpc.rpc('thread/read', {threadId, includeTurns: false}),
     rpc.rpc('thread/turns/list', {threadId, limit: 1, order: 'newest_first'}),
    ])
    const t = read?.thread
    if (!t || t.id !== threadId || t.ephemeral || t.parentThreadId || t.attachedToThreadId) {
     throw Object.assign(new Error('Codex 原会话不匹配，已停止'), {status: 409})
    }
    if (root && t.cwd !== root) {
     throw Object.assign(new Error('Codex 原会话目录已变化，已停止'), {status: 409})
    }
    if (localBinding ? (t.projectId !== null && t.projectId !== project) : (t.projectId !== project)) {
     throw Object.assign(new Error('Codex 原会话项目归属不符，已停止'), {status: 409})
    }

    const beforeTurnId = before?.data?.[0]?.id || null
    const marker = `AIW-${requestId.slice(0, 12)}`
    const framed = typeof framedText === 'string' && framedText.includes(marker)
     ? framedText
     : formatIncomingMessage({fromLabel, marker, question: question.trim()})

    signal?.throwIfAborted?.()
    const queued = await queueCli(exe, env, home, threadId, framed, signal)

    const startedAt = Date.now()
    const deadline = startedAt + timeoutMs
    let matchedTurnId = null
    const nonMatchingTurnIds = new Set()
    while (Date.now() < deadline) {
     signal?.throwIfAborted?.()
     const page = await rpc.rpc('thread/turns/list', {threadId, limit: 5, order: 'newest_first'})
     const turns = page?.data || []
     for (const turn of turns) {
      if (!turn?.id || turn.id === beforeTurnId) continue
      if (matchedTurnId && turn.id !== matchedTurnId) continue
      if (!matchedTurnId && nonMatchingTurnIds.has(turn.id)) continue
      const itemsRes = await rpc.rpc('thread/items/list', {threadId, turnId: turn.id, limit: 100})
      const items = itemsRes?.data || []
      if (!matchedTurnId) {
       const hasMarker = items.some(entry => {
        const it = entry?.item
        if (it?.type !== 'userMessage') return false
        return (it.content || []).some(c => c?.type === 'text' && typeof c.text === 'string' && c.text.includes(marker))
       })
       if (!hasMarker) {
        if (turn.status === 'completed' || turn.status === 'failed') nonMatchingTurnIds.add(turn.id)
        continue
       }
       matchedTurnId = turn.id
      }
      if (turn.status === 'failed') {
       throw Object.assign(new Error(`Codex 回复轮失败 (${turn.error?.message || 'failed'})`), {status: 409})
      }
      // In Codex 0.179, a read-only observer app-server can report an in-flight Desktop
      // turn as "interrupted" until the owning process commits turn/completed.
      // Keep polling until deadline rather than rejecting prematurely; never accept non-completed turns.
      if (turn.status === 'completed') {
       const finals = items
        .map(entry => entry?.item)
        .filter(it => it?.type === 'agentMessage' && it.phase === 'final_answer' && typeof it.text === 'string' && it.text.trim())
       const fallbackMsgs = finals.length ? finals : items
        .map(entry => entry?.item)
        .filter(it => it?.type === 'agentMessage' && typeof it.text === 'string' && it.text.trim())
       if (!fallbackMsgs.length) {
        throw Object.assign(new Error('Codex 未返回有效的文本答复'), {status: 409})
       }
       // Re-verify identity right before accepting answer
       const after = await rpc.rpc('thread/read', {threadId, includeTurns: false})
       if (after?.thread?.id !== threadId || (root && after.thread.cwd !== root)) {
        throw Object.assign(new Error('Codex 原会话在回复期间发生变化，已拒收'), {status: 409})
       }
       return {
        ok: true,
        project,
        threadId,
        turnId: turn.id,
        queuedId: queued.queuedId,
        requestId,
        answer: fallbackMsgs.at(-1).text.trim().slice(0, MAX_TEXT),
        completed: true,
        nativeVerified: true,
       }
      }
     }
     const elapsed = Date.now() - startedAt
     const waitMs = elapsed < 6000 ? 150 : elapsed < 20000 ? 250 : 500
     await sleep(waitMs, signal)
    }
    throw Object.assign(new Error('等待 Codex 回复超时，未重发'), {status: 504})
   } catch (err) {
    if (err?.status !== 409) dropObserver(rpc)
    throw err
   } finally {
    touchObserverIdle()
   }
  },
  close(){
   dropObserver()
  },
 }
}
