import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'
import {catalog,clean,frameSource} from '../packages/dsh-desktop-workbenches/studio/model.mjs'
import {recipes} from '../packages/dsh-desktop-workbenches/studio/catalog.mjs'

const plan=vm.runInNewContext(readFileSync(new URL('../packages/dsh-desktop-workbenches/studio/operations.js',import.meta.url),'utf8')+'\nplanResult')
const stock=clean({name:'库存',noun:'商品',layout:'table',fields:[
  {id:'title',label:'商品'},{id:'amount',label:'库存',min:0,type:'number'},
  {id:'stage',label:'进度',type:'select',options:['待办','已完成']},{id:'due',label:'交期',type:'date'}
],actions:[{field:'amount',label:'出库',op:'add',value:-1},{field:'stage',label:'完成',op:'next'}]})
const original=plan(stock,[],{kind:'create',rows:[{title:'毛笔',amount:1},{title:'墨水',amount:10}]}).next
const first=[{field:'title',op:'eq',value:'毛笔'}]
test('All eleven real tools start empty and preserve declared fields, actions and metrics',()=>{
  assert.equal(catalog.length,11)
  for(const [i,{spec}] of catalog.entries()){
    const raw=recipes[i].spec
    assert.equal(spec.fields.length,raw.fields.length)
    assert.equal(spec.metrics.length,raw.metrics.length)
    assert.equal(spec.actions.length,raw.actions.length)
    assert.equal(spec.layout,raw.layout)
    assert.ok(!('rows' in spec))
    const result=plan(spec,[],{kind:'create',rows:[{title:'一条记录'}]})
    assert.equal(result.next.length,1)
    if(spec.layout==='board')assert.ok(result.next[0].values[spec.group])
    for(const [index] of spec.actions.entries())assert.ok(plan(spec,result.next,{kind:'action',index,ref:'last'},result.next[0].id).next)
  }
})
test('Ignore unsupported executable fields, suspect IDs, unknown operations and color injection',()=>{
  const sanitized=clean({...stock,color:'red;background:url(unknown)',html:'bad',fields:[...stock.fields,{id:'constructor',label:'bad'}],actions:[{field:'amount',label:'执行',op:'script'}]})
  assert.equal(sanitized.fields.length,stock.fields.length)
  assert.equal(sanitized.color,'#345de9')
  assert.equal(sanitized.actions.length,0)
  assert.equal(sanitized.html,undefined)
  assert.throws(()=>clean({name:'缺少主列',fields:[{id:'missing'}]}))
  const html=frameSource()
  assert.ok(html.includes("default-src 'none'")&&html.includes("form-action 'none'"))
  assert.doesNotMatch(html,/eval\(|new Function\(|<script src|allow-same-origin/)
})
test('Plans are proposed without modifying rows, support follow ups and enforce field types',()=>{
  const edited=plan(stock,original,{kind:'action',index:0,where:first})
  assert.equal(edited.next[0].values.amount,0)
  assert.equal(original[0].values.amount,1)
  assert.throws(()=>plan(stock,edited.next,{kind:'action',index:0,where:first}))
  assert.equal(plan(stock,original,{kind:'action',index:1,ref:'last'},1).next[0].values.stage,'已完成')
  for(const change of [{amount:-1},{due:'2026-02-30'},{stage:'错误选项'},{unknown:true}]){
    assert.throws(()=>plan(stock,original,{kind:'update',values:change,where:first}))
  }
  assert.throws(()=>plan(stock,original,{kind:'create',rows:Array(9).fill({title:'太多'})}))
})
test('Queries use actual values and filters, ambiguous targets and implicit deletes cannot write',()=>{
  const total=plan(stock,original,{kind:'query',field:'amount',metric:'sum'})
  assert.match(total.summary,/11/)
  assert.ok(!total.next)
  assert.equal(plan(stock,original,{kind:'query',where:first}).target,1)
  assert.throws(()=>plan(stock,original,{kind:'update',where:[],values:{amount:2}}))
  assert.throws(()=>plan(stock,original,{kind:'update',where:[{field:'amount',op:'gt',value:0}],values:{amount:9}}))
  assert.throws(()=>plan(stock,original,{kind:'delete',where:first},null,'看看库存'))
  assert.equal(plan(stock,original,{kind:'delete',where:first},null,'删除毛笔').next.length,1)
  assert.equal(original.length,2)
})
