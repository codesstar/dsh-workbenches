// Only the isolated preview tree is patched. No import from an installed DSH.
import fs from 'node:fs'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {join,dirname} from 'node:path'
import {createHash} from 'node:crypto'
const root=fileURLToPath(new URL('../',import.meta.url))
export const stamp=join(root,'node_modules/.preview-ready')
export function fingerprint(){
  const sum=createHash('sha256').update(process.platform+process.arch)
  for(const name of ['package-lock.json','tools/prepare.mjs','patches','overlays']){
    const path=join(root,name)
    const files=fs.statSync(path).isDirectory()?fs.readdirSync(path,{recursive:true}).sort().map(f=>join(path,f)):[path]
    for(const f of files)if(fs.statSync(f).isFile())sum.update(fs.readFileSync(f))
  }
  return sum.digest('hex')
}
function setup(){
  process.chdir(root)
  const env={...process.env}
  delete env.BISHENG_API_KEY
  const run=(p,...args)=>execFileSync(process.execPath,[p,...args],{stdio:'inherit',env})
  run('node_modules/patch-package/index.js','--error-on-fail')
  run('scripts/release/install-brand-assets.mjs')
  for(const f of fs.readdirSync('overlays',{recursive:true})){
    const source=join('overlays',f)
    if(!fs.statSync(source).isFile())continue
    const dest=join('node_modules',f)
    if(!fs.existsSync(dirname(dest)))throw Error('缺少本地依赖 '+dirname(dest))
    fs.copyFileSync(source,dest)
  }
  run('node_modules/electron/install.js','--no')
  fs.writeFileSync(stamp,fingerprint())
  console.log('四个工作台已就绪。')
}
if(process.argv[1]&&fs.realpathSync(process.argv[1])===fs.realpathSync(fileURLToPath(import.meta.url)))setup()
