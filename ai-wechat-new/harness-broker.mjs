// Internal broker for the authenticated DeepSeek Harness Desktop plugin.
// Never exposed to browsers, /ui, or ordinary MCP callers.
import {unlinkSync, existsSync, readFileSync} from 'node:fs'
import {join, basename} from 'node:path'
import {persist} from './profile.mjs'

export function harnessBroker({stateDir, port, writeBootstrap, rand, fail, clock = Date.now}){
 const key = rand()
 const bootstrapFile = writeBootstrap ? join(stateDir, 'harness-bridge.json') : null
 const queue = []
 const pending = new Map() // cmdId -> { resolve, reject, timer, abortCleanup }
 let waiter = null // { finish(cmd) }
 let lastSeen = 0
 let closed = false

 function touch(){ lastSeen = clock() }
 function isConnected(){ return !closed && lastSeen > 0 && clock() - lastSeen < 35000 }

 function publishBootstrap(){
  if (!bootstrapFile || closed) return
  const p = port()
  if (!Number.isInteger(p) || p <= 1023) return
  persist(bootstrapFile, JSON.stringify({port: p, key, createdAt: clock()}))
 }

 function removeBootstrap(){
  if (!bootstrapFile) return
  try {
   if (!existsSync(bootstrapFile)) return
   const cur = JSON.parse(readFileSync(bootstrapFile, 'utf8'))
   if (cur?.key === key) unlinkSync(bootstrapFile)
  } catch {}
 }

 function send(action, params = {}, {timeoutMs = 15000, signal} = {}){
  if (closed) return Promise.reject(Object.assign(new Error('DeepSeek Harness 桌面桥已关闭'), {status: 409}))
  if (!isConnected()) return Promise.reject(Object.assign(new Error('未检测到已启动的 DeepSeek Harness 桌面桥插件'), {status: 409}))
  if (signal?.aborted) return Promise.reject(Object.assign(new Error('操作已取消'), {status: 409}))
  const cmdId = rand()
  const cmd = {cmdId, action, params}
  return new Promise((resolve, reject) => {
   const finish = (fn, value) => {
    clearTimeout(timer)
    if (signal && onAbort) signal.removeEventListener('abort', onAbort)
    pending.delete(cmdId)
    fn(value)
   }
   const timer = setTimeout(() => {
    finish(reject, Object.assign(new Error('等待 DeepSeek Harness 桌面响应超时'), {status: 504}))
   }, timeoutMs)
   const onAbort = signal ? () => {
    const idx = queue.indexOf(cmd)
    if (idx >= 0) queue.splice(idx, 1)
    finish(reject, Object.assign(new Error('操作已取消'), {status: 409}))
   } : null
   if (signal && onAbort) signal.addEventListener('abort', onAbort, {once: true})
   pending.set(cmdId, {
    resolve: value => finish(resolve, value),
    reject: err => finish(reject, err),
   })
   if (waiter) {
    const w = waiter
    waiter = null
    w.finish(cmd)
   } else {
    queue.push(cmd)
   }
  })
 }

 function poll(res){
  touch()
  if (queue.length > 0) {
   return Promise.resolve({cmd: queue.shift()})
  }
  if (waiter) {
   const old = waiter
   waiter = null
   old.finish(null)
  }
  return new Promise(resolve => {
   const done = cmd => {
    clearTimeout(timer)
    res.off('close', onClose)
    if (waiter?.finish === done) waiter = null
    resolve(cmd ? {cmd} : {cmd: null})
   }
   const timer = setTimeout(() => done(null), 20000)
   const onClose = () => done(null)
   waiter = {finish: done}
   res.on('close', onClose)
  })
 }

 function result({cmdId, ok, data, error}){
  touch()
  const entry = pending.get(cmdId)
  if (!entry) return {ignored: true}
  if (ok === true) entry.resolve(data)
  else entry.reject(Object.assign(new Error(typeof error === 'string' && error.trim() ? error : 'DeepSeek Harness 桌面操作失败'), {status: 409}))
  return {accepted: true}
 }

 async function list(){
  const {sessions = []} = await send('list', {}, {timeoutMs: 12000})
  const byProject = new Map()
  for (const s of sessions) {
   if (!s || typeof s.id !== 'string' || typeof s.cwd !== 'string' || !s.cwd) continue
   if (!byProject.has(s.cwd)) {
    byProject.set(s.cwd, {
     id: s.cwd,
     name: basename(s.cwd) || s.cwd,
     sessions: [],
    })
   }
   byProject.get(s.cwd).sessions.push({
    id: s.id,
    name: s.title || '未命名会话',
    cwd: s.cwd,
    loaded: s.loaded === true,
    status: s.status || 'unloaded',
    updatedAt: s.updatedAt || 0,
   })
  }
  const projects = [...byProject.values()].map(({id, name, sessions: list}) => ({
   id,
   name: `${name} (${list.length})`,
  }))
  return {projects, byProject}
 }

 async function threads(project){
  const {byProject} = await list()
  const group = byProject.get(project)
  if (!group) return {threads: [], hint: '此项目下没有可核验的 DeepSeek Harness 会话。'}
  return {
   threads: group.sessions.map(s => ({
    id: s.id,
    name: `${s.name}${s.loaded ? ' · 已加载' : ' · 未加载'}`,
   })),
   hint: `已读取 ${group.sessions.length} 条普通 DeepSeek Harness 会话（未读聊天记录）。`,
  }
 }

 function status({sessionId, project}){
  return send('status', {sessionId, project}, {timeoutMs: 10000})
 }

 function mount({pairId, revision, peerId, sessionId, project, tools}){
  return send('mount', {pairId, revision, peerId, sessionId, project, tools}, {timeoutMs: 15000})
 }

 function unmount({sessionId}){
  return send('unmount', {sessionId}, {timeoutMs: 10000})
 }

 function deliver({pairId, revision, requestId, sessionId, project, question, fromLabel, framedText, signal}){
  return send('deliver', {pairId, revision, requestId, sessionId, project, question, fromLabel, framedText}, {timeoutMs: 95000, signal})
 }

 function close(){
  closed = true
  removeBootstrap()
  if (waiter) {
   const w = waiter
   waiter = null
   w.finish(null)
  }
  for (const [, entry] of [...pending]) {
   entry.reject(Object.assign(new Error('服务已关闭'), {status: 409}))
  }
  pending.clear()
  queue.length = 0
 }

 return {
  key,
  get connected(){ return isConnected() },
  publishBootstrap,
  poll,
  result,
  list,
  threads,
  status,
  mount,
  unmount,
  deliver,
  close,
 }
}
