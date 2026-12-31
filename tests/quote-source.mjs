import assert from 'node:assert/strict'
import path from 'node:path'
import {open} from './common.mjs'
import {calls} from './stream.mjs'

export async function check(t){
  const {p,wait,out}=t
  const {l,tap,q,send,sidebar}=await open(t)
  const desk='local:dsh-qingfa',inbox='local:dsh-feedback-inbox'
  const input=l('[data-composer-input]:visible').first()
  const draft=input.locator('[data-workbench-quote]')
  const body='沿着河边走，遇到了第一场雪。'
  const saved=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('dsh.virtual-desktop.v1')).last)
  const checkSources=async (...ids)=>{
    await wait(350)
    assert.deepEqual(await draft.evaluateAll(items=>items.map(el=>el.dataset.workbenchQuote).sort()),ids.sort())
    assert.equal(await draft.locator('.bwTile').count(),ids.length)
  }
  const snap=async(name,loc=input,up=64)=>{
    await wait(240)
    const r=await loc.boundingBox()
    const x=Math.max(0,r.x-35),y=Math.max(0,r.y-up)
    await p.screenshot({path:path.join(out,name+'.png'),scale:'css',clip:{
      x,y,width:Math.min(1340-x,Math.max(490,r.width+70)),height:Math.min(862-y,up+r.height+90)}})
  }
  await p.evaluate(()=>localStorage.setItem('dsh.duo.inbox.v1',JSON.stringify({
    items:[{id:'note',title:'稿件预览',note:'',state:0,quotes:[{who:'小满',source:'本地',text:'希望能预览长图',color:0}]}],selected:'note'
  })))
  await tap('[data-duo="'+desk+'"] .bwUse')
  await q.locator('#content').fill(body)
  await tap('.vBubble:visible,.vgResume:visible')
  await send('查看最近的轻发草稿')
  await l('[data-doc-list=qingfa]').first().waitFor({timeout:21000})
  await wait(900)
  const before=calls.length,sid=(await saved())[desk]
  await tap('.dirQuote:visible')
  await checkSources(desk)
  await tap('.tsTitle')
  await tap('.tsMore')
  await tap('.tsOption[data-target="'+inbox+'"]')
  await l('.fiOriginal').first().waitFor()
  if(!await l('.vfTitle:visible').count())await tap('.vBubble:visible,.vgResume:visible')
  if((await saved())[inbox]!==sid){
    await tap('.vfTitle')
    await tap('[data-chat-id="'+sid+'"]')
  }
  assert.equal((await saved())[inbox],sid)
  await checkSources(desk)
  await tap('.dirQuote:visible')
  await checkSources(desk,inbox)
  await tap('.vfFull')
  await l('.vfTitle').waitFor({state:'hidden'})
  await p.mouse.move(20,75)
  await checkSources(desk,inbox)
  await snap('01-完整会话两处来源')
  const first=draft.filter({hasText:'轻发'})
  await first.hover()
  const detail=l('[data-quote-popover]:visible').filter({hasText:'轻发'})
  await detail.waitFor()
  assert.equal((await detail.textContent()).split(body).length,2,'show the original only once')
  await snap('02-悬停看全文',input,134)
  await draft.filter({hasText:'反馈箱'}).locator('button').click()
  await p.mouse.move(20,75)
  await checkSources(desk)
  assert.equal(calls.length,before)
  await snap('03-完整会话稿件')
  console.log('PASS mixed sources, switch desks, expand, hover, remove only the chosen reference')
  await send('这句话里写的是哪个季节？')
  const sent=l('[data-workbench-quote="'+desk+'"]:not([data-removable]):visible').last()
  await sent.waitFor({timeout:9000})
  await wait(1600)
  assert.equal(await sent.locator('.bwTile').count(),1)
  assert.equal(await l('[data-workbench-quote="'+inbox+'"]:visible').count(),0)
  const payload=JSON.stringify(calls.slice(before).map(c=>c.input))
  assert.ok(payload.includes(body))
  assert.ok(!payload.includes('希望能预览长图'))
  await snap('04-发出的消息',sent,31)
  console.log('PASS sent source from quoted content, removed item absent from request')
  await sidebar()
  await tap('[data-pinned-id="'+desk+'"] .bwPinnedOpen')
  await q.locator('#content').waitFor()
  const paragraph='街边的银杏树还留着几片叶子。'
  const created=await l('.vQingfa iframe').evaluate((el,text)=>
    el.contentWindow.dshDraftActions.bindDraft().create('article','初雪',text)?.here(),paragraph)
  assert.equal(created,true)
  if(!await l('.vfTitle:visible').count())await tap('.vBubble:visible,.vgResume:visible')
  await tap('.dirQuote:visible')
  await checkSources(desk)
  assert.ok((await draft.textContent()).includes(paragraph))
  await tap('.vfFull')
  await checkSources(desk)
  await send('这段写到了哪种树？')
  await l('[data-workbench-quote="'+desk+'"]:not([data-removable])').filter({hasText:paragraph}).waitFor({timeout:9000})
  console.log('PASS article without edit handle preserves source in transcript')
}
