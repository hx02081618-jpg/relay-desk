// Only the signed local app-server adapter is currently supported.
// A location match is an additional constraint, never proof of project membership.
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
function requireMatch(ok){
 if(!ok)throw Object.assign(Error('原宿主、项目或会话不匹配，已停止'),{status:409})
}
export function localScope(endpoint){
 const {hostId,project,session}=endpoint
 requireMatch(hostId==='local'&&uuid.test(project)&&uuid.test(session))
 return Object.freeze({hostId,projectId:project,threadId:session})
}
export function probeLocalScope(endpoint,thread){
 const scope=localScope(endpoint)
 requireMatch(thread.id===scope.threadId&&thread.projectId===scope.projectId&&
  thread.cwd===endpoint.root&&!thread.ephemeral&&!thread.parentThreadId&&!thread.attachedToThreadId)
 return Object.freeze({...scope,canSend:false,
  result:'本机项目和会话已核对。尚未连接桌面投递，未发送消息。'})
}
// Internal native evidence only. Never accept receipt JSON from a peer, UI or MCP caller.
// Consumes the ID returned at dispatch, a matching completion and the exact final turn.
// No host transport is configured. This function alone cannot authenticate its inputs.
// Normalized internal host events, never fields supplied by /agent or /ui.
// The transport must pin requestId before dispatch and verify project membership
// independently. A missing host claim cannot be filled in from a display name.
export function nativeStart(scope,admission,started){
 const {requestId,provider,hostId,projectId,threadId}=scope
 requireMatch(provider==='codex'&&hostId==='local'&&/^[a-f0-9]{48}$/.test(requestId)&&
  uuid.test(projectId)&&uuid.test(threadId)&&uuid.test(admission.turnId))
 for(const event of [admission,started])requireMatch(event.provider===provider&&
  event.requestId===requestId&&event.hostId===hostId&&event.projectId===projectId&&
  event.threadId===threadId&&event.turnId===admission.turnId)
 requireMatch(started.reason==='turnStarted')
 return Object.freeze({provider,hostId,projectId,threadId,requestId,turnId:admission.turnId})
}
export function nativeReceipt(scope,admission,started,wake,page){
 const binding=nativeStart(scope,admission,started)
 requireMatch(wake.provider===binding.provider&&wake.requestId===binding.requestId&&
  wake.projectId===binding.projectId&&page.thread.projectId===binding.projectId)
 const {threadId,hostId,projectId}=scope
 requireMatch(hostId==='local'&&uuid.test(projectId)&&uuid.test(threadId))
 const turnId=admission.turnId
 requireMatch(admission.threadId===threadId&&uuid.test(turnId)&&wake.reason==='turnCompleted'&&
  wake.threadId===threadId&&wake.hostId===hostId&&wake.turnId===turnId)
 requireMatch(page.thread.kind==='codex'&&page.thread.id===threadId&&page.thread.hostId===hostId&&
  page.thread.status.type==='idle'&&page.page.order==='newest_first')
 const turn=page.turns[0]
 requireMatch(turn?.id===turnId&&turn.status==='completed'&&turn.error===null&&
  page.turns.filter(t=>t.id===turnId).length===1&&turn.items.length===2)
 const [entry,reply]=turn.items
 requireMatch(entry.type==='functionCallOutput'&&entry.namespace==='codex_app'&&
  reply.type==='agentMessage'&&reply.phase==='final_answer'&&typeof reply.text==='string'&&reply.text.trim()&&
  /^[A-Za-z0-9 -]{1,80}$/.test(reply.text))
 return Object.freeze({...binding,answer:reply.text})
}
