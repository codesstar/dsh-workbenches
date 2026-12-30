// Signed application UI inside the opaque-origin workbench frame.
// Created designs contain declarative data only. All text passes through esc.
const $=q=>document.querySelector(q)
const root=$('#root'),sheet=$('#sheet')
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const clone=x=>structuredClone(x)
const icons={
  plus:'M5 12h14M12 5v14', tick:'m5 12 4 4 10-10', close:'m6 6 12 12M6 18 18 6', next:'M4 12h16m-6-6 6 6-6 6',back:'M20 12H4m6-6-6 6 6 6',
  grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z', undo:'M3 11h11a6 6 0 0 1 0 12M9 5l-6 6 6 6',
  edit:'m4 16-1 5 5-1L21 7l-4-4zM14 6l4 4', table:'M3 4h18v16H3zM3 10h18M3 15h18M10 4v16',board:'M3 4h18v16H3zM9 4v16M15 4v16',
  cards:'M3 4h8v7H3zM14 4h7v7h-7zM3 14h8v6H3zM14 14h7v6h-7z',
  dock:'M3 4h18v16H3zM14 4v16', mini:'M5 12h14', down:'m6 9 6 6 6-6', folder:'M3 5h7l2 3h9v12H3z',
  full:'M4 10V4h6m4 0h6v6M4 14v6h6m4 0h6v-6', send:'M12 20V4m-7 7 7-7 7 7',
  spark:'M10 2Q11 11 19 12Q11 13 10 22Q9 13 1 12Q9 11 10 2ZM19 2v6m-3-3h6',
  fields:'M4 6h6m5 0h5M4 12h1m5 0h10M4 18h9m5 0h2M10 4v4M7 10v4M15 16v4',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6'
}
const icon=(k,n=16)=>`<svg width="${n}" height="${n}" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[k]}"/></svg>`
const button=(action,txt,klass='',symbol='',extra='')=>`<button type="button" data-act="${action}" class="${klass}" ${extra}>${symbol?icon(symbol):''}${esc(txt)}</button>`
const glyph=(a,i,label,extra='')=>button(a,'','icon',i,`title="${esc(label)}" aria-label="${esc(label)}" ${extra}`)
const option=(k,t,on)=>`<option value="${esc(k)}" ${on?'selected':''}>${esc(t)}</option>`
const types={text:'文字',memo:'长文本',number:'数字',date:'日期',select:'单选',check:'勾选'}
const layouts={table:'表格',board:'看板',cards:'卡片'}
const colors=['#345de9','#187557','#8053c3','#ad503b','#9c5a11','#3e586f']
let bus,db,doc,maker,folder='',model='',checked=false,mode='manual',idea='',requestText='',draft=null,full=false
let query='',filter='',side=false,assist='normal',pending=false,busy=false,modal='',question=null,origin=null
let counter=0,operation=null,target=null,confirmAction=null,lastMessage='',waiting=0,scrollY=0,scrollX=0,delay
const responses=new Map()
function toast(text){
  const msg=$('#message')
  msg.textContent=text
  clearTimeout(delay)
  delay=setTimeout(()=>msg.textContent='',4200)
}
function post(type,body={}){bus.postMessage({type,...body})}
function call(type,body={}){
  const key=++counter
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{responses.delete(key);reject(Error('连接超时，请重新打开工作台。'))},120000)
    responses.set(key,data=>{clearTimeout(timer);if(data?.error)reject(Error(data.error));else resolve(data)})
    post(type,{key,rev:db.rev,...body})
  })
}
function adopt(next){
  db=next;doc=next.project
  if(doc?.folder)folder=doc.folder
  else if(!folder)folder=db.folders[0]?.id||''
}
window.addEventListener('message',function init(e){
  if(e.source!==parent||e.data?.type!=='studio-init'||!e.ports[0])return
  window.removeEventListener('message',init)
  bus=e.ports[0];adopt(e.data)
  maker=db.role==='make';side=db.right
  bus.onmessage=event=>{
    const m=event.data
    if(m.type==='operate')return receive(m)
    if(m.type==='stopped'){operation=null;if(modal==='offer')dismiss();return}
    const done=responses.get(m.key)
    if(done){responses.delete(m.key);done(m.value)}
  }
  restore(db.view)
  if(maker)probe()
})
async function probe(){
  try{model=(await call('probe')).model||''}catch{model=''}
  if(!checked&&!idea&&!draft&&model&&!doc&&!db.view&&!root.contains(document.activeElement))mode='ai'
  checked=true
  if(!modal&&!pending&&!doc&&!root.contains(document.activeElement))render()
  else if($('#modelNote'))$('#modelNote').textContent=modelHint()
}
const modelHint=()=>model?'使用默认模型 '+model+'。只发送你的描述和设计，不发送表中记录。':'可直接手动搭建。使用 AI 前请在「设置 → 模型」选好默认模型。'
const rows=()=>maker?doc.trial||[]:doc.rows||[]
const changed=()=>JSON.stringify(doc.live)!==JSON.stringify(doc.spec)
function remember(){
  const stage=$('.surface')
  if(stage){scrollX=stage.scrollLeft;scrollY=stage.scrollTop}
  const field=$('#idea')
  if(field)idea=field.value
  if($('#request'))requestText=$('#request').value
}
// View state stays in memory for this window. Only saved rows enter the document.
function saveView(){
  if(!bus)return
  remember()
  const input=$('#name')?newDraftIfAny():null
  const row=modal==='row'?{rev:db.rev,id:question?.id,values:doc.spec.fields.map((f,i)=>{
    const el=$('#col'+i)
    return f.type==='check'?el.checked:el.value
  })}:null
  post('position',{id:doc?.id||'',view:{mode,query,filter,scrollX,scrollY,idea,requestText,input,row,assist,folder}})
}
function restore(view={}){
  mode=view.mode||'manual'
  idea=view.idea||'';requestText=view.requestText||'';draft=view.input||null
  query=view.query||'';filter=doc?.spec.fields.find(f=>f.id===doc.spec.group)?.options?.includes(view.filter)?view.filter:''
  scrollX=view.scrollX||0;scrollY=view.scrollY||0;assist=view.assist||'normal'
  if(!doc&&db.folders.some(w=>w.id===view.folder))folder=view.folder
  render()
  if(view.row&&doc&&view.row.rev===db.rev){
    editRow(rows().find(r=>r.id===view.row.id))
    view.row.values.forEach((v,i)=>{
      const el=$('#col'+i)
      if(el.type==='checkbox')el.checked=v
      else el.value=v
    })
  }
}
root.addEventListener('scroll',e=>{if(e.target.matches('.surface'))saveView()},true)
function reset(){
  idea=requestText=lastMessage=query=filter=''
  draft=null;full=false;assist='normal';scrollY=scrollX=0
}
function render(){
  const name=doc?.spec.name
  document.body.dataset.role=maker?'make':'use'
  document.body.classList.toggle('clean',full)
  document.body.classList.toggle('docked',maker&&side&&assist!=='mini'&&!!doc&&!full)
  root.innerHTML=`<header class="outer">
    ${maker?button('library','我的作品','plain','folder')+glyph('new','plus','新建工作台'):'<strong>'+esc(name)+'</strong>'}
    ${maker&&doc?'<span class="sep"></span><span class="path">'+esc(name)+'</span>':''}
    <span class="spacer"></span>
    ${maker&&doc?glyph('undo','undo','撤销上次设计',doc.past?.length?'':'disabled')+button('settings','改设计','sub','fields')+
      glyph('full','full','全屏试用')+button('install',doc.live&&db.projects.find(x=>x.id===doc.id)?.live?(changed()?'更新并试用':'打开作品'):'安装并试用','primary') :
      !maker&&doc.own?button('resume','继续制作','sub','edit'):''}
    ${maker&&!doc?button('directory','返回工作台','plain','back'):''}</header>
    ${doc?`<div class="workspace"><section class="surface">${surface()}</section>${maker&&!full?assistant():''}</div>`:welcome()}
    ${full?button('full','返回制作','return','back'):''}`
  if(doc){$('.surface').scrollTo(scrollX,scrollY);const log=$('.thread');if(log)log.scrollTop=log.scrollHeight}
  const focus=$('#idea')||$('#name')
  if(focus&&checked)focus.focus({preventScroll:true})
}
function introTabs(){
  return `<div class="tabs" aria-label="搭建方式">${[['manual','一步步搭建'],['ai','描述给 AI'],['recipe','从现成工具开始']].map(([k,v])=>button('mode:'+k,v,'','',`aria-pressed="${mode===k}"`)).join('')}</div>`
}
function welcome(){
  const folderMenu=`<label class="folders">${icon('folder')}制作会话保存在<select id="folder" aria-label="选择制作工作区">${db.folders.map(w=>option(w.id,w.name,folder===w.id)).join('')}</select></label>`
  let content
  if(mode==='manual'){
    content=`<form id="start" class="begin">
      <label>工作台叫什么？<input id="name" maxlength="22" required value="${esc(draft?.name)}" placeholder="比如，客户跟进表" autocomplete="off"></label>
      <label>一条记录代表什么？<input id="noun" maxlength="8" value="${esc(draft?.noun)}" placeholder="例如，客户（选填）" autocomplete="off"></label>
      <footer>${folderMenu}<button class="primary" type="submit">下一步，选要记的内容 ${icon('next')}</button></footer></form>`
  }else if(mode==='ai'){
    content=`<form id="compose" class="begin"><label>说说你平时怎么做这件事<textarea id="idea" maxlength="1600" rows="4" placeholder="比如，我想记住每个客户的跟进时间、负责人和金额，按签约进度分组。">${esc(idea)}</textarea></label>
      <div class="suggest">${['记录骑行','整理选题','管理库存'].map((v,i)=>button('example:'+i,v,'sub')).join('')}</div>
      <p id="modelNote">${esc(modelHint())}</p><footer>${folderMenu}${pending?button('stop','停止生成','sub'):'<button class="primary" type="submit">'+icon('spark')+'生成工作台</button>'}</footer></form>`
  }else{
    content=`<div class="recipes">${db.recipes.map((x,i)=>`<button data-act="recipe:${i}"><span>${icon(x.layout,20)}</span><strong>${esc(x.name)}</strong><small>${esc(x.subtitle)}</small></button>`).join('')}</div>${folderMenu}`
  }
  return `<div class="startScroll"><section class="start"><div class="insignia">${icon('grid',23)}</div>
    <h1>你想做个什么工作台？</h1>
    <p>从一件经常要做的事开始。先试着用，满意了再安装。</p>
    ${introTabs()}${content}${modelStatus()}${db.projects.length?`<div class="recent"><b>继续上次的制作</b>${[...db.projects].reverse().slice(0,3).map(p=>button('pick:'+p.id,p.name,'plain','edit')).join('')}</div>`:''}</section></div>`
}
function modelStatus(){return `<div id="result" class="status" role="status">${esc(pending?'正在整理字段和操作，完成后可以直接试用。':lastMessage)}</div>`}
function assistant(){
  const title=button('expand','制作助手','plain','spark','aria-expanded="'+(side&&assist!=='mini'||assist==='large')+'"')
  if(assist==='mini')return `<aside class="assistant mini">${title}</aside>`
  return `<aside class="assistant ${assist==='large'?'expanded':''}"><header>${title}<span class="spacer"></span>
    ${glyph('dock','dock',side?'改为悬浮':'固定到右侧')}${glyph('mini','mini','收起制作助手')}</header>
    <div class="thread">${(doc.chat||[]).map(turn=>`<div class="question">${esc(turn.q)}</div><p>${esc(turn.a)}</p>`).join('')}</div>
    <div class="prompt"><p>${doc.trial?.length?'试填已保存在草稿里。还想改哪里？':doc.live?'修改先保存在草稿，更新后才生效。':'点「新建'+esc(doc.spec.noun)+'」试填一条，看看还缺什么。'}</p>
    <div class="suggest">${button('field','加字段','sub','plus')}${button('settings','调整布局','sub','fields')}${doc.chat?.length?button('history','制作记录','sub'):''}</div>
    <form id="modify"><textarea id="request" aria-label="修改工作台" maxlength="1600" rows="2" placeholder="告诉 AI 想改哪里，比如加一个日期字段">${esc(requestText)}</textarea>
    ${pending?button('stop','停止','sub'):'<button class="round" aria-label="发送修改" type="submit">'+icon('send')+'</button>'}</form>
    ${modelStatus()}<small id="modelNote">${esc(modelHint())}</small></div></aside>`
}
function dialog(name,title,body,actions){
  remember();modal=name
  if(!sheet.open){origin=document.activeElement;post('modal',{open:true})}
  sheet.innerHTML=`<form id="dialogForm"><header><h2 id="dialogTitle">${esc(title)}</h2><div class="spacer"></div>${glyph('cancel','close','关闭')}</header>
    <section>${body}</section><p class="problem" role="alert"></p><footer>${actions}</footer></form>`
  if(!sheet.open)sheet.showModal()
  const first=sheet.querySelector('[data-focus]')||sheet.querySelector('input,textarea,select')||sheet.querySelector('button')
  first?.focus()
}
const submit=(name,klass='primary')=>`<button type="submit" class="${klass}">${esc(name)}</button>`
const cancel=(name='取消')=>button('cancel',name,'plain')
function dismiss(){
  if(!modal)return
  modal='';sheet.close();sheet.innerHTML='';origin?.focus({preventScroll:true});post('modal',{open:false})
}
function fail(message){
  if(modal)sheet.querySelector('.problem').textContent=message
  else if($('#result')){lastMessage=message;$('#result').textContent=message}
  else toast(message)
}
function newDraft(){
  const name=$('#name').value.trim(),noun=$('#noun').value.trim()||'记录'
  if(!name)throw Error('先给工作台起个名字，以后可以修改。')
  return {name,noun,subtitle:'',layout:'table',color:colors[0],group:'',fields:[{label:noun+'名称',type:'text',id:'title'},{label:'备注',type:'memo',id:'note'}],actions:[],metrics:[{label:'总条数',op:'count'}]}
}
function editDesign(next,add=false){
  draft=clone(next)
  if(add)addField()
  const body=`<p>${doc?'这里调整的是设计。安装版会在你点「更新并试用」后改变。':'每条记录占一行。留下需要的信息，之后随时可以加。'}</p>
    <div class="pair"><label>名称<input id="editName" required maxlength="22" value="${esc(draft.name)}"></label><label>单条记录叫<input id="editNoun" required maxlength="8" value="${esc(draft.noun)}"></label></div>
    <header class="subhead"><b>要记录的信息</b><span class="spacer"></span>${button('addField','加字段','plain','plus')}</header>
    <div id="fields"></div>
    <section class="suggest helpers"><small>常用</small>${[['owner','负责人'],['date','日期'],['stage','进度'],['amount','金额'],['done','完成']].map(([k,v])=>button('quick:'+k,v,'sub','plus')).join('')}</section>
    <b>希望怎样查看？</b><div id="layouts"></div><div class="palette">${colors.map(c=>button('color:'+c,'','swatch','',`style="--paint:${c}" aria-label="主题色 ${c}" aria-pressed="${c===draft.color}"`)).join('')}</div>`
  dialog('design',doc?'调整工作台':'选字段和布局',body,(doc?cancel():cancel('上一步'))+submit(doc?'保存设计':'开始试用'))
  drawFields()
  if(add)focusRow()
}
function focusRow(){const field=[...sheet.querySelectorAll('[data-label]')].at(-1);field.focus();field.select()}
function addField(key){
  if(draft.fields.length>=14)throw Error('一个工作台最多支持 14 个字段。')
  const presets={owner:['负责人','text'],stage:['进度','select'],date:['日期','date'],amount:['金额','number'],done:['完成','check']}
  if(key&&draft.fields.some(f=>f.id===key))return
  const [label,type]=presets[key]||['','text']
  draft.fields.push({id:key||'f'+crypto.randomUUID().replaceAll('-','').slice(0,10),label,type,...(type==='select'?{options:['待开始','进行中','已完成']}:{})})
}
function drawFields(){
  $('#fields').innerHTML=draft.fields.map((f,i)=>{
    const locked=f.id==='title'||doc?.live?.fields.some(o=>o.id===f.id)||doc?.trial?.some(r=>r.values?.[f.id]!=null&&r.values[f.id]!=='')
    return `<div class="field"><input aria-label="字段名称 ${i+1}" data-label="${i}" required maxlength="18" value="${esc(f.label)}" placeholder="字段名">
      <select aria-label="字段类型 ${i+1}" data-type="${i}" ${locked?'disabled':''}>${Object.entries(types).map(([k,t])=>option(k,t,k===f.type)).join('')}</select>
      ${locked?'<span class="locked" title="主字段或已在使用的字段">'+icon('tick')+'</span>':glyph('remove:'+i,'close','去掉字段')}
      ${f.type==='select'?`<input data-options="${i}" required aria-label="单选选项" maxlength="210" value="${esc(f.options.join('，'))}" placeholder="用逗号隔开选项">`:''}</div>`
  }).join('')
  for(const el of sheet.querySelectorAll('[data-act^="quick:"]')){
    const on=draft.fields.some(f=>f.id===el.dataset.act.slice(6))
    el.disabled=on;el.querySelector('svg').outerHTML=icon(on?'tick':'plus')
  }
  $('#layouts').innerHTML=Object.entries(layouts).map(([k,v])=>button('layout:'+k,v,'sub',k,`aria-pressed="${draft.layout===k}"`)).join('')
}
function collectFields(){
  draft.name=$('#editName').value.trim()
  draft.noun=$('#editNoun').value.trim()
  for(const [i,f] of draft.fields.entries()){
    f.label=$('[data-label="'+i+'"]').value.trim()
    f.type=$('[data-type="'+i+'"]').value
    if(f.type==='select')f.options=[...new Set(($('[data-options="'+i+'"]')?.value??'待开始，进行中，已完成').split(/[,，、]/).map(s=>s.trim()).filter(Boolean))]
    else delete f.options
  }
}
function finishDesign(){
  collectFields()
  const {fields}=draft
  if(!draft.name||!draft.noun||fields.length<2)throw Error('请填写名称和单条记录名，至少保留两个字段。')
  if(new Set(fields.map(x=>x.label)).size!==fields.length||fields.some(f=>!f.label))throw Error('每个字段都需要一个不同的名称。')
  if(fields.some(f=>f.options&&(f.options.length<2||f.options.length>12||f.options.some(v=>v.length>18))))throw Error('单选需要 2 到 12 个选项，每个不超过 18 个字。')
  const group=fields.find(f=>f.type==='select')
  if(draft.layout==='board'&&!group)throw Error('看板需要一个分组字段，点上面的「进度」即可添加。')
  draft.group=group?.id||''
  const has=(id,type)=>fields.some(f=>f.id===id&&(!type||f.type===type))
  const add=(id,op,caption)=>{if(!draft.metrics.some(m=>m.field===id)&&draft.metrics.length<4)draft.metrics.push({field:id,label:caption,op})}
  draft.metrics=draft.metrics.filter(m=>!m.field||has(m.field,['sum','avg','lt','gt'].includes(m.op)?'number':['today','overdue'].includes(m.op)?'date':undefined))
  draft.actions=draft.actions.filter(a=>has(a.field,({next:'select',set:'select',today:'date',toggle:'check',add:'number'})[a.op]))
  const amount=fields.find(f=>f.type==='number')
  if(amount)add(amount.id,'sum',amount.label+'合计')
  if(group&&!draft.actions.some(a=>a.field===group.id))draft.actions.push({field:group.id,op:'next',label:'推进'})
  if(has('done','check')&&!draft.actions.some(a=>a.field==='done'))draft.actions.push({field:'done',op:'toggle',label:'切换完成'})
  draft.subtitle=fields.slice(0,5).map(f=>f.label).join(' · ').slice(0,60)
  return saveDesign(draft,'手动设置字段与布局','已保存'+fields.length+'个字段，使用'+layouts[draft.layout]+'查看。')
}

function compatible(spec){
  for(const saved of [doc?.live,doc?.trial?.length&&doc.spec].filter(Boolean)){
    for(const f of saved.fields){
      const g=spec.fields.find(x=>x.id===f.id)
      if(saved!==doc.live&&f.id!=='title'&&!doc.trial.some(r=>r.values?.[f.id]!=null&&r.values[f.id]!==''))continue
      if(!g||f.type!==g.type||f.options?.some(o=>!g.options?.includes(o)))throw Error('「'+f.label+'」已在使用。请保留这个字段、类型和原有选项，避免丢失数据。')
    }
  }
}
async function saveDesign(spec,q,a,undo=false){
  compatible(spec)
  const past=[...(doc?.past||[])]
  if(undo)past.pop()
  else if(doc?.spec)past.push(doc.spec)
  const project={spec,trial:doc?.trial||[],folder,past,chat:[...(doc?.chat||[]),{q,a}]}
  adopt(await call('save',{project}))
  dismiss();reset();render();toast('设计已保存到「我的作品」')
}
async function generate(text){
  if(!text.trim())throw Error('说说你要记录什么，或选择一步步搭建。')
  if(!model&&checked)throw Error('还没设置默认模型。可以先点「'+(doc?'改设计':'一步步搭建')+'」，也可以到「设置 → 模型」添加服务。')
  if(pending)return
  const turn=++waiting
  pending=true;lastMessage='';render()
  try{
    const data=await call('design',{text})
    if(turn!==waiting)return
    pending=false
    if(!data.spec)throw Error('设计未通过检查。')
    await saveDesign(data.spec,text,[data.summary||'设计已更新。',data.limit].filter(Boolean).join(' '))
    if(data.limit)toast(data.limit)
  }catch(e){if(turn===waiting){pending=false;lastMessage=e.message;render()}}
}
function install(){
  const existing=!!doc.live,active=db.projects.find(p=>p.id===doc.id)?.live
  if(active&&!changed())return call('launch')
  const diffs=doc.spec.fields.filter(f=>!doc.live?.fields.some(g=>g.id===f.id))
  const body=`<div class="installTitle">${icon(doc.spec.layout,24)}<span>${esc(doc.spec.name)}<small>${layouts[doc.spec.layout]} · ${doc.spec.fields.length} 个字段</small></span></div>
    <p>${existing?'已安装版的 '+doc.total+' 条记录会保留，试填数据留在制作页。':'安装到这台设备，之后从「工作台 → 已安装」打开。其他人看不到你的数据。'}</p>
    ${existing&&diffs.length?'<p>新增字段　'+diffs.map(f=>esc(f.label)).join('、')+'</p>':''}
    ${!existing&&doc.trial?.length?`<label class="inline"><input id="keep" type="checkbox">带上我试填的 ${doc.trial.length} 条记录</label><small>不勾选就从空白开始。试填内容仍保留在制作页。</small>`:''}`
  dialog('install',active?'更新到已安装的工作台？':existing?'重新安装这个工作台？':'准备好试用了吗？',body,cancel('再改一下')+submit(active?'确认更新':'确认安装'))
}
function value(row,f){return f.id==='title'?row.title:row.values[f.id]??(f.type==='check'?false:'')}
const today=()=>new Date().toLocaleDateString('sv-SE')
function cell(row,f){
  const v=value(row,f)
  if(f.type==='check')return v?'<span class="yes">'+icon('tick',14)+'是</span>':'否'
  if(v==='')return '<span class="muted">—</span>'
  if(f.type==='number')return esc(Number(v).toLocaleString('zh-CN',{maximumFractionDigits:5})+(f.unit||''))
  if(f.type==='select')return `<span class="tag" data-end="${v===f.options.at(-1)}">${esc(v)}</span>`
  return esc(v)
}
function metric(m){
  const all=rows(),f=doc.spec.fields.find(f=>f.id===m.field)
  if(m.op==='count')return all.length
  if(!f)return '—'
  const data=all.map(r=>value(r,f)).filter(v=>v!=='')
  if(m.op==='sum'||m.op==='avg'){
    if(m.op==='avg'&&!data.length)return '—'
    return (data.reduce((a,v)=>a+Number(v),0)/(m.op==='avg'?data.length:1)).toLocaleString('zh-CN',{maximumFractionDigits:2})+(f.unit||'')
  }
  return data.filter(v=>m.op==='today'?v===today():m.op==='overdue'?v<today():m.op==='eq'?v===m.value:m.op==='lt'?v<m.value:v>m.value).length
}
function shown(){
  const term=query.trim().toLowerCase()
  return rows().filter(r=>(!filter||r.values[doc.spec.group]===filter)&&(!term||doc.spec.fields.some(f=>String(value(r,f)).toLowerCase().includes(term))))
}
function items(){
  const {fields,noun,group,actions,layout}=doc.spec
  const list=shown(),title=fields[0]
  const tools=row=>actions.map((a,i)=>{
    const f=fields.find(f=>f.id===a.field)
    if(!f||a.op==='next'&&row.values[f.id]===f.options.at(-1))return ''
    return button('action:'+row.id+':'+i,a.label,'action')
  }).join('')
  const card=row=>`<article>
    ${button('edit:'+row.id,row.title,'title')}
    ${fields.slice(1).filter(f=>!(layout==='board'&&f.id===group)&&value(row,f)!=='').map(f=>`<p><small>${esc(f.label)}</small>${cell(row,f)}</p>`).join('')}
    <footer>${tools(row)}${glyph('edit:'+row.id,'edit','编辑'+row.title)}</footer></article>`
  const empty=`<div class="empty">${icon(layout,30)}<b>${rows().length?'没有匹配的记录':'第一条'+esc(noun)+'从这里开始'}</b>
    <p>${rows().length?'试试其他关键词或清除筛选。':maker?'填一条试试。安装时可以选择带上它。':'填上'+esc(title.label)+'就可以保存，其他内容以后再补。'}</p>
    ${rows().length?button('clear','清除筛选','sub'):button('add','新建'+noun,'sub','plus')}</div>`
  if(layout==='table')return `<div class="table"><table><thead><tr>${fields.map(f=>'<th>'+esc(f.label)+'</th>').join('')}<th>操作</th></tr></thead><tbody>${list.map(row=>`<tr>
    <td>${button('edit:'+row.id,row.title,'title')}</td>${fields.slice(1).map(f=>`<td>${cell(row,f)}</td>`).join('')}
    <td>${tools(row)}${glyph('edit:'+row.id,'edit','编辑'+row.title)}</td></tr>`).join('')}</tbody></table></div>${!list.length?empty:''}`
  if(layout==='board'&&(!rows().length||list.length)){
    const f=fields.find(f=>f.id===group)
    return `<div class="lanes">${f.options.map((v,i)=>{
      const set=list.filter(row=>(row.values[group]||f.options[0])===v)
      return `<section><header><b>${esc(v)}</b><small>${set.length}</small><span class="spacer"></span>${glyph('add:'+i,'plus','在'+v+'新增')}</header>
        ${set.map(card).join('')}${button('add:'+i,'新建'+noun,'plain','plus')}</section>`
    }).join('')}</div>`
  }
  return list.length?'<div class="cards">'+list.map(card).join('')+'</div>':empty
}
function surface(){
  const {spec}=doc,group=spec.fields.find(f=>f.id===spec.group)
  const stats=spec.metrics.map(m=>`<div><small>${esc(m.label)}</small><b>${esc(metric(m))}</b></div>`).join('')
  const installed=!maker&&doc.own
  return `<div class="page" style="--ink:${esc(spec.color)}">
    ${maker&&!full?'<div class="preview">可操作预览　<span>试填和正式记录分开保存</span></div>':''}
    <div class="pageHead"><div><h1>${esc(spec.name)}</h1><p>${esc(spec.subtitle)}</p></div>
      ${button('add','新建'+spec.noun,'accent','plus')}</div>
    ${stats?'<div class="stats">'+stats+'</div>':''}
    <div class="tools"><span>${icon(spec.layout)}${layouts[spec.layout]}</span>
      <span class="spacer"></span>
      ${group&&spec.layout!=='board'?`<select aria-label="按${esc(group.label)}筛选" id="filter">${option('','全部'+group.label,!filter)}${group.options.map(o=>option(o,o,o===filter)).join('')}</select>`:''}
      <label class="search">${icon('search')}<input type="search" id="find" aria-label="查找记录" value="${esc(query)}" placeholder="查找${esc(spec.noun)}"></label></div>
    <div id="records">${items()}</div>
    ${!maker?`<p class="hint">${rows().length?'记录保存在本机。':'点「新建'+esc(spec.noun)+'」保存你的第一条记录。'}${installed?'想加字段或改布局，点「继续制作」。':''} 需要 AI 帮忙时，展开底部会话。</p>`:''}
  </div>`
}
function editRow(row,stage){
  const spec=doc.spec
  question=row
  dialog('row',(row?'编辑':'新建')+spec.noun,spec.fields.map((f,i)=>{
    const v=row?value(row,f):f.id===spec.group?f.options[Number(stage)||0]:''
    const sign=`id="col${i}" ${!i?'required data-focus':''}`
    const input=f.type==='select'?`<select ${sign}>${f.options.map(o=>option(o,o,v===o)).join('')}</select>`:
      f.type==='memo'?`<textarea rows="3" maxlength="1800" ${sign}>${esc(v)}</textarea>`:
      f.type==='check'?`<input type="checkbox" ${sign} ${v?'checked':''}>`:
      `<input type="${f.type}" maxlength="${i?360:120}" ${sign} value="${esc(v)}" ${f.type==='number'?'step="any" min="'+(f.min??-1e12)+'" max="1000000000000"':''}>`
    return `<label class="${f.type==='check'?'inline':''}">${esc(f.label)}${f.unit?'（'+esc(f.unit)+'）':''}${input}</label>`
  }).join(''),(row?button('delete','删除','danger plain')+'<span class="spacer"></span>':'')+cancel()+submit('保存'))
}
async function put(next){
  if(next.length>250)throw Error('最多保存 250 条记录。')
  const saved=maker?await call('save',{project:{...doc,trial:next}}):await call('rows',{rows:next})
  adopt(saved);dismiss();target=null;query=filter='';render();toast(maker?'已保存在试填区':'已保存到本机')
}
function saveRow(){
  const values={}
  doc.spec.fields.forEach((f,i)=>{
    const el=$('#col'+i)
    values[f.id]=f.type==='check'?el.checked:f.type==='number'&&el.value!==''?Number(el.value):el.value.trim()
  })
  if(!values.title)throw Error('请填写'+doc.spec.fields[0].label)
  const item={title:values.title,id:question?.id||Math.max(0,...rows().map(r=>r.id))+1,values}
  return put(question?rows().map(r=>r.id===item.id?item:r):[...rows(),item])
}
async function receive(m){
  const reply=text=>call('result',{ticket:m.ticket,text}).then(adopt).catch(e=>toast(e.message))
  if(maker||modal||busy)return reply('请先保存或取消当前编辑。')
  try{
    const plan=m.plan.plan||m.plan
    const result=planResult(doc.spec,rows(),plan,target?.sid===m.sid?target.id:null,m.question)
    if(!result.next){
      target={id:result.target,sid:m.sid}
      return reply(result.summary)
    }
    operation={...result,ticket:m.ticket,sid:m.sid}
    dialog('offer',result.heading,'<p class="proposed">'+esc(result.detail)+'</p>',button('cancel','取消','plain','','data-focus')+submit(result.button,result.danger?'danger solid':'primary'))
  }catch(e){return reply(e.message?.slice(0,160)||'请补充记录名和字段。')}
}
async function decide(yes){
  const op=operation
  if(!op)return
  const reply=await call('result',{ticket:op.ticket,rows:yes?op.next:null,text:yes?'已在本机完成并保存。'+op.heading:'已取消，没有改动。'})
  if(operation!==op)return
  if(yes)target={sid:op.sid,id:op.target}
  operation=null;adopt(reply);dismiss();render();toast(yes?'已保存到本机':'已取消')
}
function openHistory(){
  return dialog('history','制作记录',doc.chat.map(x=>'<strong>'+esc(x.q)+'</strong><p>'+esc(x.a)+'</p>').join(''),cancel('关闭'))
}
function openLibrary(){
  dialog('library','我的作品',db.projects.length?db.projects.map(p=>button('pick:'+p.id,p.name+'　'+(p.live?'已安装':'草稿'),'library','grid')).join(''):'<p>创建的工作台会保存在这里，你随时可以回来继续制作。</p>',cancel('关闭')+button('new','新建工作台','primary','plus'))
}
async function choose(id){
  adopt(await call('choose',{id}));dismiss();reset();restore(db.view)
}
async function act(action){
  const [cmd,a,b]=action.split(':')
  remember()
  if(cmd==='stop'){
    post('abort');waiting++;pending=false;lastMessage='已停止，输入的内容还在。';render();return
  }
  if(pending)return toast('请先停止生成，再进行其他操作。')
  if(cmd==='directory')return post('directory')
  if(cmd==='resume')return post('resume')
  if(cmd==='new'||cmd==='pick')return choose(cmd==='new'?'':action.slice(5))
  if(cmd==='library')return openLibrary()
  if(cmd==='mode'){
    if($('#name'))draft=newDraftIfAny()
    mode=a;lastMessage='';render();return
  }
  if(cmd==='recipe'){
    const design=clone(db.recipes[Number(a)])
    design.name='我的'+design.name
    editDesign(design);return
  }
  if(cmd==='example'){
    idea=['我想记录每次骑行的日期、路线、里程和用时，统计总里程。','用看板整理选题、负责人和截稿日期，按待写、写作中和已完成分组。','做一个库存表，记录物品、库存数量和进价。想一键出库，查看低于 5 件的物品。'][+a]
    render();return
  }
  if(cmd==='cancel'){
    if(modal==='offer')return decide(false)
    if(modal==='design'&&!doc&&mode==='manual'){
      collectFields()
      $('#name').value=draft.name;$('#noun').value=draft.noun
    }
    dismiss();saveView();return
  }
  if(cmd==='expand'&&side&&assist!=='mini')return openHistory()
  if(cmd==='mini'||cmd==='expand'){assist=cmd==='mini'?'mini':assist==='mini'?'normal':assist==='large'?'normal':'large';render();return}
  if(cmd==='dock'){side=!side;assist='normal';post('right',{value:side});render();return}
  if(cmd==='full'){full=!full;render();return}
  if(cmd==='install')return install()
  if(cmd==='history')return openHistory()
  if(cmd==='undo'){
    const previous=doc.past.at(-1)
    if(previous)await saveDesign(previous,'撤销设计','已恢复之前的设计。',true)
    return
  }
  if(cmd==='settings'||cmd==='field')return editDesign(doc.spec,cmd==='field')
  if(['layout','color','quick','addField','remove'].includes(cmd)){
    collectFields()
    if(cmd==='color'){
      draft.color=a
      sheet.querySelectorAll('.swatch').forEach(el=>el.setAttribute('aria-pressed',el.dataset.act==='color:'+a));return
    }
    if(cmd==='layout'){
      draft.layout=a
      if(a==='board'&&!draft.fields.some(f=>f.type==='select'))addField('stage')
    }
    if(cmd==='quick'||cmd==='addField')addField(a)
    if(cmd==='remove')draft.fields.splice(+a,1)
    drawFields()
    if(cmd==='addField')focusRow()
    return
  }
  if(cmd==='add')return editRow(null,a)
  if(cmd==='edit')return editRow(rows().find(r=>r.id===+a))
  if(cmd==='delete')return dialog('delete','删除这条记录？','<p>'+esc(question.title)+' 将从这里永久删除。</p>',cancel()+submit('确认删除','danger solid'))
  if(cmd==='clear'){query=filter='';render();return}
  if(cmd==='action'){
    const r=planResult(doc.spec,rows(),{kind:'action',index:+b,ref:'last'},+a,'')
    if(!r.next)return toast(r.summary)
    return put(r.next)
  }
}
function newDraftIfAny(){return {name:$('#name').value,noun:$('#noun').value}}
async function send(form){
  remember()
  if(form==='start'){
    const next=newDraft()
    if(draft?.fields&&draft.name===next.name&&draft.noun===next.noun&&mode==='manual')return editDesign(draft)
    return editDesign(next)
  }
  if(form==='compose'||form==='modify')return generate(form==='compose'?idea:requestText)
  if(modal==='design')return finishDesign()
  if(modal==='row')return saveRow()
  if(modal==='delete')return put(rows().filter(x=>x.id!==question.id))
  if(modal==='install')return call('launch',{install:true,keep:!!$('#keep')?.checked})
  if(modal==='offer')return decide(true)
}
async function run(fn){
  if(busy)return
  busy=true
  try{await fn()}catch(error){fail(error.message)}finally{busy=false;saveView()}
}
document.addEventListener('click',e=>{
  const btn=e.target.closest('[data-act]')
  if(btn&&!btn.disabled){
    const a=btn.dataset.act
    if(a==='stop')void act(a)
    else run(()=>act(a))
  }else if(e.target===sheet){
    const r=sheet.getBoundingClientRect()
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)run(()=>act('cancel'))
  }
})
document.addEventListener('submit',e=>{e.preventDefault();run(()=>send(e.target.id))})
document.addEventListener('input',e=>{
  if(e.target.id==='find'){query=e.target.value;$('#records').innerHTML=items()}
  if(e.target.id==='folder')folder=e.target.value
  saveView()
})
document.addEventListener('change',e=>{
  if(e.target.id==='filter'){filter=e.target.value;$('#records').innerHTML=items();saveView()}
  if(e.target.matches('[data-type]')){collectFields();drawFields()}
})
sheet.addEventListener('cancel',e=>{e.preventDefault();run(()=>act('cancel'))})
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&full&&!modal){full=false;render()}
  if(e.key==='Enter'&&!e.isComposing&&!e.shiftKey&&e.target.id==='request'){e.preventDefault();e.target.form.requestSubmit()}
})
