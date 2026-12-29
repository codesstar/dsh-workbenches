import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {randomBytes} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {resolve,join,dirname} from 'node:path'
import {lstat,mkdir,readFile,readdir,rename,rm,stat,writeFile} from 'node:fs/promises'
import {unzipSync} from 'fflate'
import {hash,installed,manifest,repo,selected,verifyList,verifyTree,validBuild} from './channel.mjs'

const run=promisify(execFile)
const limit=40*1024*1024
const fail=code=>{throw Error(code)}
export const codes={
  INVALID_PACKAGE:'这个 ZIP 未通过签名或完整性检查，请重新下载四工作台体验版。',
  OLD:'这个版本已经安装过了。请选更新的试用包。',
  NETWORK:'暂时无法连接 GitHub。请稍后重试，也可以下载 ZIP 后直接选择文件。',
  PREPARE:'新版运行环境还没准备好。请检查网络和可用空间后重试，原版可以继续使用。',
  SPACE:'请留出至少 3 GB 可用空间，再重试。'
}

const project='https://github.com/'+repo
// Only public endpoints. The updater never passes credentials or asks GitHub CLI.
export async function publicBytes(url,timeout,maxBuffer,request=fetch){
  try{
    const r=await request(url,{credentials:'omit',signal:AbortSignal.timeout(timeout),
      headers:{'User-Agent':'DSH-Workbench-Preview'}})
    if(!r.ok||!r.body||Number(r.headers.get('content-length'))>maxBuffer)fail('NETWORK')
    const chunks=[]
    let size=0
    for await(const part of r.body){
      size+=part.length
      if(size>maxBuffer)fail('NETWORK')
      chunks.push(part)
    }
    return Buffer.concat(chunks,size)
  }catch{fail('NETWORK')}
}
export async function latest(request=fetch,asset,ticket){
  const bytes=await publicBytes('https://api.github.com/repos/'+repo+'/releases/latest',16000,1024*1024,request)
  let r
  try{r=JSON.parse(bytes.toString())}catch{fail('NETWORK')}
  const build=Number(/^preview-(\d+)$/.exec(r?.tag_name)?.[1])
  if(!validBuild(build)||r.draft||r.prerelease)fail('NETWORK')
  if(asset&&!r.assets?.some(file=>file.name===asset&&file.state==='uploaded'&&file.size>0))fail('NETWORK')
  const info={build,notes:String(r.body||'').split('\n### ')[0].trim().slice(0,480)}
  if(ticket)info.signed=r.assets.some(f=>f.name===ticket&&f.state==='uploaded'&&f.size>0&&f.size<=8192)
  return info
}
export function download(build,request=fetch){
  if(!validBuild(build))fail('INVALID_PACKAGE')
  return publicBytes(project+'/releases/download/preview-'+build+'/DSH-Workbench.zip',180000,limit,request)
}

function unpack(zip,publicKey){
  if(zip.length>limit)fail('INVALID_PACKAGE')
  let total=0,root=null
  const names=new Set()
  const entries=unzipSync(zip,{filter(entry){
    if(entry.name.endsWith('/'))return false
    const slash=entry.name.indexOf('/')
    const prefix=entry.name.slice(0,slash+1)
    const path=entry.name.slice(slash+1)
    root??=prefix
    total+=entry.originalSize
    if(!/^[a-zA-Z0-9._-]+\/$/.test(prefix)||prefix!==root||!path||names.has(path)||names.size>2500||
       total>96*1024*1024||entry.originalSize>25*1024*1024)fail('INVALID_PACKAGE')
    names.add(path)
    return true
  }})
  const info=verifyList(Buffer.from(entries[root+manifest]).toString(),publicKey)
  if(names.size!==info.files.length+1)fail('INVALID_PACKAGE')
  for(const [path,sha] of info.files)if(!names.has(path)||hash(entries[root+path])!==sha)fail('INVALID_PACKAGE')
  return {info,content:path=>entries[root+path]}
}
async function prepare(dir){
  const env={...process.env}
  for(const key of ['BISHENG_API_KEY','GITHUB_TOKEN','GH_TOKEN','NODE_OPTIONS','npm_execpath'])delete env[key]
  await run(process.execPath,['tools/launch.mjs','--check'],{cwd:dir,env,timeout:600000,maxBuffer:8*1024*1024,windowsHide:true})
}

// Construct a complete new runtime beside the old one. The pointer is the last
// write, so losing the connection or quitting the app cannot corrupt a working copy.
export async function stage({store,current,zip,expected,publicKey,setup=prepare}){
  let data
  try{data=unpack(zip,publicKey)}catch{fail('INVALID_PACKAGE')}
  const {info,content}=data
  if(expected!=null&&info.build!==expected)fail('INVALID_PACKAGE')
  const newest=()=>{
    // A damaged cache that the launcher has already rejected must be repairable.
    try{return selected(store,current,publicKey)?.build??current}catch{return current}
  }
  if(info.build<=newest())fail('OLD')
  const id='v'+info.build+'-'+randomBytes(6).toString('hex')
  const dir=join(store,id),next=join(store,id+'.tmp')
  await mkdir(store,{recursive:true,mode:0o700})
  await mkdir(dir,{mode:0o700})
  try{
    for(const path of [...info.files.map(([path])=>path),manifest]){
      const file=join(dir,path)
      await mkdir(dirname(file),{recursive:true})
      await writeFile(file,content(path),{flag:'wx',mode:path.endsWith('.command')?0o755:0o644})
    }
    await setup(dir)
    await stat(join(dir,'node_modules/.preview-ready'))
    verifyTree(dir,info)
    if(info.build<=newest())fail('OLD')
    await writeFile(next,JSON.stringify({id,build:info.build}),{flag:'wx',mode:0o600})
    await rename(next,join(store,'active.json'))
    return info.build
  }catch(e){
    await rm(next,{force:true}).catch(()=>{})
    await rm(dir,{recursive:true,force:true}).catch(()=>{})
    fail(e.message==='OLD'?'OLD':e.code==='ENOSPC'?'SPACE':'PREPARE')
  }
}

// Only remove generated dependencies from older, signed updater directories
// after a newer managed runtime has opened the desktop UI successfully.
export async function trimRuntimes(store,running,publicKey){
  const active=selected(store,0,publicKey)
  if(!active||resolve(running)!==resolve(active.dir))return
  for(const entry of await readdir(store,{withFileTypes:true})){
    if(!entry.isDirectory()||!/^v[0-9]+-[0-9a-f]{12}$/.test(entry.name))continue
    const dir=join(store,entry.name)
    try{
      const prior=installed(dir,publicKey)
      if(!prior||prior.build>=active.build||!entry.name.startsWith('v'+prior.build+'-'))continue
      const deps=join(dir,'node_modules')
      if(!(await lstat(deps)).isDirectory()||!(await lstat(join(deps,'.preview-ready'))).isFile())continue
      await rm(deps,{recursive:true,force:true})
    }catch{ /* A locked or unrecognized cache is safe to leave alone. */ }
  }
}

async function install(){
  const [store,mode,input]=process.argv.slice(2)
  const current=installed(process.cwd())?.build||0
  let zip,expected
  if(mode==='download'&&validBuild(Number(input))){
    expected=Number(input)
    zip=await download(expected)
  }else if(mode==='local'){
    const file=await stat(input)
    if(!file.isFile()||file.size>limit)fail('INVALID_PACKAGE')
    zip=await readFile(input)
  }else fail('INVALID_PACKAGE')
  return stage({store,current,zip,expected})
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{console.log(JSON.stringify({build:await install()}))}
  catch(e){console.log(JSON.stringify({error:codes[e.message]?e.message:'PREPARE'}))}
}
