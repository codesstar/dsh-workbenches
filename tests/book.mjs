import {open} from './common.mjs'
import assert from 'node:assert/strict'
export async function check(t){
 const {p,wait,snap}=t
 const {l,tap,send,chat,until}=await open(t)
 assert.equal(await l('.bwRow .bwUse.open').count(),5)
 await chat()
 assert.equal(await l('.extPanel').count(),0)
 await send('我们组五个人明天下午两点要碰一下改版，帮忙留个能坐得下的屋子，聊一个小时。')
 const count=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('dsh.extension.v1:local:lime-room'))?.state?.mine?.length||0)
 await until('[data-ext=confirm]','留座会话确认')
 assert.equal(await count(),0)
 assert.equal(await l('.extPanel').count(),0)
 await tap('[data-ext=confirm]')
 await l('.smReceipt[data-status=saved]').last().waitFor()
 assert.equal(await count(),1)
 await snap('留座会话预订')
 await tap('[data-ext=view]')
 const f=p.frameLocator('.extPanel')
 await f.locator('.booking').first().waitFor({timeout:8000})
 const record=await f.locator('.booking').first().innerText()
 console.log('verified booking',record)
 assert.match(record,/14:00.*15:00.*5 人/)
 await snap('留座查看记录')
}
