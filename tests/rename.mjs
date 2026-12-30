import assert from 'node:assert/strict'
import {open} from './common.mjs'
import {calls} from './stream.mjs'
export async function check(t){
 const {p,wait,snap}=t
 // review:capture checks the native Electron content bounds. CDP viewport
 // emulation alone can put the right branch outside a small Windows display.
 const {l,tap,until,resize}=await open(t,{nativeSize:true})
 const size=await p.evaluate(()=>[innerWidth,innerHeight])
 await tap('[data-duo="local:dsh-mind-workbench"] .bwUse')
 const frame=l('.mapFrame:visible')
 await p.frameLocator('.mapFrame').locator('.smm-node').first().waitFor()
 await wait(800)
 const guide=l('.bwGuide button,.topGuide button,[data-guide=done]').filter({visible:true})
 if(await guide.count())await guide.last().click()
 await frame.evaluate(e=>{
   const node=(text,children=[])=>({data:{text,uid:crypto.randomUUID()},children})
   e.contentWindow.dshMindWorkbench.mindMap.setData(node('计划',[node('活动',[node('本周'),node('本月')]),node('其他'),node('阅读'),node('锻炼')]))
 })
 await wait(850)
 // Two branches with the same title, only the first is inside the screenshot.
 await frame.evaluate(e=>{
   const m=e.contentWindow.dshMindWorkbench.mindMap
   const first=m.getData(false).children
   for(const [uid,name] of [[first[0].data.uid,'家人与朋友'],[first[0].children[0].data.uid,'每周安排一次家庭活动'],[first[0].children[1].data.uid,'每月主动联系一位老朋友'],[first[1].data.uid,'家人与朋友']]){
     m.renderer.findNodeByUid(uid).setText('<p>'+name+'</p>',true)
   }
 })
 await wait(1050)
 await frame.evaluate(e=>e.contentWindow.dshMindWorkbench.fit())
 await wait(400)
 const read=()=>frame.evaluate(e=>e.contentWindow.dshMindWorkbench.snapshotNodes().nodes)
 const initial=await read()
 const node=initial.find(n=>n.label==='家人与朋友')
 assert.equal(initial.filter(n=>n.label===node.label).length,2)
 await tap('.paShot button:visible')
 const r=await frame.evaluate((e,uid)=>{
   const m=e.contentWindow.dshMindWorkbench.mindMap,n=m.renderer.findNodeByUid(uid)
   const boxes=[n,...n.children].map(a=>a.group.node.getBoundingClientRect()),offset=e.getBoundingClientRect()
   return [offset.left+Math.min(...boxes.map(b=>b.left))-5,offset.top+Math.min(...boxes.map(b=>b.top))-6,
     offset.left+Math.max(...boxes.map(b=>b.right))+5,offset.top+Math.max(...boxes.map(b=>b.bottom))+6]
 },node.uid)
 console.log('native viewport',size,'section',r)
 assert.ok(r[0]>=0&&r[1]>=0&&r[2]<=size[0]&&r[3]<=size[1])
 await p.mouse.move(r[0],r[1]);await p.mouse.down();await p.mouse.move(r[2],r[3],{steps:10});await p.mouse.up()
 await l('.vnEditor textarea').fill('帮我把这一块换成 亲密关系')
 await tap('.vnSave');await l('.paPair').first().waitFor()
 await tap('.vnTools .vnSend')
 await until('[data-map=replace]','导图替换预览')
 assert.deepEqual(await read(),initial)
 if(process.env.DSH_SAMPLE_MODEL!=='1'){
   const payload=JSON.stringify(calls.at(-1).input)
   assert.match(payload,/"input_image"/)
   assert.doesNotMatch(payload,/带上相机|每周安排一次家庭活动/)
 }
 await tap('[data-map=replace]')
 await until('[data-map=undo]','导图改名')
 const expected=initial.map(n=>({...n,label:n.uid===node.uid?'亲密关系':n.label,parent:n.parent?.uid===node.uid?{...n.parent,label:'亲密关系'}:n.parent}))
 assert.deepEqual(await read(),expected)
 const saved=await frame.evaluate(async e=>{
   const w=e.contentWindow
   const res=await w.fetch('/api/dsh-mind-workbench/session?id='+w.dshMindWorkbench.state.documentId)
   return (await res.json()).document.data.root.children[0]
 })
 assert.equal(saved.data.uid,node.uid)
 assert.match(saved.data.text,/亲密关系/)
 assert.equal(saved.children.length,2)
 await tap('[data-map=locate]')
 await l('.vgResume:visible').waitFor()
 await wait(550)
 await snap('定位改过的节点')
 await tap('.vgResume:visible')
 await tap('[data-map=undo]')
 await l('[data-map=replace]').waitFor()
 const labels=nodes=>nodes.map(({active,...n})=>n)
 assert.deepEqual(labels(await read()),labels(initial))
 await resize(448,754);await snap('窄屏撤销')
 await resize(...size)
 await frame.evaluate((e,uid)=>e.contentWindow.dshMindWorkbench.mindMap.renderer.findNodeByUid(uid).setText('<p>保留我的手改</p>',true),node.uid)
 await wait(500)
 await tap('[data-map=replace]')
 await l('.wbRename .vaState').filter({hasText:'已变化'}).waitFor()
 assert.equal((await read()).find(n=>n.uid===node.uid).label,'保留我的手改')
 await tap('[data-map=locate]')
 await l('.vgResume:visible').waitFor()
 console.log('PASS crop, duplicate label, native rename, save, undo and stale target guard')
}
