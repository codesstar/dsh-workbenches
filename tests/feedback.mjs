import {open} from './common.mjs'
import assert from 'node:assert/strict'
export async function check(t){
 const {p,wait,snap}=t
 const {l,tap,send,chat,until}=await open(t)
 await chat()
 const ask='帮我新增一个反馈可以吗'
 await send(ask)
 await until('.duoCancel','反馈追问')
 await p.waitForFunction(msg=>document.body.innerText.split(msg).at(-1).includes('已完成'),ask,{timeout:120000})
 await wait(1500)
 await send('你随便给我编造一个吧，随便都行。')
 await until('[data-inbox=add]','反馈示例确认')
 const count=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('dsh.duo.inbox.v1'))?.items.length)
 assert.ok(!(await count())||(await count())===5)
 await tap('[data-inbox=add]')
 assert.equal(await count(),6)
 await snap('反馈示例保存')
 await tap('[data-inbox=view]')
 await l('.fiOriginal p').first().waitFor()
 console.log('saved text',(await l('.fiOriginal p').first().innerText()).slice(0,92))
 await snap('反馈箱查看')
}
