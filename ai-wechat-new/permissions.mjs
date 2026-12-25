// A reusable scope is the approved immutable copy, never an arbitrary host path.
// Approved copies are stored as real files under stateDir/files/ (10 MB max per file, 100 MB pool)
// so state.json stays small and images can be opened directly.
import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, writeFileSync, unlinkSync, existsSync, lstatSync, realpathSync} from 'node:fs';
import {basename, dirname, join, resolve} from 'node:path';

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_POOL_BYTES = 100 * 1024 * 1024;
const MAX_B64_LEN = Math.ceil(MAX_FILE_BYTES * 4 / 3) + 8;

function safeFileSegment(name){
 return String(name || 'file').replace(/[\\/\x00-\x1f:*?"<>|]/g, '_').replace(/\.+$/g, '').slice(0, 80) || 'file';
}

export function permissions({db, find, pair, rand, fail, save, clock, filesDir}){
 db.scopes ??= [];
 const tickets = new Map();
 const identity = id => { const x = find(id); return JSON.stringify([id, x.host, x.project, x.session]); };
 const bound = x => pair(x.from)?.id === x.pairId && pair(x.to)?.id === x.pairId && x.from !== x.to && identity(x.from) === x.sender && identity(x.to) === x.receiver;
 const live = s => s && bound(s) && clock() >= s.created && (s.mode === 'always' || (s.mode === 'hour' && clock() < s.created + 3600000));
 const scope = id => db.scopes.find(s => s.id === id);
 const linked = (f, s) => live(s) && f.from === s.from && f.to === s.to && f.pairId === s.pairId && f.name === s.name && f.bytes === s.bytes && f.mode === s.mode;

 function writeCopy(id, name, base64){
  if (!filesDir) return null;
  mkdirSync(filesDir, {recursive: true, mode: 0o700});
  const path = join(filesDir, `${id.slice(0, 16)}-${safeFileSegment(name)}`);
  writeFileSync(path, Buffer.from(base64, 'base64'), {mode: 0o600});
  return path;
 }

 function deleteCopy(obj){
  if (obj?.diskPath) {
   try { if (existsSync(obj.diskPath)) unlinkSync(obj.diskPath); } catch {}
   delete obj.diskPath;
  }
  delete obj?.data;
 }

 function readCopyBase64(obj){
  if (obj?.diskPath && existsSync(obj.diskPath)) {
   return readFileSync(obj.diskPath).toString('base64');
  }
  return obj?.data;
 }

 function remove(id){
  const s = scope(id);
  if (s) deleteCopy(s);
  db.scopes = db.scopes.filter(x => x.id !== id);
  for (const f of db.files) if (f.scopeId === id) { deleteCopy(f); f.status = 'revoked'; }
 }

 function sweep(){
  for (const [id, t] of tickets) if (clock() >= t.until || !bound(t.file)) tickets.delete(id);
  const stale = db.scopes.filter(s => !live(s));
  for (const s of stale) remove(s.id);
  if (stale.length) save();
 }

 function list(from){
  return db.scopes.filter(s => live(s) && (!from || s.from === from)).map(({id, pairId, from, to, name, mode, created, bytes, hash, diskPath}) => ({
   id, pairId, from, to, name, mode, bytes, hash, path: diskPath ?? null,
   expires: mode === 'hour' ? created + 3600000 : null,
  }));
 }

const BLOCKED_SEGMENTS = new Set(['.ssh', '.gnupg', '.aws', '.azure', '.kube', '.docker', 'ai-wechat', 'credentials', 'keychains']);
const BLOCKED_FILE_RE = /^(?:\.env(?:\..+)?|id_rsa.*|id_ed25519.*|id_ecdsa.*|credentials\.json|token\.json|cookies|login data)$/i;
const BLOCKED_EXT_RE = /\.(?:lnk|url|pem|key|pfx|p12|kdbx)$/i;

function assertSafeAutoPath(rawPath, filesDir){
 if (typeof rawPath !== 'string' || !rawPath.trim()) fail(400, '文件路径为空');
 const p = rawPath.trim();
 if (/[\x00-\x1f]/.test(p) || !/^[A-Za-z]:\\/.test(p) || p.slice(2).includes(':')) fail(400, '只允许本机绝对路径');
 const normalized = resolve(p);
 if (BLOCKED_EXT_RE.test(normalized)) fail(403, '禁止发送快捷方式或密钥证书文件');
 const fname = basename(normalized);
 if (!fname || fname === '.' || fname === '..' || BLOCKED_FILE_RE.test(fname)) fail(403, '禁止发送凭证或环境配置文件');
 const lowerParts = normalized.toLowerCase().split(/[\\/]+/);
 if (lowerParts.some(seg => BLOCKED_SEGMENTS.has(seg))) fail(403, '禁止发送系统凭证或 AI 微信内部目录文件');
 // Reject symlinks / junctions anywhere along the path
 let cur = normalized;
 for (;;) {
  let st;
  try { st = lstatSync(cur); } catch { fail(404, '指定文件不存在'); }
  if (st.isSymbolicLink()) fail(403, '不支持发送符号链接或跳转路径');
  if (cur === normalized && !st.isFile()) fail(400, '只能发送普通文件，不能发送文件夹');
  const parent = dirname(cur);
  if (parent === cur) break;
  cur = parent;
 }
 const real = realpathSync(normalized);
 const realParts = real.toLowerCase().split(/[\\/]+/);
 if (realParts.some(seg => BLOCKED_SEGMENTS.has(seg))) fail(403, '禁止发送系统凭证或 AI 微信内部目录文件');
 const st = lstatSync(real);
 if (!st.isFile() || st.size < 1 || st.size > MAX_FILE_BYTES) fail(400, '文件为空或超过 10 MB（大文件请直接报路径）');
 return {real, name: fname, bytes: st.size};
}

function validateFileName(name){
 if (typeof name !== 'string' || !/^[-_()\p{L}\p{N} .]{1,120}$/u.test(name) || name.includes('..') || name !== name.trim() || name.endsWith('.')) {
  fail(400, '只能使用普通文件名，不能包含路径');
 }
 return name;
}

 function propose(peer, b){
  const p = pair(peer.id);
  if (!p || p.id !== b.pair_id) fail(409, '配对已失效');
  if (p.allowFiles === false) fail(403, '当前配对已禁止发送文件，请先在小窗「文件收发」中切换为允许');
  if (Object.keys(b).some(k => !['action', 'name', 'pair_id', 'scope_id', 'wait', 'revision'].includes(k))) fail(400, '参数无效');
  validateFileName(b.name);
  const from = peer.id, to = p.a === from ? p.b : p.a;
  const f = {id: rand(), pairId: p.id, from, to, sender: identity(from), receiver: identity(to), name: b.name, bytes: 0, status: 'staged', at: new Date(clock()).toISOString(), proposal: true};
  const s = scope(b.scope_id);
  if (live(s) && s.pairId === p.id && s.from === from && s.to === to && s.name === f.name) {
   Object.assign(f, {scopeId: s.id, mode: s.mode, bytes: s.bytes, status: 'approved', path: s.diskPath ?? null, hash: s.hash});
   if (!linked(f, s)) fail(409, '授权已失效');
  }
  if (db.files.filter(x => x.from === from && x.proposal && Date.parse(x.at) > clock() - 60000).length >= 10) fail(429, '每分钟最多十次文件请求');
  db.files.push(f); save();
  return {id: f.id, status: f.status, mode: f.mode ?? 'manual', path: f.path ?? null, bytes: f.bytes};
 }

 function used(){
  return [...db.files, ...db.scopes].reduce((n, f) => n + ((f.data || f.diskPath) ? (f.bytes || 0) : 0), 0);
 }

 function desktop(b){
  sweep();
  if (b.action === 'closeScope') {
   const s = scope(b.id);
   if (!live(s) || s.pairId !== b.pairId) fail(409, '授权已关闭');
   remove(b.id); save(); return {};
  }
  if (b.action === 'deleteFile') {
   const f = db.files.find(x => x.id === b.id && x.pairId === b.pairId);
   if (!f) fail(404, '附件不存在');
   if (f.scopeId) remove(f.scopeId);
   else { deleteCopy(f); f.status = 'revoked'; }
   save(); return {};
  }
  if (b.action === 'directSend') {
   const from = find(b.from), to = find(b.to), p = pair(from.id);
   if (!p || p.paused || p.id !== b.pairId || !(p.a === to.id || p.b === to.id) || from.id === to.id) fail(409, '配对已变化或暂停');
   if (p.allowFiles === false) fail(403, '当前配对已禁止发送文件，请先切换为允许');
   const name = validateFileName(b.name);
   const mode = b.mode || 'manual';
   if (!['manual', 'hour', 'always'].includes(mode)) fail(400, '授权模式无效');
   if (typeof b.data !== 'string' || b.data.length > MAX_B64_LEN) fail(400, '文件无效或超过 10 MB');
   const bytes = Buffer.byteLength(b.data, 'base64');
   if (bytes < 1 || bytes > MAX_FILE_BYTES) fail(400, '文件为空或超过 10 MB');
   if (Buffer.from(b.data, 'base64').toString('base64') !== b.data) fail(400, '文件编码无效');
   if (used() + bytes > MAX_POOL_BYTES) fail(409, '附件空间已满，请先关闭旧授权');
   const id = rand();
   const hash = createHash('sha256').update(b.data, 'base64').digest('hex');
   const diskPath = writeCopy(id, name, b.data);
   const created = clock();
   const f = {
    id, pairId: p.id, from: from.id, to: to.id,
    sender: identity(from.id), receiver: identity(to.id),
    name, bytes, hash, status: 'approved', mode,
    at: new Date(created).toISOString(), proposal: false, direct: true,
    ...(diskPath ? {diskPath} : {data: b.data}),
   };
   if (mode !== 'manual') {
    const s = {
     id: rand(), sender: f.sender, receiver: f.receiver,
     from: f.from, to: f.to, pairId: f.pairId, name, bytes, mode, created, hash,
     ...(diskPath ? {diskPath} : {data: b.data}),
    };
    db.scopes.push(s);
    f.scopeId = s.id;
   }
   db.files.push(f); save();
   return {id: f.id, name: f.name, bytes: f.bytes, hash: f.hash, path: diskPath ?? null, from: f.from, to: f.to, pairId: f.pairId};
  }
  const f = db.files.find(x => x.id === b.id && x.proposal && x.status === 'staged');
  if (!f || pair(f.from)?.paused || !bound(f) || b.pairId !== f.pairId || b.from !== f.from || b.to !== f.to || b.name !== f.name) fail(409, '文件或配对已改变');
  if (pair(f.from)?.allowFiles === false) fail(403, '当前配对已禁止发送文件，请先切换为允许');
  if (b.action === 'permit') {
   const mode = b.mode || 'manual';
   if (!['manual', 'hour', 'always'].includes(mode) || !Number.isSafeInteger(b.bytes) || b.bytes < 1 || b.bytes > MAX_FILE_BYTES) fail(400, '授权无效或文件超过 10 MB');
   const ticket = rand(), created = clock();
   tickets.set(ticket, {file: f, mode, bytes: b.bytes, created, until: created + 60000});
   return {ticket};
  }
  const t = tickets.get(b.ticket); tickets.delete(b.ticket);
  if (b.action !== 'commit' || !t || t.file !== f || clock() < t.created || clock() >= t.until) fail(403, '请重新确认');
  const data = b.data;
  if (typeof data !== 'string' || data.length > MAX_B64_LEN || Buffer.byteLength(data, 'base64') !== t.bytes || Buffer.from(data, 'base64').toString('base64') !== data) fail(400, '文件内容无效');
  if (used() + t.bytes > MAX_POOL_BYTES) fail(409, '附件空间已满，请先关闭旧授权');
  const hash = createHash('sha256').update(data, 'base64').digest('hex');
  const diskPath = writeCopy(f.id, f.name, data);
  if (t.mode === 'manual') {
   if (diskPath) f.diskPath = diskPath; else f.data = data;
  } else {
   const s = {
    id: rand(), sender: f.sender, receiver: f.receiver,
    from: f.from, to: f.to, pairId: f.pairId, name: f.name, bytes: t.bytes, mode: t.mode, created: t.created, hash,
    ...(diskPath ? {diskPath} : {data}),
   };
   if (!live(s)) fail(409, '授权已失效');
   db.scopes.push(s); f.scopeId = s.id;
  }
  Object.assign(f, {status: 'approved', mode: t.mode, bytes: t.bytes, hash, ...(diskPath ? {diskPath} : {})});
  save();
  return {id: f.id, name: f.name, bytes: f.bytes, hash, path: diskPath ?? null, from: f.from, to: f.to, pairId: f.pairId};
 }

 function read(f){
  if (!f.scopeId) return readCopyBase64(f);
  const s = scope(f.scopeId);
  if (!linked(f, s)) fail(403, '授权失效');
  const data = readCopyBase64(s);
  if (!data || createHash('sha256').update(data, 'base64').digest('hex') !== s.hash || !linked(f, s)) fail(403, '文件已改变或授权失效');
  return data;
 }

 function pathOf(f){
  if (f.scopeId) {
   const s = scope(f.scopeId);
   return linked(f, s) ? (s.diskPath ?? null) : null;
  }
  return f.diskPath ?? null;
 }

 function sendDirect(peer, b){
  const p = pair(peer.id);
  if (!p || p.paused || p.id !== b.pair_id) fail(409, '配对已失效或暂停');
  if (p.allowFiles === false) fail(403, '当前配对已禁止发送文件，请先在小窗「文件收发」中切换为允许');
  if (db.files.filter(x => x.from === peer.id && (x.proposal || x.auto) && Date.parse(x.at) > clock() - 60000).length >= 10) {
   fail(429, '每分钟最多十次文件发送');
  }
  const {real, name, bytes} = assertSafeAutoPath(b.path, filesDir);
  if (used() + bytes > MAX_POOL_BYTES) fail(409, '附件空间已满，请先在小窗撤回旧文件');
  const buf = readFileSync(real);
  const hash = createHash('sha256').update(buf).digest('hex');
  const id = rand();
  const from = peer.id, to = p.a === from ? p.b : p.a;
  const created = clock();
  let diskPath = null;
  if (filesDir) {
   mkdirSync(filesDir, {recursive: true, mode: 0o700});
   diskPath = join(filesDir, `${id.slice(0, 16)}-${safeFileSegment(name)}`);
   writeFileSync(diskPath, buf, {mode: 0o600});
  }
  const f = {
   id, pairId: p.id, from, to,
   sender: identity(from), receiver: identity(to),
   name, bytes, hash, status: 'approved', mode: 'manual',
   at: new Date(created).toISOString(), proposal: false, auto: true,
   ...(diskPath ? {diskPath} : {data: buf.toString('base64')}),
  };
  db.files.push(f); save();
  return {id: f.id, name: f.name, bytes: f.bytes, hash: f.hash, path: diskPath ?? null, from: f.from, to: f.to, pairId: f.pairId, status: 'approved'};
 }

 return {
  sweep, list, propose, sendDirect, desktop, read, pathOf, used,
  filesDir,
  valid: f => !f.scopeId || linked(f, scope(f.scopeId)),
  clear: id => {
   for (const s of [...db.scopes]) if (s.pairId === id) remove(s.id);
   for (const f of db.files) if (f.pairId === id) deleteCopy(f);
  },
 };
}
