import {open} from './common.mjs'
import {calls} from './stream.mjs'
import assert from 'node:assert/strict'
export async function check(t){
  const {p,snap,wait}=t
  const {tap,send,l}=await open(t)
  const live=process.env.DSH_SAMPLE_MODEL==='1'
  const f=p.frameLocator('.studioFrame:visible')
  const el=s=>f.locator(s).filter({visible:true}).first()
  await tap('.studioCreate')
  await el('[data-act="mode:ai"]').click()
  await el('#idea').fill('帮我做一个「用书登记」表格，只记录书名和作者。每条叫图书。')
  await snap('01-描述')
  await el('#compose button[type=submit]').click()
  const see=async (css,timeout=live?115000:14000)=>{
    try{await el(css).waitFor({timeout})}catch(e){
      console.log('studio UI',(await el('#root').innerText()).slice(-230))
      if(!live)console.log('fixture count',calls.length,calls.map(c=>JSON.stringify(c).includes('studio-live-1.manage')))
      throw e
    }
  }
  await see('.page')
  assert.match(await el('.page').innerText(),/书名/)
  await snap('02-生成')
  if(live){
    await el('#request').fill('请再加一个借阅日期，用日期字段，保留原来的内容。')
    await el('#modify button[type=submit]').click()
    await f.locator('th').filter({hasText:'日期'}).first().waitFor({timeout:116000})
    await snap('03-修改')
    await el('[data-act=undo]').click()
    await f.locator('th').filter({hasText:'日期'}).first().waitFor({state:'hidden'})
  }
  await el('[data-act=install]').click()
  await el('#dialogForm button[type=submit]').click()
  await see('[data-act=resume]')
  assert.equal(await f.locator('tbody tr').count(),0)
  await wait(520)
  await tap('.vBubble:visible,.vgResume:visible')
  const ask=async()=>{
    await send('请在当前工作台新增一条记录，书名是《山谷的回声》，只填书名，不要添加书名号。')
    await see('#sheet[open]')
    assert.equal(await f.locator('tbody tr').count(),0)
    assert.match(await el('#sheet').innerText(),/山谷的回声/)
  }
  await ask()
  await snap('04-确认')
  if(!live){
    await el('#sheet [data-act=cancel]').click()
    await p.waitForFunction(()=>document.body.innerText.includes('本轮检查完毕'),undefined,{timeout:14000})
    await wait(850)
    await ask()
  }
  await el('#dialogForm button[type=submit]').click()
  await see('tbody tr')
  assert.match(await el('tbody').innerText(),/山谷的回声/)
  await p.waitForFunction(()=>document.body.innerText.includes('已完成，用时'),undefined,{timeout:80000})
  await wait(950)
  await snap('05-写入')
  console.log('PASS generated design, installation and confirmed native chat write',live?'configured model':'fixture')
}
