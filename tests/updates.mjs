import assert from 'node:assert/strict'
import {normal} from './normal.mjs'
export async function check(t){
  const {p,snap,wait}=t
  const {tap,l,resize}=await normal(t,'.dshWbWorkbenchHome')
  if(!await l('.bwDirectory').isVisible())await tap('.dshWbWorkbenchHome')
  await l('.bwDirectory').waitFor()
  assert.equal(await l('.bwRow .bwUse.open').count(),4)
  const ui=l('dialog.wbUpd[open]')
  p.setDefaultTimeout(8500)
  for(const width of [1340,428]){
    await resize(width,800)
    await l('dialog.wbUpd').waitFor({state:'attached'})
    await wait(450)
    await tap('.wbCheck')
    await ui.waitFor()
    const native=!!process.env.DSH_TEST_DESKTOP
    await ui.locator('details').waitFor({state:'attached',timeout:42000})
    if(native)assert.equal(await ui.locator('[data-update=local]').count(),0)
    if(!await ui.locator('details').evaluate(e=>e.open))await ui.locator('summary').click()
    assert.ok(await ui.locator('[data-update=subscribe]').isVisible())
    if(native)assert.ok(await ui.locator('details [data-update=download]').isVisible())
    assert.doesNotMatch(await ui.innerText(),/^0$/m)
    await wait(280)
    assert.ok(await ui.evaluate(e=>e.scrollWidth<=e.clientWidth+1&&e.getBoundingClientRect().left>=0&&e.getBoundingClientRect().right<=innerWidth))
    assert.ok(await l('.wbCheck').evaluate(e=>e.getBoundingClientRect().right<=innerWidth))
    await snap('更新-'+width)
    await p.keyboard.press('Escape')
    await ui.waitFor({state:'hidden'})
  }
  console.log('PASS update panel, public channel, desktop, 428px',process.env.DSH_TEST_DESKTOP?'native bundle':'manual ZIP')
}
