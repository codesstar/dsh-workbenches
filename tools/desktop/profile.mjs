import fs from 'node:fs'
import {join} from 'node:path'

export const profileName='dsh-four-preview-lab'
export const testProfile=s=>/^dsh-virtual-qa-[a-f0-9-]+$/.test(s||'')

export function seedProfile(data,root){
  const home=join(data,'harness')
  const dir=join(home,'profiles','desktop')
  fs.mkdirSync(dir,{recursive:true,mode:0o700})
  function once(file,value){
    try{fs.writeFileSync(file,value,{flag:'wx',mode:0o600})}
    catch(e){if(e.code!=='EEXIST')throw e}
  }
  once(join(data,'window-state.json'),JSON.stringify({width:1440,height:890}))
  once(join(home,'.web-import-decision.json'),JSON.stringify({decision:'skipped',at:new Date().toISOString()}))
  once(join(dir,'cordis.patch.yml'),fs.readFileSync(join(root,'template.yml')))
}

export function desktopAsset(platform=process.platform,arch=process.arch){
  const os=({darwin:'mac',win32:'win'})[platform]
  if(!os||!['arm64','x64'].includes(arch))throw Error('不支持的系统或芯片')
  return 'DSH-Desktop-'+os+'-'+arch+(os==='mac'?'.dmg':'-Setup.exe')
}
