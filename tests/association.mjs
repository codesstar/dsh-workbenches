import assert from 'node:assert/strict'
import {open} from './common.mjs'

export async function check(t){
 const {p,wait,snap}=t
 const {l,tap,send,until}=await open(t)
 await p.getByText('新会话',{exact:true}).filter({visible:true}).first().click()
 await l('[class*="_heroWorkspaceRow"]').first().waitFor()
 await wait(650)
 const read=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('dsh.virtual-desktop.v1')).links)
 const before=await read()
 const fb='local:dsh-feedback-inbox',map='local:dsh-mind-workbench'
 const preview='[data-preview-desk="'+map+'"]'
 await send('推荐两个能整理访谈的工作台，可以记反馈，也可以画导图。')
 await until(preview,'只看推荐')
 await tap(preview)
 await l('.mapFrame:visible').first().waitFor()
 await wait(1100)
 assert.deepEqual(await read(),before)
 await tap('.tsTitle')
 await tap('.tsTab[data-target="chat"]')
 await l(preview).first().waitFor()
 await wait(420)
 assert.deepEqual(await read(),before)
 await tap('[data-choose-desk="'+fb+'"]')
 await l('.wmDraft:visible').first().waitFor()
 await tap('.wmDraft button')
 assert.deepEqual(await read(),before)
 await send('帮我提一条反馈，切换页面之后，草稿不见了。')
 await until('[data-inbox=add]','未写入')
 assert.deepEqual(await read(),before)
 await tap('[data-inbox=add]')
 const used=await read(),key=Object.keys(used).find(id=>!before[id]&&used[id].includes(fb))
 assert.ok(key)
 assert.deepEqual(used[key],[fb])
 if(!await l('.dirAdd:visible').count())await tap('[data-session-panel-toggle]')
 const row='[data-used-desk="'+map+'"]'
 await tap('.dirAdd')
 await tap('[data-add-desk="'+map+'"]')
 await wait(550)
 await snap('两台关联')
 assert.deepEqual((await read())[key],[fb,map])
 await l(row+' [data-row-part="body"]').first().click({button:'right'})
 await p.getByText('取消关联',{exact:true}).filter({visible:true}).last().click()
 await wait(500)
 assert.deepEqual((await read())[key],[fb])
 await snap('取消其中一台')
 console.log('PASS preview, clear, commit, add another desk and unlink')
}
