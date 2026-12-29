import assert from 'node:assert/strict'
import {open} from './common.mjs'
export async function check(t){
 const {p,wait,snap}=t
 const {l,tap,resize}=await open(t)
 const seat=p.frameLocator('.extPanel')
 const seatTap=async selector=>{await seat.locator(selector).first().click({timeout:3000});await wait(310)}
 const draft='保留这份排期，等我核对。'
 const field=l('[data-composer-input]:visible').first()
 const state=async(expected,label)=>{
   const attr=await l('.dshWbBody[data-float=yes]:visible').first().getAttribute('data-glance')
   console.log(label,attr)
   if(attr!==expected)await snap('异常-'+label)
   assert.equal(attr,expected,label)
   if(expected==='yes'){
     const strip=l('.vgResume:visible').first()
     const box=await strip.boundingBox()
     assert.ok(box.height<=60)
     assert.ok((await strip.innerText()).includes(draft))
   }
 }
 const resume=async()=>{
   await tap('.vgResume:visible')
   await state(null,'恢复浮窗')
   assert.match(await field.innerText(),/保留这份排期/)
 }
 await tap('[data-duo="local:lime-room"] .bwUse')
 await seat.locator('.track').first().waitFor()
 await wait(650)
 if(await l('.tsGuide:visible').count())await p.getByText('知道了',{exact:true}).filter({visible:true}).first().click()
 assert.equal(await l('.extPanel').getAttribute('sandbox'),'allow-scripts')
 await tap('.vBubble:visible')
 await field.focus()
 await p.keyboard.insertText(draft)
 await tap('.tryButton:visible')
 await state(null,'浮窗内点击')
 await p.keyboard.press('Escape')
 await wait(240)
 await snap('展开')
 await seatTap('h1')
 await state('yes','排期空白处')
 await snap('收成一行')
 await resume()
 const room=seat.locator('.track .rail button.free:has(+ .free)').first()
 const hour=await room.getAttribute('data-start')
 await room.click({timeout:3500})
 await wait(340)
 await state('yes','空闲时间格')
 assert.equal(await seat.locator('#time').inputValue(),hour)
 await resume()
 await tap('.vfMin:visible')
 await seatTap('h1')
 await state('icon','手动最小化')
 await tap('.vBubble:visible')
 const head=await l('.vfHead:visible').first().boundingBox()
 const x=head.x+head.width*.62,y=head.y+head.height*.5
 await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x-607,y,{steps:20});await p.mouse.up();await wait(420)
 const topic=seat.locator('#topic')
 await topic.click({timeout:2700})
 await wait(350)
 await state('yes','会议主题')
 await p.keyboard.insertText('产品复盘')
 assert.equal(await topic.inputValue(),'产品复盘')
 await snap('保留表单焦点')
 await resume()
 await resize(449,795)
 await wait(480)
 await seatTap('.brand')
 await state('yes','窄屏')
 await snap('窄屏收起')
 await resume()
 console.log('PASS outside press, primary action, sticky icon, focus, draft and narrow layout')
}
