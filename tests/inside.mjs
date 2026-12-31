import {open} from './common.mjs'
import {calls} from './stream.mjs'
import assert from 'node:assert/strict'
const desks={
 qf:['dsh-qingfa','轻发','.vQingfa iframe','稿|写|排版','以前我总想|一件事|评论|想法|维形|雏形|开头'],
 fb:['dsh-feedback-inbox','反馈箱','.fiOriginal','反馈|建议','反馈|保存|工作台|原话|草稿|用户|会话'],
 map:['dsh-mind-workbench','思维导图','.mapFrame','导图|关系图|脑图','漫游|城市|周末'],
 seat:['lime-room','留座','.extPanel','会议室|预订|预约','会议|预订|时间|排期|人数|时段|房间']
}
export async function check(t){
 const {p,wait,snap}=t
 const {l,tap,send,resize}=await open(t)
 const k=process.env.CASE||'qf'
 const [id,name,work,help,quoted]=desks[k]
 const live=process.env.DSH_SAMPLE_MODEL==='1'
 if(k==='fb')await p.evaluate(()=>localStorage.setItem('dsh.duo.inbox.v1',JSON.stringify({items:[{id:'qa',title:'反馈保存',note:'',state:0,quotes:[{who:'试用者',source:'本地',text:'希望工作台能随时保存反馈',color:0}]}],selected:'qa'})))
 await tap('[data-duo="local:'+id+'"] .bwUse')
 await l(work).first().waitFor({state:'visible'})
 if(k==='qf')await p.frameLocator(work).locator('#content').fill('我一直有个想法，想改善评论的体验。')
 if(k==='map')await p.frameLocator(work).locator('.smm-node').first().waitFor()
 if(k==='map')await l(work).first().evaluate(e=>e.contentWindow.dshMindWorkbench.mindMap.renderer.root.setText('<p>周末城市漫游</p>',true))
 if(k==='seat')await p.frameLocator(work).locator('.track').first().waitFor()
 await wait(1040)
 const clickGuide=p.locator('.bwGuide button,.topGuide button,[data-guide=done]').filter({visible:true})
 if(await clickGuide.count())await clickGuide.last().click()
 await snap('页面')
 console.log('visible tools',await l('.vBubble:visible,.vgResume:visible,.paShot button:visible').count())
 await tap('.vBubble:visible,.vgResume:visible')
 await wait(600)
 const quote=l('.dirQuote:visible').first()
 assert.match(await quote.getAttribute('aria-label'),/^引用当前/)
 await quote.hover()
 await p.getByRole('tooltip').filter({hasText:name+' · 引用当前'}).waitFor({timeout:3600})
 const input=l('[data-composer-input]:visible').first()
 await tap('.tryButton:visible')
 await snap('试一试')
 await tap('[data-starter="0"]')
 await wait(380)
 const prompt=(await input.innerText()).trim()
 console.log('starter',prompt)
 assert.match(prompt,/能帮我做什么/)
 const answer=async (marker,rx)=>{
   await p.waitForFunction(msg=>document.body.innerText.split(msg).at(-1).includes('已完成，用时'),marker,{timeout:98000})
   await wait(700)
   const body=(await l('body').innerText()).split(marker).at(-1)
   console.log('REPLY',body.slice(0,320))
   assert.doesNotMatch(body,/to=(bash|workbench)|请提供.*编号/)
   if(live)assert.match(body,new RegExp(rx))
   return body
 }
 if(!process.env.SHOT){
  await input.press('Enter')
  await answer(prompt,help)
  await snap('能力问答')
  await tap('.dirQuote:visible')
  await wait(500)
  console.log('quote', (await input.innerText()).slice(0,72))
  const source='[data-workbench-quote="local:'+id+'"]'
  assert.equal(await input.locator(source+' .bwTile').count(),1)
  assert.ok((await input.locator(source).innerText()).startsWith(name))
  await snap('引用')
  const msg='只阅读这次引用，用一句话复述其中的具体内容。不要执行操作。'
  await send(msg)
  await answer(msg,quoted)
  await l(source+':not([data-removable]) .bwTile').first().waitFor({timeout:4500})
  if(!live){
    const data=JSON.stringify(calls.at(-1)?.input)
    assert.match(data,new RegExp(quoted))
    console.log('payload contains reference')
  }
  await snap('引用识别')
 }else{await input.press('ControlOrMeta+a');await input.press('Backspace')}
 if(process.env.NO_SHOT)return
 await tap('.vfMin:visible')
 await wait(350)
 await tap('.paShot button:visible')
 const [x,y,w,h]={qf:[22,151,535,290],fb:[19,132,540,364],map:[277,190,722,462],seat:[28,104,688,415]}[k]
 await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+w,y+h,{steps:10});await p.mouse.up()
 await l('.vnEditor textarea').waitFor()
 const msg='读出截图中能看到的具体文字，保留一处原文，最多 60 字。只看截图，不执行操作。'
 await l('.vnEditor textarea').fill(msg)
 await tap('.vnSave')
 await l('.paPair').first().waitFor()
 await snap('截图')
 await tap('.vnTools .vnSend')
 const res=await answer(msg,'.{2,}')
 if(!live)assert.match(JSON.stringify(calls.at(-1).input),/"input_image"/)
 assert.doesNotMatch(res,/没有(看到|收到).*图片|无法.*(截图|图像)|没看到.*截图/)
 await snap('截图识别')
 await resize(441,780)
 await tap('.tryButton:visible')
 await snap('窄屏')
 console.log('PASS',k)
}
