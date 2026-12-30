import assert from 'node:assert/strict'
import {open} from './common.mjs'
import {recipes} from '../packages/dsh-desktop-workbenches/studio/catalog.mjs'
export async function check(t){
 const {p,snap,wait}=t
 const {tap,l}=await open(t)
 const f=p.frameLocator('.studioFrame:visible')
 const el=s=>f.locator(s).filter({visible:true}).first()
 const back=async()=>{
   if(!await l('.dshWbWorkbenchHome').isVisible())await tap('[data-sidebar-opener]')
   await tap('.dshWbWorkbenchHome')
 }
 for(const {id,spec} of recipes){
   const card='[data-duo="local:'+id+'"]'
   await tap(card+' .bwUse')
   await tap(card+' .bwUse.open')
   assert.equal(await el('h1').innerText(),spec.name)
   assert.equal(await f.locator('article,tbody tr').count(),0)
   await el('[data-act=add]').click()
   for(const [i,a] of spec.fields.entries()){
     const c=el('#col'+i)
     if(i===0)await c.fill('第一条'+spec.noun)
     else if(a.type==='number')await c.fill('12')
     else if(a.type==='date')await c.fill('2026-06-04')
     else if(a.type==='text'||a.type==='memo')await c.fill('测试输入')
   }
   await el('#dialogForm button[type=submit]').click()
   await el('.title').waitFor()
   if(spec.actions.length)await el('.action').click()
   await wait(230)
   if(id==='studio-video')assert.match(await el('.stats').innerText(),/12秒/)
   await back()
   await tap(card+' .bwUse.open')
   assert.equal(await el('.title').innerText(),'第一条'+spec.noun)
   if(spec.actions[0]?.op==='next')assert.ok((await el('#records').innerText()).includes(spec.fields.find(a=>a.id==='stage').options[1]))
   if(id==='studio-meet'||id==='studio-video')await snap(id)
   console.log('PASS',id)
   await back()
 }
 assert.equal(await l('.bwRow .bwUse.open').count(),15)
 await snap('全部已安装')
}
