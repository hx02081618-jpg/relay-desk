// Shared, metadata-only persistent verification cache for the local signed Codex binary.
// Stores ONLY { exe, size, mtimeNs, version } under user-private %LOCALAPPDATA%\AI-WeChat\bin-cache.json.
// Any change in path, size, or mtimeNs triggers a full fresh Authenticode + protocol schema check.
import {execFileSync} from 'node:child_process'
import {existsSync, readFileSync, realpathSync, statSync} from 'node:fs'
import {join} from 'node:path'
import {persist} from './profile.mjs'

function cachePath(){
 const base = process.env.LOCALAPPDATA
 if (!base) return null
 return join(base, 'AI-WeChat', 'bin-cache.json')
}

function readCache(){
 const f = cachePath()
 if (!f || !existsSync(f)) return null
 try {
  const obj = JSON.parse(readFileSync(f, 'utf8'))
  if (!obj || typeof obj.exe !== 'string' || typeof obj.size !== 'string' || typeof obj.mtimeNs !== 'string') return null
  return obj
 } catch {
  return null
 }
}

function writeCache(entry){
 const f = cachePath()
 if (!f) return
 try {
  // Only persist if the private AI-WeChat directory already exists (never create an unsecured dir).
  if (!existsSync(join(process.env.LOCALAPPDATA, 'AI-WeChat'))) return
  persist(f, JSON.stringify(entry))
 } catch {}
}

export function cleanCodexEnv(){
 const {SystemRoot, LOCALAPPDATA, USERPROFILE, TEMP, TMP, APPDATA} = process.env
 const env = {
  SystemRoot, LOCALAPPDATA, USERPROFILE, TEMP, TMP, APPDATA,
  PATH: join(SystemRoot, 'System32'),
  PSModulePath: join(SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'Modules'),
 }
 const home = realpathSync.native(process.env.CODEX_HOME || join(USERPROFILE, '.codex'))
 return {env, home, fullEnv: {...env, CODEX_HOME: home}}
}

function matchesBinaryOnDisk(exe, sizeStr, mtimeStr){
 const prefix = (process.env.LOCALAPPDATA || '') + '\\OpenAI\\Codex\\bin\\'
 if (!prefix || !exe.toLowerCase().startsWith(prefix.toLowerCase())) return false
 try {
  const st = statSync(exe, {bigint: true})
  return st.isFile() && String(st.size) === sizeStr && String(st.mtimeNs) === mtimeStr
 } catch {
  return false
 }
}

let memEntry = null

export function findVerifiedCodexBinary(){
 const {env, home, fullEnv} = cleanCodexEnv()
 if (memEntry && matchesBinaryOnDisk(memEntry.exe, memEntry.size, memEntry.mtimeNs)) {
  return {exe: memEntry.exe, home, env, fullEnv, version: memEntry.version || null, fromCache: true}
 }
 const disk = readCache()
 if (disk && matchesBinaryOnDisk(disk.exe, disk.size, disk.mtimeNs)) {
  memEntry = disk
  return {exe: disk.exe, home, env, fullEnv, version: disk.version || null, fromCache: true}
 }
 const exe = execFileSync(join(env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', `
  $ErrorActionPreference='Stop'
  $paths=@(Get-Process -Name codex | Select-Object -ExpandProperty Path -Unique)
  if ($paths.Count -ne 1) { exit 1 }
  $exe=$paths[0]
  if (!$exe.StartsWith(($env:LOCALAPPDATA+'\\OpenAI\\Codex\\bin\\'),[StringComparison]::OrdinalIgnoreCase)) { exit 1 }
  $sig=Get-AuthenticodeSignature -LiteralPath $exe
  if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch '(^|, )O="?OpenAI(,| |")') { exit 1 }
  [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
  [Console]::Write($exe)`], {encoding: 'utf8', windowsHide: true, timeout: 6000, env, stdio: ['ignore', 'pipe', 'ignore']})
 const st = statSync(exe, {bigint: true})
 const entry = {exe, size: String(st.size), mtimeNs: String(st.mtimeNs), version: null}
 memEntry = entry
 writeCache(entry)
 return {exe, home, env, fullEnv, version: null, fromCache: false}
}

export function rememberCodexVersion(exe, version){
 if (!exe || !version) return
 try {
  const st = statSync(exe, {bigint: true})
  const entry = {exe, size: String(st.size), mtimeNs: String(st.mtimeNs), version}
  memEntry = entry
  writeCache(entry)
 } catch {}
}

export function invalidateCodexBinaryCache(){
 memEntry = null
}
