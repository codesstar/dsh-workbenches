import assert from 'node:assert/strict'
import {open} from './common.mjs'
export async function check(t){
 const {p,snap,wait}=t
 const {l}=await open(t)
 assert.equal(await l('.bwRow .bwUse.open').count(),4)
 const click=async label=>{await p.getByText(label,{exact:true}).filter({visible:true}).first().click();await wait(500)}
 await click('新会话')
 await p.getByText('请选择模型',{exact:true}).first().waitFor()
 await click('设置')
 await snap('设置')
 await click('模型')
 await snap('模型')
 assert.doesNotMatch(await l('body').innerText(),/毕昇|BISHENG|gpt-6.3-astra/i)
 await click('添加模型提供商')
 await click('自定义模型 API')
 await snap('添加')
 await p.getByPlaceholder('acme-gateway').waitFor()
 await p.getByText('创建提供商',{exact:true}).waitFor()
 console.log('PASS first run without a provider, native model settings and custom API form')
}
