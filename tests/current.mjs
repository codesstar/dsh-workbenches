import assert from 'node:assert/strict'
import {open} from './common.mjs'

export async function check(t){
 const {p,wait,snap}=t
 const {l,tap,send,until,resize}=await open(t)
 await t.p.evaluate(()=>localStorage.setItem('dsh.duo.inbox.v1',JSON.stringify({items:[{id:'qa',title:'希望保存',note:'',state:0,quotes:[{who:'本地',source:'测试',text:'保存草稿不方便',color:0}]}],selected:'qa'})))
 const desks={
  map:['dsh-mind-workbench','.mapFrame','目前的思维导图是哪个','[data-doc-list=mind]','[data-doc-open]'],
  qf:['dsh-qingfa','.vQingfa iframe','我现在写的是哪一篇轻发稿件？','[data-doc-list=qingfa]','[data-doc-open]'],
  fb:['dsh-feedback-inbox','.fiOriginal','我现在选中的是哪条反馈？','[data-talk-kind=counts]','[data-open-issue]']
 }
 const cases=process.env.ONLY?[process.env.ONLY]:['map','qf','fb']
 for(const [index,k] of cases.entries()){
  const [id,work,msg,card,button]=desks[k]
  if(!index)await tap('[data-duo="local:'+id+'"] .bwUse')
  else{
   // The title bar is shared across desktop platforms. The sidebar
   // opener depends on the native window controls and may be absent.
   await tap('.tsTitle')
   const button=':is(.tsTab,.tsOption)[data-target="local:'+id+'"]:visible'
   if(!await l(button).count())await tap('.tsMore')
   await tap(button)
  }
  await l(work+':visible').first().waitFor()
  if(k==='map')await p.frameLocator(work).locator('.smm-node').first().waitFor()
  if(k==='map')await l(work).first().evaluate(e=>{
    const node=(text,children=[])=>({data:{text,uid:crypto.randomUUID()},children})
    e.contentWindow.dshMindWorkbench.mindMap.setData(node('周末城市漫游',[node('沿着河岸'),node('去书店')]))
  })
  if(k==='qf')await p.frameLocator(work).locator('#content').fill('本次测试用短帖')
  await wait(1450)
  if(await l('.tsIntro button:visible').count())await tap('.tsIntro button')
  const expected=await p.evaluate(k=>k==='map'?document.querySelector('.mapFrame').contentWindow.dshMindWorkbench.state.documentId:k==='qf'?document.querySelector('.vQingfa iframe').contentWindow.dshLocalInbox.current:null,k)
  await tap('.vBubble:visible,.vgResume:visible')
  await send(msg)
  await until(card+':visible',k+'当前')
  const node=l(card+':visible').last()
  assert.equal(await node.locator(button).count(),1)
  if(expected)assert.equal(await node.locator(button).getAttribute('data-doc-open'),expected)
  if(k==='map'){
   assert.match(await node.innerText(),/双击输入主题|周末城市漫游/)
   if(process.env.DSH_SAMPLE_MODEL==='1')assert.match((await l('body').innerText()).split(msg).at(-1).split('发送时打开')[0],/双击输入主题|周末城市漫游/)
  }
  if(k==='fb')assert.match(await node.innerText(),/选中的反馈/)
  console.log('actual',k,await node.innerText())
  await resize(449,784)
  await snap(k+'窄屏')
  await node.locator(button).click()
  await wait(520)
  assert.equal(await l('.vfMin:visible').count(),0)
  await resize(1340,862)
  if(k==='map'){
   await tap('.vBubble:visible,.vgResume:visible')
   await send('请查一下当前导图有哪些一级分支？')
   await until('.wbBranchNames:visible','一级分支')
   assert.match(await l('.wbBranchNames:visible').last().innerText(),/沿着河岸/)
   await tap('.vfMin:visible')
  }
 }
 console.log('PASS selected documents')
}
