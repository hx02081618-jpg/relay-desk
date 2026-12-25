// Single source of truth for AI-WeChat message framing, tool definitions, and reminder wording.
// All platform adapters (Codex, DeepSeek Harness, Antigravity, future platforms) are thin forwarders
// that fetch tool schemas and wording from the main server so changes take effect by simply restarting
// the AI-WeChat window — never reinstalling plugins.
import {normalizeLang, t} from './i18n.mjs'

export function senderLabel(peer, lang = 'zh'){
 const l = normalizeLang(lang)
 if (!peer) return t(l, 'senderUser')
 const plat = peer.antigravity ? 'Antigravity'
  : peer.harness ? 'DeepSeek Harness'
  : peer.codex ? 'Codex'
  : (peer.host || t(l, 'senderPeer'))
 return l === 'en' ? `${plat} "${peer.name}"` : `${plat}「${peer.name}」`
}

export function formatIncomingMessage({fromLabel, marker, question, note, lang = 'zh'}){
 const l = normalizeLang(lang)
 const parts = [t(l, 'incomingTitle')]
 if (typeof fromLabel === 'string' && fromLabel.trim()) parts.push(`${t(l, 'fromPrefix')}${fromLabel.trim()}`)
 if (typeof marker === 'string' && marker.trim()) parts.push(marker.trim())
 const head = `[${parts.join(' · ')}]`
 const tail = typeof note === 'string' && note.trim() ? `\n${note.trim()}` : ''
 return `${head}${tail}\n\n${question}`
}

export function textReplyNote(lang = 'zh'){
 return t(normalizeLang(lang), 'textReplyNote')
}

export function formatUnreadReminder(count, prefix = 'ai_wechat', lang = 'zh'){
 return t(normalizeLang(lang), 'unreadReminder', {count, prefix})
}

export function formatWatcherNote(prefix = 'ai_wechat', lang = 'zh'){
 return t(normalizeLang(lang), 'watcherNote', {prefix})
}

export function formatArmWatcherReminder(watcherPath, lang = 'zh'){
 return t(normalizeLang(lang), 'armWatcherReminder', {watcherPath})
}

export function formatFileApprovedText({name, sizeText, id, path, lang = 'zh'}){
 return t(normalizeLang(lang), 'fileApproved', {name, sizeText, id, path})
}

const obj = (properties = {}, required = []) => ({
 type: 'object',
 properties,
 required,
 additionalProperties: false,
})

// Single canonical tool catalog per platform.
export function getToolCatalog(platform, lang = 'zh'){
 const l = normalizeLang(lang)
 const isAg = platform === 'antigravity'
 const isFish = platform === 'harness'
 const p = isAg ? 'aiw_ag' : 'ai_wechat'
 const extra = isAg ? {sessionId: {type: 'string', description: 'Optional explicit conversation ID.'}} : {}

 const tools = []
 if (isAg) {
  tools.push({
   key: 'register',
   name: `${p}_register`,
   description: t(l, 'toolRegisterDesc'),
   inputSchema: obj({name: {type: 'string'}, project: {type: 'string'}, ...extra}),
   timeoutMs: 10000,
  })
 }
 tools.push({
  key: 'ask',
  name: `${p}_ask`,
  description: t(l, 'toolAskDesc'),
  inputSchema: obj({question: {type: 'string', description: 'Message or question to send.'}, ...extra}, ['question']),
  timeoutMs: 65000,
 })
 if (!isFish) {
  tools.push(
   {
    key: 'inbox',
    name: `${p}_inbox`,
    description: t(l, 'toolInboxDesc'),
    inputSchema: obj({...extra}),
    timeoutMs: 10000,
   },
   {
    key: 'reply',
    name: `${p}_reply`,
    description: t(l, 'toolReplyDesc'),
    inputSchema: obj({id: {type: 'string'}, text: {type: 'string'}, ...extra}, ['id', 'text']),
    timeoutMs: 10000,
   },
  )
 }
 tools.push(
  {
   key: 'send_file',
   name: `${p}_send_file`,
   description: t(l, 'toolSendFileDesc'),
   inputSchema: obj({path: {type: 'string', description: 'Absolute local file path (up to 10 MB).'}, ...extra}, ['path']),
   timeoutMs: 20000,
  },
  {
   key: 'propose_file',
   name: `${p}_propose_file`,
   description: t(l, 'toolProposeFileDesc'),
   inputSchema: obj({name: {type: 'string', description: 'Plain filename only, no path.'}, scope_id: {type: 'string'}, ...extra}, ['name']),
   timeoutMs: 10000,
  },
  {
   key: 'list_files',
   name: `${p}_list_files`,
   description: t(l, 'toolListFilesDesc'),
   inputSchema: obj({...extra}),
   timeoutMs: 10000,
  },
  {
   key: 'read_file',
   name: `${p}_read_file`,
   description: t(l, 'toolReadFileDesc'),
   inputSchema: obj({id: {type: 'string'}, includeBase64: {type: 'boolean'}, ...extra}, ['id']),
   timeoutMs: 15000,
  },
 )
 return tools
}
