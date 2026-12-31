import assert from 'node:assert/strict'
import path from 'node:path'
import {open} from './common.mjs'
import {calls} from './stream.mjs'

export async function check(t){
  const {p,wait,out}=t
  const {l,tap,send,chat,resize}=await open(t)
  await chat()
  const input=l('[data-composer-input]:visible').first()
  const hint=l('[data-wb-question="dsh-mind-workbench.create"]:visible')
  const ask=async()=>{
    await send('想创建个思维导图')
    await hint.waitFor({timeout:17000})
    await wait(550)
    assert.match(await hint.innerText(),/思维导图 · 等待补充主题/)
    assert.equal(await l('.vPrivacy .duoBadge:visible,.duoCancel:visible').count(),0)
    assert.equal(await l('[data-map-doc]').count(),0)
  }
  const shot=async(name)=>{
    const b=await hint.boundingBox()
    const left=Math.max(0,b.x-16),top=Math.max(0,b.y-80)
    assert.ok(b.y+b.height<(await input.boundingBox()).y)
    assert.equal(await hint.evaluate(e=>e.scrollWidth>e.clientWidth+1),false)
    await p.screenshot({path:path.join(out,name+'.png'),scale:'css',
      clip:{x:left,y:top,width:Math.min(500,await p.evaluate(()=>innerWidth)-left),height:b.height+124}})
  }
  await ask()
  await shot('01-追问旁的取消')
  await input.focus()
  await p.keyboard.insertText('我还想再想想。')
  const n=calls.length
  await hint.locator('button').focus()
  await p.keyboard.press('Enter')
  await hint.waitFor({state:'hidden'})
  assert.match(await input.innerText(),/我还想再想想/)
  assert.equal(calls.length,n)
  await input.press('Enter')
  await p.getByText('本轮检查完毕。',{exact:true}).last().waitFor()
  assert.doesNotMatch(JSON.stringify(calls.slice(n)),/上次待补充的操作 dsh-mind-workbench.create/)
  console.log('PASS no composer badge, cancel keeps the draft and removes the pending action')
  await wait(700)
  await ask()
  await p.emulateMedia({colorScheme:'light'})
  await resize(420,737)
  await wait(360)
  await shot('02-窄屏追问')
  const start=calls.length
  await send('讲如何学习')
  await hint.waitFor({state:'hidden'})
  await l('[data-map-doc]').waitFor({timeout:14000})
  assert.equal(await l('[data-map-doc]').count(),1)
  assert.match(await l('[data-map-doc]').innerText(),/如何学习/)
  assert.match(JSON.stringify(calls.slice(start)),/上次待补充的操作 dsh-mind-workbench.create/)
  await resize(1250,820)
  await tap('[data-map=open]')
  await p.frameLocator('.mapFrame').locator('.smm-node').first().waitFor()
  await wait(800)
  const tree=await l('.mapFrame').evaluate(e=>e.contentWindow.dshMindWorkbench.snapshotNodes().nodes)
  assert.equal(tree[0].label,'如何学习')
  assert.equal(tree.length,7)
  console.log('PASS follow-up consumes the hint once, creates a single map and opens the saved tree')
}
