import assert from 'node:assert/strict'
import {open} from './common.mjs'
import {calls} from './stream.mjs'
export async function check(t){
 const {p,wait,snap}=t
 const {l,tap}=await open(t)
 await p.getByText('新会话',{exact:true}).filter({visible:true}).first().click()
 await l('[class*="_heroWorkspaceRow"]').first().waitFor()
 await wait(580)
 const links=async()=>p.evaluate(()=>JSON.stringify(JSON.parse(localStorage.getItem('dsh.virtual-desktop.v1')).links))
 const before=await links()
 const input=l('[data-composer-input]:visible').first()
 const names=['轻发','反馈箱','思维导图','留座']
 for(const title of names){
   await input.focus();await p.keyboard.type('@');await wait(400)
   if(title===names[0])await snap('点名列表')
   await p.keyboard.insertText(title);await wait(440)
   await input.press('Enter')
   await wait(340)
   const chip=l('.wmDraft:visible').first()
   assert.match(await chip.innerText(),new RegExp(title))
   assert.equal(await links(),before)
   if(title==='留座')break
   await tap('.wmDraft button')
   await input.focus();await input.press('ControlOrMeta+a');await input.press('Backspace')
 }
 await input.focus()
 await input.press('End');await p.keyboard.insertText(' 查一下我的预订')
 await input.press('Enter')
 await l('[data-ext=view]').waitFor({timeout:40000})
 assert.notEqual(before,await links())
 assert.match(await links(),/lime-room/)
 assert.doesNotMatch(await links(),/dsh-mind-workbench/)
 const call=calls.filter(c=>JSON.stringify(c.input).includes('本轮候选')).at(-1)
 if(call)assert.doesNotMatch(JSON.stringify(call.input),/dsh-qingfa|dsh-feedback-inbox|dsh-mind-workbench/)
 await snap('只读结果')
 console.log('PASS all 4 mention chips, unlinked until read, scoped use')
}
