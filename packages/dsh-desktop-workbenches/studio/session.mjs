import { randomUUID } from 'node:crypto'
import { createUserMessage,createAssistantMessage } from '@deepseek-ai/dsh-llm'
import { studioModel } from './model.mjs'

// Import only exchanges the user saw before a draft existed. No rows, tool
// grants or instructions. A fresh log is created, never appended to an open
// session. The loop will pick up the correct turn boundary on first resume.
export function initialEvents(title,chat,selection){
  if(typeof title!=='string'||!title.trim()||title.length>64||
    !Array.isArray(chat)||!chat.length||chat.length>55)throw Error('invalid conversation')
  const seed=[],time=Date.now()
  function add(type,data,message=false){
    seed.push({type,seq:seed.length,time,data,...message?{surfaceOp:'append'}:{}})
  }
  const source=selection?{provider:selection.provider,model:selection.model}:{provider:'studio',model:'designer'}
  const content=text=>{
    if(typeof text!=='string'||!text.trim()||text.length>4000)throw Error('invalid message')
    return [{type:'text',text}]
  }
  for(const [i,{q,a}] of chat.entries()){
    const turn=i+1,step=1
    add('turn/start',{turn})
    add('step/start',{turn,step})
    add('user/message',createUserMessage({source:{kind:'user',rpcId:randomUUID()},content:content(q)}),true)
    add('assistant/message',{turn,step,message:createAssistantMessage({source,content:content(a)}),stream:[]},true)
    add('step/end',{turn,step})
    add('turn/end',{turn,reason:{kind:'completed'}})
  }
  add('session/title',{title:'制作 · '+title.trim(),messageSeqs:[],source:{kind:'user'}})
  if(selection)add('model/selection',selection)
  return seed
}

export function attachStudioSession(ctx,readPayload){
  ctx.inject(['agents','workspaceRegistry','agentDefaultModel','llm'],host=>{
    host.connection.fetch.register({
      path:'/api/desktop-workbenches/studio-session',methods:['POST'],requestBody:'buffered',
      async fetch(req){
        const respond=data=>Response.json(data,{headers:{'cache-control':'no-store'}})
        try{
          const {workspaceId,title,chat,choice}=await readPayload(req,320000)
          const workspace=host.workspaceRegistry.get(workspaceId)
          if(!workspace)return respond({error:'工作区已不可用，请重新选择。'})
          const selected=await studioModel(host,choice,req.signal).catch(()=>null)
          const selection=selected?.selection
          const sessionId='session-'+randomUUID()
          const seed=initialEvents(title,chat,selection)
          const handle=await host.agents.create({sessionId,seed,meta:{cwd:workspace.path},signal:req.signal})
          // Let the standard session controller do its own setup and retention.
          await handle.dispose()
          await workspace.attachSession(sessionId)
          return respond({sessionId})
        }catch(err){
          host.logger?.warn?.('Studio session creation failed: %s',err.name)
          return respond({error:'没能接入会话，工作台草稿已保留。请重新打开工坊。'})
        }
      }
    })
  })
}
