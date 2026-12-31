import assert from 'node:assert/strict'
import path from 'node:path'
import {open} from './common.mjs'
import {calls} from './stream.mjs'

export async function check(t){
  const {p,wait,out}=t
  const {l,tap,resize,send}=await open(t)
  const panel=l('.dshWbConversation:visible')
  const input=panel.locator('[data-composer-input]:visible').first()
  const bar=panel.locator('.vlScope:visible'),quote=bar.locator('.dirQuote')
  const example=bar.locator('.tryButton')
  const menu=p.getByRole('menu').filter({has:l('[data-starter]')})
  const drag=async(sel,dx,dy)=>{
    const b=await panel.locator(sel).boundingBox()
    const x=b.x+b.width/2,y=b.y+b.height/2
    await p.mouse.move(x,y);await p.mouse.down()
    await p.mouse.move(x+dx,y+dy,{steps:10});await p.mouse.up()
    await p.mouse.move(10,45);await wait(250)
  }
  const width=async w=>{
    const b=await panel.boundingBox()
    await drag('.vfResize',w-b.width,652-b.height)
    assert.ok(Math.abs((await panel.boundingBox()).width-w)<3)
  }
  const snap=async (name,up=14,down=196)=>{
    const r=await bar.boundingBox(),b=await panel.boundingBox()
    await p.screenshot({path:path.join(out,name+'.png'),scale:'css',
      clip:{x:b.x,y:r.y-up,width:b.width,height:Math.min(up+down,b.y+b.height-r.y+up)}})
  }
  const metrics=async()=>{
    const info=await bar.evaluate(el=>{
      const row=el.closest('[class*="_heroWorkspaceRow"]')||el
      const panel=el.closest('.dshWbConversation').getBoundingClientRect()
      const items=[...row.querySelectorAll('button')].filter(b=>b.offsetWidth>0)
      const rects=items.map(b=>b.getBoundingClientRect())
      const trigger=el.querySelector('.tryButton')
      const color=getComputedStyle(trigger).color
      const canvas=document.createElement('canvas').getContext('2d',{willReadFrequently:true})
      const channels=value=>{
        canvas.fillStyle=value;canvas.fillRect(0,0,1,1)
        return Array.from(canvas.getImageData(0,0,1,1).data).slice(0,3)
      }
      const lightness=rgb=>rgb.reduce((sum,c,i)=>{
        const n=c/255
        return sum+([.2126,.7152,.0722][i])*(n<=.04045?n/12.92:((n+.055)/1.055)**2.4)
      },.05)
      const ink=channels(color),back=channels(getComputedStyle(el).getPropertyValue('--dsw-alias-bg-base'))
      const ratio=lightness(ink)/lightness(back)
      return {width:Math.round(panel.width),ink,contrast:Math.max(ratio,1/ratio),
        aligned:rects.every((r,i)=>r.x>=panel.left&&r.right<=panel.right&&r.height>=26&&
          Math.abs(r.y+r.height/2-rects[0].y-rects[0].height/2)<1.1&&(!i||rects[i-1].right<=r.x)),
        labels:items.map(b=>b.innerText.trim()),
        overflow:row.scrollWidth-row.clientWidth}
    })
    console.log('bar',JSON.stringify(info))
    assert.ok(info.aligned&&info.overflow<=1)
    assert.ok(info.ink[2]>info.ink[0]+60&&info.contrast>=4.5)
    assert.match(await quote.innerText(),/^引用(稿件)?$/)
    assert.equal(await quote.locator('.bwTile').count(),1)
    assert.equal(await quote.getAttribute('aria-label'),'引用当前稿件')
    assert.equal(await example.getAttribute('aria-label'),'试一试')
    if(await bar.locator('.vpCurrent').count())assert.equal(info.labels.at(-1),'试一试')
  }
  const checkMenu=async()=>{
    await menu.waitFor({timeout:4300})
    await wait(260)
    const options=menu.getByRole('menuitem')
    assert.deepEqual(await options.allInnerTexts(),['在这里能做什么？','存一条短帖','起草一篇文章'])
    assert.doesNotMatch(await menu.innerText(),/轻发|点选填入|发送前可改/)
    assert.equal(await example.getAttribute('aria-expanded'),'true')
    const b=await menu.boundingBox(),box=await panel.boundingBox()
    assert.ok(b.x>=box.x&&b.x+b.width<=box.x+box.width+1&&b.y>=box.y&&b.y+b.height<=box.y+box.height+1)
    assert.ok(await menu.evaluate(e=>e.scrollWidth<=e.clientWidth+1))
  }
  await tap('[data-duo="local:dsh-qingfa"] .bwUse')
  await p.frameLocator('.vQingfa iframe').locator('#content').fill('沿着河边走，遇到了第一场雪。')
  await tap('.vBubble:visible,.vgResume:visible')
  await wait(500)
  const b=await panel.boundingBox()
  await drag('.vfTitle',32-b.x,92-b.y)
  for(const w of [560,452,410,376,324]){
    await width(w)
    await metrics()
    if(w===324)await snap('01-新会话最窄')
  }
  await width(560)
  const untouched=calls.length
  await input.focus()
  await p.keyboard.insertText('周末沿河走走。')
  await example.focus()
  await p.keyboard.press('Enter')
  await checkMenu()
  await snap('02-直接选择示例',140)
  await p.keyboard.press('Escape')
  await menu.waitFor({state:'hidden'})
  assert.equal(await example.evaluate(el=>el===document.activeElement),true)
  assert.equal((await input.innerText()).trim(),'周末沿河走走。')
  await p.keyboard.press('Enter')
  await checkMenu()
  await p.keyboard.press('ArrowDown')
  await p.keyboard.press('Enter')
  await menu.waitFor({state:'hidden'})
  await wait(590)
  assert.match(await input.innerText(),/周末沿河走走。[\s\S]+(?:工作台|短帖|草稿)/)
  assert.equal(calls.length,untouched)
  console.log('PASS keyboard open, escape, focus, append example without sending')
  await input.focus()
  await input.press('ControlOrMeta+a')
  await input.press('Backspace')
  await send('查看最近的轻发草稿')
  await l('[data-doc-list=qingfa]').first().waitFor({timeout:21000})
  await wait(840)
  for(const w of [970,560,420,390,354,324]){
    await width(w)
    await metrics()
    if(w===560)await snap('03-轻发常规')
    if(w===324)await snap('04-轻发最窄')
  }
  await example.click()
  await checkMenu()
  await input.click()
  await menu.waitFor({state:'hidden'})
  const count=calls.length
  await quote.hover()
  await p.getByRole('tooltip').filter({hasText:'轻发 · 引用当前稿件'}).waitFor()
  await snap('05-引用提示',72)
  await quote.click()
  await wait(500)
  assert.ok((await input.innerText()).trim())
  assert.equal(calls.length,count)
  await snap('06-引用后')
  console.log('PASS one row, native menu inside narrow pane, tooltip, explicit quote without sending')
  await tap('.vfDock')
  await resize(444,760)
  await p.emulateMedia({colorScheme:'light'})
  await wait(620)
  await metrics()
  await example.click()
  await checkMenu()
  await snap('07-浅色停靠',140)
  await p.keyboard.press('Escape')
  await menu.waitFor({state:'hidden'})
  // The title must respond to the first click even after resizing and docking.
  await tap('.vfTitle')
  await l('.vfPanel').waitFor()
  await tap('.vpTools [aria-label="新建工作区"]')
  await l('.vpCreate input').fill('品牌内容创作与旅行文章编辑工作区')
  await l('.vpCreate input').press('Enter')
  await l('.vfPanel').waitFor({state:'detached'})
  await wait(620)
  await metrics()
  await tap('.vfDock')
  await resize(1340,862)
  await wait(350)
  await width(324)
  await metrics()
  await snap('08-长工作区名')
  console.log('PASS light theme, docked, long workspace name')
}
