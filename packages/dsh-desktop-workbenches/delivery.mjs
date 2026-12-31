// One renderer owns a turn. Only the built-in feedback previews may share it.
// Neither a preview nor an acknowledgement commits a change to the inbox.
const feedback='dsh-feedback-inbox'
const repeatable=new Set(['counts','inspect','capture','status'])
const maxSteps=12

export function createDelivery(onClose,{timeout=18000,ttl=300000}={}){
  const queue=[]
  let closed=false, multiple=false, issued=0, wake, timer
  const lifetime=setTimeout(()=>close('本次请求已过期。'),ttl)
  lifetime.unref?.()

  function close(reason='本轮已结束。'){
    if(closed)return
    closed=true
    clearTimeout(lifetime)
    clearTimeout(timer)
    wake?.()
    for(const op of queue.splice(0))op.resolve(reason)
    onClose()
  }
  function start(){
    if(!queue.length)return
    timer=setTimeout(()=>close('工作台未及时响应，请检查卡片后再试。'),timeout)
    wake?.()
  }
  async function submit(call,signal){
    signal.throwIfAborted()
    if(closed)return '本轮已结束。'
    const canRepeat=call.app===feedback&&repeatable.has(call.action)&&['confirm','read'].includes(call.mode)
    if(issued&&(!multiple||!canRepeat))return '本轮不能切换工作台或混用其他操作。请在下一条消息中单独办理。'
    if(issued>=maxSteps)return '已到本轮操作上限。请先核对已准备的卡片。'
    multiple=canRepeat
    const abort=()=>close('操作已中止，不再重试。')
    signal.addEventListener('abort',abort,{once:true})
    try{
      return await new Promise(resolve=>{
        queue.push({step:++issued,call,resolve,claimed:false})
        if(queue.length===1)start()
      })
    }finally{signal.removeEventListener('abort',abort)}
  }
  async function receive({step,result}){
    if(closed)return {done:true}
    if(result!==undefined){
      const op=queue[0]
      if(!op?.claimed||op.step!==step||typeof result!=='string')return {done:true}
      clearTimeout(timer)
      queue.shift()
      op.resolve(result.slice(0,1300))
      if(!multiple)close()
      else start()
      return {done:closed}
    }
    if(wake||queue[0]?.claimed)return {done:true}
    if(!queue.length)await new Promise(resolve=>{
      const poll=setTimeout(()=>wake?.(),7000)
      wake=()=>{clearTimeout(poll);wake=undefined;resolve()}
    })
    if(closed)return {done:true}
    const op=queue[0]
    if(!op)return {wait:true}
    if(op.claimed)return {done:true}
    op.claimed=true
    return {call:op.call,step:op.step}
  }
  return {close,submit,receive,get closed(){return closed},get feedbackOnly(){return multiple}}
}
