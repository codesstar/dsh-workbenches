import {open} from './common.mjs'
import {calls} from './stream.mjs'
import assert from 'node:assert/strict'

export async function check(t){
 const {p,wait,snap}=t
 const {l,tap,send,until,resize}=await open(t)
 await p.evaluate(()=>{
      const items=[
        ['存草稿的入口不明显','小林','同事试用','写完文章后我找了半天「保存」。最后还是先复制到备忘录，怕一关窗口就没了。',0,'先确认用户在哪一步开始找保存按钮。'],
        ['不知道草稿存到了哪里','阿晴','用户访谈','点完保存，我分不清是存在本机还是公众号后台。能不能直接告诉我去哪里找？',0,''],
        ['只想改选中的这一段','周宁','同事试用','我只选了第二段，想让它口语一点。能让我先看一眼，满意再只替换这一段吗？',1,'验证选区修改和撤销。'],
        ['切回工作台时保留输入','陈可','群聊','我去另一个工作台查资料，回来还想接着写刚才没发完的消息。',2,'已在模拟版验证切换时的会话草稿。'],
        ['不同平台需要不同的标题','叶青','用户访谈','同一篇稿子，发公众号和发小红书的标题想分别改，不用再复制一份。',1,'确认独立版本回到共用原稿的路径。']
      ].map(([title,who,source,text,state,note],i)=>({id:'case'+i,title,state,note,quotes:[{who,source,text,color:i}]}))
      localStorage.setItem('dsh.duo.inbox.v1',JSON.stringify({items,selected:items[0].id}))
 })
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
