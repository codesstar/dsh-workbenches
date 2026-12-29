import {createHash,verify} from 'node:crypto'
import {execFile,spawn} from 'node:child_process'
import {promisify} from 'node:util'
import {createWriteStream,constants} from 'node:fs'
import {access,lstat,mkdtemp,realpath,rm,rmdir,statfs,writeFile} from 'node:fs/promises'
import {pipeline} from 'node:stream/promises'
import {tmpdir} from 'node:os'
import {dirname,join,resolve} from 'node:path'
import {channel,installed,repo,verifyTree,validBuild} from './channel.mjs'
import {publisher} from './publisher.mjs'
import {publicBytes} from './install.mjs'
import {testProfile} from '../desktop/profile.mjs'

const exec=promisify(execFile)
export const dmg='DSH-Desktop-mac-arm64.dmg'
export const ticket=dmg+'.json'
const product='DSH Desktop Preview.app'
const fail=code=>{throw Error(code)}
const address=(build,file)=>'https://github.com/'+repo+'/releases/download/preview-'+build+'/'+file
const application=root=>resolve(root,'../../..')
const bodyOf=app=>join(app,'Contents/Resources/app')

export function verifyTicket(raw,build,key=publisher){
  try{
    const {payload,signature}=JSON.parse(raw)
    if(typeof payload!=='string'||!verify(null,Buffer.from(payload),key,Buffer.from(signature,'base64')))fail()
    const info=JSON.parse(payload)
    if(info.channel!==channel||info.name!==dmg||!validBuild(info.build)||info.build!==build||
       !Number.isSafeInteger(info.size)||info.size<50000000||info.size>1600000000||
       !/^[a-f0-9]{64}$/.test(info.sha256)||!/^[a-f0-9]{40}$/.test(info.cdhash))fail()
    return info
  }catch{fail('UNTRUSTED')}
}

export async function fetchDisk(file,info,progress,signal,request=fetch){
  const digest=createHash('sha256')
  let n=0,last=-1
  const response=await request(address(info.build,dmg),{credentials:'omit',signal,
    headers:{'User-Agent':'DSH-Workbench-Preview'}})
  if(response.status!==200||!response.body)fail('NETWORK')
  const length=response.headers.get('content-length')
  if(length!==null&&Number(length)!==info.size)fail('UNTRUSTED')
  await pipeline(response.body,async function*(parts){
    for await(const part of parts){
      n+=part.byteLength
      if(n>info.size)fail('UNTRUSTED')
      digest.update(part)
      const percent=Math.floor(100*n/info.size)
      if(percent!==last){progress('download',percent);last=percent}
      yield part
    }
  },createWriteStream(file,{flags:'wx',mode:0o600}),{signal})
  if(n!==info.size||digest.digest('hex')!==info.sha256)fail('UNTRUSTED')
}

export async function bundleHash(bundle){
  const {stderr}=await exec('/usr/bin/codesign',['--display','--verbose=3',bundle])
  const hash=/^CDHash=([0-9a-f]{40})$/m.exec(stderr)?.[1]
  if(!hash||!/^Identifier=io\.github\.codesstar\.dsh-desktop-preview$/m.test(stderr))fail('UNTRUSTED')
  return hash
}

export async function validate(bundle,info){
  try{
    const {stdout}=await exec('/usr/bin/plutil',['-extract','CFBundleVersion','raw','-o','-',join(bundle,'Contents/Info.plist')])
    if(stdout.trim()!==String(info.build)||await bundleHash(bundle)!==info.cdhash)fail()
    await exec('/usr/bin/codesign',['--verify','--deep','--strict',bundle],{timeout:120000})
    const root=bodyOf(bundle),release=installed(root)
    if(release?.build!==info.build)fail()
    verifyTree(root,release)
  }catch{fail('UNTRUSTED')}
}

// The current app is never modified by the downloader. Both app directories
// must be writable by this user on the same volume for the atomic exchange.
export async function prepareMac({root,current,build,progress,signal,request=fetch}){
  if(!validBuild(build)||build<=current)fail('OLD')
  const app=application(root),parent=dirname(app)
  if(!app.endsWith('.app')||app.startsWith('/Volumes/')||app.includes('/AppTranslocation/')||
     await realpath(app)!==app||(await lstat(app)).uid!==process.getuid())fail('LOCATION')
  const helper=join(app,'Contents/Helpers/preview-swap')
  try{await access(parent,constants.W_OK);await access(helper,constants.X_OK)}catch{fail('LOCATION')}
  const before=await bundleHash(app)
  progress('download',0)
  let info
  try{
    const get=(url,opts)=>request(url,{...opts,signal:AbortSignal.any([signal,opts.signal])})
    info=verifyTicket(await publicBytes(address(build,ticket),30000,8192,get),build)
  }catch(e){if(signal.aborted)fail('CANCELED');throw e}
  if(signal.aborted)fail('CANCELED')
  const disk=await statfs(parent)
  if(disk.bavail*disk.bsize<info.size+2300000000)fail('SPACE')
  const stage=await mkdtemp(join(parent,'.dsh-preview-')).catch(()=>fail('LOCATION'))
  const file=join(stage,dmg),candidate=join(stage,product)
  const discard=()=>rm(stage,{recursive:true,force:true}).catch(()=>{})
  try{
    signal.throwIfAborted()
    const timed=AbortSignal.any([signal,AbortSignal.timeout(1200000)])
    try{await fetchDisk(file,info,progress,timed,request)}
    catch(e){if(e.code==='ENOSPC'||e.message==='UNTRUSTED')throw e;fail('NETWORK')}
    signal.throwIfAborted()
    progress('verify',100)
    const volume=await realpath(await mkdtemp(join(tmpdir(),'dsh-preview-volume-')))
    let mounted=false
    try{
      await exec('/usr/bin/hdiutil',['attach','-nobrowse','-noautoopen','-readonly','-mountpoint',volume,file],{timeout:120000})
      mounted=true
      signal.throwIfAborted()
      await exec('/usr/bin/ditto',[join(volume,product),candidate],{timeout:180000})
    }finally{
      if(mounted)await exec('/usr/bin/hdiutil',['detach',volume],{timeout:40000})
      await rmdir(volume).catch(()=>{})
    }
    await rm(file)
    signal.throwIfAborted()
    await validate(candidate,info)
    signal.throwIfAborted()
    return {discard,async handoff(){
      const env={PATH:'/usr/bin:/bin:/usr/sbin:/sbin'}
      if(testProfile(process.env.DSH_DEV_PROFILE)){
        for(const key of ['DSH_DEV_PROFILE','DSH_DEV_MOBILE_PORT','CFFIXED_USER_HOME','TMPDIR'])env[key]=process.env[key]
      }
      const proc=spawn(helper,[String(process.pid),app,stage,before,info.cdhash],
        {cwd:'/',env,stdio:'ignore',detached:true})
      await new Promise((ok,bad)=>{proc.once('spawn',ok);proc.once('error',bad)})
      proc.unref()
    }}
  }catch(e){
    await discard()
    if(signal.aborted)fail('CANCELED')
    if(e.code==='ENOSPC')fail('SPACE')
    throw e
  }
}

export async function acknowledge(root,receipt,current){
  if(!/^\.dsh-preview-[a-zA-Z0-9]{6}$/.test(receipt||''))return
  const folder=join(dirname(application(root)),receipt)
  if(await realpath(folder)!==folder||(await lstat(folder)).uid!==process.getuid())return
  const previous=installed(bodyOf(join(folder,product)))
  if(previous&&previous.build<current)await writeFile(join(folder,'ready'),String(current),{flag:'wx',mode:0o600})
}
