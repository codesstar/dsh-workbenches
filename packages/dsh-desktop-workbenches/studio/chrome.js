// Maker navigation. The installed workbench continues to own its own page header.
Object.assign(icons,{
  cloud:'M6 18H5A4 4 0 0 1 5 10a7 7 0 0 1 13.7-1A4.6 4.6 0 0 1 19 18h-1M8 15l3 3 5-6',
  more:'M4 12h.01M12 12h.01M20 12h.01M3 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0m8 0a1 1 0 1 0 2 0 1 1 0 1 0-2 0m8 0a1 1 0 1 0 2 0 1 1 0 1 0-2 0',
  image:'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM3 17l5-5 3 3 4-5 6 7M8 8h.01',
  abc:'M3 6V4h18v2M12 4v16M8 20h8',text:'M3 6h18M3 12h13M3 18h9',
  sliders:'M3 6h3m4 0h11M3 12h12m4 0h2M3 18h4m4 0h10M6 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0M15 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0M7 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  studio:'M4 4h16v16H4zM4 10h16M10 10v10'
})
const currentDesign=()=>db.projects.find(x=>x.id===doc?.id)
function deskTile(project){
  const {color,src}=project?.tile||{}
  const paint=/^#[0-9a-f]{6}$/i.test(color)?` style="--tile:${color}"`:''
  return `<span class="deskTile${src&&!color?' photo':''}"${paint}>${src?`<img src="${esc(src)}" alt="" draggable="false">`:icon('studio',16)}</span>`
}
function workshopHeader(){
  const project=currentDesign(),on=project?.live
  const title=doc?.spec.name||labels.newDesk
  const action=on?(changed()?labels.update:labels.open):labels.install
  const open=on&&!changed()
  return `<header class="outer studioBar">
    <div class="studioStart">
      <button type="button" data-act="library" class="plain gallery" aria-label="${esc(labels.mine)}" aria-haspopup="dialog">
        ${icon('folder',18)}<span>${esc(labels.mine)}</span>${icon('down',13)}
      </button>
      <i></i>${glyph('new','plus',labels.newDesk)}
    </div>
    <div class="studioCenter">
      ${doc?`<button type="button" class="plain iconPick" data-act="changeIcon" aria-label="${esc(labels.changeIcon)}" title="${esc(labels.changeIcon)}" aria-haspopup="dialog">${deskTile(project)}</button>
        ${button('rename',title,'plain nom','',`title="${esc(title+' · '+labels.changeName)}"`)}
        ${glyph('status','cloud',labels.showDetails,'aria-controls="studioMenu"')}`:`<strong>${esc(title)}</strong>`}
    </div>
    <div class="studioEnd">
      ${doc?`${doc.past?.length?glyph('undo','undo',labels.undo):''}${glyph('settings','sliders',labels.designer)}`:''}
      ${glyph('more','more',labels.more,'aria-haspopup="menu" aria-controls="studioMenu"')}
      ${doc?button('install',action,open?'open':'primary',open?'maximize':'',open?`title="${esc(labels.openLive)}"`:''):''}
    </div>
  </header>`
}
const studioMenu=document.createElement('div')
studioMenu.id='studioMenu'
studioMenu.popover='auto'
document.body.append(studioMenu)
const hideStudioMenu=()=>{if(studioMenu.matches(':popover-open'))studioMenu.hidePopover()}
addEventListener('resize',hideStudioMenu)
function showStudioMenu(key){
  closeModels()
  const anchor=root.querySelector(`[data-act="${key}"]`)
  if(!anchor)return
  const info=key==='status'
  const row=(cmd,label,symbol,checked=false)=>`<button type="button" role="menuitem" data-act="${cmd}" class="plain">${icon(symbol,16)}<span>${esc(label)}</span>${checked?icon('tick',15):''}</button>`
  let content=''
  if(info){
    const status=currentDesign()?.live?changed()?labels.waiting:labels.installed:labels.draftOnly
    content=`<div class="saveDetail">${icon('cloud',19)}<div><strong>${esc(labels.saved+' · '+status)}</strong>
      <p>${esc(folderName())}</p><p>${esc(labels.separate)}</p></div></div>`
  }else if(key==='views'){
    content=Object.entries(layouts).map(([k,v])=>row('view:'+k,v,k,doc.spec.layout===k)).join('')
  }else{
    if(doc){
      if(matchMedia('(max-width:620px)').matches){
        if(doc.past?.length)content+=row('undo',labels.undo,'undo')
        content+=row('settings',labels.designer,'sliders')
      }
      content+=row('changeIcon',labels.changeIcon,'image')+row('full',labels.tryFull,'full')+'<hr>'
    }
    content+=row('directory',labels.returnHome,'back')+row('help',labels.guide,'help')
  }
  studioMenu.setAttribute('role',info?'status':'menu')
  studioMenu.setAttribute('aria-label',anchor.getAttribute('aria-label'))
  studioMenu.dataset.kind=key
  studioMenu.innerHTML=content
  studioMenu.showPopover()
  const rect=anchor.getBoundingClientRect(),w=studioMenu.offsetWidth,h=studioMenu.offsetHeight
  const left=info?rect.left+(rect.width-w)/2:rect.right-w
  studioMenu.style.left=Math.max(8,Math.min(left,innerWidth-w-8))+'px'
  studioMenu.style.top=Math.max(8,Math.min(rect.bottom+6,innerHeight-h-8))+'px'
  studioMenu.querySelector('button')?.focus({preventScroll:true})
}
studioMenu.addEventListener('keydown',event=>{
  const all=[...studioMenu.querySelectorAll('button')]
  if(['ArrowUp','ArrowDown'].includes(event.key)&&all.length){
    event.preventDefault()
    all[(all.indexOf(document.activeElement)+(event.key==='ArrowDown'?1:-1)+all.length)%all.length].focus()
  }
  if(event.key==='Tab')hideStudioMenu()
})
function renameInPlace(){
  const btn=$('.studioCenter .nom')
  if(!btn)return
  const field=document.createElement('input')
  field.id='newName'
  field.value=doc.spec.name
  field.maxLength=22
  field.setAttribute('aria-label',labels.changeName)
  field.title=labels.renameHint
  btn.replaceWith(field)
  field.focus({preventScroll:true});field.select()
  let cancel=false
  field.addEventListener('keydown',e=>{
    if(e.isComposing||!['Escape','Enter'].includes(e.key))return
    e.stopPropagation();e.preventDefault()
    cancel=e.key==='Escape'
    field.blur()
    btn.focus({preventScroll:true})
  })
  field.addEventListener('blur',()=>{
    if(!field.isConnected)return
    field.replaceWith(btn)
    const name=field.value.trim()
    if(cancel||name===doc.spec.name)return
    if(!name)return toast(labels.placeholderName)
    // A metadata-only edit never creates a synthetic message or clears the prompt.
    run(async()=>{
      const spec={...doc.spec,name}
      adopt(await call('save',{project:{...doc,spec,past:[...(doc.past||[]),doc.spec]}}))
      refreshHeader()
    })
  },{once:true})
}
function refreshHeader(){
  const active=document.activeElement
  const focus=active?.closest('.studioBar')&&active.dataset.act
  $('.studioBar').outerHTML=workshopHeader()
  if(focus)root.querySelector(`.studioBar [data-act="${focus}"]`)?.focus({preventScroll:true})
}
function inlineCheck(spec){
  if(!spec.fields.some(f=>f.id==='done'&&f.type==='check'))return -1
  return spec.actions.findIndex(a=>a.op==='toggle'&&a.field==='done')
}
function visibleMetrics(spec){
  if(!maker||full||spec.layout!=='table'||inlineCheck(spec)<0||spec.metrics.some(m=>m.field==='done'))return spec.metrics
  return [...spec.metrics,{op:'eq',field:'done',value:false,label:labels.unfinished},{op:'eq',field:'done',value:true,label:labels.finished}]
}
function designSurface(spec,group){
  const stats=visibleMetrics(spec).map((metricDef,i)=>{
    if(metricDef.op==='count')return ''
    const content=`${esc(metricDef.label)}<span>${esc(metric(metricDef))}</span>`
    return ['eq','today','overdue','lt','gt'].includes(metricDef.op)?
      `<button type="button" class="plain metricTab" aria-pressed="${metricIndex===i}" data-act="metric:${i}">${content}</button>`:
      `<span class="metricValue">${content}</span>`
  }).join('')
  const total=labels.allRows+spec.noun
  return `<div class="page makerBody" style="--ink:${esc(spec.color)}">
    <div class="listHead">
      <nav><button type="button" data-act="metric:-1" class="plain metricTab" aria-pressed="${metricIndex<0}">${esc(total)}<span>${rows().length}</span></button>${stats}</nav>
      <div class="editRow">
        ${group&&spec.layout!=='board'?`<select id="filter" aria-label="${esc(group.label)}">${option('',labels.allRows+group.label,!filter)}${group.options.map(o=>option(o,o,o===filter)).join('')}</select>`:''}
        <label class="searchBox">${icon('search',16)}<input type="search" id="find" aria-label="${esc(labels.searchEntries)}" value="${esc(query)}" placeholder="${esc(labels.searchEntries)}"></label>
        ${glyph('views',spec.layout,labels.changeView,'aria-haspopup="menu" aria-controls="studioMenu"')}
        <i></i>${button('add',labels.trial,'plain addRow','plus',`title="${esc(labels.separate)}"`)}
      </div>
    </div>
    <div id="records">${items()}</div>
  </div>`
}
function columnSymbol(f){
  const key=f.id==='title'?'abc':f.id==='owner'?'person':f.type==='date'?'time':f.type==='check'?'done':'text'
  return maker&&!full?icon(key,14):''
}
function trialTable(list,fields,inline,tools){
  const columns=fields.filter(f=>inline<0||f.id!=='done')
  const extra=doc.spec.actions.length>(inline<0?0:1)
  function first(row){
    const action=doc.spec.actions[inline]
    const check=action?button('action:'+row.id+':'+inline,'','trialCheck',row.values.done?'tick':'',
      `role="checkbox" aria-checked="${!!row.values.done}" aria-label="${esc(action.label+' '+row.title)}"`):''
    return `<div class="rowName">${check}${button('edit:'+row.id,row.title,'title')}</div>`
  }
  function display(row,f){
    if(f.id==='title')return first(row)
    const v=value(row,f)
    if(f.id==='owner'&&f.type==='text'&&v)return `<span class="person"><b aria-hidden="true">${esc([...String(v)][0])}</b>${esc(v)}</span>`
    return cell(row,f)
  }
  const headings=columns.map(f=>'<th>'+columnSymbol(f)+esc(f.label)+'</th>').join('')
  return `<div class="table trialTable${extra?' withActions':''}"><table><thead><tr>${headings}${extra?'<th>'+esc(labels.rowActions)+'</th>':''}</tr></thead>
    <tbody>${list.map(row=>`<tr>${columns.map(f=>`<td title="${esc(value(row,f))}">${display(row,f)}</td>`).join('')}${extra?'<td>'+tools(row)+'</td>':''}</tr>`).join('')}</tbody></table></div>`
}
function changeLayout(layout){
  if(!Object.hasOwn(layouts,layout)||layout===doc.spec.layout)return
  const next={...doc.spec,layout}
  if(layout==='board'&&!next.group){
    const field=next.fields.find(f=>f.type==='select')
    if(!field){editDesign(next);return}
    next.group=field.id
  }
  return saveDesign(next,labels.changeView,layouts[layout])
}
