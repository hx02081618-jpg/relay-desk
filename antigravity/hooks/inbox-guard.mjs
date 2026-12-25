#!/usr/bin/env node
// Antigravity PreInvocation / Stop hook for AI-WeChat.
// Silent no-op ({}) whenever AI-WeChat is stopped or this conversation is not paired.
import {createHash, randomUUID} from 'node:crypto'
import {mkdir, readFile, rename, rm, writeFile} from 'node:fs/promises'
import {dirname, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {defaultBootstrapPath, fetchLocalConversationMeta, postBridge, readBootstrap} from '../lib/bridge-client.mjs'

const IO_TIMEOUT = 750
const MAX_CONTINUATIONS = 2

async function readJson(file){
 return JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/u, ''))
}

async function saveJson(file, value){
 const tmp = `${file}.${randomUUID()}.tmp`
 await mkdir(dirname(file), {recursive: true})
 try {
  await writeFile(tmp, JSON.stringify(value), {encoding: 'utf8', mode: 0o600, flag: 'wx'})
  await rename(tmp, file)
 } finally {
  await rm(tmp, {force: true}).catch(() => {})
 }
}

export async function inboxGuard(input, {bootstrapPath = defaultBootstrapPath(), env = process.env} = {}){
 const event = input?.hookEventName
 const sessionId = typeof input?.conversationId === 'string' ? input.conversationId.trim() : ''
 if (!sessionId || sessionId.length > 200) return {}
 if (event !== 'PreInvocation' && (event !== 'Stop' || input.terminationReason !== 'NO_TOOL_CALL')) return {}

 const cfg = readBootstrap(bootstrapPath)
 if (!cfg) return {}

 try {
  const watcher = env.PLUGIN_ROOT
   ? resolve(env.PLUGIN_ROOT, 'watch-inbox.mjs')
   : fileURLToPath(new URL('../watch-inbox.mjs', import.meta.url))
  const status = await postBridge(cfg, '/antigravity/inspect', {sessionId, watcherPath: watcher}, IO_TIMEOUT)
  // Auto-register brand-new sessions (or refresh placeholder title) once AI-WeChat is running.
  if (event === 'PreInvocation' && (!status?.registered || /^Antigravity 会话(?:\s*·\s*(?:待挂监听|监听中))*$/u.test(status?.name || ''))) {
   const meta = await fetchLocalConversationMeta(sessionId, env)
   if (meta?.title || !status?.registered) {
    await postBridge(cfg, '/antigravity/register', {
     sessionId,
     name: meta?.title || 'Antigravity 会话',
     project: meta?.project || env.ANTIGRAVITY_PROJECT_ID || 'outside-of-project',
    }, IO_TIMEOUT).catch(() => {})
   }
  }
  if (!status?.paired) return {}

  if (event === 'PreInvocation') {
   if (status.pendingCount > 0 && status.unreadText) {
    return {injectSteps: [{systemMessage: {systemMessage: status.unreadText}}]}
   }
   return {}
  }

  // Stop hook: guard against infinite continuations via per-conversation state file.
  const stateBase = env.PLUGIN_DATA || dirname(bootstrapPath)
  const stateFile = join(resolve(stateBase), 'ag-inbox-guard', createHash('sha256').update(sessionId).digest('hex') + '.json')
  const continuing = input.continuationActive === true
  const prior = continuing ? await readJson(stateFile).catch(() => null) : null
  const count = Number.isSafeInteger(prior?.count) ? prior.count : 0

  if (status.pendingCount > 0 && typeof status.version === 'string' && status.unreadText) {
   if (prior?.version === status.version || count >= MAX_CONTINUATIONS) return {}
   await saveJson(stateFile, {version: status.version, count: count + 1})
   return {decision: 'continue', reason: status.unreadText}
  }

  if (input.fullyIdle === true && !continuing && status.watcherActive !== true && !status.paused && status.armWatcherText) {
   await saveJson(stateFile, {version: 'arm-watcher', count: 1})
   return {decision: 'continue', reason: status.armWatcherText}
  }

  if (!continuing) await rm(stateFile, {force: true}).catch(() => {})
 } catch {
  // Bridge unavailable or transient error: always pass silently.
 }
 return {}
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
 let out = {}
 try {
  let size = 0
  const chunks = []
  for await (const chunk of process.stdin) {
   size += chunk.length
   if (size > 1024 * 1024) break
   chunks.push(chunk)
  }
  if (size <= 1024 * 1024) out = await inboxGuard(JSON.parse(Buffer.concat(chunks).toString('utf8')))
 } catch {}
 process.stdout.write(JSON.stringify(out) + '\n')
}
