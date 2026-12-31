// Run a bounded, validated plan against one installed workbench. Never evaluate text as code.
export function planResult(spec,rows,plan,last,question){
 const fail=s=>{throw new Error(s)}
 const validate=condition=>{if(!condition)fail('这次操作和当前字段不匹配，没有修改记录。请补充名称、字段和目标值。')}
 const label=x=>x===false?'否':x===true?'是':String(x??'').trim()||'未填写'
 const key=id=>{const f=spec.fields.find(f=>f.id===id);validate(!!f);return f}
 const value=(row,f)=>f.id==='title'?row.title:row.values?.[f.id]??(f.type==='check'?false:'')
 const scalar=(x,f)=>{
   validate(['boolean','number','string'].includes(typeof x))
   if(f.type==='number'){
    validate(typeof x!=='boolean'&&String(x).trim()!==''&&Number.isFinite(Number(x))&&Math.abs(Number(x))<=1e12)
    return Number(x)
   }
   if(f.type==='check'){validate(typeof x==='boolean');return x}
   validate(typeof x==='string'&&x.trim().length<=(f.id==='title'?58:f.type==='memo'?500:150))
   if(f.type==='select'&&!f.options.includes(x))fail('「'+f.label+'」请选择 '+f.options.join('、')+'。')
   if(f.id==='title'&&!x.trim())fail('请告诉我'+f.label+'。')
   if(f.type==='date'&&x!=='')validate(/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().startsWith(x))
   return x.trim()
 }
 const short=s=>String(s).slice(0,800)
 const num=x=>Number(x).toLocaleString('zh-CN',{maximumFractionDigits:5})
 const print=(f,v)=>v!==''&&f.type==='number'?num(v)+(f.unit||''):label(v)
 const isObj=x=>x&&typeof x==='object'&&!Array.isArray(x)
 const describe=row=>spec.fields.map(f=>f.label+' '+print(f,value(row,f))).join('，')
 const {kind}=plan
 if(kind==='answer'){
   validate(typeof plan.text==='string'&&!!plan.text.trim())
   return {summary:short(plan.text)}
 }
 const change=(old,values,delta={})=>{
   validate(isObj(values)&&isObj(delta))
   let next=old?{...old.values,title:old.title}:Object.fromEntries(spec.fields.map(f=>[f.id,f.type==='select'?f.options[0]:f.type==='check'?false:'']))
   for(const [id,x] of Object.entries(values))next[id]=scalar(x,key(id))
   for(const [id,x] of Object.entries(delta)){
     const f=key(id)
     validate(old&&f.type==='number'&&!Object.hasOwn(values,id)&&typeof x==='number'&&Number.isFinite(x)&&next[id]!==''&&next[id]!==undefined)
     next[id]=scalar(Number((Number(next[id])+x).toFixed(5)),f)
   }
   if(!next.title)fail('请先告诉我'+key('title').label+'。')
   for(const f of spec.fields)if(f.type==='number'&&(Object.hasOwn(delta,f.id)||Object.hasOwn(values,f.id))&&next[f.id]<(f.min??-1e12))fail(f.label+'不能小于 '+f.min+'，未修改。')
   return {...old,group:old?.group||0,title:next.title,values:next}
 }
 if(kind==='create'){
   validate(Array.isArray(plan.rows)&&plan.rows.length>0&&plan.rows.length<=8)
   const start=Math.max(0,...rows.map(r=>r.id))+1
   const add=plan.rows.map((raw,i)=>({...change(null,raw),id:start+i}))
   const duplicate=add.some((row,i)=>[...rows,...add.slice(0,i)].some(r=>r.title===row.title))
   return {heading:'新增 '+add.length+' 条'+spec.noun,detail:(duplicate?'已有同名记录，仍将另建一条。\n':'')+add.map(r=>describe(r)).join('\n'),button:'确认新增',next:[...add,...rows],target:add.length===1?start:null}
 }
 validate(['query','action','update','delete'].includes(kind))
 const clauses=plan.where??[]
 validate(Array.isArray(clauses)&&clauses.length<=12)
 const test=clauses.map(q=>{
   validate(isObj(q))
   const f=key(q.field),op=q.op
   validate(['eq','contains','gt','lt','gte','lte','empty','notempty','neq'].includes(op))
   if(op==='empty'||op==='notempty')return r=>(value(r,f)==='')===(op==='empty')
   const y=scalar(q.value,f)
   if(op==='contains')validate(typeof y==='string'&&!!y)
   if(['gt','lt','gte','lte'].includes(op))validate(['number','date'].includes(f.type))
   return r=>{
    const x=value(r,f)
    if(op==='eq'||op==='neq')return (String(x).toLowerCase()===String(y).toLowerCase())===(op==='eq')
    if(op==='contains')return String(x).toLowerCase().includes(y.toLowerCase())
    if(x==='')return false
    return op==='gt'?x>y:op==='lt'?x<y:op==='gte'?x>=y:x<=y
   }
 })
 if(plan.ref)validate(plan.ref==='last'&&Number.isInteger(last))
 const matches=rows.filter(row=>(!plan.ref||last===row.id)&&test.every(fn=>fn(row)))
 if(!matches.length)return {summary:rows.length?'没有找到符合条件的'+spec.noun+'。请核对名称或筛选条件。':'还没有'+spec.noun+'。你可以直接告诉我要新增的内容。',target:null}
 const first=matches[0],target=matches.length===1?first.id:null
 if(kind==='query'){
  const op=plan.metric||'list'
  validate(['list','count','sum','avg','max','min'].includes(op))
  const stat=list=>{
    if(op==='count'||op==='list')return list.length+' 条'
    const f=key(plan.field);validate(f.type==='number')
    const valid=list.filter(x=>value(x,f)!==''&&Number.isFinite(Number(value(x,f))))
    if(!valid.length)return '没有填写'+f.label
    const sum=valid.reduce((n,r)=>n+Number(value(r,f)),0)
    if(op==='avg'||op==='sum')return f.label+(op==='avg'?'平均 ':'合计 ')+num(op==='avg'?sum/valid.length:sum)+(f.unit||'')
    const best=valid.reduce((a,r)=>(op==='max'?value(a,f)>value(r,f):value(a,f)<value(r,f))?a:r)
    return best.title+'的'+f.label+(op==='max'?'最高':'最低')+'，为 '+print(f,value(best,f))
  }
  let result='找到 '+matches.length+' 条'+spec.noun+'。'
  if(plan.groupBy){
    const group=key(plan.groupBy),map=new Map()
    for(const row of matches){const s=label(value(row,group));if(!map.has(s))map.set(s,[]);map.get(s).push(row)}
    result+='\n'+[...map].slice(0,18).map(([s,list])=>s+'　'+stat(list)).join('\n')
  }else if(op==='list'){
    if(plan.field){const f=key(plan.field);matches.sort((a,b)=>String(value(a,f)).localeCompare(String(value(b,f)),'zh-CN',{numeric:true})*(plan.desc?-1:1))}
    result+='\n'+matches.slice(0,6).map(r=>describe(r)).join('\n')+(matches.length>6?'\n先列出前 6 条。':'')
  }else if(op!=='count')result+=stat(matches)+'。'
  return {summary:short(result),target}
 }
 if(!test.length&&!plan.ref)fail('请指定具体要处理的'+spec.noun+'名称。')
 if(matches.length!==1)fail('找到 '+matches.length+' 条符合条件的记录。请补充名称或其他条件，一次只修改一条。')
 if(kind==='delete'){
   if(!/删|移除|去掉|delete|remove/i.test(question))fail('删除需要明确指定要删除的记录。')
   return {heading:'删除「'+first.title+'」？',detail:describe(first)+'\n删除后无法恢复。',button:'确认删除',danger:true,next:rows.filter(r=>r!==first),target:null}
 }
 let updated
 if(kind==='action'){
   const a=spec.actions[plan.index]
   validate(Number.isInteger(plan.index)&&!!a)
   const f=key(a.field),x=value(first,f)
   if(a.op==='add')updated=change(first,{},{[f.id]:a.value})
   else{
    const v=a.op==='next'?f.options[Math.min(f.options.indexOf(x)+1,f.options.length-1)]:a.op==='toggle'?!x:a.op==='today'?new Date().toLocaleDateString('sv-SE'):a.value
    updated=change(first,{[f.id]:v})
   }
 }else updated=change(first,plan.values||{},plan.delta)
 const diffs=spec.fields.filter(f=>value(first,f)!==value(updated,f)).map(f=>f.label+'　'+print(f,value(first,f))+' → '+print(f,value(updated,f)))
 if(!diffs.length)return {summary:'「'+first.title+'」已经是这个状态，无需更改。',target}
 return {heading:'修改「'+first.title+'」',detail:diffs.join('\n'),button:'确认修改',next:rows.map(r=>r===first?updated:r),target}
}
