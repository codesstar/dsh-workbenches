import {open} from './common.mjs'
import {calls} from './stream.mjs'
import assert from 'node:assert/strict'

export async function check(t){
 const {p,wait,snap}=t
 const {l,tap,send,until,resize}=await open(t)
 await p.getByText('新会话',{exact:true}).filter({visible:true}).first().click()
 await l('[class*="_heroWorkspaceRow"]').first().waitFor()
 await wait(630)
 await send('我想看看最近的反馈')
 const overview='[data-inbox-filter="-1"]'
 await until(overview,'最近反馈')
 const card=l(overview).last()
 assert.equal(await card.locator('[data-open-issue]').count(),3)
 assert.deepEqual(await card.locator('strong').allTextContents(),['2','2','1'])
 assert.match(await card.locator('[data-inbox=list]').innerText(),/查看全部\s*5\s*条/)
 assert.doesNotMatch(JSON.stringify(calls.at(-1)?.input||''),/存草稿的入口不明显|用户访谈|不知道草稿存到了哪里/)
 await resize(422,762)
 assert.ok(await card.evaluate(el=>el.scrollWidth<=el.clientWidth && el.getBoundingClientRect().right<=innerWidth))
 await snap('最近反馈窄屏')
 await tap(overview+' [data-open-issue="case1"]')
 const focus=async title=>{
  await l('.fiRead h1:visible').filter({hasText:title}).waitFor()
  assert.equal(await l('.fiRead h1:visible').first().innerText(),title)
 }
 await focus('不知道草稿存到了哪里')
 await snap('第二条反馈详情')
 await resize(1340,862)
 const guide=l('.bwGuide button,.topGuide button,[data-guide=done]').filter({visible:true})
 if(await guide.count())await guide.last().click()
 await tap('.vBubble:visible,.vgResume:visible')
 await send('还有哪些待处理的反馈？')
 const pending='[data-inbox-filter="0"]'
 await until(pending,'待处理反馈')
 assert.equal(await l(pending+' [data-open-issue]').count(),2)
 await tap(pending+' [data-open-issue="case0"]')
 await focus('存草稿的入口不明显')
 assert.equal(await l('.fiFilters [aria-pressed=true]').innerText(),'待处理')
 await l('.fiSelect select').selectOption('2')
 await tap('.vBubble:visible,.vgResume:visible')
 await l(pending+' [data-open-issue="case0"]').waitFor({state:'detached'})
 assert.equal(await l(pending+' [data-open-issue]').count(),1)
 await snap('进度同步')
 await tap(pending+' [data-status-link="1"]')
 await l('.fiFilters [aria-pressed=true]').filter({hasText:'跟进中'}).waitFor()
 assert.equal(await l('.fiRow').count(),2)
 await snap('跟进中列表')
 if(process.env.DSH_SAMPLE_MODEL!=='1'){
   await p.emulateMedia({colorScheme:'light'})
   await tap('.vBubble:visible,.vgResume:visible')
   await send('还有哪些未解决的反馈？')
   await until('[data-inbox-filter="3"]','未解决反馈')
   await tap('[data-inbox-filter="3"] [data-inbox=list]')
   assert.equal(await l('.fiRow').count(),3)
   await tap('.vBubble:visible,.vgResume:visible')
   await p.evaluate(()=>{
     localStorage.setItem('dsh.duo.inbox.v1',JSON.stringify({items:[]}))
     window.dispatchEvent(new CustomEvent('duo-inbox',{detail:{}}))
   })
   await l('.wbEmpty').last().waitFor()
   assert.equal(await l('.wbInbox [data-open-issue]').count(),0)
   await snap('空反馈箱')
 }
 console.log('PASS inbox, real rows, mobile deep link, filtered list, status updates')
}
