import {open} from './common.mjs'
import assert from 'node:assert/strict'
export async function check(t){
 const {l,tap,send,chat,until,ledger,q}=await open(t)
 await chat()
 await send('先把这个想法存成一条短帖草稿，标题叫《路口的书》，正文只放“雨停后，旧书摊又开张了。”，先别发出去。')
 await until('[data-draft=show]','轻发已写入')
 const {docs}=await ledger()
 assert.ok(docs.some(d=>d.title.includes('路口的书')&&d.text.includes('旧书摊')))
 await tap('[data-draft=show]')
 await q.getByText('路口的书',{exact:true}).first().waitFor({timeout:15000})
 await t.wait(1000)
 console.log('open draft',await q.getByText('路口的书',{exact:true}).first().innerText())
 await t.snap('轻发查看')
}
