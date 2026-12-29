// Run in a clean checkout after tools/launch.mjs --check. The release builder
// uses only files from the signed inventory and production dependencies.
import fs from 'node:fs'
import {execFileSync as exec} from 'node:child_process'
import {join,resolve,dirname,basename} from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {installed,verifyTree,manifest} from '../updates/channel.mjs'
import {stamp,fingerprint} from '../prepare.mjs'
import {createInstaller} from './installer.mjs'
import {desktopAsset} from './profile.mjs'

const root=resolve(fileURLToPath(new URL('../../',import.meta.url)))
process.chdir(root)
const mac=process.platform==='darwin'
const local=process.argv.includes('--local')
const output=resolve(process.argv[2]||'.qa/native')
const name='DSH Desktop Preview'
const asset=desktopAsset()
const release=installed(root)
if(!local)assert(release,'只能从已签名的公开快照生成发布包')
if(release)verifyTree(root,release)
assert.equal(fs.readFileSync(stamp,'utf8'),fingerprint(),'请先运行 node tools/launch.mjs --check')
const files=release?[manifest,...release.files.map(([f])=>f)]:
  exec('git',['ls-files','-z'],{encoding:'utf8'}).split('\0').filter(Boolean)
assert(files.includes('tools/desktop/boot.mjs'))
const dist=join(root,'node_modules','electron','dist')
const bundle=join(output,mac?name+'.app':'DSH Desktop')
const resources=join(bundle,mac?'Contents/Resources':'resources')
const app=join(resources,'app')
const exe=mac?join(bundle,'Contents/MacOS',name):join(bundle,name+'.exe')
assert(!fs.existsSync(bundle),'请指定新的输出目录，已有应用不会被覆盖')
assert(!fs.existsSync(join(output,asset)))
fs.mkdirSync(output,{recursive:true})
fs.cpSync(mac?join(dist,'Electron.app'):dist,bundle,{recursive:true,verbatimSymlinks:true})
fs.rmSync(join(resources,'default_app.asar'),{force:true})
for(const f of ['LICENSE','LICENSES.chromium.html'])fs.copyFileSync(join(dist,f),join(resources,'Electron-'+f))
for(const f of files){
  const dest=join(app,f)
  fs.mkdirSync(dirname(dest),{recursive:true})
  assert(fs.lstatSync(f).isFile())
  fs.copyFileSync(f,dest)
}

// npm's file: links are relative on macOS and junctions with absolute targets
// on Windows. Materialize the seven local packages from the verified copy.
const lock=JSON.parse(fs.readFileSync(join(root,'package-lock.json'))).packages
const deps=join(app,'node_modules')
const skip=new Set(['.bin','.cache','.DS_Store','.git','.package-lock.json','.preview-ready'])
for(const [key,pkg] of Object.entries(lock)){
  if(!key.startsWith('node_modules/')||pkg.dev||!fs.existsSync(key))continue
  const dest=join(app,key)
  if(pkg.link)assert(/^packages\/dsh-desktop-[a-z-]+$/.test(pkg.resolved))
  const source=pkg.link?join(app,pkg.resolved):resolve(key)
  assert(!fs.lstatSync(source).isSymbolicLink())
  fs.cpSync(source,dest,{recursive:true,filter:file=>{
    if(basename(file)==='node_modules'||skip.has(basename(file)))return false
    assert(!fs.lstatSync(file).isSymbolicLink(),'不分发外部链接 '+file)
    return true
  }})
}
assert(!fs.existsSync(join(deps,'electron')))
for(const f of ['fflate/package.json','@deepseek-ai/dsh-web-frontend/dist/assets/virtual-qingfa.html','dsh-desktop-workbenches/client.js']){
  assert(fs.existsSync(join(deps,f)),f)
}
if(release)verifyTree(app,release)
const ver=String(release?.build||0)
if(mac){
  const set=(plist,key,value)=>exec('plutil',['-replace',key,'-string',value,plist])
  const id='io.github.codesstar.dsh-desktop-preview'
  function brand(dir,original,product,identifier){
    const plist=join(dir,'Contents/Info.plist')
    fs.renameSync(join(dir,'Contents/MacOS',original),join(dir,'Contents/MacOS',product))
    for(const key of ['CFBundleName','CFBundleDisplayName','CFBundleExecutable'])set(plist,key,product)
    set(plist,'CFBundleIdentifier',identifier)
    set(plist,'CFBundleShortVersionString','0.15.'+ver)
    set(plist,'CFBundleVersion',ver)
  }
  brand(bundle,'Electron',name,id)
  if(process.arch==='arm64'){
    const helpers=join(bundle,'Contents/Helpers')
    fs.mkdirSync(helpers,{recursive:true})
    exec('/usr/bin/clang',['-arch','arm64','-fobjc-arc','-mmacosx-version-min=13.0','-Os','-framework','AppKit',
      '-framework','Security',join(app,'tools/desktop/preview-swap.m'),'-o',join(helpers,'preview-swap')])
  }
  fs.copyFileSync('build/icon.icns',join(resources,'electron.icns'))
  const frameworks=join(bundle,'Contents/Frameworks')
  for(const f of fs.readdirSync(frameworks).filter(x=>x.startsWith('Electron Helper')&&x.endsWith('.app'))){
    const original=f.slice(0,-4),product=original.replace('Electron',name)
    const role=original.match(/\((\w+)\)/)?.[1].toLowerCase()
    brand(join(frameworks,f),original,product,id+'.helper'+(role?'.'+role:''))
    fs.renameSync(join(frameworks,f),join(frameworks,product+'.app'))
  }
  exec('codesign',['--force','--deep','--sign','-','--timestamp=none',bundle],{stdio:'inherit'})
  exec('codesign',['--verify','--deep','--strict',bundle],{stdio:'inherit'})
}else{
  const R=createRequire(import.meta.url)('resedit')
  const original=join(bundle,'electron.exe')
  const image=R.NtExecutable.from(fs.readFileSync(original),{ignoreCert:true})
  const data=R.NtExecutableResource.from(image)
  const icons=R.Data.IconFile.from(fs.readFileSync('build/icon.ico')).icons.map(i=>i.data)
  for(const group of data.entries.filter(entry=>entry.type===14)){
    R.Resource.IconGroupEntry.replaceIconsForResource(data.entries,group.id,group.lang,icons)
  }
  for(const v of R.Resource.VersionInfo.fromEntries(data.entries)){
    for(const lang of v.getAllLanguagesForStringValues()){
      v.setStringValues(lang,{FileDescription:name,ProductName:name,CompanyName:'DSH / codesstar',OriginalFilename:name+'.exe',InternalName:name})
    }
    v.outputToResourceEntries(data.entries)
  }
  data.outputResource(image)
  fs.writeFileSync(exe,Buffer.from(image.generate()),{flag:'wx'})
  fs.unlinkSync(original)
}
const info={asset,exe,bundle,build:release?.build||0}
fs.writeFileSync(join(output,'desktop.json'),JSON.stringify(info))
console.log('就绪',info)
if(!local)await createInstaller(info)
