import assert from 'node:assert/strict'
import {open} from './common.mjs'

export async function preview(f,shot){
 const switcher=f.locator('[data-act="quick:red"],[data-act="tab:red"]').filter({visible:true}).first()
 await switcher.click()
 const surface=f.locator('.rn-screen:visible').first()
 await surface.locator('.rn-live').waitFor()
 const ensureAnonymous=async()=>{
   assert.equal(await surface.locator('.rn-example').count(),3)
   assert.equal(await surface.locator('.rn-example img:not(.ava),.rn-example .liked').count(),0)
   assert.equal(await surface.locator('.rn-example > svg').count(),3)
   const covers=await surface.locator('.rn-live .rn-thumb img').count()
   assert.equal(covers,1)
   assert.ok(await surface.locator('.rn-live .rn-thumb img').first().evaluate(img=>img.complete&&img.naturalWidth>0))
 }
 await ensureAnonymous()
 await shot('笔记列表')
 await surface.locator('.rn-avatar').click()
 const profile=surface.locator('.rn-about')
 await profile.waitFor()
 assert.match(await profile.innerText(),/示例主页/)
 assert.deepEqual(await profile.locator('.rn-stats b').allTextContents(),['—','—','—'])
 await ensureAnonymous()
 await shot('个人主页')
 await surface.locator('.rn-live').click()
 await surface.locator('.rn-body').waitFor()
 assert.match(await surface.locator('.rn-body').innerText(),/以前我总想/)
 await shot('本篇稿件')
 console.log('PASS anonymous tiles, profile, live cover and note')
}
export async function check(t){
 const {tap,q}=await open(t)
 await tap('[data-duo="local:dsh-qingfa"] .bwUse')
 await q.locator('#content').waitFor()
 await t.wait(660)
 await preview(q,t.snap)
}
