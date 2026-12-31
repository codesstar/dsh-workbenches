import {open} from './common.mjs'
import assert from 'node:assert/strict'
export async function check(t){
 const {p,wait,snap}=t
 const {l,tap,resize}=await open(t)
 const names=['local:lime-room','local:dsh-mind-workbench','local:dsh-feedback-inbox','local:dsh-qingfa']
 const links=async()=>p.evaluate(()=>JSON.stringify(JSON.parse(localStorage.getItem('dsh.virtual-desktop.v1')).links))
 const before=await links()
 await tap('[data-duo="local:lime-room"] .bwUse')
 const docs=['.extPanel','.mapFrame','.fiList','.vQingfa iframe']
 for(let i=0;i<8;i++){
   const n=i%4
   if(i){
     await tap('.tsTitle')
     if(!await l('.tsTab[data-target="'+names[n]+'"]').count())await tap('.tsMore')
     await tap(':is(.tsTab,.tsOption)[data-target="'+names[n]+'"]')
   }
   await l(docs[n]+':visible').first().waitFor()
   await wait(600)
   assert.equal(await links(),before,'Opening or switching must not link')
   console.log('switched',i,n,!!await l('.vBubble:visible').count(),await l('.tsTitle').innerText())
   if(i===0){
     await tap('.vBubble:visible')
     const field=l('[data-composer-input]:visible').first()
     await field.focus();await p.keyboard.insertText('周会前确认参会人。')
     await tap('.tryButton:visible');await tap('[data-starter="1"]')
     await wait(370)
     const val=await field.innerText()
     assert.match(val,/周会前确认参会人/)
     assert.match(val,/空房/)
     await tap('.vfMin:visible')
   }
   if(i===4){
     await tap('.vBubble:visible')
     assert.match(await l('[data-composer-input]:visible').first().innerText(),/周会前确认参会人/)
     await tap('.vfMin:visible')
   }
 }
 await snap('切换完成')
 console.log('PASS repeated switches + remember draft')
}
