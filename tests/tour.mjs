import assert from 'node:assert/strict'
import {normal} from './normal.mjs'
import {calls} from './stream.mjs'

export async function check(t){
 const {p,snap,wait}=t
 const {tap,l,resize}=await normal(t,'.bwDirectory')
 p.setDefaultTimeout(6800)
 const narrow=!!process.env.NARROW
 await resize(...(narrow?[428,768]:[1340,862]))
 const next=()=>tap('[data-tour-next]')
 const stage=async name=>{
   const guide=l('[data-tour="'+name+'"]')
   await guide.waitFor({timeout:name==='result'?78000:8500})
   await wait(530)
   console.log('step',name,await guide.evaluate(e=>{const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height]}))
   await snap(name)
   assert.ok(await guide.evaluate(e=>{const b=e.getBoundingClientRect();return b.left>=0&&b.top>=0&&b.right<=innerWidth&&b.bottom<=innerHeight}))
 }
 await stage('home')
 await tap('[data-tour-skip]')
 assert.equal(await l('.wbTour').count(),0)
 await tap('.wbTourReplay')
 await stage('home')
 if(narrow)await next()
 else await tap('.dshWbWorkbenchHome')
 await stage('open')
 if(narrow)await next()
 else await tap('[data-duo="local:dsh-feedback-inbox"] .bwUse')
 await stage('bubble')
 assert.equal(await l('.tsGuide:visible').count(),0)
 if(narrow)await next()
 else await tap('.vBubble:visible')
 await stage('tools')
 await next()
 await stage('back')
 if(narrow)await next()
 else if(await l('.tsTitle:visible').count())await tap('.tsTitle')
 await l('[data-target=chat]:visible').first().waitFor()
 await wait(400)
 await snap('回会话')
 if(narrow)await next()
 else await tap('[data-target=chat]:visible')
 await stage('chat')
 const before=calls.length
 if(process.env.DSH_SAMPLE_NO_KEY==='1'){
   await next()
   await stage('local')
   await tap('.wbTour [data-open-issue="case1"]')
 }else{
   await next()
   await stage('filled')
   assert.equal(calls.length,before)
   const field=l('[data-composer-input]:visible').first()
   assert.match(await field.innerText(),/最近的反馈/)
   await field.press('Enter')
   await stage('result')
   await tap('[data-open-issue="case1"]:visible')
 }
 await stage('end')
 assert.match(await l('.fiRead h1:visible').first().innerText(),/不知道草稿存到了哪里/)
 await next()
 assert.equal(await l('.wbTour').count(),0)
 assert.equal(await p.evaluate(()=>localStorage.getItem('dsh.workbench.tour.v2')),'1')
 console.log('PASS tour',narrow?'narrow':'desktop')
}
