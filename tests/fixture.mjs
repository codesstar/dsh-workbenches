import {noise} from './protocol-fixture.mjs'
// Local QA only. The interactive launcher never imports this file.
export function reply(body){
  if(JSON.stringify(body).includes('DSH 工作台制作助手'))return [JSON.stringify({
    name:'用书登记',noun:'图书',layout:'table',fields:[{id:'title',label:'书名',type:'text'},{id:'author',label:'作者',type:'text'}],
    metrics:[{label:'总数',op:'count'}],summary:'可以登记书名和作者。'
  })]
  const list=body.input||[]
  if(!Array.isArray(list))return ['测试']
  const last=list.findLast(x=>x.role==='user'&&!JSON.stringify(x).includes('<system-reminder>'))
  const text=JSON.stringify(last)||''
  if(text.includes('Generate the session'))return ['界面回归']
  if(text.includes('检查正文'))return [...noise,'正常答复保留。']
  const result=list.findLastIndex(x=>x.type==='function_call_output')>list.indexOf(last)
  const tool=(action,input)=>({tool:'workbench',args:{action,input:JSON.stringify(input)}})
  if(!result){
    if(text.includes('山谷的回声'))return tool('studio-live-1.manage',{kind:'create',rows:[{title:'山谷的回声'}]})
    if(text.includes('庭院笔记'))return tool('dsh-qingfa.create',{title:'庭院笔记',body:'七点的麻雀一直在等。',type:'idea'})
    if(text.includes('最近的轻发草稿'))return tool('dsh-qingfa.inspect',{view:'recent'})
    if(text.includes('一级分支'))return tool('dsh-mind-workbench.inspect',{view:'branches'})
    if(text.includes('目前的思维导图'))return tool('dsh-mind-workbench.inspect',{view:'current'})
    if(text.includes('哪一篇轻发稿件'))return tool('dsh-qingfa.inspect',{view:'current'})
    if(text.includes('存稿按钮难找'))return tool('dsh-feedback-inbox.retitle',{title:'存稿按钮难找'})
    if(text.includes('选中的是哪条反馈'))return tool('dsh-feedback-inbox.inspect',{})
    if(text.includes('现在选的会议室'))return tool('lime-room.inspect',{})
    if(text.includes('小组复盘')){
      if(text.includes('取消'))return tool('lime-room.cancel',{topic:'小组复盘'})
      if(text.includes('改成'))return tool('lime-room.reschedule',{topic:'小组复盘',people:3})
      const date=new Date(Date.now()+32*3600000).toISOString().slice(0,10)
      return tool('lime-room.book',{topic:'小组复盘',date,time:'14:00',minutes:60,people:5})
    }
    if(text.includes('这一块换成'))return tool('dsh-mind-workbench.rename',{from:'家人与朋友',to:'亲密关系'})
    if(text.includes('最近的反馈'))return tool('dsh-feedback-inbox.counts',{status:'全部'})
    if(text.includes('有哪些待处理'))return tool('dsh-feedback-inbox.counts',{status:'待处理'})
    if(text.includes('还有哪些未解决'))return tool('dsh-feedback-inbox.counts',{status:'未解决'})
    if(text.includes('推荐两个'))return tool('recommend',{apps:['dsh-feedback-inbox','dsh-mind-workbench']})
    if(text.includes('群发到'))return tool('dsh-qingfa.prepare',{})
    if(text.includes('切换页面之后'))return tool('dsh-feedback-inbox.capture',{text:'切换页面之后，刚写的内容找不到了。'})
    if(text.includes('查一下我的预订'))return tool('lime-room.mine',{})
    if(text.includes('测试未知'))return tool('recommend',{apps:['fake-desk']})
  }
  if(text.includes('测试禁用')&&!result)return {tool:'workbench',args:{action:'dsh-mind-workbench.create',input:'{}'}}
  if(text.includes('测试搜索')&&!result)return {tool:'workbench',args:{action:'search',input:JSON.stringify({query:'创建思维导图'})}}
  return ['本轮检查完毕。']
}
