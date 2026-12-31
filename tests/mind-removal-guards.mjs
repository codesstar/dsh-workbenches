import assert from 'node:assert/strict'
import {open} from './common.mjs'
import {calls} from './stream.mjs'
import path from 'node:path'

export async function check(t){
  const {p,wait,out}=t
  const {l,tap,send,resize}=await open(t)
  await tap('[data-duo="local:dsh-mind-workbench"] .bwUse')
  const frame=l('.mapFrame:visible')
  await p.frameLocator('.mapFrame').locator('.smm-node').first().waitFor()
  await wait(800)
  const ids=await frame.evaluate(e=>{
    const m=e.contentWindow.dshMindWorkbench.mindMap
    const node=(text,children=[])=>({data:{text,uid:crypto.randomUUID()},children})
    const left=node('周一',[node('阅读')]),right=node('周二',[node('阅读')]),end=node('复盘')
    const [a,b,c]=[left.children[0],right,end].map(n=>n.data.uid)
    end.data.associativeLineTargets=[a,b]
    end.data.associativeLineText={[a]:'过去',[b]:'保留'}
    const tree=node('学习计划',[left,right,end])
    m.setData(tree)
    return {a,b,c,left:left.data.uid,root:tree.data.uid}
  })
  const tree=()=>frame.evaluate(async e=>{
    const w=e.contentWindow,api=w.dshMindWorkbench
    await api.settle()
    const res=await w.fetch('/api/dsh-mind-workbench/session?id='+encodeURIComponent(api.state.documentId))
    return (await res.json()).document.data.root
  })
  const edit=async(uid,text)=>{
    await frame.evaluate((e,{uid,text})=>{
      const m=e.contentWindow.dshMindWorkbench.mindMap
      m.renderer.findNodeByUid(uid).setText('<p>'+text+'</p>',true)
    },{uid,text})
    await wait(750)
  }
  await wait(1240)
  const before=await tree()
  const refused=await frame.evaluate((e,ids)=>{
    const api=e.contentWindow.dshMindWorkbench,s=api.snapshotNodes()
    return [[ids.root],[ids.root,ids.left],['missing'],[]].every(which=>!api.previewRemoval(s.doc,s.revision,which))
  },ids)
  assert.ok(refused)
  const partial=await frame.evaluate((e,id)=>{
    const api=e.contentWindow.dshMindWorkbench,s=api.snapshotNodes()
    return api.previewRemoval(s.doc,s.revision,[id],[id])
  },ids.left)
  assert.equal(partial.total,2)
  assert.equal(partial.outside,1)
  assert.equal(partial.links,1)
  await tap('.vBubble:visible,.vgResume:visible')
  const cards=l('[data-node-action=removeNodes]')
  const reject=async(msg,reason)=>{
    const n=await cards.count(),start=calls.length
    await send(msg)
    let result
    for(let i=0;i<75;i++){
      result=JSON.stringify(calls.slice(start).at(-1)?.input.findLast(x=>x.type==='function_call_output')?.output||'')
      if(result.match(reason))break
      await wait(200)
    }
    assert.match(result,reason)
    await wait(720)
    assert.equal(await cards.count(),n)
    assert.deepEqual(await tree(),before)
  }
  await reject('删掉分支「阅读」',/同名/)
  await reject('删掉分支「学习计划」',/中心主题/)
  await reject('移除选中分支',/没有选中/)
  console.log('PASS outside descendants counted, disambiguation, no default deletion, root protected')
  const prepare=async()=>{
    const n=await cards.count()
    await send('删掉分支「周一」')
    const next=cards.nth(n)
    await next.waitFor({timeout:13000})
    await wait(600)
    assert.match(await next.innerText(),/1 条关联线/)
    return next
  }
  const confirm=async (card,act,state)=>{
    await card.locator('[data-map='+act+']').click()
    await p.waitForFunction(({state,index})=>document.querySelectorAll('[data-node-action=removeNodes]')[index]?.dataset.nodeChange===state,
      {state,index:await cards.count()-1},{timeout:7000})
  }
  const first=await prepare()
  await confirm(first,'cancel','cancelled')
  assert.deepEqual(await tree(),before)
  const second=await prepare()
  await p.emulateMedia({colorScheme:'light'})
  await resize(397,740)
  await wait(650)
  assert.ok(await second.evaluate(el=>el.scrollWidth<=el.clientWidth+1))
  await second.screenshot({path:path.join(out,'07-窄窗与关联线.png'),scale:'css'})
  await confirm(second,'remove','saved')
  const after=await tree()
  assert.equal(after.children.length,2)
  assert.deepEqual(after.children[1].data.associativeLineTargets,[ids.b])
  assert.deepEqual(after.children[1].data.associativeLineText,{[ids.b]:'保留'})
  await confirm(second,'undo','restored')
  assert.deepEqual(await tree(),before)
  console.log('PASS cancel, narrow pane, incoming link removed, unrelated link preserved, exact undo')
  await resize(1330,804)
  const third=await prepare()
  await edit(ids.a,'阅读更新')
  const modified=await tree()
  await third.locator('[data-map=remove]').click()
  await third.getByText(/导图已变化/).waitFor()
  assert.deepEqual(await tree(),modified)
  const fourth=await prepare()
  await confirm(fourth,'remove','saved')
  await edit(ids.b,'周三')
  const keep=await tree()
  await fourth.locator('[data-map=undo]').click()
  await fourth.getByText(/无法安全撤销/).waitFor()
  assert.deepEqual(await tree(),keep)
  console.log('PASS stale preview and stale undo preserve later edits')
}
