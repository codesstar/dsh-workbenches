import assert from 'node:assert/strict'
import {open} from './common.mjs'
export async function check(t){
 const {wait,snap}=t
 const {l,tap,send,until}=await open(t)
 await t.p.evaluate(()=>localStorage.setItem('dsh.duo.inbox.v1',JSON.stringify({items:[{id:'qa',title:'希望保存',note:'',state:0,quotes:[{who:'本地',source:'测试',text:'保存草稿不方便',color:0}]}],selected:'qa'})))
 await tap('[data-duo="local:dsh-feedback-inbox"] .bwUse')
 const title=l('.fiRead h1:visible'),original=l('.fiOriginal p:visible').first(),notes=l('.fiNotes textarea:visible')
 await title.waitFor()
 const before=await title.innerText(),quote=await original.innerText(),note=await notes.inputValue()
 await tap('.vBubble:visible')
 await send('帮我把当前反馈的问题标题改为「存稿按钮难找」，原话保持不变。')
 await until('[data-inbox=retitle]','修改前')
 assert.equal(await title.innerText(),before)
 await tap('[data-inbox=retitle]')
 await wait(430)
 assert.equal(await title.innerText(),'存稿按钮难找')
 assert.equal(await original.innerText(),quote)
 assert.equal(await notes.inputValue(),note)
 await snap('仅改标题')
 await tap('[data-inbox=revert]')
 assert.equal(await title.innerText(),before)
 assert.equal(await original.innerText(),quote)
 console.log('PASS title, notes, original and undo')
}
