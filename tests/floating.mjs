import assert from 'node:assert/strict'
import {open} from './common.mjs'

export async function check(t){
  const {p,wait,snap}=t
  const {l,tap,resize}=await open(t)
  const panel=l('.dshWbBody[data-float=yes]:visible')
  const field=l('.dshWbConversation [data-composer-input]:visible').first()
  const box=s=>l(s+':visible').first().boundingBox()
  const state=async expected=>{
    await wait(240)
    assert.equal(await panel.getAttribute('data-glance'),expected)
    assert.equal(await panel.getAttribute('data-adjusting'),null)
    if(expected==='yes')assert.ok((await box('.vgResume')).height<=50)
  }
  const drag=async(selector,dx,dy)=>{
    const r=await box(selector)
    const x=r.x+r.width/2,y=r.y+r.height/2
    await p.mouse.move(x,y);await p.mouse.down()
    await p.mouse.move(x+dx,y+dy,{steps:10});await p.mouse.up()
    await wait(180)
    const end=await box(selector)
    assert.ok(Math.abs(end.x-r.x-dx)<3,'drag '+selector+' '+[r.x,end.x,dx])
    assert.ok(Math.abs(end.y-r.y-dy)<3)
    assert.equal(await l('.vpPanel:visible').count(),0)
  }
  const desks=[
    ['dsh-feedback-inbox','.fInbox'],
    ['dsh-qingfa','.vQingfa iframe'],
    ['dsh-mind-workbench','.mapFrame','.smm-node'],
    ['lime-room','.extPanel','.track']
  ]
  for(const [i,[id,work,ready]] of desks.entries()){
    if(!i)await tap('[data-duo="local:'+id+'"] .bwUse')
    else{
      await tap('.tsTitle')
      if(!await l('.tsTab[data-target="local:'+id+'"]').count())await tap('.tsMore')
      await tap(':is(.tsTab,.tsOption)[data-target="local:'+id+'"]')
    }
    await l(work+':visible').first().waitFor()
    if(ready)await p.frameLocator(work).locator(ready).first().waitFor()
    await wait(520)
    await tap('.vBubble:visible,.vgResume:visible')
    await state(null)
    await drag('.vfTitle',-148,-36)
    await tap('.vfTitle')
    await tap('.vfAction[data-item=new]')
    await state(null)
    const draft='先别发送 '+id
    await field.focus()
    await p.keyboard.insertText(draft)
    const anchor=await box('.vfHead')
    const outside=async()=>{
      const page=await box(i?work:'.paContent')
      await p.mouse.click(page.x+62,page.y+35)
      await state('yes')
      assert.ok((await l('.vgResume:visible').innerText()).includes(draft))
    }
    await p.mouse.wheel(0,32)
    await state(null)
    await outside()
    await tap('.vgResume:visible')
    await state(null)
    assert.ok((await field.innerText()).includes(draft))
    assert.deepEqual(await box('.vfHead'),anchor)
    if(!i){
      await tap('.vfMin')
      await tap('.paShot button:visible')
      await p.mouse.move(24,145);await p.mouse.down()
      await p.mouse.move(260,236,{steps:8});await p.mouse.up()
      await l('.vnEditor textarea').fill('检查列表标题')
      await state('icon')
      await tap('.vnSave')
      await state(null)
      const geometry=async()=>{
        const wrap=await box('.dshWbConversation')
        const card=await box('[data-composer-card]')
        const space=wrap.y+wrap.height-card.y-card.height
        assert.ok(space>=0&&space<36,'composer bottom gap '+space)
        assert.equal(await l('.vnChoose:visible').count(),0)
        assert.equal(await l('.vnTools [data-action=pick]').getAttribute('aria-pressed'),'false')
        assert.equal(await l('.paPair:visible').count(),1)
      }
      await geometry()
      await snap('新对话保存批注')
      await outside()
      assert.equal(await l('.vnTools:visible').count(),0)
      await snap('保存后收起')
      await tap('.vgResume:visible')
      await geometry()
      await tap('.vnTools [data-action=pick]')
      await l('.vnChoose:visible').waitFor()
      await tap('.vnTools [data-action=pick]')
      await resize(449,750);await wait(400)
      await geometry()
      await snap('窄屏新对话')
      await resize(1340,862);await wait(400)
      await tap('.vnTools [data-action=exit]')
    }
    await tap('.vfMin')
    await state('icon')
    console.log('PASS',id,'title, new, outside, draft, position, minimize')
  }
  await drag('.vBubble',-62,-24)
  await tap('.vBubble:visible')
  await drag('.vfResize',-46,-25)
  await p.frameLocator('.extPanel').locator('h1').first().click()
  await state('yes')
  await drag('.vgResume',-58,-12)
  await state('yes')
  await tap('.vgResume:visible')
  const r=await box('.vfHead')
  await p.mouse.move(r.x+235,r.y+12);await p.mouse.down()
  await p.mouse.move(r.x+110,r.y+15,{steps:5})
  await p.evaluate(()=>window.dispatchEvent(new Event('blur')))
  await p.mouse.up()
  await state(null)
  await p.frameLocator('.extPanel').locator('h1').first().click()
  await state('yes')
  console.log('PASS interrupted drag, resize, bubble and strip')
}
