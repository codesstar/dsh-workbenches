import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {open} from './common.mjs'
import {calls} from './stream.mjs'

export async function check(t){
  const {p,wait,snap}=t
  const {l,send,chat,answer,q,ledger}=await open(t)
  const live=process.env.DSH_SAMPLE_MODEL==='1'
  const picture=(path,type)=>({type,base64:readFileSync(path).toString('base64')})
  const jpg=picture('packages/dsh-desktop-workbenches/mind/app/dist/img/classic3.jpg','image/jpeg')
  const png=picture('docs/switch.png','image/png')
  const other=live?picture('packages/dsh-desktop-workbenches/mind/app/dist/img/autumn.jpg','image/jpeg'):png
  const paste=async (...files)=>{
    const el=l('[data-composer-input]:visible').first()
    await el.focus()
    await el.evaluate((target,files)=>{
      const transfer=new DataTransfer()
      files.forEach(({type,base64},i)=>transfer.items.add(new File([Uint8Array.from(atob(base64),s=>s.charCodeAt(0))],
        'photo-'+i+(type==='image/jpeg'?'.jpg':'.png'),{type})))
      target.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:transfer}))
    },files)
    await wait(580)
  }
  const documents=()=>p.evaluate(()=>new Promise((resolve,reject)=>{
    const req=indexedDB.open('qingfa-1')
    req.onsuccess=()=>{
      const db=req.result
      const get=db.transaction('store').objectStore('store').get('session')
      get.onsuccess=()=>{resolve(get.result?.docs.filter(d=>!d.sample)||[]);db.close()}
      get.onerror=()=>reject(get.error)
    }
    req.onerror=()=>reject(req.error)
  }))
  const title='新时代的艺术审美'
  const article=async()=> (await documents()).find(d=>d.base.title===title)
  const verify=(d,files)=>{
    assert.equal(d.base.pics.length,files.length)
    for(const [i,file] of files.entries()){
      const pic=d.base.pics[i]
      assert.ok(pic.width>0&&pic.height>0)
      assert.ok(pic.src==='data:'+file.type+';base64,'+file.base64,'original file preserved')
      if(d.type==='article')assert.ok(d.base.text.includes('](images/'+pic.file+')'))
      else assert.ok(!d.base.text.includes('images/'))
    }
  }
  await chat()
  await paste(jpg)
  await snap('00-会话附件')
  const saved=await answer('帮我添加一个图片进去 添加一个新草稿 叫做 新时代的艺术审美','saved',live?105000:16000)
  await saved.locator('[data-pictures="1"]').waitFor({timeout:2500})
  await snap('01-会话新建图文')
  const first=await article()
  assert.equal(first.type,'article')
  verify(first,[jpg])
  assert.ok(!(await ledger()).items.some(r=>r.stamp?.includes('data:image/')))
  assert.doesNotMatch(await l('body').innerText(),/不支持自动插入|手动添加刚刚/)
  console.log('PASS attachment pasted in native chat, article receipt and original bytes')
  await paste(other)
  const pending=await answer('给轻发已有草稿《新时代的艺术审美》再添加这张图片','ask',live?105000:16000)
  verify(await article(),[jpg])
  await snap('04-原稿添加图片待确认')
  await pending.locator('[data-draft=choose]').click()
  await pending.locator('[data-draft=undo]').waitFor()
  verify(await article(),[jpg,other])
  assert.equal((await documents()).filter(d=>d.base.title===title).length,1)
  await pending.locator('[data-draft=undo]').click()
  await wait(380)
  verify(await article(),[jpg])
  assert.equal((await article()).id,first.id)
  console.log('PASS add to named draft only after confirmation, no duplicate, undo')
  if(!live){
    await paste(jpg,png)
    const idea=await answer('把这两张图片放到新的轻发短帖草稿「秋日随笔」里','saved',16000)
    await idea.locator('[data-pictures="2"]').waitFor()
    verify((await documents()).find(d=>d.base.title==='秋日随笔'),[jpg,png])
    await paste(jpg)
    await answer('这张图片只作参考，不要插图。帮我在轻发新建草稿「纯文字小记」','saved',16000)
    verify((await documents()).find(d=>d.base.title==='纯文字小记'),[])
    const count=(await documents()).length
    await send('轻发添加图片到新草稿「缺图测试」')
    await p.getByText('本轮检查完毕。',{exact:true}).last().waitFor()
    await wait(1400)
    const results=calls.flatMap(c=>c.input||[]).filter(i=>i.type==='function_call_output').map(i=>JSON.stringify(i.output)).join(' ')
    assert.match(results,/未收到本条消息的图片/)
    assert.doesNotMatch(results,/data:image|base64|photo-0|img-[a-f0-9]{8}/)
    assert.equal((await documents()).length,count)
    console.log('PASS multi-photo short post, reference only, absent file, result privacy')
  }
  await saved.locator('[data-draft=show]').click()
  const image=q.locator('img:visible').filter({visible:true})
  const checkImage=async()=>{
    await image.first().waitFor({timeout:12000})
    await wait(1150)
    const rendered=await image.evaluateAll((items,{width,height})=>items.filter(i=>
      i.naturalWidth===width&&i.naturalHeight===height&&/^(data:image|blob:)/.test(i.src)).length,
      {width:first.base.pics[0].width,height:first.base.pics[0].height})
    assert.ok(rendered>=2,'image visible in the editor and platform preview')
    assert.equal(await l('.vQingfa iframe').evaluate(e=>e.contentWindow.dshLocalInbox.current),first.id)
    verify(await article(),[jpg])
  }
  await checkImage()
  await snap('02-打开图片草稿')
  await p.reload()
  await checkImage()
  await snap('03-重开仍有原图')
  console.log('PASS saved article rendered and reopened with original image')
}
