import assert from 'node:assert/strict'
import {open} from './common.mjs'
import {calls} from './stream.mjs'

export async function check(t){
  const {p,snap,wait}=t
  const {l,tap,send}=await open(t)
  const key='dsh.duo.inbox.v1'
  const read=()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k))?.items||[],key)
  const set=items=>p.evaluate(([k,items])=>{
    localStorage.setItem(k,JSON.stringify({items,selected:items[0]?.id}))
    window.dispatchEvent(new CustomEvent('duo-inbox',{detail:{}}))
  },[key,items])
  const pair='帮我新增两条反馈，用户反馈速度太慢了，以及用户觉得说模型不好用'
  const status='这三条都给我标记为已解决的状态'
  const add='[data-batch=batchCapture]',batch='[data-batch=batchStatus]'
  const turn=async(text,selector)=>{
    const count=await l(selector).count()
    await send(text)
    await l(selector).nth(count).waitFor({timeout:process.env.DSH_SAMPLE_MODEL==='1'?105000:16000})
    await wait(540)
    assert.doesNotMatch(await l('body').innerText(),/本轮工作台不可用/)
  }
  const save=async selector=>{await l(selector).last().click();await wait(380)}
  const card=selector=>l(selector).last()
  await tap('[data-duo="local:dsh-feedback-inbox"] .bwUse')
  await tap('.vBubble:visible,.vgResume:visible')
  await wait(520)
  await turn(pair,add)
  assert.equal((await read()).length,0)
  assert.equal(await card(add).locator('li').count(),2)
  await snap('01-两条待确认')
  await tap(add+' [data-inbox=edit]')
  const text=card(add).locator('textarea').last()
  await text.fill('用户觉得模型不好用')
  await tap(add+' [data-inbox=edit]')
  await save(add+' [data-inbox=add]')
  const saved=await read()
  assert.equal(saved.length,2)
  assert.equal(new Set(saved.map(i=>i.quotes[0].origin)).size,2)
  assert.equal(saved[1].quotes[0].text,'用户觉得模型不好用')
  await save(add+' [data-inbox=revert]')
  assert.equal((await read()).length,0)
  await save(add+' [data-inbox=add]')
  console.log('PASS multi-capture preview, edit, independent identities, save and undo')
  const [a,b]=await read()
  const initial=[b,{...a,state:1,note:'原有处理记录'},{...a,id:'other',quotes:[{text:a.title,who:'匿名',source:'单独录入',color:0}]}]
  await set(initial)
  await turn('帮我看看最近的反馈呢','.wbInbox')
  await turn(status,batch)
  assert.deepEqual(await read(),initial)
  assert.equal(await card(batch).locator('li').count(),3)
  await snap('02-三条含同名记录')
  await save(batch+' [data-inbox=status]')
  assert.deepEqual((await read()).map(r=>r.state),[2,2,2])
  assert.equal((await read())[1].note,initial[1].note)
  assert.deepEqual(await card('.wbInbox').locator('strong').allTextContents(),['0','0','3'])
  await snap('03-已解决可撤销')
  await save(batch+' [data-inbox=revert]')
  assert.deepEqual(await read(),initial)
  console.log('PASS list to status, duplicate titles, mixed states, original note and undo')
  if(process.env.DSH_SAMPLE_MODEL==='1')return
  const extras=[{...a,id:'extra',state:0},{...b,id:'done',state:2}]
  await set([...initial,...extras])
  await turn('还有哪些未解决的反馈？','.wbInbox')
  await turn(status,batch)
  await save(batch+' [data-inbox=status]')
  assert.deepEqual((await read()).map(r=>r.state),[2,2,2,0,2])
  await save(batch+' [data-inbox=revert]')
  const items=await read()
  await turn('全部反馈标为已解决',batch)
  assert.equal(await card(batch).locator('li').count(),4)
  await set(items.map((r,i)=>i===0?{...r,title:'后来已修改'}:r))
  assert.equal(await card(batch).locator('button').count(),0)
  assert.equal(await card(batch).getAttribute('data-status'),'stale')
  assert.deepEqual((await read()).map(i=>i.state),[0,1,0,0,2])
  await turn('分步'+pair,add)
  assert.equal(await card(add).locator('li').count(),2)
  const results=calls.flatMap(c=>c.input||[]).filter(i=>i.type==='function_call_output').map(i=>JSON.stringify(i.output)).join(' ')
  assert.doesNotMatch(results,/本轮工作台不可用|后来已修改|原有处理记录|单独录入|用户反馈速度太慢了/)
  assert.match(results,/待|确认/)
  await p.reload()
  await l('.fInbox').waitFor({timeout:22000})
  if(await l('.vBubble:visible,.vgResume:visible').count())await tap('.vBubble:visible,.vgResume:visible')
  await card(add).waitFor()
  assert.equal(await card(add).locator('li').count(),2)
  assert.equal((await read()).length,5)
  console.log('PASS scoped rows only, stale proposal blocked, sequential calls, privacy and replay')
}
