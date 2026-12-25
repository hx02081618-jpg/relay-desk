#!/usr/bin/env node
// Reactive background inbox watcher for Antigravity conversations.
// Long-polls AI-WeChat locally (zero model calls / zero tokens while idle).
// Exits with one JSON line as soon as a paired message arrives so Antigravity
// automatically wakes this exact conversation.
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {defaultBootstrapPath, postBridge, readBootstrap} from './lib/bridge-client.mjs'

export async function watchInbox({
 sessionId = process.env.ANTIGRAVITY_CONVERSATION_ID,
 bootstrapPath = defaultBootstrapPath(),
 waitMs = 25000,
 signal,
} = {}){
 if (!sessionId || typeof sessionId !== 'string' || !sessionId.trim()) {
  throw new Error('缺少 ANTIGRAVITY_CONVERSATION_ID')
 }
 const id = sessionId.trim()
 for (;;) {
  if (signal?.aborted) return null
  const cfg = readBootstrap(bootstrapPath)
  if (!cfg) {
   await sleep(2000, signal)
   continue
  }
  try {
   const res = await postBridge(cfg, '/antigravity/wait', {sessionId: id, waitMs}, waitMs + 5000, signal)
   if (res?.revoked) return {event: 'ai_wechat_unpaired', sessionId: id}
   if (Array.isArray(res?.messages) && res.messages.length > 0) {
    return {
     event: 'ai_wechat_incoming',
     sessionId: id,
     messages: res.messages,
     note: typeof res.note === 'string' ? res.note : undefined,
    }
   }
  } catch {
   if (signal?.aborted) return null
   await sleep(1500, signal)
  }
 }
}

function sleep(ms, signal){
 return new Promise(done => {
  if (signal?.aborted) return done()
  const t = setTimeout(() => { signal?.removeEventListener('abort', onAbort); done() }, ms)
  t.unref?.()
  const onAbort = () => { clearTimeout(t); done() }
  signal?.addEventListener('abort', onAbort, {once: true})
 })
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
 const args = process.argv.slice(2)
 let sessionId = process.env.ANTIGRAVITY_CONVERSATION_ID
 if (args.length === 2 && args[0] === '--session-id') sessionId = args[1]
 else if (args.length !== 0) {
  console.error(JSON.stringify({error: 'INVALID_ARGS'}))
  process.exit(1)
 }
 watchInbox({sessionId})
  .then(result => { if (result) process.stdout.write(JSON.stringify(result) + '\n') })
  .catch(err => {
   console.error(JSON.stringify({error: err?.message || 'WATCH_FAILED'}))
   process.exitCode = 1
  })
}
