import {spawn} from 'node:child_process'
import {chromium} from 'playwright-core'
import fs from 'node:fs'
import path from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {fileURLToPath} from 'node:url'
import {randomUUID} from 'node:crypto'
import {tmpdir} from 'node:os'
import electron from 'electron'
const dir=fileURLToPath(new URL('../',import.meta.url))
const runtime=dir
const out=path.join(dir,'.qa',process.argv[2]||'start',process.env.CASE||'main')
fs.mkdirSync(out,{recursive:true})
const profile='dsh-virtual-qa-'+randomUUID().slice(0,10)
const win=process.platform==='win32'
const temp=fs.mkdtempSync(path.join(tmpdir(),'dsh-virtual-'))
const appData=path.join(temp,win?'AppData/Roaming':'Library/Application Support')
const home=path.join(appData,profile,'harness')
fs.mkdirSync(path.join(home,'profiles/desktop'),{recursive:true})
fs.writeFileSync(path.join(home,'../window-state.json'),JSON.stringify({width:1580,height:900}))
fs.writeFileSync(path.join(home,'.web-import-decision.json'),JSON.stringify({decision:'skipped',at:new Date().toISOString()}))
fs.copyFileSync(path.join(dir,'template.yml'),path.join(home,'profiles/desktop/cordis.patch.yml'))
const desktop=process.env.DSH_TEST_DESKTOP
const exe=desktop||electron
const env={DSH_DEV_PROFILE:profile,DSH_DEV_MOBILE_PORT:'43562',CFFIXED_USER_HOME:temp,PATH:'/usr/bin:/bin:/usr/sbin:/sbin',LANG:'zh_CN.UTF-8',TMPDIR:temp+'/',USER:process.env.USER,LOGNAME:process.env.LOGNAME,HOME:temp}
if(win){
 for(const k of ['SystemRoot','ComSpec','PATHEXT','PATH','HOMEDRIVE','HOMEPATH','USERNAME','ProgramFiles','ProgramData','WINDIR','SystemDrive']){
   if(process.env[k])env[k]=process.env[k]
 }
 Object.assign(env,{USERPROFILE:temp,APPDATA:appData,LOCALAPPDATA:path.join(temp,'AppData/Local'),TEMP:temp,TMP:temp})
}
env.DSH_PERMISSION_MODE='read-only'
env.DSH_DEV_MOBILE_PORT=String(44000+process.pid%3800)
env.DSH_VIRTUAL_LAB_START='history-preview'
if(process.env.DSH_SAMPLE_NO_KEY==='1'){
 if(!['quick','studio','workshop','smoke','tour','settings','glance','floating'].includes(process.argv[2]))throw Error('No-key runs are for local-only tests')
}else if(process.env.DSH_SAMPLE_MODEL==='1'){
 // Optional live tests explicitly opt into a developer-owned, external profile.
 if(!process.env.DSH_TEST_MODEL_CONFIG)throw Error('需要单独提供测试配置文件')
 const config=fs.readFileSync(process.env.DSH_TEST_MODEL_CONFIG,'utf8')
 if(!config.includes('apiKeyEnv: PREVIEW_TEST_KEY')||!process.env.PREVIEW_TEST_KEY)throw Error('请在测试配置中使用 PREVIEW_TEST_KEY')
 fs.writeFileSync(path.join(home,'profiles/desktop/cordis.patch.yml'),config)
 env.PREVIEW_TEST_KEY=process.env.PREVIEW_TEST_KEY
}else{
 const url=await (await import('./stream.mjs')).provider((await import('./fixture.mjs')).reply)
 const file=path.join(home,'profiles/desktop/cordis.patch.yml')
 const local=fs.readFileSync(path.join(dir,'tests/model.yml'),'utf8').replace('http://example.invalid/fixture',url)
 if(!local.includes(url)||local.includes('https://'))throw Error('必须用本机模拟端点')
 fs.writeFileSync(file,local)
 env.PREVIEW_TEST_KEY='local-qa-only'
}
if(process.argv[2]==='updates'){
  env.DSH_PREVIEW_NODE=process.execPath
  env.DSH_PREVIEW_OFFLINE='1'
  env.GH_CONFIG_DIR=path.join(temp,'empty-gh')
  env.PATH=env.PATH.split(path.delimiter).filter(dir=>!/GitHub CLI/i.test(dir)).join(path.delimiter)
}
if(desktop && process.env.DSH_SAMPLE_NO_KEY==='1'){
  fs.rmSync(path.join(appData,profile),{recursive:true})
}
const proc=spawn(exe,[...(desktop?[]:[runtime]),'--remote-debugging-port=0','--remote-debugging-address=127.0.0.1','--lang=zh-CN',...(win?[]:['-AppleLanguages','(zh-Hans)']),'--dsh-native-language-attempt=zh'],{cwd:temp,env,stdio:['ignore','ignore','pipe']})
console.log('QA',profile,temp,proc.pid)
let endpoint,b,p
const errors=[]
proc.stderr.on('data',data=>{
 const s=data.toString(),m=s.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[a-z0-9-]+)/)
 if(m)endpoint=m[1]
 if(s.includes("DesktopHostFatalError")&&proc.exitCode===null)proc.kill("SIGTERM");if(/fatal|crash|Uncaught Exception|Error: /i.test(s))console.log(s.slice(0,1200))
})
const snap=async name=>{await wait(350);await p.screenshot({path:path.join(out,name+'.png'),scale:'css'})}
try{
 for(let i=0;i<260&&!endpoint&&proc.exitCode===null;i++)await wait(180)
 if(!endpoint)throw Error('QA startup failed')
 b=await chromium.connectOverCDP(endpoint)
 const ctx=b.contexts()[0]
 ctx.on('response',async r=>{if(r.url().includes('workbenches/capabilities')&&r.status()>=400)console.log('reason',(await r.text().catch(()=>'' )).slice(0,170))})
 ctx.on('response',r=>{if(r.status()>=400||r.url().includes('qingfa'))console.log('response',r.status(),r.url().split('?')[0].slice(0,110))})
 ctx.on('weberror',e=>{errors.push(String(e.error()));console.log('web',String(e.error()).slice(0,160))})
 ctx.on('console',m=>{
   if(/subscriber (?:crashed|failed)|Minified React error/i.test(m.text()))errors.push(m.text().slice(0,180))
   if((['error','warning'].includes(m.type())||/Virtual Lab|Error|workbenches|registration/.test(m.text()))&&!/favicon/.test(m.text()))console.log('log',m.text().slice(0,180))
 })
 for(let i=0;i<125;i++){
   if(proc.exitCode!==null)throw Error('桌面程序在加载会话前退出 '+proc.exitCode)
   p=ctx.pages().find(x=>x.url().startsWith('dsh-app://app'))||ctx.pages()[0]
   const anchor=process.argv[2]==='updates'?'.dshWbWorkbenchHome':'.bwDirectory'
   if(p&&await p.locator(anchor).first().isVisible().catch(()=>false))break
   await wait(240)
 }
 if(!p)throw Error('window')
 if(desktop){
   if(!p.url().startsWith('dsh-app://app/'))throw Error('没有打开 DSH Desktop')
   if(!fs.existsSync(path.join(home,'profiles/desktop/cordis.patch.yml')))throw Error('未生成独立体验数据')
 }
 p.setDefaultTimeout(7800)
 await wait(1400)
 console.log("installed", await p.locator(".bwRow .bwUse.open").count())
 console.log('ready',await p.locator('.rvOpen').allTextContents(),await p.locator('.vBar').count(),p.frames().map(f=>f.url().slice(0,80)))
 if(process.argv[2]&&process.argv[2]!=='tour'){
   const skip=p.locator('[data-tour-skip]:visible')
   if(await skip.count())await skip.first().click()
 }
 if(process.argv[2])await (await import('./'+process.argv[2]+'.mjs')).check({p,snap,wait,out})
 else{
   await snap('启动')
   console.log('body',(await p.locator('body').innerText()).slice(0,400))
   console.log('frame',p.frames().length>1?(await p.frames()[1].locator('body').innerText()).slice(0,240):'none')
 }
 if(errors.length)throw Error('renderer errors: '+errors.length)
}catch(e){if(p&&!p.isClosed()){console.log('visible UI',await p.locator('body').innerText({timeout:1800}).then(s=>s.slice(0,350)).catch(()=>''));await snap('失败').catch(()=>{});}throw e}
finally{
  // A pending conversation can keep the normal quit prompt open. Only the
  // disposable QA child belongs to this driver.
  // Only stop this isolated test profile, never a user's running app.
  const stop=()=>{if(proc.exitCode===null&&proc.signalCode===null)proc.kill('SIGTERM')}
  const retry=setTimeout(stop,2600)
  retry.unref()
  if(b)await Promise.race([b.close().catch(()=>{}),wait(1500)])
  stop()
  await Promise.race([new Promise(r=>proc.once('exit',r)),wait(2800)])
  if(proc.exitCode===null&&proc.signalCode===null){
    const exited=new Promise(r=>proc.once('exit',r))
    proc.kill('SIGKILL')
    await Promise.race([exited,wait(2800)])
  }
  if(path.dirname(temp)===tmpdir().replace(/[\\/]+$/,'')&&path.basename(temp).startsWith('dsh-virtual-')){
    // A Windows renderer may still hold the profile's SQLite or cache files
    // briefly after the browser process has exited. Retry only this QA folder.
    if(win)await wait(1200)
    await fs.promises.rm(temp,{recursive:true,force:true,maxRetries:10,retryDelay:250})
  }
}
