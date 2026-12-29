import fs from 'node:fs'
import {spawn,execFileSync} from 'node:child_process'
import {homedir} from 'node:os'
import {createRequire} from 'node:module'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {join} from 'node:path'
import {installed,selected} from './updates/channel.mjs'
import {fingerprint, stamp} from './prepare.mjs'
import {discover} from '../packages/dsh-desktop-workbenches/registry.mjs'

const root=fs.realpathSync(fileURLToPath(new URL('../',import.meta.url)))
const args=process.argv.slice(2)
const mac=process.platform==='darwin',win=process.platform==='win32'
const profile='dsh-four-preview-lab'
const appData=mac?join(homedir(),'Library','Application Support'):win?process.env.APPDATA:(process.env.XDG_CONFIG_HOME||join(homedir(),'.config'))
const home=join(appData,profile,'harness')
const require=createRequire(import.meta.url)
process.chdir(root)
const [major,minor]=process.versions.node.split('.').map(Number)
if(major<22||major===22&&minor<19||major===23)throw Error('请先安装 Node.js 24 或更新的长期支持版。')
// Keep the double-click entry point stable even when the runtime moves.
if(!args.includes('--check')&&!args.includes('--original')){
  const release=installed(root)
  let active
  if(release){
    try{active=selected(join(appData,profile,'trial-updates'),release.build)}
    catch{console.warn('更新目录未通过检查，改用解压包里的原版。')}
  }
  if(active){
    console.log('正在启动四工作台体验版 · 第 '+active.build+' 版')
    await import(pathToFileURL(join(active.dir,'tools/launch.mjs')).href)
    process.exit(0)
  }
}
const key=process.env.BISHENG_API_KEY?.trim()
delete process.env.BISHENG_API_KEY
if(!fs.existsSync(stamp)||fs.readFileSync(stamp,'utf8')!==fingerprint()||!fs.existsSync('node_modules/electron/path.txt')){
  console.log('首次启动需要下载运行环境。请保持联网，等窗口打开。')
  const parts=['ci','--ignore-scripts','--include=dev','--prefer-offline','--no-fund','--no-audit']
  if(process.env.npm_execpath)execFileSync(process.execPath,[process.env.npm_execpath,...parts],{stdio:'inherit'})
  else if(win)execFileSync(process.env.ComSpec||'cmd.exe',['/d','/s','/c','npm.cmd '+parts.join(' ')],{stdio:'inherit'})
  else execFileSync('npm',parts,{stdio:'inherit'})
  execFileSync(process.execPath,['tools/prepare.mjs'],{stdio:'inherit'})
}
const apps=discover(join(root,'workbenches')).apps
for(const id of ['dsh-qingfa','dsh-feedback-inbox','dsh-mind-workbench','lime-room']){
  if(!apps.has(id))throw Error('缺少工作台 '+id+'，请重新下载完整目录。')
}
for(const f of ['out/main/index.js','node_modules/@deepseek-ai/dsh-web-frontend/dist/assets/virtual-qingfa.html','packages/dsh-desktop-workbenches/mind/app/index.html','template.yml']){
  if(!fs.existsSync(f))throw Error('文件不完整 '+f)
}
const exe=require('electron')
if(!fs.existsSync(exe))throw Error('Electron 尚未下载完成。请重新执行 npm ci --ignore-scripts 和 node tools/prepare.mjs。')
console.log('工作台就绪  '+[...apps.values()].map(a=>a.title).join('、'))
if(args.includes('--check'))process.exit(0)
function writeOnce(file,data){
  try{fs.writeFileSync(file,data,{flag:'wx',mode:0o600})}
  catch(e){if(e.code!=='EEXIST')throw e}
}
async function ask(){
  if(!process.stdin.isTTY||args.includes('--offline'))return ''
  console.log('对话需要你自己的毕昇 API Key。粘贴后按回车，屏幕不会显示密钥。')
  console.log('这里只用一次，不写进仓库或配置。直接按回车可跳过，仅浏览和手动操作。')
  const input=process.stdin
  let value=''
  return new Promise(resolve=>{
    function end(s){input.off('data',read);input.setRawMode(false);input.pause();process.stdout.write('\n');resolve(s)}
    function read(data){
      for(const char of data){
        if(char==='\u0003'){end('');process.exit(130)}
        if(char==='\n'||char==='\r'){end(value.trim());return}
        if(char==='\u007f'||char==='\b')value=value.slice(0,-1)
        else if(char>=' '&&value.length<2048)value+=char
      }
    }
    input.setRawMode(true);input.setEncoding('utf8');input.resume();input.on('data',read)
  })
}
const secret=args.includes('--offline')?'':(key||await ask())
const dir=join(home,'profiles','desktop')
fs.mkdirSync(dir,{recursive:true,mode:0o700})
writeOnce(join(home,'..','window-state.json'),JSON.stringify({width:1440,height:890}))
writeOnce(join(home,'.web-import-decision.json'),JSON.stringify({decision:'skipped',at:new Date().toISOString()}))
writeOnce(join(dir,'cordis.patch.yml'),fs.readFileSync('template.yml'))
const env={DSH_DEV_PROFILE:profile,DSH_DEV_MOBILE_PORT:'43719',DSH_VIRTUAL_LAB_START:'history-preview',DSH_PERMISSION_MODE:'read-only',LANG:'zh_CN.UTF-8'}
for(const k of ['HOME','PATH','USER','LOGNAME','TMPDIR','APPDATA','LOCALAPPDATA','USERPROFILE','SystemRoot','ComSpec','PATHEXT','TEMP','TMP','HOMEDRIVE','HOMEPATH','USERNAME','ProgramFiles','ProgramData','WINDIR','SystemDrive','XDG_CONFIG_HOME','XDG_RUNTIME_DIR','DISPLAY','WAYLAND_DISPLAY','DBUS_SESSION_BUS_ADDRESS','XAUTHORITY']){
  if(process.env[k])env[k]=process.env[k]
}
env.DSH_PREVIEW_NODE=process.execPath
if(args.includes('--offline'))env.DSH_PREVIEW_OFFLINE='1'
if(secret)env.BISHENG_API_KEY=secret
else console.log('未提供模型密钥。会话无法生成回复，四个工作台可以手动体验。')
const child=spawn(exe,[root,'--lang=zh-CN',...(mac?['-AppleLanguages','(zh-Hans)']:[]),'--dsh-native-language-attempt=zh'],{cwd:root,env,stdio:'ignore',detached:true})
await new Promise((resolve,reject)=>{child.once('error',reject);child.once('spawn',resolve)})
const status=await Promise.race([new Promise(r=>child.once('exit',r)),new Promise(r=>setTimeout(()=>r(null),3500))])
if(status)throw Error('体验版未能启动，请查看系统是否支持当前 Electron 版本。')
child.unref()
console.log('已请求打开 DSH 四工作台体验版。')
