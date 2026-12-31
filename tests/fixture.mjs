import {noise} from './protocol-fixture.mjs'
// Local QA only. The interactive launcher never imports this file.
export function reply(body){
  if(JSON.stringify(body).includes('DSH 工作台制作助手')){
    const last=(body.input||[]).findLast?.(x=>x.role==='user')
    const text=JSON.stringify(last)||''
    const send=value=>[JSON.stringify(value)]
    if(text.includes('林澄'))return send({kind:'trial',rows:[{title:'林澄'}]})
    if((text.includes('线下活动')||text.includes('帮我理一理'))&&!text.includes('question')){
      return send({kind:'ask',question:'你想先管好哪件事？',choices:['报名和现场签到','筹备任务和分工','活动预算和支出']})
    }
    if(text.includes('洽谈进度'))return send({
      name:'客户跟进',noun:'客户',layout:'board',group:'stage',fields:[{id:'title',label:'客户名称',type:'text'},
      {id:'stage',label:'洽谈进度',type:'select',options:['初次联系','洽谈中','已成交']}]
    })
    if(/签到|先做一版|参会单位/.test(text)){
      const fields=[{id:'title',label:'姓名',type:'text'},{id:'attended',label:'到场',type:'check'}]
      if(text.includes('参会单位'))fields.push({id:'company',type:'text',label:'参会单位'})
      return send({name:'活动报名签到',noun:'来宾',layout:'table',fields,actions:[{field:'attended',label:'签到',op:'toggle'}],
        metrics:[{label:'已到场',op:'eq',field:'attended',value:true}],summary:'可以登记来宾并签到。',suggest:'再加一列参会单位。'})
    }
    return send({
      name:'用书登记',noun:'图书',layout:'table',fields:[{id:'title',label:'书名',type:'text'},{id:'author',label:'作者',type:'text'}],
      metrics:[{label:'总数',op:'count'}],summary:'可以登记书名和作者。'
    })
  }
  const list=body.input||[]
  if(!Array.isArray(list))return ['测试']
  const last=list.findLast(x=>x.role==='user'&&!JSON.stringify(x).includes('<system-reminder>'))
  const text=JSON.stringify(last)||''
  if(text.includes('Generate the session'))return [text.match(/我要整理「([^」]+)」/)?.[1]||'界面回归']
  if(text.includes('检查正文'))return [...noise,'正常答复保留。']
  const result=list.findLastIndex(x=>x.type==='function_call_output')>list.indexOf(last)
  const tool=(action,input)=>({tool:'workbench',args:{action,input:JSON.stringify(input)}})
  if(text.includes('周末出游计划'))return result?['已创建《周末出游计划》思维导图。']:tool('dsh-mind-workbench.create',{
    title:'周末出游计划',outline:'# 周末出游计划\n- 目的地\n  - 西湖\n- 行程\n  - 周六骑行\n  - 周日看展\n- 交通\n- 预算\n- 随身物品'})
  const designing=list.slice(list.indexOf(last)+1).some(item=>item.role==='user'&&JSON.stringify(item).includes('studio-home.design'))
  if(designing){
    if(result)return ['已收到工坊的处理结果。']
    if(text.includes('林澄'))return tool('studio-home.design',{kind:'trial',rows:[{title:'林澄'}]})
    if(text.includes('参会单位'))return tool('studio-home.design',{spec:{
      name:'活动报名签到',noun:'来宾',layout:'table',fields:[{id:'title',label:'姓名',type:'text'},
        {id:'attended',label:'到场',type:'check'},{id:'company',label:'参会单位',type:'text'}],
      actions:[{field:'attended',label:'签到',op:'toggle'}],metrics:[{label:'已到场',op:'eq',field:'attended',value:true}]}})
    return ['可以在工坊继续修改。']
  }
  if(text.includes('想创建个思维导图'))return result?['这张思维导图要讲什么？请给我一个主题或一段材料。']:tool('dsh-mind-workbench.create',{})
  if(text.includes('讲如何学习'))return result?['已创建《如何学习》思维导图。']:tool('dsh-mind-workbench.create',{
    title:'如何学习',outline:'# 如何学习\n- 明确目标\n  - 拆分任务\n- 制定计划\n  - 每周练习\n- 练习回忆\n- 复盘提升'})
  if(text.includes('这一半帮我去掉')||text.includes('移除选中分支'))return result?['请核对要删除的分支。']:tool('dsh-mind-workbench.remove',{})
  const del=text.match(/删掉分支「([^」]+)」/)
  if(del&&!result)return tool('dsh-mind-workbench.remove',{from:del[1]})
  const steps=list.slice(list.indexOf(last)+1).filter(x=>x.type==='function_call_output').length
  if(text.includes('新增两条反馈')){
    const pair=['用户反馈速度太慢了','用户觉得模型不好用'].map(text=>tool('dsh-feedback-inbox.capture',{text}))
    if(text.includes('分步')&&steps<2)return pair[steps]
    if(!steps)return {tools:pair}
  }
  if(text.includes('这三条都给我标记')){
    if(!steps)return tool('dsh-feedback-inbox.counts',{status:'全部'})
    if(steps===1)return tool('dsh-feedback-inbox.status',{status:'已解决',from:'用户反馈速度太慢了'})
  }
  if(text.includes('刚刚的列表标记')&&!steps)return tool('dsh-feedback-inbox.status',{status:'跟进中',scope:'列表'})
  if(text.includes('全部反馈标为')&&!steps)return tool('dsh-feedback-inbox.status',{status:'已解决',scope:'全部'})
  if(!result){
    if(text.includes('已有草稿《新时代的艺术审美》'))return tool('dsh-qingfa.attach',{from:'新时代的艺术审美'})
    if(text.includes('新时代的艺术审美'))return tool('dsh-qingfa.create',{title:'新时代的艺术审美',type:'article'})
    if(text.includes('秋日随笔'))return tool('dsh-qingfa.create',{title:'秋日随笔',type:'idea',body:'今天的散步。',images:true})
    if(text.includes('纯文字小记'))return tool('dsh-qingfa.create',{title:'纯文字小记',type:'idea',body:'只是参考。',images:true})
    if(text.includes('缺图测试'))return tool('dsh-qingfa.create',{title:'缺图测试',type:'article',images:true})
    if(text.includes('山谷的回声'))return tool('studio-live-1.manage',{kind:'create',rows:[{title:'山谷的回声'}]})
    if(text.includes('庭院笔记'))return tool('dsh-qingfa.create',{title:'庭院笔记',body:'七点的麻雀一直在等。',type:'idea'})
    if(text.includes('最近的轻发草稿'))return tool('dsh-qingfa.inspect',{view:'recent'})
    if(text.includes('行李打包'))return tool('dsh-mind-workbench.add',{title:'行李打包',root:true})
    if(text.includes('一级分支'))return tool('dsh-mind-workbench.inspect',{view:'branches'})
    if(text.includes('目前的思维导图'))return tool('dsh-mind-workbench.inspect',{view:'current'})
    if(text.includes('增加一个 人员安排'))return tool('dsh-mind-workbench.add',{title:'人员安排'})
    if(text.includes('接送安排'))return tool('dsh-mind-workbench.add',{title:'接送安排',parent:'交通'})
    if(text.includes('司机名单'))return tool('dsh-mind-workbench.add',{title:'司机名单'})
    if(text.includes('同名节点测试'))return tool('dsh-mind-workbench.add',{title:'同名节点测试',parent:'住宿'})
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
