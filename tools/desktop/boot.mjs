import {app} from 'electron'
import {resolve} from 'node:path'
import {profileName,testProfile,seedProfile} from './profile.mjs'

// The self-contained copy always lives in resources/app and never uses the
// production updater, data directory or a caller-provided DSH home.
const root=app.getAppPath()
export const portable=resolve(root)===resolve(process.resourcesPath,'app')
export const updateReceipt=portable?process.env.DSH_PREVIEW_RECEIPT:null
export const productionLayout=app.isPackaged&&!portable
if(portable){
  const qa=testProfile(process.env.DSH_DEV_PROFILE)
  const profile=qa?process.env.DSH_DEV_PROFILE:profileName
  const port=qa?process.env.DSH_DEV_MOBILE_PORT:'43719'
  const offline=qa&&process.env.DSH_PREVIEW_OFFLINE==='1'
  for(const key of Object.keys(process.env)){
    if(/^DSH_/i.test(key))delete process.env[key]
  }
  Object.assign(process.env,{DSH_DEV_PROFILE:profile,DSH_DEV_MOBILE_PORT:port||'43719',
    DSH_VIRTUAL_LAB_START:'history-preview',DSH_PERMISSION_MODE:'read-only',LANG:'zh_CN.UTF-8'})
  if(offline)process.env.DSH_PREVIEW_OFFLINE='1'
  app.commandLine.appendSwitch('lang','zh-CN')
}
export function prepareDesktop(){
  if(!portable)return
  app.setName('DSH Desktop 体验版')
  seedProfile(app.getPath('userData'),root)
}
