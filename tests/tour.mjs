import {open} from './common.mjs'
import {calls} from './stream.mjs'
import assert from 'node:assert/strict'

export async function check(t){
  const {p,snap,wait}=t
  const {l,tap,resize,sidebar}=await open(t)
  const offline=process.env.DSH_SAMPLE_NO_KEY==='1'
  const narrow=process.env.NARROW==='1'
  const sample='帮我画一张周末出游计划的思维导图'
  const map='[data-duo="local:dsh-mind-workbench"] .bwUse.open'
  const next=()=>tap('[data-tour-next]')
  const box=l('.wbTour')
  const input=l('[data-composer-input]:visible').first()
  const stage=async(name,file=name)=>{
    await l('[data-tour="'+name+'"]').waitFor({timeout:name==='result'?(process.env.DSH_SAMPLE_MODEL?105000:9000):6500})
    await wait(320)
    assert.equal(await box.count(),1)
    const metrics=await box.evaluate(el=>{
      const controls={open:'[data-duo="local:dsh-mind-workbench"]',switch:'.tsTitle',tabs:'.tsBar,.tsMenu',bubble:'.vBubble,.vgResume',
        tools:'.dshWbConversation .vlScope',return:'[data-target=chat]',chat:'[data-composer-card]',result:'.mapReceipt'}
      const r=el.getBoundingClientRect(),mark=document.querySelector('.wbTourMark'),m=mark.getBoundingClientRect()
      const inside=b=>b.left>=-1&&b.top>=-1&&b.right<=innerWidth+1&&b.bottom<=innerHeight+1
      const selector=controls[el.dataset.tour]
      const aligned=!selector||[...document.querySelectorAll(selector)].some(target=>{
        const b=target.getBoundingClientRect()
        return Math.abs(m.top-b.top+4)<2&&Math.abs(m.left-b.left+4)<2&&Math.abs(m.width-b.width-8)<2
      })
      return {visible:inside(r),aligned,fits:el.firstChild.scrollWidth<=el.firstChild.clientWidth+2,
        clear:mark.hidden||r.bottom<=m.top||r.top>=m.bottom||r.left>=m.right||r.right<=m.left,
        target:mark.hidden||inside(m),pos:[r.x,r.y,m.x,m.y,m.width,m.height]}
    })
    console.log('stage',file,metrics.pos)
    await snap(file)
    assert.ok(metrics.visible&&metrics.aligned&&metrics.fits&&metrics.clear&&metrics.target,JSON.stringify(metrics))
  }
  if(narrow)await resize(426,760)
  if(offline)await p.emulateMedia({colorScheme:'light'})
  await stage('open','01-打开置顶收藏')
  assert.deepEqual(await box.locator('dt').allInnerTexts(),['打开','置顶','收藏'])
  const before=calls.length
  if(narrow)await next()
  else await tap(map)
  await stage('switch','02-顶部切换')
  if(narrow)await next()
  else await tap('.tsTitle')
  await stage('tabs','03-展开切换栏')
  await next()
  await stage('bubble','04-右下角对话')
  if(narrow)await next()
  else await tap('.vBubble:visible')
  await stage('tools','05-试一试与引用')
  await tap('[data-tour-alt]')
  await l('.dshWbTryMenu').waitFor({timeout:3000})
  assert.equal(await box.count(),0)
  await snap('06-示例菜单')
  await p.keyboard.press('Escape')
  await l('[data-tour=tools]').waitFor({timeout:3200})
  await next()
  await stage('return','07-回到会话')
  if(narrow)await next()
  else await tap('.tsTab[data-target=chat]')
  assert.equal(calls.length,before)
  if(offline){
    await stage('offline','08-未配置模型')
    assert.match(await box.innerText(),/配置模型/)
    await next()
    assert.equal(calls.length,before)
  }else{
    await stage('chat','08-日常会话')
    await next()
    await stage('send','09-填入示例')
    assert.equal((await input.innerText()).trim(),sample)
    assert.equal(calls.length,before)
    await input.press('Enter')
    await stage('result','10-导图卡片')
    if(!process.env.DSH_SAMPLE_MODEL){
      const outputs=calls.flatMap(c=>c.input?.filter?.(x=>x.type==='function_call_output')||[])
      assert.ok(outputs.some(x=>x.output.includes('已在本机的思维导图中新建')),JSON.stringify(outputs))
    }
    const doc=await l('.mapReceipt').last().getAttribute('data-map-doc')
    if(narrow)await next()
    else await tap('.mapReceipt [data-map=open]')
    await l('.dshWbBody[data-desk="local:dsh-mind-workbench"]').waitFor({timeout:4800})
    await p.frameLocator('.mapFrame').locator('.smm-node').nth(2).waitFor({timeout:8800})
    await wait(1250)
    const tree=await l('.mapFrame').evaluate(el=>{
      const w=el.contentWindow.dshMindWorkbench
      return {id:w.state.documentId,root:w.mindMap.getData(false)}
    })
    assert.equal(tree.id,doc)
    assert.ok(tree.root.children.length>=2)
    assert.match(JSON.stringify(tree.root),/周末|出游/)
    await snap('11-打开编辑')
  }
  assert.equal(await box.count(),0)
  assert.equal(await p.evaluate(()=>localStorage.getItem('dsh.workbench.tour.v2')),'1')
  await sidebar()
  await tap('.dshWbWorkbenchHome')
  await p.reload()
  await l('.bwDirectory').first().waitFor({timeout:15000})
  await wait(900)
  assert.equal(await box.count(),0)
  console.log('PASS workbench tour',narrow?'narrow':'desktop',offline?'offline':'model')
}
