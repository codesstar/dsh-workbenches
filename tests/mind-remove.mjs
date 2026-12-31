import assert from 'node:assert/strict'
import path from 'node:path'
import {open} from './common.mjs'
import {calls} from './stream.mjs'

export async function check(t){
  const {p,wait,snap,out}=t
  const {l,tap,send,resize}=await open(t,{nativeSize:true})
  const frame=l('.mapFrame:visible')
  await tap('[data-duo="local:dsh-mind-workbench"] .bwUse')
  await p.frameLocator('.mapFrame').locator('.smm-node').first().waitFor()
  await wait(900)
  await frame.evaluate(e=>{
    const m=e.contentWindow.dshMindWorkbench.mindMap
    const node=(text,children=[])=>({data:{text,uid:crypto.randomUUID()},children})
    m.setLayout('mindMap')
    m.setData(node('如何学习',[
      node('明确目标',[node('选择方向'),node('设定期限')]),
      node('制定计划',[node('分配时间')]),
      node('复盘提升',[node('总结经验')]),
      node('巩固记忆',[node('间隔练习')])
    ]))
  })
  await wait(1300)
  await frame.evaluate(e=>e.contentWindow.dshMindWorkbench.fit())
  await wait(470)
  const read=()=>frame.evaluate(e=>e.contentWindow.dshMindWorkbench.snapshotNodes())
  const saved=()=>frame.evaluate(async e=>{
    const w=e.contentWindow,api=w.dshMindWorkbench
    await api.settle()
    const res=await w.fetch('/api/dsh-mind-workbench/session?id='+encodeURIComponent(api.state.documentId))
    return (await res.json()).document.data.root
  })
  const before=await saved(),initial=await read()
  const area=await frame.evaluate(e=>{
    const api=e.contentWindow.dshMindWorkbench,m=api.mindMap
    const chosen=api.snapshotNodes().nodes.slice(1,6)
    const boxes=chosen.map(n=>m.renderer.findNodeByUid(n.uid).group.node.getBoundingClientRect())
    const off=e.getBoundingClientRect(),x=Math.min(...boxes.map(b=>b.left))-4,y=Math.min(...boxes.map(b=>b.top))-4
    const r=Math.max(...boxes.map(b=>b.right))+4,b=Math.max(...boxes.map(b=>b.bottom))+4
    return {rect:[off.left+x,off.top+y,off.left+r,off.top+b],ids:api.snapshotNodes([x,y,r-x,b-y]).nodes.map(n=>n.label)}
  })
  console.log('crop',area)
  assert.equal(area.ids.length,5)
  await tap('.paShot button:visible')
  const [x,y,r,b]=area.rect
  await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(r,b,{steps:14});await p.mouse.up()
  await l('.vnEditor textarea').fill('这一半帮我去掉')
  await tap('.vnSave')
  await l('.paPair').first().waitFor()
  await snap('01-框选两个分支')
  await tap('.vnTools .vnSend')
  const card=l('[data-node-action=removeNodes]').last()
  const shot=async name=>{
    await wait(360)
    await card.screenshot({path:path.join(out,name+'.png'),scale:'css'})
  }
  const phase=async value=>{
    await p.waitForFunction(v=>{
      const item=Array.from(document.querySelectorAll('[data-node-action=removeNodes]')).at(-1)
      return item?.dataset.nodeChange===v||item?.querySelector('[role=status]')?.textContent.includes('未能确认')
    },value,{timeout:8900})
    assert.equal(await card.getAttribute('data-node-change'),value,await card.innerText())
  }
  try{ await card.waitFor({timeout:process.env.DSH_SAMPLE_MODEL==='1'?102000:17000}) }
  catch(err){console.log('tool status',JSON.stringify(calls.at(-1)?.input?.findLast(x=>x.type==='function_call_output')?.output)?.slice(0,225));throw err}
  await wait(630)
  await phase('preview')
  assert.equal(await card.locator('li').count(),2)
  assert.match(await card.innerText(),/5 个节点/)
  assert.deepEqual(await saved(),before)
  await shot('02-删除前确认')
  await snap('03-原图保留')
  if(process.env.DSH_SAMPLE_MODEL!=='1'){
    const payload=JSON.stringify(calls.at(-1).input)
    assert.match(payload,/"input_image"/)
    assert.doesNotMatch(payload,/巩固记忆|间隔练习|设定期限/)
  }
  console.log('PASS crop uses top-level branches exactly once, no early write')
  await card.locator('[data-map=remove]').click()
  await phase('saved')
  const next=await saved()
  assert.equal((await read()).doc,initial.doc)
  const content=nodes=>nodes.map(({data:{dir,...data},...rest})=>({data,...rest}))
  assert.deepEqual(content(next.children),content(before.children.slice(2)))
  assert.ok(next.children.every(c=>c.data.dir),'layout redistributed the surviving nodes')
  assert.equal(next.data.uid,before.data.uid)
  await shot('04-已删除可撤销')
  await snap('05-删除后')
  await card.locator('[data-map=undo]').click()
  await phase('restored')
  assert.deepEqual(await saved(),before)
  await snap('06-撤销后')
  console.log('PASS one confirmed removal, persisted survivors, undo restored exact original tree')
}
