#!/usr/bin/env node
// Thin stdio MCP forwarder for Antigravity conversations talking to AI-WeChat.
// Tool schemas and wording come live from the main AI-WeChat server (protocol.mjs).
import {existsSync, readFileSync, writeFileSync} from 'node:fs'
import {dirname, join} from 'node:path'
import {createInterface} from 'node:readline'
import {defaultBootstrapPath, fetchLocalConversationMeta, postBridge, readBootstrap} from './lib/bridge-client.mjs'

const bootstrapPath = process.env.AIW_AG_BOOTSTRAP || defaultBootstrapPath()
const toolsCachePath = bootstrapPath ? join(dirname(bootstrapPath), 'tools-cache.json') : null
const resolveSession = args => {
 const id = (typeof args?.sessionId === 'string' && args.sessionId.trim()) || process.env.ANTIGRAVITY_CONVERSATION_ID || ''
 return id.trim()
}

function send(id, result){ process.stdout.write(JSON.stringify({jsonrpc: '2.0', id, result}) + '\n') }
function sendNotify(method){ process.stdout.write(JSON.stringify({jsonrpc: '2.0', method}) + '\n') }
function sendErr(id, code, message){ process.stdout.write(JSON.stringify({jsonrpc: '2.0', id, error: {code, message}}) + '\n') }

const stripTool = ({name, description, inputSchema}) => ({name, description, inputSchema})

function readCachedTools(){
 if (!toolsCachePath || !existsSync(toolsCachePath)) return []
 try {
  const data = JSON.parse(readFileSync(toolsCachePath, 'utf8'))
  return Array.isArray(data?.antigravity) ? data.antigravity.map(stripTool) : []
 } catch {
  return []
 }
}

function saveCachedTools(tools){
 if (!toolsCachePath || !tools.length || !existsSync(dirname(toolsCachePath))) return
 try {
  const prev = existsSync(toolsCachePath) ? JSON.parse(readFileSync(toolsCachePath, 'utf8')) : {}
  writeFileSync(toolsCachePath, JSON.stringify({...prev, antigravity: tools}), 'utf8')
 } catch {}
}

let listWatchTimer = null
function stopListWatch(){ if (listWatchTimer) { clearInterval(listWatchTimer); listWatchTimer = null } }
function startListWatch(){
 if (listWatchTimer) return
 listWatchTimer = setInterval(async () => {
  const cfg = readBootstrap(bootstrapPath)
  if (!cfg) return
  try {
   const res = await postBridge(cfg, '/antigravity/tools', {}, 2000)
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
 const cfg = readBootstrap(bootstrapPath)
 if (cfg) {
  try {
   const res = await postBridge(cfg, '/antigravity/tools', {}, 3000)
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

async function invoke(name, args){
 const sessionId = resolveSession(args)
 if (!sessionId) throw new Error('未获取到会话 ID，请传入 sessionId（来自 $env:ANTIGRAVITY_CONVERSATION_ID）')
 const cfg = readBootstrap(bootstrapPath)
 if (!cfg) throw new Error('AI-WeChat is not running or bridge bootstrap file is missing')
 if (typeof name !== 'string' || !name.trim()) throw new Error('未知工具')

 const payload = args && typeof args === 'object' ? {...args} : {}
 if (name === 'aiw_ag_register') {
  const meta = await fetchLocalConversationMeta(sessionId)
  if (typeof payload.name !== 'string' || !payload.name.trim()) payload.name = meta?.title || 'Antigravity 会话'
  if (typeof payload.project !== 'string' || !payload.project.trim()) payload.project = meta?.project || process.env.ANTIGRAVITY_PROJECT_ID || 'local'
 }
 return postBridge(cfg, '/antigravity/invoke', {
  sessionId,
  tool: name.trim(),
  args: payload,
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
   serverInfo: {name: 'ai-wechat-antigravity', version: '0.2.0'},
   instructions: 'Thin MCP forwarder for AI-WeChat. Tool definitions are fetched live from the running AI-WeChat app.',
  })
 } else if (msg.method === 'ping') {
  send(msg.id, {})
 } else if (msg.method === 'tools/list') {
  send(msg.id, {tools: await fetchTools()})
 } else if (msg.method === 'tools/call') {
  try {
   const out = await invoke(msg.params?.name, msg.params?.arguments ?? {})
   send(msg.id, {content: [{type: 'text', text: JSON.stringify(out)}]})
  } catch (err) {
   send(msg.id, {isError: true, content: [{type: 'text', text: err?.message || '调用失败'}]})
  }
 } else {
  sendErr(msg.id, -32601, 'Method not found')
 }
}
