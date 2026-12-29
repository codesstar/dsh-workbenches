import assert from 'node:assert/strict'
import {open} from './common.mjs'
export async function check(t){
 const {p,wait,snap}=t
 const {l,tap,send,chat,until,resize}=await open(t)
 const mode=process.env.CASE||'two'
 const links=async()=>p.evaluate(()=>JSON.stringify(JSON.parse(localStorage.getItem('dsh.virtual-desktop.v1')).links))
 await chat()
 const before=await links()
 const prep=mode==='prep'
 await send(prep?'这篇东西想群发到公众号和小红书，能帮我发出去吗？':'我有一堆访谈原话，想记成反馈或理成一张图。推荐两个合适的工作台让我选，先别动我的内容。')
 await until('[data-suggestions]',mode+'-推荐')
 await wait(1250)
 const options=l('[data-choose-desk]')
 console.log('links same',before===await links(),await options.allTextContents())
 assert.equal(before,await links())
 assert.equal(await options.count(),prep?1:2)
 assert.equal(await l('.smReceipt[data-status=saved]').count(),0)
 if(prep){
   await tap('[data-choose-desk="local:dsh-qingfa"]')
   await l('.wmDraft[data-desk-ref="local:dsh-qingfa"]').waitFor();await snap('预填存稿')
   assert.equal(before,await links())
   return
 }
 await snap('两个推荐')
 await resize(456,750);await snap('窄屏推荐');await resize(1340,862)
 await tap('[data-choose-desk="local:dsh-feedback-inbox"]')
 assert.equal(before,await links())
 const field=l('[data-composer-input]:visible').first()
 console.log('composer',await field.innerText())
 await l('.wmDraft[data-desk-ref="local:dsh-feedback-inbox"]').waitFor();await snap('点名反馈箱')
 await wait(400)
 await field.press('End')
 await p.keyboard.insertText(' 帮我记录一条反馈，原话是“切换页面之后，刚写的内容找不到了。”')
 await field.press('Enter')
 await until('[data-inbox=add]','确认前')
 assert.equal(before,await links())
 await tap('[data-inbox=add]')
 await wait(350)
 const after=await links()
 console.log('before / after',before,after)
 assert.notEqual(before,after)
 assert.equal(after.includes('dsh-mind-workbench'),false)
 await snap('已关联')
 console.log('PASS suggestions')
}
