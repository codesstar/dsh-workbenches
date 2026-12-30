import assert from 'node:assert/strict'
export async function normal({p,wait,snap},anchor='.vsLink'){
  const l=s=>p.locator(s)
  const tap=async s=>{await l(s).filter({visible:true}).last().click();await wait(260)}
  // The macOS shell offers a separate opener. The Windows title bar
  // keeps the existing toggle available when its sidebar is collapsed.
  const sidebar=async()=>{
    const home=l('.dshWbWorkbenchHome').first()
    if(await home.isVisible())return
    const reveal=l('html[data-windows-titlebar] [data-sidebar-toggle], html:not([data-windows-titlebar]) [data-sidebar-opener]').filter({visible:true}).first()
    try{
      await reveal.or(home.filter({visible:true})).first().waitFor()
      if(!await home.isVisible())await reveal.click()
      await home.waitFor()
      await wait(270)
    }catch(error){
      console.log('sidebar controls',await p.evaluate(()=>({
        windows:document.documentElement.hasAttribute('data-windows-titlebar'),
        controls:[...document.querySelectorAll('[data-sidebar-opener],[data-sidebar-toggle]')].map(el=>[el.hasAttribute('data-sidebar-toggle')?'toggle':'opener',el.offsetWidth,el.offsetHeight])
      })))
      throw error
    }
  }
  await p.emulateMedia({colorScheme:'dark'})
  await l(anchor).first().waitFor({timeout:10000})
  const send=async text=>{
    const chat=l('[data-composer-input]').filter({visible:true}).first()
    await chat.focus();await p.keyboard.insertText(text);await chat.press('Enter')
  }
  const answer=async (prompt,status='saved',ms=100000)=>{
    const n=await l('.smReceipt').count()
    await send(prompt)
    const latest=l('.smReceipt').nth(n)
    await latest.waitFor({timeout:ms})
    await wait(850)
    assert.equal(await latest.getAttribute('data-status'),status,await latest.innerText())
    return latest
  }
  const ledger=()=>p.evaluate(()=>new Promise((resolve,reject)=>{
    const req=indexedDB.open('qingfa-1')
    req.onsuccess=()=>{
      const db=req.result
      const store=db.transaction('store').objectStore('store')
      const docs=store.get('session'),items=store.getAll(IDBKeyRange.bound('dsh.receipt:','dsh.receipt:\uffff'))
      items.onsuccess=()=>{resolve({docs:docs.result?.docs.map(d=>({title:d.base.title,text:d.base.text,id:d.id,kind:d.type}))||[],items:items.result});db.close()}
    }
    req.onerror=()=>reject(req.error)
  }))
  const q=p.frameLocator('.vQingfa iframe')
  const resize=async(width,height)=>{
    const client=await p.context().newCDPSession(p)
    await client.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})
    await wait(400)
  }
  return {l,tap,send,answer,ledger,q,resize,sidebar}
}
