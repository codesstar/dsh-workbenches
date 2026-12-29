import {open} from './common.mjs'
import assert from 'node:assert/strict'
import {calls} from './stream.mjs'
export async function check(t){
 const {p,wait,snap}=t
 const {l,tap,send,chat}=await open(t)
 const disabled='[data-duo="local:dsh-mind-workbench"]'
 const latest=()=>calls.filter(b=>b.stream&&JSON.stringify(b.input).includes('本轮候选')).at(-1)
 const waitFor=async(msg,answer)=>{
   await send(msg)
   await p.waitForFunction(([s,a])=>document.body.innerText.split(s).at(-1).includes(a),[msg,answer],{timeout:15000})
   await wait(800)
 }
 await l(disabled).hover();await tap(disabled+' .bwMore')
 await p.getByText('停用',{exact:true}).filter({visible:true}).last().click()
 await wait(500)
 assert.equal(await l('.bwUse.open').count(),3)
 await chat()
 await waitFor('检查正文','正常答复保留。')
 await snap('协议过滤')
 assert.doesNotMatch(await l('body').innerText(),/to=(?:bash|container|job_output|send_message)|job_id|pwd/)
 assert.deepEqual(latest().tools.map(t=>t.name),['workbench'])
 await waitFor('测试禁用','本轮检查完毕。')
 const input=JSON.stringify(latest().input)
 console.log('matched',latest().input.map(i=>[i.type,i.role,JSON.stringify(i).split('本轮候选，按意图选用').length-1]).filter(r=>r[2]))
 console.log('projection copies',input.split('本轮候选，按意图选用').length-1)
 assert.equal(input.split('本轮候选，按意图选用').length-1,1)
 assert.match(input,/未提供该操作/)
 assert.doesNotMatch(input,/to=bash|to=container|to=send_message|to=job_output|job_id|\\?"cmd\\?":\\?"pwd/)
 await waitFor('测试搜索','本轮检查完毕。')
 const turn=latest()
 const result=turn.input.findLast(x=>x.type==='function_call_output')
 assert.doesNotMatch(JSON.stringify(result),/dsh-mind-workbench/)
 assert.equal(await l('[data-ext]').count(),0)
 assert.equal(await p.evaluate(()=>localStorage.getItem('dsh.extension.v1:local:lime-room')),null)
 console.log('PASS disabled app / no stale catalog / only one tool / text & replay')
}
