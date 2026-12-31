import http from 'node:http'
import {setTimeout as wait} from 'node:timers/promises'
export const calls=[]
export async function provider(responseFor){
 const server=http.createServer(async(req,res)=>{
  if(req.method!=='POST'){res.writeHead(200,{'Content-Type':'application/json'});res.end('{"data":[]}');return}
  let raw=''
  for await(const part of req)raw+=part
  const body=JSON.parse(raw)
  calls.push(body)
  console.log('mock',req.url,'image count',(raw.match(/"input_image"/g)||[]).length)
  if(!body.stream){res.writeHead(200,{'Content-Type':'application/json'});res.end('{}');return}
  res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache'})
  const id='resp_virtual_lab_'+calls.length,mid='msg_'+id
  const words=responseFor?responseFor(body):['收到这条消息了。',' 切换期间的回复已完成。']
  let seq=0
  const send=(type,data)=>res.write('event: '+type+'\ndata: '+JSON.stringify({type,sequence_number:seq++,...data})+'\n\n')
  const response={id,object:'response',status:'in_progress',created_at:Math.floor(Date.now()/1000),model:body.model,output:[]}
  const item={id:mid,type:'message',status:'in_progress',role:'assistant',content:[]}
  const loc={output_index:0,item_id:mid,content_index:0}
  send('response.created',{response})
  send('response.in_progress',{response})
  if(words?.tool||words?.tools){
    for(const [output_index,call] of (words.tools||[words]).entries()){
      const key=output_index?id+'_'+output_index:id
      const command={id:'fc_'+key,type:'function_call',status:'in_progress',call_id:'call_'+key,name:call.tool,arguments:''}
      const args=JSON.stringify(call.args)
      send('response.output_item.added',{output_index,item:command})
      await wait(call.delay||240)
      send('response.function_call_arguments.delta',{output_index,item_id:command.id,delta:args})
      send('response.function_call_arguments.done',{output_index,item_id:command.id,arguments:args})
      command.status='completed'
      command.arguments=args
      send('response.output_item.done',{output_index,item:command})
      response.output.push(command)
    }
    response.status='completed'
    response.usage={input_tokens:15,output_tokens:12,total_tokens:27}
    send('response.completed',{response})
    res.end()
    return
  }
  send('response.output_item.added',{output_index:0,item})
  const part={type:'output_text',text:'',annotations:[],logprobs:[]}
  send('response.content_part.added',{...loc,part})
  for(const delta of words){
    send('response.output_text.delta',{...loc,delta,logprobs:[]})
    part.text+=delta
   await wait(responseFor?160:process.argv[2]==='glance-stream'?4200:1800)
  }
  send('response.output_text.done',{...loc,text:part.text})
  send('response.content_part.done',{...loc,part})
  item.status='completed';item.content=[part]
  send('response.output_item.done',{output_index:0,item})
  response.status='completed';response.output=[item]
  response.usage={input_tokens:10,output_tokens:22,total_tokens:32,input_tokens_details:{cached_tokens:0},output_tokens_details:{reasoning_tokens:0}}
  send('response.completed',{response})
  res.end()
 })
 await new Promise(r=>server.listen(0,'127.0.0.1',r))
 server.unref()
 return 'http://127.0.0.1:'+server.address().port+'/v1'
}
