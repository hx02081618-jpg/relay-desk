// Shared local bootstrap reader and loopback POST helper for the Antigravity plugin.
// Never uses CLI args or env vars to pass bridge secrets.
import {lstatSync, readFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {isAbsolute, join} from 'node:path'

const HEX48 = /^[0-9a-f]{48}$/

export function defaultBootstrapPath(){
 const base = process.platform === 'win32'
  ? process.env.LOCALAPPDATA
  : join(homedir(), '.local', 'state')
 if (!base || !isAbsolute(base) || base.startsWith('\\\\')) return null
 return join(base, 'AI-WeChat', 'antigravity-bridge.json')
}

export function readBootstrap(file = defaultBootstrapPath()){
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

export async function postBridge(cfg, route, body, timeoutMs = 10000, signal){
 const ctrl = signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs)
 const res = await fetch(`http://127.0.0.1:${cfg.port}${route}`, {
  method: 'POST',
  redirect: 'error',
  signal: ctrl,
  headers: {
   'Authorization': 'Bearer ' + cfg.key,
   'Content-Type': 'application/json',
  },
  body: JSON.stringify(body),
 })
 const data = await res.json().catch(() => ({}))
 if (!res.ok) throw Object.assign(new Error(data.error || `HTTP_${res.status}`), {status: res.status})
 return data
}

export async function fetchLocalConversationMeta(conversationId, env = process.env){
 const addr = env.ANTIGRAVITY_LS_ADDRESS
 const csrf = env.ANTIGRAVITY_CSRF_TOKEN
 if (!addr || !csrf || !conversationId) return null
 // Only talk to loopback/host-provided LS address; never probe other ports.
 if (!/^(127\.0\.0\.1|localhost|\[::1\]):\d{1,5}$/i.test(addr)) return null
 try {
  const res = await fetch(`http://${addr}/product.v1.ConversationService/GetConversation`, {
   method: 'POST',
   redirect: 'error',
   signal: AbortSignal.timeout(2500),
   headers: {
    'Content-Type': 'application/json',
    'Connect-Protocol-Version': '1',
    'x-antigravity-csrf-token': csrf,
   },
   body: JSON.stringify({conversationId}),
  })
  if (!res.ok) return null
  const conv = await res.json()
  const title = conv?.annotations?.title || conv?.state?.summary || ''
  const project = conv?.metadata?.projectId || env.ANTIGRAVITY_PROJECT_ID || 'local'
  return {
   title: typeof title === 'string' ? title.replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, 80) : '',
   project: typeof project === 'string' && project.trim() ? project.trim().slice(0, 120) : 'local',
  }
 } catch {
  return null
 }
}
