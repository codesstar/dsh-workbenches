// Presentation only. Model requests and catalog validation stay in the host.
let labels={},modelChoice=null
let lookup=0,changingModel=false,optionsMenu=null
const modelPopup=document.createElement('div')
modelPopup.id='studioModels'
modelPopup.popover='manual'
modelPopup.setAttribute('role','menu')
document.body.append(modelPopup)
function applyAppearance({colors,paths,labels:next,font}){
  labels=next
  document.body.style.setProperty('--studio-font',font)
  Object.assign(icons,paths,{restore:'M9 4v5H4m16 6h-5v5M4 9l6-6m4 18 6-6',grip:'M8 20 20 8M15 20l5-5',right:'m9 6 6 6-6 6'})
  for(const [k,v] of Object.entries(colors))document.body.style.setProperty(k,v)
  modelPopup.setAttribute('aria-label',labels.select)
}
function effortLabel(){
  if(!model?.efforts.length)return ''
  const id=model.selection.reasoningEffort??model.defaultEffort
  return model.efforts.find(e=>e.id===id)?.name||labels.automatic
}
function modelName(){
  return model?.name||(!checked?labels.loading:modelChoice?labels.unavailable:labels.unselected)
}
function modelControl(){
  const name=modelName(),effort=effortLabel()
  const text=[name,effort].filter(Boolean).join(' ')
  const hint=modelChoice?labels.scope:labels.inherit
  return `<button type="button" data-act="models" class="plain model" data-active-model="${!!model}" aria-label="${esc(labels.select+' · '+text)}"
    aria-haspopup="menu" aria-expanded="false" aria-controls="studioModels" title="${esc(text+' · '+hint)}" ${pending||changingModel?'disabled':''}>
    <span>${esc(name)}</span>${effort?`<small>${esc(effort)}</small>`:''}${icon('down',13)}</button>`
}
function reflectModel(){
  const target=$('.model')
  if(target){
    const focused=target===document.activeElement
    target.outerHTML=modelControl()
    $('.model').setAttribute('aria-expanded',String(modelPopup.matches(':popover-open')&&menuAnchor()===$('.model')))
    if(focused)$('.model').focus({preventScroll:true})
  }
  if($('#modelNote'))$('#modelNote').textContent=modelHint()
  resizePrompt()
}
async function refreshModel(catalog=false,choice=modelChoice,commit=false){
  const token=++lookup
  changingModel=commit
  let data
  try{data=await call('probe',{choice,catalog})}catch{}
  if(token!==lookup)return
  changingModel=false
  if(commit&&!data?.current){
    toast(data?labels.choose:labels.failed)
    reflectModel()
    return
  }
  model=data?.current||null
  checked=true
  if(commit){
    modelChoice=choice
    lastMessage=''
    if($('.warning'))$('.warning').textContent=''
    saveView()
  }
  reflectModel()
  if(catalog&&modelPopup.matches(':popover-open')&&modelPopup.dataset.level==='loading'){
    optionsMenu=data||{models:[],partial:true}
    showLevel(model?'main':'models')
  }
  if(commit&&!modal)$('#idea')?.focus({preventScroll:true})
}
function menuAnchor(){
  return $('.model')
}
function closeModels(focus=false){
  if(!modelPopup.matches(':popover-open'))return
  const target=menuAnchor()
  modelPopup.hidePopover()
  modelPopup.replaceChildren()
  optionsMenu=null
  target?.setAttribute('aria-expanded','false')
  if(focus)target?.focus({preventScroll:true})
}
function positionModels(){
  if(!modelPopup.matches(':popover-open'))return
  const anchor=menuAnchor()?.getBoundingClientRect()
  if(!anchor)return closeModels()
  const gap=6,edge=8
  const above=anchor.top-gap-edge,below=innerHeight-anchor.bottom-gap-edge
  const up=above>=Math.min(modelPopup.scrollHeight+2,350)||above>=below
  modelPopup.style.maxHeight=Math.max(50,Math.min(up?above:below,372))+'px'
  modelPopup.style.left=Math.max(edge,Math.min(innerWidth-edge,anchor.right)-modelPopup.offsetWidth)+'px'
  modelPopup.style.top=Math.max(edge,up?anchor.top-gap-modelPopup.offsetHeight:anchor.bottom+gap)+'px'
}
function openModels(){
  if(modelPopup.matches(':popover-open'))return closeModels(true)
  if(pending||changingModel||!$('.model'))return
  modelPopup.dataset.level='loading'
  modelPopup.setAttribute('aria-label',labels.select)
  $('.model').setAttribute('aria-expanded','true')
  modelPopup.innerHTML=`<div class="modelInfo" role="status">${esc(labels.loading)}</div>`
  modelPopup.tabIndex=-1
  modelPopup.showPopover()
  positionModels()
  modelPopup.focus({preventScroll:true})
  refreshModel(true)
}
function modelRow(key,label,detail='',selected=null){
  const sub=key==='models'||key==='efforts'
  const check=selected===null?'role="menuitem"':`role="menuitemradio" aria-checked="${selected}"`
  return `<button type="button" class="plain" data-model="${key}" ${check} title="${esc([label,detail].filter(Boolean).join(' · '))}">
    <span>${esc(label)}</span>${detail?`<small>${esc(detail)}</small>`:''}${sub?icon('right',14):selected?icon('tick',15):''}</button>`
}
function modelList(query=''){
  let group,html=''
  optionsMenu.models.forEach((m,i)=>{
    if(![m.name,m.model,m.group].join(' ').toLowerCase().includes(query.trim().toLowerCase()))return
    if(group!==m.provider){
      group=m.provider
      html+=`<div class="provider">${esc(m.group)}</div>`
    }
    const same=m.provider===model?.selection.provider&&m.model===model.selection.model
    html+=modelRow('model-'+i,m.name,'',same)
  })
  return html||`<div class="modelInfo">${esc(query?labels.notFound:optionsMenu.partial?labels.failed:labels.empty)}</div>`
}
function showLevel(level){
  const {models,defaultName,partial}=optionsMenu
  const back=`<button type="button" class="plain modelBack" data-model="main" role="menuitem" aria-label="${esc(labels.previous)}">${icon('back',15)}${esc(level==='efforts'?labels.effort:labels.model)}</button>`
  let html=''
  if(level==='main'){
    html=modelRow('models',labels.model,modelName())
    if(model?.efforts.length)html+=modelRow('efforts',labels.effort,effortLabel())
    if(modelChoice&&defaultName)html+=`<hr>${modelRow('follow',labels.inherit)}`
  }else if(level==='efforts'){
    html=back+model.efforts.map((effort,i)=>modelRow('effort-'+i,effort.name,'',effort.id===(model.selection.reasoningEffort??model.defaultEffort))).join('')
    if(!model.defaultEffort)html+=modelRow('auto',labels.automatic,'',!model.selection.reasoningEffort)
  }else{
    html=model?back:''
    if(!model&&modelChoice&&defaultName)html+=modelRow('follow',labels.inherit)
    if(models.length>6)html+=`<input type="search" aria-label="${esc(labels.search)}" placeholder="${esc(labels.search)}">`
    html+=`<div class="modelList">${modelList()}</div>`
    if(partial||!models.length){
      if(partial&&models.length)html+=`<div class="modelInfo">${esc(labels.partial)}</div>`
      html+=modelRow('retry',labels.retry)
    }
  }
  modelPopup.dataset.level=level
  modelPopup.innerHTML=html
  positionModels()
  const focus=modelPopup.querySelector('input')||modelPopup.querySelector('[aria-checked=true]')||
    modelPopup.querySelector('button:not(.modelBack)')||modelPopup.querySelector('button')
  focus?.focus({preventScroll:true})
  focus?.scrollIntoView({block:'nearest'})
}
modelPopup.addEventListener('input',e=>{
  if(e.target.type==='search'){$('.modelList').innerHTML=modelList(e.target.value);positionModels()}
})
modelPopup.addEventListener('click',e=>{
  const key=e.target.closest('[data-model]')?.dataset.model
  if(!key||!optionsMenu)return
  if(['models','main','efforts'].includes(key))return showLevel(key)
  if(key==='retry'){closeModels();openModels();return}
  let choice=null
  if(key.startsWith('model-')){
    const {provider,model:id}=optionsMenu.models[Number(key.slice(6))]
    choice={provider,model:id}
    if(provider===model?.selection.provider&&id===model.selection.model)choice={...model.selection}
  }else if(key.startsWith('effort-')||key==='auto'){
    const {provider,model:id}=model.selection
    choice={provider,model:id}
    if(key!=='auto')choice.reasoningEffort=model.efforts[Number(key.slice(7))].id
  }else if(key!=='follow')return
  closeModels()
  refreshModel(false,choice,true)
})
modelPopup.addEventListener('keydown',e=>{
  if(e.isComposing)return
  const key=e.key
  if(key==='Tab'){closeModels(true);return}
  if(!optionsMenu)return
  if(key==='ArrowLeft'&&e.target.tagName!=='INPUT'&&model&&optionsMenu&&modelPopup.dataset.level!=='main'){
    e.preventDefault();showLevel('main');return
  }
  if(key==='ArrowRight'&&['efforts','models'].includes(e.target.dataset.model)){e.preventDefault();e.target.click();return}
  if(!['ArrowUp','ArrowDown'].includes(key))return
  e.preventDefault()
  const buttons=Array.from(modelPopup.querySelectorAll('button')),index=buttons.indexOf(e.target)
  buttons[(index+(key==='ArrowDown'?1:-1)+buttons.length)%buttons.length]?.focus()
})
function outsideMenu(e){
  if(!modelPopup.contains(e.target)&&!menuAnchor()?.contains(e.target))closeModels()
}
document.addEventListener('pointerdown',outsideMenu,true)
document.addEventListener('focusin',outsideMenu,true)
window.addEventListener('blur',()=>closeModels())
root.addEventListener('scroll',e=>{if(e.target.matches('.landing'))positionModels()},true)
