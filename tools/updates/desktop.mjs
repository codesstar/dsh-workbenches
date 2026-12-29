import {join} from 'node:path'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {installed,repo,selected} from './channel.mjs'
import {desktopAsset} from '../desktop/profile.mjs'
import {prepareMac,acknowledge,ticket} from './mac.mjs'
import {codes,latest,trimRuntimes} from './install.mjs'

const execute=promisify(execFile)
const name='dsh-preview:updates'
const links={
  subscribe:'https://github.com/'+repo
}

// A sleeping Mac or Windows PC can miss the scheduled check. On focus, catch
// up once without polling GitHub every time the user switches applications.
export function scheduleChecks(window,check){
  const hour=60*60*1000
  let timer,due
  function schedule(delay){
    clearTimeout(timer)
    due=Date.now()+delay
    timer=setTimeout(run,delay)
  }
  function run(){
    schedule(hour)
    void check()
  }
  const focus=()=>{if(Date.now()>=due)run()}
  schedule(12000)
  window.on('focus',focus)
  window.once('closed',()=>{
    clearTimeout(timer)
    window.removeListener('focus',focus)
  })
  return ()=>schedule(hour)
}

export function attachUpdates({app,window,ipcMain,dialog,shell,portable=false,restart,updateReceipt}){
  const root=app.getAppPath()
  const store=join(app.getPath('userData'),'trial-updates')
  const current=installed(root)?.build||0
  const node=(current||process.env.DSH_DEV_PROFILE?.startsWith('dsh-virtual-qa-'))?process.env.DSH_PREVIEW_NODE:null
  const enabled=portable?!!current:!!node
  const asset=portable?desktopAsset():'DSH-Workbench.zip'
  const download='https://github.com/'+repo+'/releases/latest/download/'+asset
  const mac=portable&&process.platform==='darwin'&&process.arch==='arm64'&&!!current&&!!restart
  let job=null,transfer=null,phase='',percent=0,staged=null,restarting=false
  const messages={
    NETWORK:'网络连接中断。请重试，当前版本可以继续使用。',
    LOCATION:'请将体验版装到可写的「应用程序」文件夹，再从那里打开。',
    SPACE:'请留出至少 3 GB 可用空间后重试。',
    UNTRUSTED:'更新包没有通过校验。已保留当前版本，请重新检查更新。',
    PREPARE:'安装准备失败，当前版本已保留。请检查可用空间和安装位置。'
  }
  let cleaned=false
  let pending=0,available=null,inFlight=null,installing=false,error=null,checked=false
  if(!portable)try{pending=selected(store,current)?.build||0}catch{}
  const state=()=>({current,pending,available,checking:!!inFlight,installing,error,message:mac?messages[error]:codes[error],checked,enabled,portable,mac,phase,percent,restarting})
  const notify=()=>{
    if(!window.isDestroyed()&&window.webContents.getURL().startsWith('dsh-app://app/'))
      window.webContents.send(name,state())
  }
  function check(){
    if(installing||pending||!enabled)return
    if(!inFlight){
      error=null
      inFlight=latest(undefined,portable?asset:undefined,mac?ticket:undefined).then(info=>{
        available=info.build>current?info:null
        checked=true
      }).catch(()=>{available=null;error='NETWORK'})
        .finally(()=>{inFlight=null;notify()})
      notify()
    }
    return inFlight
  }
  async function updateApp(){
    if(!mac||!available?.signed||installing||inFlight||restarting||error)return
    installing=true;error=null
    const progress=(step,n)=>{phase=step;percent=n;notify()}
    try{
      if(!staged){
        transfer=new AbortController()
        staged=await prepareMac({root,current,build:available.build,progress,signal:transfer.signal})
        pending=available.build
      }
      progress('restart',100)
      await restart(async()=>{
        await staged.handoff()
        restarting=true
      })
    }catch(e){
      if(e.message!=='CANCELED')error=Object.hasOwn(messages,e.message)?e.message:'PREPARE'
      if(staged){await staged.discard();staged=null;pending=0}
    }finally{
      transfer=null
      if(!restarting){phase='';percent=0;installing=false;notify()}
    }
  }
  // A canceled quit keeps the verified copy ready until the app is closed.
  // Keep Electron alive for cleanup only when the user quit independently.
  // Never discard a replacement after the helper has taken ownership of it.
  if(mac)app.once('will-quit',event=>{
    if(restarting||(!job&&!staged))return
    event.preventDefault()
    transfer?.abort()
    void Promise.resolve(job).then(()=>restarting?null:staged?.discard()).finally(()=>app.quit())
  })
  async function apply(local){
    if(portable||installing||pending||inFlight||!node||(!local&&!available))return
    installing=true
    error=null
    notify()
    try{
      let source
      if(local){
        const picked=await dialog.showOpenDialog(window,{title:'选择四工作台更新包',properties:['openFile'],filters:[{name:'ZIP 更新包',extensions:['zip']}]})
        if(picked.canceled)return
        source=['local',picked.filePaths[0]]
      }else source=['download',String(available.build)]
      const env={...process.env}
      delete env.BISHENG_API_KEY
      delete env.NODE_OPTIONS
      const {stdout}=await execute(node,[join(root,'tools/updates/install.mjs'),store,...source],{env,cwd:root,timeout:780000,windowsHide:true})
      const result=JSON.parse(stdout)
      if(result.build)pending=result.build
      else error=Object.hasOwn(codes,result.error)?result.error:'PREPARE'
    }catch{error='PREPARE'}
    finally{installing=false;notify()}
  }
  const nextCheck=current&&enabled&&process.env.DSH_PREVIEW_OFFLINE!=='1'
    ?scheduleChecks(window,check):null
  ipcMain.handle(name,async(event,action)=>{
    if(event.sender!==window.webContents||event.senderFrame!==window.webContents.mainFrame||
       !event.senderFrame?.url.startsWith('dsh-app://app/'))throw Error('Unavailable')
    if(!portable&&action==='state'&&current&&!cleaned){
      cleaned=true
      setTimeout(()=>void trimRuntimes(store,root).catch(()=>{}),16000).unref()
    }
    if(mac&&action==='state'&&updateReceipt){
      void acknowledge(root,updateReceipt,current).catch(()=>{})
      updateReceipt=null
    }
    if(action==='check'){nextCheck?.();await check()}
    else if(mac&&action==='install'&&!job){
      job=updateApp()
      try{await job}finally{job=null}
    }
    else if(mac&&action==='cancel'&&phase==='download')transfer?.abort()
    else if(action==='install'||action==='local')await apply(action==='local')
    else if(action==='download'&&!installing)await shell.openExternal(download)
    else if(Object.hasOwn(links,action))await shell.openExternal(links[action])
    return state()
  })
  window.once('closed',()=>ipcMain.removeHandler(name))
}
