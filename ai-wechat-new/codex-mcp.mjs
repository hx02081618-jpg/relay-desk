#!/usr/bin/env node
// Zero-secret thin stdio MCP forwarder for Codex Desktop sessions talking to AI-WeChat.
// Tool schemas and wording come live from the main AI-WeChat server (protocol.mjs).
import {existsSync, lstatSync, readFileSync, writeFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {dirname, isAbsolute, join} from 'node:path'
import {createInterface} from 'node:readline'

const HEX48 = /^[0-9a-f]{48}$/
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/

function defaultBootstrapPath(){
 const base = process.platform === 'win32'
  ? process.env.LOCALAPPDATA
  : join(homedir(), '.local', 'state')
 if (!base || !isAbsolute(base) || base.startsWith('\\\\')) return null
 return join(base, 'AI-WeChat', 'codex-bridge.json')
}

function readBootstrap(file = process.env.AIW_CODEX_BOOTSTRAP || defaultBootstrapPath()){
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

async function post(cfg, route, body, timeoutMs = 35000){
 const res = await fetch(`http://127.0.0.1:${cfg.port}${route}`, {
  method: 'POST',
  redirect: 'error',
  signal: AbortSignal.timeout(timeoutMs),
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

function send(id, result){ process.stdout.write(JSON.stringify({jsonrpc: '2.0', id, result}) + '\n') }
function sendNotify(method){ process.stdout.write(JSON.stringify({jsonrpc: '2.0', method}) + '\n') }
function sendErr(id, code, message){ process.stdout.write(JSON.stringify({jsonrpc: '2.0', id, error: {code, message}}) + '\n') }

const stripTool = ({name, description, inputSchema}) => ({name, description, inputSchema})
const toolsCachePath = () => {
 const bp = process.env.AIW_CODEX_BOOTSTRAP || defaultBootstrapPath()
 return bp ? join(dirname(bp), 'tools-cache.json') : null
}

function readCachedTools(){
 const f = toolsCachePath()
 if (!f || !existsSync(f)) return []
 try {
  const data = JSON.parse(readFileSync(f, 'utf8'))
  return Array.isArray(data?.codex) ? data.codex.map(stripTool) : []
 } catch {
  return []
 }
}

function saveCachedTools(tools){
 const f = toolsCachePath()
 if (!f || !tools.length || !existsSync(dirname(f))) return
 try {
  const prev = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {}
  writeFileSync(f, JSON.stringify({...prev, codex: tools}), 'utf8')
 } catch {}
}

let listWatchTimer = null
function stopListWatch(){ if (listWatchTimer) { clearInterval(listWatchTimer); listWatchTimer = null } }
function startListWatch(){
 if (listWatchTimer) return
 listWatchTimer = setInterval(async () => {
  const cfg = readBootstrap()
  if (!cfg) return
  try {
   const res = await post(cfg, '/codex/tools', {}, 2000)
   if (Array.isArray(res?.tools) && res.tools.length) {
    saveCachedTools(res.tools.map(stripTool))
    stopListWatch()
    sendNotify('notifications/tools/list_changed')
   }
  } catch {}
 }, 3000)
 listWatchTimer.unref?.()
}

async function fetchTools(){
 const cfg = readBootstrap()
 if (cfg) {
  try {
   const res = await post(cfg, '/codex/tools', {}, 3000)
   if (Array.isArray(res?.tools) && res.tools.length) {
    const tools = res.tools.map(stripTool)
    saveCachedTools(tools)
    stopListWatch()
    return tools
   }
  } catch {}
 }
 const cached = readCachedTools()
 if (cached.length) return cached
 startListWatch()
 return []
}

async function invoke(name, args, meta){
 const threadId = typeof meta?.threadId === 'string' ? meta.threadId.trim() : ''
 const runtime = typeof meta?.sessionId === 'string' ? meta.sessionId.trim() : 'codex-mcp'
 if (!UUID.test(threadId)) throw new Error('未能从 Codex 获取当前线程编号 (_meta.threadId)')
 const cfg = readBootstrap()
 if (!cfg) throw new Error('AI 微信小窗未启动，请先打开 AI 微信')
 if (typeof name !== 'string' || !name.trim()) throw new Error('未知工具')
 return post(cfg, '/codex/invoke', {
  threadId,
  runtime,
  tool: name.trim(),
  args: args && typeof args === 'object' ? args : {},
 }, 65000)
}

const rl = createInterface({input: process.stdin, crlfDelay: Infinity, terminal: false})
for await (const line of rl) {
 if (!line.trim()) continue
 let msg
 try { msg = JSON.parse(line) } catch { sendErr(null, -32700, 'Parse error'); continue }
 if (msg?.jsonrpc !== '2.0' || typeof msg.method !== 'string') { sendErr(msg?.id ?? null, -32600, 'Invalid Request'); continue }
 if (msg.id === undefined) continue
 if (msg.method === 'initialize') {
  const pv = msg.params?.protocolVersion
  send(msg.id, {
   protocolVersion: ['2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25'].includes(pv) ? pv : '2025-06-18',
   capabilities: {tools: {listChanged: true}},
   serverInfo: {name: 'ai-wechat-codex', version: '0.2.0'},
   instructions: 'Thin MCP forwarder for AI-WeChat. Tool definitions are fetched live from the running AI-WeChat app.',
  })
 } else if (msg.method === 'ping') {
  send(msg.id, {})
 } else if (msg.method === 'tools/list') {
  send(msg.id, {tools: await fetchTools()})
 } else if (msg.method === 'tools/call') {
  try {
   const out = await invoke(msg.params?.name, msg.params?.arguments ?? {}, msg.params?._meta)
   send(msg.id, {content: [{type: 'text', text: JSON.stringify(out)}]})
  } catch (err) {
   send(msg.id, {isError: true, content: [{type: 'text', text: err?.message || '调用失败'}]})
  }
 } else {
  sendErr(msg.id, -32601, 'Method not found')
 }
}
