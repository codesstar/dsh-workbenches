import {open} from './common.mjs'
import assert from 'node:assert/strict'
export async function check(t){
 const {p,snap,wait}=t,{l,tap}=await open(t)
 const installed=l('.bwRow .bwUse.open')
 assert.equal(await installed.count(),4)
 await snap('工作台')
 await p.getByText('新会话',{exact:true}).filter({visible:true}).first().click()
 await l('[class*="_heroWorkspaceRow"]').first().waitFor()
 await wait(750)
 assert.doesNotMatch(await l('body').innerText(),/HTTP 404|transport failure|undefined/)
 await snap('普通会话')
 console.log('new session ready')
}
