import assert from 'node:assert/strict'
import {open} from './common.mjs'
import {calls} from './stream.mjs'
export async function check(t){
 const {p,wait,snap}=t
 const {l,tap,send,chat,until,ledger,q}=await open(t)
 await chat()
 await send('请帮我存个草稿，标题是「庭院笔记」，正文写“七点的麻雀一直在等。”，存成想法。')
 await until('[data-draft=show]','写入')
 const draft=(await ledger()).docs.find(d=>d.title.includes('庭院笔记'))
 assert.ok(draft?.text.includes('麻雀'))
 assert.equal(await l('.vQingfa iframe').count(),0)
 await send('查看最近的轻发草稿，给我列表。')
 await until('[data-doc-list=qingfa]','我的草稿')
 const row='[data-doc-list=qingfa] [data-doc-open="'+draft.id+'"]'
 assert.equal(await l(row).count(),1)
 if(!process.env.DSH_SAMPLE_MODEL){
   const result=calls.at(-1).input.findLast(x=>x.type==='function_call_output')
   assert.ok(result)
   assert.doesNotMatch(JSON.stringify(result),/麻雀|base64|flight.webp/)
 }
 await tap(row)
 const content=q.locator('#content')
 await content.waitFor()
 await wait(740)
 assert.equal(await l('.vQingfa iframe').evaluate(e=>e.contentWindow.dshLocalInbox.current),draft.id)
 await content.fill('早晨七点，麻雀就来了。')
 await wait(1400)
 const updated=(await ledger()).docs.find(d=>d.id===draft.id)
 assert.match(updated.text,/早晨七点/)
 await snap('原稿编辑后')
 await tap('.tsTitle')
 await tap('[data-target=chat]:visible')
 await wait(650)
 await tap(row+':visible')
 await wait(720)
 assert.match(await content.evaluate(e=>e.value||e.innerText),/早晨七点/)
 console.log('PASS draft read, navigate and edit')
}
