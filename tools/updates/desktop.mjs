import {join} from 'node:path'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {installed,repo,selected} from './channel.mjs'
import {desktopAsset} from '../desktop/profile.mjs'
import {codes,latest,trimRuntimes} from './install.mjs'

const execute=promisify(execFile)
const name='dsh-preview:updates'
const links={
  subscribe:'https://github.com/'+repo
}

export function attachUpdates({app,window,ipcMain,dialog,shell,portable=false}){
  const root=app.getAppPath()
  const store=join(app.getPath('userData'),'trial-updates')
  const current=installed(root)?.build||0
  const node=(current||process.env.DSH_DEV_PROFILE?.startsWith('dsh-virtual-qa-'))?process.env.DSH_PREVIEW_NODE:null
  const enabled=portable?!!current:!!node
  const asset=portable?desktopAsset():'DSH-Workbench.zip'
  const download='https://github.com/'+repo+'/releases/latest/download/'+asset
  let cleaned=false
  let pending=0,available=null,inFlight=null,installing=false,error=null,checked=false
  if(!portable)try{pending=selected(store,current)?.build||0}catch{}
  const state=()=>({current,pending,available,checking:!!inFlight,installing,error,message:codes[error],checked,enabled,portable})
  const notify=()=>{
    if(!window.isDestroyed()&&window.webContents.getURL().startsWith('dsh-app://app/'))
      window.webContents.send(name,state())
  }
  function check(){
    if(installing||pending||!enabled)return
    if(!inFlight){
      error=null
      inFlight=latest(undefined,portable?asset:undefined).then(info=>{
        available=info.build>current?info:null
        checked=true
      }).catch(()=>{error='NETWORK'})
        .finally(()=>{inFlight=null;notify()})
      notify()
    }
    return inFlight
  }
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
  ipcMain.handle(name,async(event,action)=>{
    if(event.sender!==window.webContents||event.senderFrame!==window.webContents.mainFrame||
       !event.senderFrame?.url.startsWith('dsh-app://app/'))throw Error('Unavailable')
    if(!portable&&action==='state'&&current&&!cleaned){
      cleaned=true
      setTimeout(()=>void trimRuntimes(store,root).catch(()=>{}),16000).unref()
    }
    if(action==='check')await check()
    else if(action==='install'||action==='local')await apply(action==='local')
    else if(action==='download')await shell.openExternal(download)
    else if(Object.hasOwn(links,action))await shell.openExternal(links[action])
    return state()
  })
  let start,timer
  if(current&&enabled&&process.env.DSH_PREVIEW_OFFLINE!=='1'){
    start=setTimeout(check,12000)
    timer=setInterval(check,6*60*60*1000)
  }
  window.once('closed',()=>{clearTimeout(start);clearInterval(timer);ipcMain.removeHandler(name)})
}
