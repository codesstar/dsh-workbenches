import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {scheduleChecks} from '../tools/updates/desktop.mjs'
import {generateKeyPairSync,sign} from 'node:crypto'
import {mkdtemp,mkdir,rm,writeFile,readFile,readdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {zipSync} from 'fflate'
import {channel,hash,manifest,selected} from '../tools/updates/channel.mjs'
import {stage,latest,trimRuntimes,download,publicBytes} from '../tools/updates/install.mjs'

const {privateKey,publicKey}=generateKeyPairSync('ed25519')
function bundle(build,extra={},tamper={}){
  const parts={'tools/launch.mjs':'// test','package.json':'{}','package-lock.json':'{}','out/main/index.js':'// app','start-windows.cmd':'@echo off\r\n','打开工作台.command':'#!/bin/bash\n',...extra}
  const files=Object.entries(parts).map(([name,value])=>[name,hash(value)])
  const payload=JSON.stringify({build,channel,files})
  parts[manifest]=JSON.stringify({payload,signature:sign(null,Buffer.from(payload),privateKey).toString('base64')})
  return zipSync(Object.fromEntries(Object.entries({...parts,...tamper}).map(([k,v])=>['dataelement-dsh-workbench-preview-a01bcde/'+k,Buffer.from(v)])))
}
async function sandbox(t){
  const dir=await mkdtemp(join(tmpdir(),'dsh-channel-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const setup=async cwd=>{
    await mkdir(join(cwd,'node_modules'))
    await writeFile(join(cwd,'node_modules/.preview-ready'),'ok')
  }
  return {store:join(dir,'trial-updates'),current:1,zip:bundle(2),publicKey,setup}
}
test('check on startup and hourly, catch up on focus, and stop when closed',t=>{
  const hour=3600000,win=new EventEmitter()
  const clock=t.mock.timers
  clock.enable({apis:['Date','setTimeout'],now:1000})
  let count=0
  const afterManual=scheduleChecks(win,()=>count++)
  win.emit('focus')
  clock.tick(11999)
  assert.equal(count,0)
  clock.tick(1)
  assert.equal(count,1)
  clock.tick(hour)
  assert.equal(count,2)
  clock.tick(hour-100)
  afterManual()
  clock.tick(200)
  win.emit('focus')
  assert.equal(count,2)
  clock.setTime(Date.now()+2*hour)
  win.emit('focus')
  win.emit('focus')
  assert.equal(count,3)
  clock.tick(hour)
  assert.equal(count,4)
  win.emit('closed')
  assert.equal(win.listenerCount('focus'),0)
  clock.tick(3*hour)
  assert.equal(count,4)
})
test('discover only final releases in the preview channel',async()=>{
  const fixture=data=>async (url,options)=>{
    assert.equal(url,'https://api.github.com/repos/codesstar/dsh-workbenches/releases/latest')
    assert.equal(options.credentials,'omit')
    assert.deepEqual(Object.keys(options.headers),['User-Agent'])
    return Response.json(data)
  }
  assert.deepEqual(await latest(fixture({tag_name:'preview-12',body:'更新说明'})),{build:12,notes:'更新说明'})
  for(const item of [{tag_name:'preview-1',prerelease:true},{tag_name:'preview-1',draft:true},{tag_name:'other-9'},{tag_name:'preview-0'}]){
    await assert.rejects(latest(fixture(item)),/NETWORK/)
  }
})
test('download a fixed public release without credentials and reject oversized responses',async()=>{
  const zip=bundle(2)
  const received=await download(2,async(url,options)=>{
    assert.equal(url,'https://github.com/codesstar/dsh-workbenches/releases/download/preview-2/DSH-Workbench.zip')
    assert.equal(options.credentials,'omit')
    assert.deepEqual(Object.keys(options.headers),['User-Agent'])
    return new Response(zip)
  })
  assert.deepEqual(received,Buffer.from(zip))
  await assert.rejects(publicBytes('fixture',1000,10,async()=>new Response(zip)),/NETWORK/)
  await assert.rejects(latest(async()=>new Response('offline',{status:503})),/NETWORK/)
  assert.throws(()=>download('2/other'),/INVALID_PACKAGE/)
})
test('install side by side, preserve profile and advance only after a successful check',async t=>{
  const input=await sandbox(t)
  const data=join(input.store,'../session.json')
  await writeFile(data,'未发送的消息')
  assert.equal(await stage(input),2)
  const first=selected(input.store,1,publicKey)
  assert.equal(first.build,2)
  assert.equal(selected(input.store,2,publicKey),null)
  await assert.rejects(stage(input),/OLD/)
  await assert.rejects(stage({...input,zip:bundle(3),setup:async()=>{throw Error('offline')}}),/PREPARE/)
  assert.equal(selected(input.store,1,publicKey).dir,first.dir)
  assert.equal((await readdir(input.store)).length,2)
  await stage({...input,zip:bundle(3),expected:3})
  const active=selected(input.store,1,publicKey)
  assert.equal(active.build,3)
  await trimRuntimes(input.store,first.dir,publicKey)
  assert.equal(await readFile(join(first.dir,'node_modules/.preview-ready'),'utf8'),'ok')
  await trimRuntimes(input.store,active.dir,publicKey)
  await assert.rejects(readFile(join(first.dir,'node_modules/.preview-ready')),/ENOENT/)
  assert.equal(selected(input.store,1,publicKey).build,3)
  assert.equal(await readFile(data,'utf8'),'未发送的消息')
})
test('reject modified contents, unknown signer, extra entries and wrong versions before setup',async t=>{
  const input=await sandbox(t)
  let called=false
  for(const patch of [{zip:bundle(2,{}, {'tools/launch.mjs':'wrong'})},{zip:bundle(2,{}, {'other':'wrong'})},
    {expected:4},{publicKey:undefined},{zip:Buffer.from('not a ZIP')},{zip:bundle(1)}]){
    await assert.rejects(stage({...input,...patch,setup:()=>{called=true}}),/INVALID_PACKAGE|OLD/)
  }
  assert.equal(called,false)
})
test('reject unsafe paths and verify the active build again at launch',async t=>{
  const input=await sandbox(t)
  for(const path of ['../bad','C:/other','dir/..\\item','a/con','node_modules/other','package.JSON']){
    await assert.rejects(stage({...input,zip:bundle(2,{[path]:'1'})}),/INVALID_PACKAGE/)
  }
  await stage(input)
  const active=selected(input.store,1,publicKey)
  await writeFile(join(active.dir,'tools/launch.mjs'),'changed')
  assert.throws(()=>selected(input.store,1,publicKey),/INVALID_PACKAGE/)
  assert.equal(await stage({...input,zip:bundle(3)}),3)
})

test('only offer a native release with an uploaded installer for this machine',async()=>{
  const {desktopAsset}=await import('../tools/desktop/profile.mjs')
  const asset=desktopAsset('darwin','arm64')
  assert.equal(asset,'DSH-Desktop-mac-arm64.dmg')
  assert.equal(desktopAsset('win32','x64'),'DSH-Desktop-win-x64-Setup.exe')
  const get=files=>async()=>new Response(JSON.stringify({tag_name:'preview-8',assets:files}))
  const row={name:asset,state:'uploaded',size:120}
  assert.equal((await latest(get([row]),asset)).build,8)
  for(const invalid of [[],[{...row,size:0}],[{...row,state:'new'}],[{...row,name:desktopAsset('darwin','x64')}]]){
    await assert.rejects(latest(get(invalid),asset),/NETWORK/)
  }
})
test('first boot preserves a custom model and existing window state',async t=>{
  const {seedProfile}=await import('../tools/desktop/profile.mjs')
  const folder=await mkdtemp(join(tmpdir(),'preview-profile-'))
  t.after(()=>rm(folder,{recursive:true,force:true}))
  const file=join(folder,'harness/profiles/desktop/cordis.patch.yml')
  seedProfile(folder,'.')
  assert.doesNotMatch(await readFile(file,'utf8'),/provider|apiKey|model|http:/i)
  await writeFile(file,'custom')
  await writeFile(join(folder,'window-state.json'),'my size')
  seedProfile(folder,'.')
  assert.equal(await readFile(file,'utf8'),'custom')
  assert.equal(await readFile(join(folder,'window-state.json'),'utf8'),'my size')
})

import {dmg,ticket,verifyTicket,fetchDisk,prepareMac} from '../tools/updates/mac.mjs'

test('Mac shows direct update only for a complete release',async()=>{
  const release=assets=>async()=>Response.json({tag_name:'preview-9',body:'更新内容\n### 安装',assets})
  const asset={name:dmg,state:'uploaded',size:50000000}
  const ready={name:ticket,state:'uploaded',size:400}
  assert.deepEqual(await latest(release([asset,ready]),dmg,ticket),{build:9,notes:'更新内容',signed:true})
  for(const assets of [[asset],[asset,{...ready,state:'new'}],[asset,{...ready,size:8888}]]){
    assert.equal((await latest(release(assets),dmg,ticket)).signed,false)
  }
  await assert.rejects(latest(release([ready]),dmg,ticket),/NETWORK/)
  await assert.rejects(prepareMac({build:9,current:9}),/OLD/)
})

test('installer authorization is bound to channel, build, image and app identity',()=>{
  const good={name:dmg,channel,build:9,cdhash:'a'.repeat(40),sha256:hash('valid'),size:80000000}
  function signed(value){
    const payload=JSON.stringify(value)
    return JSON.stringify({payload,signature:sign(null,Buffer.from(payload),privateKey).toString('base64')})
  }
  const raw=signed(good)
  assert.deepEqual(verifyTicket(raw,9,publicKey),good)
  assert.throws(()=>verifyTicket(raw,9),/UNTRUSTED/)
  assert.throws(()=>verifyTicket(raw,10,publicKey),/UNTRUSTED/)
  assert.throws(()=>verifyTicket(raw.replace('80000000','81111111'),9,publicKey),/UNTRUSTED/)
  for(const invalid of [{channel:'beta'},{name:'Other.dmg'},{size:1},{sha256:'?'},{cdhash:'invalid'}]){
    assert.throws(()=>verifyTicket(signed({...good,...invalid}),9,publicKey),/UNTRUSTED/)
  }
})

test('installer stream accepts only exact bytes and can be canceled',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'dsh-image-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const file=join(dir,'ok.dmg'),body=Buffer.from('a test disk')
  const info={size:body.length,sha256:hash(body),build:2}
  const controller=new AbortController()
  const progress=[]
  await fetchDisk(file,info,(s,n)=>progress.push(n),controller.signal,async(url,options)=>{
    assert.equal(options.credentials,'omit')
    assert.ok(url.endsWith('/preview-2/'+dmg))
    return new Response(body)
  })
  assert.equal(progress.at(-1),100)
  assert.deepEqual(await readFile(file),body)
  for(const [i,part] of [body.slice(1),Buffer.alloc(body.length),Buffer.alloc(body.length+1)].entries()){
    await assert.rejects(fetchDisk(join(dir,'bad'+i),info,()=>{},controller.signal,async()=>new Response(part)),/UNTRUSTED/)
  }
  await assert.rejects(fetchDisk(join(dir,'cancel'),info,()=>controller.abort(),controller.signal,async()=>new Response(body)),{name:'AbortError'})
})
