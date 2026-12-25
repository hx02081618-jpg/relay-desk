// Internal broker for the Antigravity plugin (hooks + reactive watch-inbox + MCP).
// Never exposed to browsers, /ui, ordinary MCP peers, or the Harness bridge.
import {unlinkSync, existsSync, readFileSync} from 'node:fs'
import {join} from 'node:path'
import {persist} from './profile.mjs'

export function antigravityBroker({stateDir, port, writeBootstrap, rand, clock = Date.now}){
 const key = rand()
 const bootstrapFile = writeBootstrap ? join(stateDir, 'antigravity-bridge.json') : null
 const watchers = new Map() // sessionId -> Set<wakeFn>
 const lastSeen = new Map() // sessionId -> timestamp
 let closed = false

 function touch(sessionId){
  if (sessionId) lastSeen.set(sessionId, clock())
 }

 function isWatcherActive(sessionId){
  const activeSet = watchers.get(sessionId)
  if (activeSet && activeSet.size > 0) return true
  const ts = lastSeen.get(sessionId) || 0
  return !closed && ts > 0 && clock() - ts < 32000
 }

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

 function notify(sessionId){
  const set = watchers.get(sessionId)
  if (!set) return
  for (const wake of [...set]) wake()
 }

 function wait(sessionId, res, readPending, {waitMs = 25000} = {}){
  touch(sessionId)
  const immediate = readPending()
  if (immediate.revoked || immediate.messages.length > 0 || closed || waitMs <= 0) {
   return Promise.resolve(immediate)
  }
  return new Promise(resolve => {
   const set = watchers.get(sessionId) ?? new Set()
   watchers.set(sessionId, set)
   const finish = () => {
    clearTimeout(timer)
    res.off('close', finish)
    set.delete(finish)
    if (set.size === 0) watchers.delete(sessionId)
    touch(sessionId)
    resolve(readPending())
   }
   const timer = setTimeout(finish, Math.min(Math.max(waitMs, 1000), 30000))
   set.add(finish)
   res.on('close', finish)
  })
 }

 function close(){
  closed = true
  removeBootstrap()
  for (const [, set] of [...watchers]) {
   for (const wake of [...set]) wake()
  }
  watchers.clear()
 }

 return {
  key,
  publishBootstrap,
  isWatcherActive,
  notify,
  wait,
  close,
 }
}
