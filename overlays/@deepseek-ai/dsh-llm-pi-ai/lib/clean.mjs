// Do not project stale capability cards into subsequent model requests. Local
// timeline events are left intact and actual user text is never removed.
export function currentView(messages){
  const isCard=m=>m?.source?.kind==='desktop-workbench-view'
  const last=messages.findLastIndex(isCard)
  if(last<0)return messages
  const current=!messages.slice(last+1).some(m=>m.role==='user'&&m.source?.kind==='user')
  return messages.filter((m,i)=>!isCard(m)||(current&&i===last))
}

// Hold back suspicious line prefixes. Code fences, quoted examples, tool_call
// and tool_result channels pass through. Never reinterpret text as a command.
function keepLine(line,state,complete){
  const fence=line.match(/^\s*([\x60]{3,}|~{3,})/)
  if(fence){if(complete)state.fence=state.fence===fence[1]?'':state.fence||fence[1];return true}
  if(state.fence)return true
  if(state.payload){
    // A two-line pseudo-call is a header followed by JSON. Do not stream a
    // partial payload even if it arrives one character at a time.
    if(!complete)return false
    state.payload=false
    if(/^\s*\{.*\}\)?\s*$/.test(line))return false
  }
  if(complete&&/^\s*to=[a-z_][\w.-]*\s+\(?json\s*$/i.test(line)){
    state.payload=true
    return false
  }
  if(!complete)return !/^\s*(?:t|to|to=.*)?$/i.test(line)
  return !/^\s*to=[a-z_][\w.-]*\s+(?:\(?json\s*)?\{.*\}\)?\s*$/i.test(line)
}
export function cleanText(text){
  const state={}
  return text.split('\n').filter(s=>keepLine(s,state,true)).join('\n')
}
export async function* visibleEvents(events){
  const blocks=new Map(), cleaned=new Map()
  for await(const ev of events){
    const index=ev.contentIndex
    if(ev.type==='text_start'){blocks.set(index,{line:'',sent:0,open:false,total:0});continue}
    const b=blocks.get(index)
    if(b&&(ev.type==='text_delta'||ev.type==='text_end')){
      const end=ev.type==='text_end'
      const delta=end?ev.content.slice(b.total):ev.delta
      b.total+=delta.length
      const lines=(b.line+delta).split('\n')
      let output=''
      for(let i=0;i<lines.length;i++){
        const line=lines[i],lf=i<lines.length-1
        if(keepLine(line,b,lf||end)){
          output+=line.slice(b.sent)+(lf?'\n':'')
          b.sent=line.length
        }
        if(lf)b.sent=0
        b.line=lf?'':line
      }
      if(output){
        if(!b.open){b.open=true;yield {type:'text_start',contentIndex:index}}
        yield {type:'text_delta',contentIndex:index,delta:output}
      }
      if(end){
        blocks.delete(index)
        const value=cleanText(ev.content)
        if(value!==ev.content)cleaned.set(index,value)
        if(b.open)yield value===ev.content?ev:{...ev,content:value,partial:undefined}
      }
      continue
    }
    if(ev.type==='done'&&cleaned.size&&Array.isArray(ev.message.content)){
      const content=ev.message.content.flatMap((v,i)=>!cleaned.has(i)||v.type!=='text'?[v]:cleaned.get(i).trim()?[{...v,text:cleaned.get(i)}]:[])
      yield {...ev,message:{...ev.message,content}}
    }else yield ev
  }
}
