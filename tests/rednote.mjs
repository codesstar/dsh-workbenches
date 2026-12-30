import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {open} from './common.mjs'

export async function preview(f,shot){
 const switcher=f.locator('[data-act="quick:red"],[data-act="tab:red"]').filter({visible:true}).first()
 await switcher.click()
 const surface=f.locator('.rn-screen:visible').first()
 await surface.locator('.rn-live').waitFor()
 const ensureOwnDraft=async()=>{
   assert.equal(await surface.locator('.rn-example,.liked').count(),0)
   assert.equal(await surface.locator('.rn-card').count(),1)
   assert.match(await surface.locator('.rn-by').innerText(),/我/)
   const covers=await surface.locator('.rn-live .rn-thumb img').count()
   assert.equal(covers,1)
   assert.ok(await surface.locator('.rn-live .rn-thumb img').first().evaluate(img=>img.complete&&img.naturalWidth>0))
 }
 await ensureOwnDraft()
 await shot('笔记列表')
 await surface.locator('.rn-avatar').click()
 const profile=surface.locator('.rn-about')
 await profile.waitFor()
 assert.doesNotMatch(await profile.innerText(),/示例主页|记录日常风景/)
 assert.deepEqual(await profile.locator('.rn-stats b').allTextContents(),['—','—','—'])
 await ensureOwnDraft()
 await shot('个人主页')
 await surface.locator('.rn-live').click()
 await surface.locator('.rn-body').waitFor()
 assert.match(await surface.locator('.rn-body').innerText(),/今天在图书馆看到了这张工作台截图/)
 await shot('本篇稿件')
 console.log('PASS only the current draft, no sample profile, own cover and note')
}
export async function check(t){
 const {tap,q}=await open(t)
 await tap('[data-duo="local:dsh-qingfa"] .bwUse')
 await q.locator('#content').waitFor()
 await t.wait(660)
 const content=q.locator('#content')
 assert.equal(await content.inputValue(),'')
 await content.fill('今天在图书馆看到了这张工作台截图。')
 await q.locator('#files').setInputFiles(fileURLToPath(new URL('../docs/start.png',import.meta.url)))
 await t.wait(500)
 await preview(q,t.snap)
}
