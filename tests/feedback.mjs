import {open} from './common.mjs'
import assert from 'node:assert/strict'
export async function check(t){
 const {p,wait,snap}=t
 const {l,tap,send,chat,until}=await open(t)
 await chat()
 const ask='帮我新增一个反馈可以吗'
 await send(ask)
 await until('[data-wb-question="dsh-feedback-inbox.capture"] [data-dismiss-question]','反馈追问')
 await p.waitForFunction(msg=>document.body.innerText.split(msg).at(-1).includes('已完成'),ask,{timeout:120000})
 await wait(1500)
 await send('你随便给我编造一个吧，随便都行。')
 await until('[data-inbox=add]','反馈示例确认')
 const items=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('dsh.duo.inbox.v1'))?.items??[])
 assert.equal((await items()).length,0)
 assert.equal(await l('[data-wb-question]').count(),0)
 await tap('[data-inbox=add]')
 const saved=await items()
 assert.equal(saved.length,1)
 const text=saved[0].quotes[0].text
 assert.ok(text.trim())
 await snap('反馈示例保存')
 await tap('[data-inbox=view]')
 await l('.fiOriginal p').first().waitFor()
 assert.equal(await l('.fiOriginal p').first().textContent(),text)
 await snap('反馈箱查看')
 console.log('PASS feedback follow-up, empty inbox until confirmation, one exact saved entry')
}
