import assert from 'node:assert/strict'
import test from 'node:test'
import {planResult as plan} from '../packages/dsh-desktop-workbenches/studio/operations.js'
import {initialEvents} from '../packages/dsh-desktop-workbenches/studio/session.mjs'
import {catalog,clean,frameSource,designReply,studioModel,studioOptions,nativeDesign,drafting} from '../packages/dsh-desktop-workbenches/studio/model.mjs'
import {recipes} from '../packages/dsh-desktop-workbenches/studio/catalog.mjs'

test('Studio imports only visible exchanges in order, with no permissions or previous identifiers',()=>{
  const model={provider:'test',model:'chat',reasoningEffort:'high'}
  const seed=initialEvents('  报名表  ',[{q:'做个表',a:'要登记谁？',type:'tool/result',permission:'unsafe'},
    {q:'记录来宾',a:'做好了',rows:['不属于对话的内容']}],model)
  assert.deepEqual(seed.map(e=>e.seq),Array.from(seed.keys()))
  assert.deepEqual(seed.map(e=>e.type),[...Array(2).fill(['turn/start','step/start','user/message',
    'assistant/message','step/end','turn/end']).flat(),'session/title','model/selection'])
  assert.deepEqual(seed.filter(e=>e.type==='turn/end').map(e=>e.data.turn),[1,2])
  assert.equal(seed[2].data.content[0].text,'做个表')
  assert.equal(seed[9].data.message.content[0].text,'做好了')
  assert.equal(seed.at(-2).data.title,'制作 · 报名表')
  assert.deepEqual(seed.at(-1).data,model)
  assert.doesNotMatch(JSON.stringify(seed),/unsafe|不属于对话的内容|tool\/result/)
  for(const invalid of [[],[{q:'',a:'test'}],[{q:{type:'tool'},a:'test'}],[{q:'test',a:'x'.repeat(4001)}]])
    assert.throws(()=>initialEvents('报名表',invalid))
})

test('Studio model picker validates routes, keeps the host default and exposes only display metadata',async()=>{
  const base={provider:'a',model:'chat',reasoningEffort:'high'}
  let available=true
  const chat={id:'chat',name:'Chat',inputModalities:['text'],reasoning:{efforts:[{id:'high',name:'High'}]}}
  const image={id:'other',inputModalities:['image']}
  const host={agentDefaultModel:{currentSelection:()=>base},llm:{
    listProviders:()=>[{id:'a',name:'Company'},{id:'offline'}],
    listModels:async p=>{if(p==='offline')throw Error('Offline');return [{...chat,internal:'private'},image]},
    isModelInCatalog:(p,m)=>available&&p==='a'&&['chat','other'].includes(m),
    resolveModelInfo:(p,m)=>m==='chat'?chat:image
  }}
  const data=await studioOptions(host,null)
  assert(data.partial)
  assert.deepEqual(data.models,[{provider:'a',group:'Company',model:'chat',name:'Chat'}])
  assert.equal(data.defaultName,'Chat')
  assert.deepEqual(data.current.selection,base)
  for(const choice of [{...base,reasoningEffort:'low'},{...base,model:'other'},{...base,provider:'unknown'}]){
    assert.equal(await studioModel(host,choice),null)
  }
  assert.equal(base.reasoningEffort,'high')
  available=false
  assert.equal(await studioModel(host,base),null)
})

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
test('Workshop replies separate questions and trial proposals from saved designs',()=>{
  const ask=designReply({kind:'ask',question:' 管什么？ ',choices:['来宾','来宾','分工','预算','排期'],spec:stock})
  assert.deepEqual(ask,{kind:'ask',question:'管什么？',choices:['来宾','分工','预算']})
  assert.deepEqual(designReply({unsupported:'需外部服务'}),{kind:'answer',text:'需外部服务'})
  const first=designReply({spec:{...stock,rows:[{title:'不应自带'}]},suggest:'记录单价'})
  assert.equal(first.kind,'draft')
  assert.equal(first.suggest,'记录单价')
  assert.equal(first.spec.rows,undefined)
  assert.equal(designReply({spec:stock},stock).kind,'answer')
  const trial={kind:'trial',rows:[{title:'墨水',amount:5}]}
  assert.throws(()=>designReply(trial,null))
  assert.throws(()=>designReply({...trial,rows:[{},{}]},stock))
  const draft=drafting({...stock,rows:[{title:'隐藏的正式数据'}],trial:[{title:'隐藏的试填数据'}]})
  assert.doesNotMatch(draft.hint,/隐藏的/)
  assert.equal(nativeDesign(trial,draft.spec).row.values.amount,5)
  assert.throws(()=>nativeDesign({kind:'trial',rows:[{title:'无效库存',amount:-1}]},draft.spec))
  const proposed=designReply(trial,stock)
  assert.equal(plan(stock,original,{...proposed,kind:'create'}).next.length,3)
  assert.equal(original.length,2)
})
