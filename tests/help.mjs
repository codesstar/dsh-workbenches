import {open} from './common.mjs'
import assert from 'node:assert/strict'
export async function check(t){
 const {p,wait,snap}=t
 const {l,send,until}=await open(t)
 await p.getByText('新会话',{exact:true}).filter({visible:true}).first().click()
 await l('[class*="_heroWorkspaceRow"]').first().waitFor()
 await wait(650)
 const links=async()=>p.evaluate(()=>JSON.stringify(JSON.parse(localStorage.getItem('dsh.virtual-desktop.v1')).links))
 const before=await links()
 const msg='我在这里能用哪些工作台？都能帮我做什么？'
 await send(msg)
 await p.waitForFunction(s=>document.body.innerText.split(s).at(-1).includes('已完成，用时'),msg,{timeout:98000})
 await wait(900)
 const answer=(await l('body').innerText()).split(msg).at(-1)
 console.log('help',answer.slice(0,315))
 for(const name of ['轻发','反馈箱','思维导图','留座'])assert.ok(answer.includes(name),name)
 assert.doesNotMatch(answer,/不能预订|只能查询|仅可查询|不能预约|不能订房|存为轻发草稿/)
 assert.equal(await l('[data-suggestions], [data-write=save]').count(),0)
 assert.equal(await links(),before)
 await snap('普通会话发现')
 console.log('PASS list, without links')
}
