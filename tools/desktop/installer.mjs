import fs from 'node:fs'
import {join,resolve,basename} from 'node:path'
import {createRequire} from 'node:module'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'

export async function createInstaller({asset,build,bundle}){
  const output=resolve(bundle,'..')
  const target=join(output,asset)
  assert(!fs.existsSync(target))
  if(process.platform==='darwin'){
    const {customizeDmg}=createRequire(import.meta.url)('dmg-builder/out/dmgUtil.js')
    const settingsFile=join(output,'layout.json')
    const specification={
      format:'UDZO',filesystem:'HFS+',iconSize:96,iconTextSize:13,
      icon:resolve('build/icon.icns'),background:resolve('node_modules/dmg-builder/templates/background.tiff'),
      contents:[
        {x:130,y:220,path:bundle,type:'file',name:basename(bundle)},
        {x:410,y:220,path:'/Applications',type:'link'}
      ]
    }
    await customizeDmg({appPath:bundle,artifactPath:target,volumeName:'DSH Desktop Preview',
      specification,packager:{
        info:{getWorkspaceRoot:async()=>output},packagerOptions:{},
        getTempFile:async()=>settingsFile,getResource:async f=>f
      }})
    execFileSync('hdiutil',['verify',target],{stdio:'inherit'})
  }else{
    const iscc=join(process.env['ProgramFiles(x86)'],'Inno Setup 6','ISCC.exe')
    execFileSync(fs.existsSync(iscc)?iscc:'ISCC.exe',
      ['/Qp','/DInput='+bundle,'/DDestination='+output,'/DRelease='+build,
       '/DFilename='+basename(asset,'.exe'),resolve('tools/desktop/setup.iss')],
      {stdio:'inherit'})
  }
  assert(fs.statSync(target).size>50_000_000)
  console.log('安装包',asset,fs.statSync(target).size)
}
