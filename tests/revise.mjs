import assert from 'node:assert/strict'
import {open} from './common.mjs'
export async function check(t){
 const {p,wait,snap}=t
 const {l,tap,chat,send,until}=await open(t)
 await chat()
 const saved=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('dsh.extension.v1:local:lime-room'))?.state?.mine||[])
 const change=async(msg,tag,before,after)=>{
   await send(msg)
   await until('[data-ext=confirm]',tag)
   assert.deepEqual((await saved()).map(b=>b.people),before)
   await tap('[data-ext=confirm]')
   await wait(400)
   assert.deepEqual((await saved()).map(b=>b.people),after)
 }
 await change('帮我预订明天下午两点的会议室，5个人一小时，主题是小组复盘。','预订',[],[5])
 const room=(await saved())[0]
 await change('小组复盘的人数改成3人，其他不变。','修改',[5],[3])
 assert.deepEqual((await saved())[0],{...room,people:3})
 await tap('[data-ext=view]')
 const seat=p.frameLocator('.extPanel')
 await seat.locator('[data-edit]').first().click()
 await seat.locator('#people').selectOption('4')
 await seat.locator('[data-book]').click()
 await seat.locator('.booking').filter({hasText:'4 人'}).waitFor({timeout:4000})
 assert.deepEqual((await saved()).map(b=>b.people),[4])
 await snap('预订已更新')
 await tap('.vBubble:visible,.vgResume:visible')
 await send('请取消小组复盘的会议室预订。')
 await until('[data-ext=confirm]:visible','取消')
 assert.equal((await saved()).length,1)
 await tap('[data-ext=confirm]:visible')
 await wait(400)
 assert.equal((await saved()).length,0)
 await tap('.vfMin:visible')
 await seat.locator('[data-tab=plan]').first().click()
 await wait(350)
 await tap('.vBubble:visible,.vgResume:visible')
 await send('我现在选的会议室和时段是什么？')
 await until('.wrReceipt[data-status=read]:visible','当前排期')
 assert.match(await l('.wrReceipt[data-status=read]:visible').last().innerText(),/排期预览/)
 console.log('PASS seat change')
}
