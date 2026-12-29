import {readFileSync, readdirSync, lstatSync} from 'node:fs'
import {join} from 'node:path'

const identifier = /^[a-z][a-z0-9-]{1,55}$/
const safeText = (v,n) => typeof v==='string' && v.length>0 && v.length<=n && !/[<>\u0000-\u001f]/.test(v)
const read=(dir,name,max)=>{
  const file=join(dir,name), s=lstatSync(file)
  if(!s.isFile() || s.size>max) throw Error('Invalid file')
  return readFileSync(file,'utf8')
}
export function discover(root){
  const apps=new Map(), routes=new Map()
  for (const item of readdirSync(root,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){
    if(!item.isDirectory()||item.name.startsWith('.')) continue
    try {
      const dir=join(root,item.name)
      const {id,title,author,version,description,actions,art,entry,quoteLabel,examples=[]}=JSON.parse(read(dir,'manifest.json',24576))
      if(!identifier.test(id)||!safeText(title,24)||!/^[\p{L}\p{N}_-]+$/u.test(title)||!safeText(author,50)||!safeText(version,20)||!safeText(description,140)||apps.has(id)||[...apps.values()].some(a=>a.title===title))throw Error()
      if(!Array.isArray(actions)||!actions.length||actions.length>24)throw Error()
      const names=new Set()
      const ops=actions.map(({id:key,summary,fields,mode})=>{
        if(!identifier.test(key)||names.has(key)||!['read','confirm','create'].includes(mode)||!safeText(summary,130)||!fields||Object.keys(fields).length>10||!Object.entries(fields).every(([k,v])=>/^[a-zA-Z]\w{0,28}$/.test(k)&&safeText(v,80)))throw Error()
        names.add(key)
        return {name:id+'.'+key,key,app:id,summary,fields,mode}
      })
      let html
      if(entry!==undefined){
        if(entry!=='app.html'||!/^#[\da-f]{6}$/i.test(art?.color)||!/^[- ,\d.a-zA-Z]+$/.test(art?.path)||art.path.length>300||ops.some(op=>op.mode==='create')) throw Error()
        html=read(dir,entry,150000)
      }
      const starters=Array.isArray(examples)?examples.filter(x=>safeText(x?.label,20)&&safeText(x?.prompt,180)).slice(0,2):[]
      apps.set(id,{id,title,author,version,description,examples:starters,quoteLabel:html&&safeText(quoteLabel,12)?quoteLabel:undefined,html,art:html?{color:art.color,path:art.path}:undefined})
      for(const op of ops)routes.set(op.name,op)
    }catch{ console.warn('[工作台] 跳过无效或冲突的清单',item.name) }
  }
  return {apps,routes}
}

function grams(value){
  const text=String(value).toLowerCase().replace(/[^\p{L}\p{N}]/gu,' ').slice(0,800)
  return new Set(Array.from(text,(_,i)=>text.slice(i,i+2)).filter(s=>s.length===2&&!s.includes(' ')))
}
// Ranking only retrieves descriptions. It never selects, constructs or executes a call.
export function shortlist(catalog,allowed,query,prior,limit=4,offered=new Map()){
  const terms=grams(query), chosen=[]
  const score=s=>[...grams(s)].reduce((n,g)=>n+Number(terms.has(g)),0)
  for(const op of catalog.routes.values()){
    if(!allowed.includes(op.app)||offered.has(op.name))continue
    const app=catalog.apps.get(op.app)
    const points=(op.name===prior?12:0)+score(app.title)*6+score(app.description)+score(op.summary)*3+score(Object.values(op.fields).join(' '))
    chosen.push({op,points})
  }
  chosen.sort((a,b)=>b.points-a.points)
  // One candidate per visible desk in small catalogs. With more installed,
  // prioritize relevant desks. A follow-up search skips all previous offers.
  const matches=chosen.filter(item=>item.points>0)
  const pool=allowed.length>limit&&matches.length?matches:chosen
  const seen=new Set(),result=[]
  for(const {op} of pool){
    if(result.length>=limit)break
    if(!seen.has(op.app)){result.push(op);seen.add(op.app)}
  }
  for(const {op} of pool){
    if(result.length>=limit)break
    if(!result.includes(op))result.push(op)
  }
  return result
}
export function descriptions(catalog,ops){
  return ops.map(op=>({name:op.name,desk:catalog.apps.get(op.app).title,usage:op.summary,input:op.fields,mode:op.mode}))
}
