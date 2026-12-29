import {normal} from './normal.mjs'
export async function open(t,{nativeSize=false}={}){
 const {p,wait,snap}=t
 const ui=await normal(t,'.bwDirectory')
 const {l,tap,resize,send}=ui
 if(!nativeSize)await resize(1340,862)
 console.log('desks',await l('[data-duo]').evaluateAll(rows=>rows.slice(0,4).map(r=>r.getAttribute('data-duo'))))
 const chat=async()=>{
  if(process.env.FRESH==='1'){
   await p.getByText('新会话',{exact:true}).filter({visible:true}).first().click()
   await l('[class*="_heroWorkspaceRow"]').first().waitFor()
  }else await p.getByText('示例 · 本周的工作小结',{exact:true}).first().click()
  await p.mouse.move(1030,83)
  await wait(550)
 }
 const until=async (css,tag)=>{
   try{await l(css).last().waitFor({timeout:120000})}catch(err){console.log('timeout',(await l('body').innerText()).slice(-460));throw err}
   await wait(750)
   const body=await l('body').innerText()
   console.log(tag,body.split('已完成').at(-1).slice(-280))
   if(/\bto=(bash|container|send_message|workbench)/.test(body))throw Error('protocol exposed')
   await snap(tag)
 }
 return {...ui,chat,until}
}
