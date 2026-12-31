import assert from 'node:assert/strict'
import test from 'node:test'
import {createDelivery} from '../packages/dsh-desktop-workbenches/delivery.mjs'

const capture={app:'dsh-feedback-inbox',action:'capture',mode:'confirm'}
const counts={...capture,action:'counts',mode:'read'}
const create={app:'dsh-qingfa',action:'create',mode:'create'}
const signal=new AbortController().signal

test('同一步发来两次反馈操作，按顺序分别应答，错误或重复应答不会串到下一次',async t=>{
  let closed=0
  const job=createDelivery(()=>closed++)
  t.after(()=>job.close())
  const waiting=job.receive({})
  const one=job.submit(counts,signal),two=job.submit(capture,signal)
  assert.deepEqual(await waiting,{step:1,call:counts})
  assert.deepEqual(await job.receive({}),{done:true})
  assert.deepEqual(await job.receive({step:2,result:'错序'}),{done:true})
  assert.deepEqual(await job.receive({step:1,result:'共三条'}),{done:false})
  assert.equal(await one,'共三条')
  assert.deepEqual(await job.receive({}),{step:2,call:capture})
  await job.receive({step:1,result:'重复'})
  await job.receive({step:2,result:'待确认'})
  assert.equal(await two,'待确认')
  const next=job.receive({})
  job.close()
  assert.deepEqual(await next,{done:true})
  assert.equal(closed,1)
})

test('同轮不能跨台或追加直接写入，原有单次操作仍自动结束',async t=>{
  const job=createDelivery(()=>{})
  t.after(()=>job.close())
  const a=job.submit(counts,signal)
  assert.equal(job.feedbackOnly,true)
  for(const v of [create,{...capture,mode:'create'},{...capture,action:'retitle'},{suggestions:[]}]){
    assert.match(await job.submit(v,signal),/不能切换/)
  }
  await job.receive({})
  await job.receive({step:1,result:'状态'})
  assert.equal(await a,'状态')
  const single=createDelivery(()=>{})
  t.after(()=>single.close())
  const b=single.submit(create,signal)
  assert.match(await single.submit(create,signal),/不能切换/)
  await single.receive({})
  assert.deepEqual(await single.receive({step:1,result:'已存'}),{done:true})
  assert.equal(await b,'已存')
  assert.equal(single.closed,true)
  assert.match(await single.submit(counts,signal),/已结束/)
})

test('操作中止和超时会清除队列，晚到的回执失效',async()=>{
  for(const abort of [true,false]){
    const ctrl=new AbortController(),job=createDelivery(()=>{},{timeout:25})
    const a=job.submit(capture,ctrl.signal),b=job.submit(capture,signal)
    await job.receive({})
    if(abort)ctrl.abort()
    const [first,second]=await Promise.all([a,b])
    assert.match(first,abort?/中止/:/未及时/)
    assert.equal(first,second)
    assert.deepEqual(await job.receive({step:1,result:'晚到'}),{done:true})
    assert.equal(job.closed,true)
  }
})

test('单轮反馈请求有明确上限',async t=>{
  const job=createDelivery(()=>{})
  t.after(()=>job.close())
  for(let n=1;n<=12;n++){
    const a=job.submit(capture,signal)
    const {step}=await job.receive({})
    assert.equal(step,n)
    await job.receive({step,result:String(n)})
    assert.equal(await a,String(n))
  }
  assert.match(await job.submit(capture,signal),/上限/)
})
