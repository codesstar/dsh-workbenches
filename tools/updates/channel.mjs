import {createHash, verify} from 'node:crypto'
import {existsSync,readFileSync,lstatSync} from 'node:fs'
import {join} from 'node:path'
import {publisher} from './publisher.mjs'

export const repo='codesstar/dsh-workbenches'
export const manifest='preview-release.json'
export const channel='dsh-four-preview'
export const hash=data=>createHash('sha256').update(data).digest('hex')
export const validBuild=n=>Number.isSafeInteger(n)&&n>0&&n<100000000
const invalid=()=>{throw Error('INVALID_PACKAGE')}

// Only a release signed by the publisher can be activated. Reject aliases on
// case-insensitive volumes and Windows device names before touching the disk.
export function verifyList(text,key=publisher){
  const {payload,signature}=JSON.parse(text)
  if(typeof payload!=='string'||typeof signature!=='string'||!verify(null,Buffer.from(payload),key,Buffer.from(signature,'base64')))invalid()
  const value=JSON.parse(payload)
  if(value.channel!==channel||!validBuild(value.build)||!Array.isArray(value.files)||value.files.length>2500)invalid()
  const names=new Set()
  for(const [name,digest] of value.files){
    if(typeof name!=='string'||!/^[a-f0-9]{64}$/.test(digest)||name.length>350||name.split('/').some(part=>
      !part||/[\\:*?"<>|\x00-\x1f]|[. ]$/.test(part)||/^(?:\.git|node_modules|con|prn|aux|nul|com\d|lpt\d)(?:$|\.)/i.test(part)))invalid()
    const canonical=name.normalize('NFC').toLowerCase()
    if(names.has(canonical)||canonical===manifest)invalid()
    names.add(canonical)
  }
  for(const required of ['tools/launch.mjs','package.json','package-lock.json','out/main/index.js','start-windows.cmd','打开工作台.command']){
    if(!names.has(required))invalid()
  }
  return value
}
export function installed(dir,key=publisher){
  const file=join(dir,manifest)
  return existsSync(file)?verifyList(readFileSync(file,'utf8'),key):null
}
export function verifyTree(dir,release){
  for(const [name,digest] of release.files){
    const file=join(dir,name)
    if(!lstatSync(file).isFile()||hash(readFileSync(file))!==digest)invalid()
  }
}
export function selected(store,base,key=publisher){
  const pointer=join(store,'active.json')
  if(!existsSync(pointer))return null
  const {id,build}=JSON.parse(readFileSync(pointer,'utf8'))
  if(!validBuild(build)||!/^v\d+-[0-9a-f]{12}$/.test(id))invalid()
  if(build<=base)return null
  const dir=join(store,id)
  const release=installed(dir,key)
  if(release?.build!==build||!existsSync(join(dir,'node_modules/.preview-ready')))invalid()
  verifyTree(dir,release)
  return {dir,build}
}
