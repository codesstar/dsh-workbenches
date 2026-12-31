import assert from 'node:assert/strict'
import path from 'node:path'
import {open} from './common.mjs'
export async function check(t){
 const {p,wait,out}=t
 const {l,tap,send,resize}=await open(t)
 await resize(1480,974)
 await p.evaluate(()=>localStorage.setItem('dsh.duo.inbox.v1',JSON.stringify({items:['用户觉得模型不好用','用户反馈速度太慢了','用户反馈速度太慢了'].map((title,i)=>({title,quotes:[{text:title,who:'匿名',color:1,source:'会话'}],id:'case'+i,state:0,note:''})),selected:'case0'})))
 await tap('[data-duo="local:dsh-feedback-inbox"] .bwUse')
 await tap('.vBubble:visible,.vgResume:visible')
 await wait(500)
 const focus=l('.dshWbConversation:visible')
 const drag=async(sel,dx,dy)=>{
   const r=await focus.locator(sel).first().boundingBox()
   const x=r.x+r.width/2,y=r.y+r.height/2
   await p.mouse.move(x,y);await p.mouse.down()
   await p.mouse.move(x+dx,y+dy,{steps:14});await p.mouse.up()
   await wait(340)
 }
 const box=await focus.boundingBox()
 await drag('.vfTitle',36-box.x,110-box.y)
 const change=async(w,h)=>{
   const b=await focus.boundingBox()
   await drag('.vfResize',w-b.width,h-b.height)
   const size=await focus.boundingBox()
   assert.ok(Math.abs(size.width-w)<3&&Math.abs(size.height-h)<3,JSON.stringify({size,w,h}))
 }
 const inspect=async(label,mid=false,save=true)=>{
   await focus.locator('[data-conversation-scroll]').first().evaluate((el,mid)=>{
     el.scrollTop=mid?(el.scrollHeight-el.clientHeight)/2:el.scrollHeight
   },mid)
   await wait(320)
   const metrics=await focus.evaluate(root=>{
     const find=s=>Array.from(root.querySelectorAll(s)).filter(el=>el.getClientRects().length).at(-1)
     const rect=s=>find(s).getBoundingClientRect()
     const column=rect('[data-chat-flow]'),card=rect('.wbInbox'),bar=rect('.vPrivacy')
     const input=rect('[data-composer-card]'),seat=rect('[data-composer-seat]')
     const scroll=find('[data-conversation-scroll]'),panel=root.getBoundingClientRect()
     const controls=Array.from(find('.vPrivacy').querySelectorAll('button')).filter(el=>el.offsetWidth>0)
     return {outer:Math.round(panel.width),text:Math.round(column.width),
       drift:Math.max(...[card,bar].flatMap(r=>[Math.abs(r.x-column.x),Math.abs(r.right-column.right)]),
         Math.abs(input.x+16-column.x),Math.abs(input.right-16-column.right)),
       opaque:getComputedStyle(find('[data-composer-seat]')).backgroundColor,
       contained:seat.y<=bar.y&&bar.bottom<=input.y&&input.bottom<=panel.bottom+1&&
         controls.every(el=>{const r=el.getBoundingClientRect();return r.x>=panel.x&&r.right<=panel.right&&r.bottom<=input.y}),
       side:Math.max(scroll.scrollWidth-scroll.clientWidth,find('.wbInbox').scrollWidth-find('.wbInbox').clientWidth),
       overhang:card.bottom-seat.y,offset:scroll.scrollTop}
   })
   console.log(label,JSON.stringify(metrics))
   assert.ok(metrics.drift<1.5)
   assert.ok(metrics.contained&&metrics.side<=1)
   assert.doesNotMatch(metrics.opaque,/transparent|rgba\(.*,\s*0\)$/)
   if(!mid)assert.ok(metrics.overhang<=1,'last answer reachable above input')
   else assert.ok(metrics.offset>0)
   if(save)await p.screenshot({clip:await focus.boundingBox(),path:path.join(out,label+'.png'),scale:'css'})
   return metrics.text
 }
 await change(1022,700)
 await send('最近的反馈')
 await l('.wbInbox').last().waitFor({timeout:18000})
 await wait(700)
 const large=await inspect('01-宽窗')
 await change(866,694)
 const middle=await inspect('02-中窗')
 assert.ok(middle>680&&middle<large)
 await send('还有哪些未解决的反馈')
 await l('.wbInbox').nth(1).waitFor({timeout:18000})
 await wait(780)
 for(const width of [775,748,681,560,443,382,324]){
   await change(width,width===324?332:570)
   await inspect('宽度-'+width,false,[560,382,324].includes(width))
 }
 await tap('.vfDock')
 await wait(450)
 await inspect('03-停靠滚动',true)
 await inspect('04-停靠到底')
 await tap('.vfDock')
 await change(1022,700)
 assert.equal(await inspect('05-恢复宽窗'),large)
 console.log('PASS drag 1022 to 324px, alignment and scrolling, dock and restore')
}
