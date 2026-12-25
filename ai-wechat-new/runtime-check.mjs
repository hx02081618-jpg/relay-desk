import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync,realpathSync,statSync} from 'node:fs'
import {join,isAbsolute} from 'node:path'
import {tmpdir} from 'node:os'
function stop(message){throw Object.assign(Error(message),{status:409})}
export function sameHome(reported,expected){
 if(typeof reported!=='string'||!isAbsolute(reported)||!isAbsolute(expected))return false
 try{
  const dirs=[reported,expected].map(p=>statSync(realpathSync.native(p),{bigint:true}))
  return dirs.every(d=>d.isDirectory())&&(realpathSync.native(reported)===realpathSync.native(expected)||
   (dirs[0].ino!==0n&&dirs[0].ino===dirs[1].ino&&dirs[0].dev===dirs[1].dev))
 }catch{return false}
}
// Only invoked on the verified local binary. No desktop home or account used here.
const protocolCache=new Map()
export function protocol(binary,env){
 let cacheKey=null
 try{
  const st=statSync(binary,{bigint:true})
  cacheKey=`${binary}|${st.size}|${st.mtimeNs}`
  const hit=protocolCache.get(cacheKey)
  if(hit)return hit
 }catch{}
 const dir=mkdtempSync(join(tmpdir(),'aiw-protocol-'))
 const run=args=>execFileSync(binary,args,{env:{...env,CODEX_HOME:dir},cwd:dir,timeout:12000,windowsHide:true,encoding:'utf8',stdio:['ignore','pipe','ignore']})
 try{
  const ver=/^codex-cli (\d+\.\d+\.\d+(?:-(?:alpha|beta|rc)\.\d+(?:\.\d+)*)?)$/.exec(run(['--version']).trim())?.[1]
  if(!ver)stop('无法确认 Codex 官方版本号，已停止')
  const out=join(dir,'schema')
  run(['app-server','generate-json-schema','--experimental','--out',out])
  for(const [name,keys] of Object.entries({
   ThreadListParams:'projectId currentAccountOnly archived useStateDbOnly includedThreadIds cursor limit sourceKinds modelProviders cwd',
   ThreadReadParams:'threadId includeTurns', ProjectReadParams:'projectId',ProjectListParams:'cursor limit',
   GetAccountParams:'refreshToken',ThreadReadResponse:'thread',ThreadListResponse:'data nextCursor'
  })){
   const schema=JSON.parse(readFileSync(join(out,'v2',name+'.json'),'utf8'))
   if(!keys.split(' ').every(k=>Object.hasOwn(schema.properties,k)))stop('Codex '+ver+' 缺少必要的项目查询能力，已停止')
   if(name==='ThreadReadResponse'&&!['id','projectId','cwd','ephemeral','parentThreadId','attachedToThreadId'].every(k=>Object.hasOwn((schema.definitions??schema.$defs)?.Thread?.properties??{},k)))stop('Codex '+ver+' 无法核对项目归属，已停止')
   if(name==='ThreadListParams'&&!Object.hasOwn(schema.properties,'sectionId'))stop('Codex '+ver+' 不支持安全分组查询，已停止')
  }
  if(cacheKey)protocolCache.set(cacheKey,ver)
  return ver
 }catch(e){if(e.status===409)throw e;stop('无法验证 Codex 本机查询接口，请检查版本或临时目录权限')}
 finally{rmSync(dir,{recursive:true,force:true,maxRetries:2})}
}
