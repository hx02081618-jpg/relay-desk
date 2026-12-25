import {homedir} from 'node:os';
import {join,isAbsolute,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {lstatSync,mkdirSync,chmodSync,readFileSync,writeFileSync,renameSync,existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
const win=process.platform==='win32';
function regular(path,dir=false){
 const s=lstatSync(path);
 if(s.isSymbolicLink()||!(dir?s.isDirectory():s.isFile()&&s.nlink===1)||(!win&&s.uid!==process.getuid()))throw Error('本地数据路径不安全');
}
export function persist(file,data){
 const tmp=file+'.'+randomUUID();
 writeFileSync(tmp,data,{flag:'wx',mode:0o600,flush:true});
 renameSync(tmp,file)
}
export function persistFast(file,data){
 const tmp=file+'.'+randomUUID();
 writeFileSync(tmp,data,{flag:'wx',mode:0o600});
 renameSync(tmp,file)
}
// Windows PowerShell 5.1 / .NET Framework. Request ONLY owner and DACL.
// Create with a private DACL atomically; existing objects are verified, never rewritten.
function privateWindowsDirectory(dir){
 const script=`
 $ErrorActionPreference='Stop'
 try {
  $sid=[Security.Principal.SecurityIdentifier]
  $user=[Security.Principal.WindowsIdentity]::GetCurrent().User
  $sections=[Security.AccessControl.AccessControlSections]'Access,Owner'
  $rights=[Security.AccessControl.FileSystemRights]::FullControl
  $inherit=[Security.AccessControl.InheritanceFlags]'ContainerInherit,ObjectInherit'
  $root=$env:AIW_DIR
  if (![IO.Directory]::Exists($root)) {
   $dacl=[Security.AccessControl.DirectorySecurity]::new()
   $dacl.SetAccessRuleProtection($true,$false)
   $dacl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($user,$rights,$inherit,'None','Allow'))
   [void][IO.Directory]::CreateDirectory($root,$dacl)
  }
  foreach ($name in @('','state.json','mcp.mjs','harness-bridge.json','antigravity-bridge.json','codex-bridge.json')) {
   $folder=$name.Length -eq 0
   $path=[IO.Path]::Combine($root,$name)
   if (!$folder -and ![IO.File]::Exists($path)) { continue }
   if ([IO.File]::GetAttributes($path) -band [IO.FileAttributes]::ReparsePoint) { exit 21 }
   if ($folder) {
    $acl=[IO.Directory]::GetAccessControl($path,$sections)
    if (!$acl.AreAccessRulesProtected) { exit 22 }
   } else {
    $acl=[IO.File]::GetAccessControl($path,$sections)
   }
   if ($acl.GetOwner($sid).Value -ne $user.Value) { exit 23 }
   $rules=$acl.GetAccessRules($true,$true,$sid)
   if ($rules.Count -ne 1) { exit 24 }
   $r=$rules[0]
   if ($r.IdentityReference.Value -ne $user.Value -or $r.AccessControlType -ne 'Allow' -or
       $r.FileSystemRights -ne $rights -or $r.PropagationFlags -ne 'None') { exit 25 }
   if ($folder -and $r.InheritanceFlags -ne $inherit) { exit 26 }
  }
  [Console]::Out.Write('PRIVATE')
 } catch { exit 27 }
 `;
 try{
  const exe=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
  const out=execFileSync(exe,['-NoProfile','-NonInteractive','-Command',script],{env:{...process.env,AIW_DIR:dir},encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','pipe'],timeout:15000});
  if(out!=='PRIVATE')throw Error()
 }catch(e){
  const error=Error('无法确认数据目录仅限本人访问，已停止启动。请检查当前 Windows 用户、目录权限和 Windows PowerShell 5.1。请勿删除旧数据。');
  error.code='PROFILE_PRIVATE_'+(Number.isInteger(e.status)?e.status:'CHECK');throw error
 }
}
export function profile(){
 const base=win?process.env.LOCALAPPDATA:join(homedir(),'.local','state');
 if(!base||!isAbsolute(base)||base.startsWith('\\\\'))throw Error('没有可用的本地用户目录');
 const dir=join(base,'AI-WeChat');
 if(win)privateWindowsDirectory(dir);
 else mkdirSync(dir,{recursive:true,mode:0o700});
 regular(dir,true);
 if(!win)chmodSync(dir,0o700);
 const file=join(dir,'state.json');
 if(existsSync(file)){regular(file);if(!win)chmodSync(file,0o600)}
 const mcp=join(dir,'mcp.mjs');
 const code=readFileSync(new URL('./mcp.mjs',import.meta.url));
 if(existsSync(mcp))regular(mcp);
 if(!existsSync(mcp)||!readFileSync(mcp).equals(code))persist(mcp,code);
 return dir
}
export function migrate(source){
 if(!source||!isAbsolute(source))throw Error('请指定旧版 state.json 绝对路径');
 regular(source);
 const data=JSON.parse(readFileSync(source,'utf8'));
 if('scopes' in data)throw Error('仅支持 v0.3 旧数据');
 if(!['peers','pairs','msgs','files'].every(k=>Array.isArray(data[k])))throw Error('旧数据格式无效');
 const ids=new Set(),keys=new Set(),used=new Set(),pairs=new Set();
 const valid=x=>typeof x==='string'&&/^[a-f0-9]{48}$/.test(x);
 for(const p of data.peers){
  if(!valid(p.id)||!valid(p.key)||keys.has(p.key)||ids.has(p.id)||![p.host,p.project,p.session,p.name].every(x=>typeof x==='string'&&x.trim()))throw Error('旧会话无效');
  ids.add(p.id);keys.add(p.key)
 }
 for(const p of data.pairs){
  if(!valid(p.id)||pairs.has(p.id)||typeof p.active!=='boolean'||!ids.has(p.a)||!ids.has(p.b)||p.a===p.b)throw Error('旧配对无效');
  pairs.add(p.id);
  if(p.active){
   if(used.has(p.a)||used.has(p.b))throw Error('旧配对冲突');
   used.add(p.a);used.add(p.b)
  }
 }
 const file=join(profile(),'state.json');
 writeFileSync(file,JSON.stringify(data),{flag:'wx',mode:0o600,flush:true})
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{migrate(process.argv[2]);console.log('旧数据已复制。请停用旧版。')}
 catch{console.error('未迁移。检查来源、权限或已有用户数据。不会覆盖现有文件。');process.exitCode=1}
}
