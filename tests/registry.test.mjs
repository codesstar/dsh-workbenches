import test from 'node:test'
import assert from 'node:assert/strict'
import {discover,shortlist,descriptions} from '../packages/dsh-desktop-workbenches/registry.mjs'
import {cleanText} from '../overlays/@deepseek-ai/dsh-llm-pi-ai/lib/clean.mjs'
import {readFileSync} from 'node:fs'
const catalog=discover('workbenches'), ids=[...catalog.apps.keys()]
const names=list=>list.map(r=>r.name)
test('四个工作台和各自的示例随仓库提供',()=>{
 assert.equal(ids.length,4)
 for(const v of catalog.apps.values())assert.equal(v.examples.length,2)
 assert.ok(catalog.apps.get('lime-room').html)
 assert.equal(new Set(shortlist(catalog,ids,'可以用哪些工作台').map(i=>i.app)).size,4)
})
for(const [prompt,op] of [
 ['目前的思维导图是哪个','dsh-mind-workbench.inspect'],['我在写哪篇轻发稿件','dsh-qingfa.inspect'],
 ['查看最近的轻发草稿','dsh-qingfa.inspect'],['当前选中的是哪条反馈','dsh-feedback-inbox.inspect'],
 ['帮忙取消预订','lime-room.cancel'],['会议改期','lime-room.reschedule'],
 ['帮我存个草稿','dsh-qingfa.create'],['发一篇文章到公众号','dsh-qingfa.prepare'],['可以帮我群发吗','dsh-qingfa.prepare'],
 ['帮我画一张周末出游计划的思维导图','dsh-mind-workbench.create'],['画一张周末城市漫游的思维导图','dsh-mind-workbench.create'],
 ['建一张组织关系图','dsh-mind-workbench.create'],['查一下还有几条反馈没解决','dsh-feedback-inbox.counts'],
 ['我想看看最近的反馈','dsh-feedback-inbox.counts'],['还有哪些待处理','dsh-feedback-inbox.counts'],
 ['帮我把这一块换成 亲密关系','dsh-mind-workbench.rename'],['帮我增加一个 人员安排','dsh-mind-workbench.add'],
 ['这一半帮我去掉','dsh-mind-workbench.remove'],['删除导图分支','dsh-mind-workbench.remove'],
 ['明天下午帮忙订个会议室','lime-room.book'],['帮我新增一条反馈','dsh-feedback-inbox.capture']
])test(prompt,()=>assert.ok(names(shortlist(catalog,ids,prompt)).includes(op)))
test('查看列表只读，修改原图需确认，单个工作台内候选完整',()=>{
 const map='dsh-mind-workbench',box='dsh-feedback-inbox'
 assert.equal(catalog.routes.get(map+'.rename').mode,'confirm')
 assert.equal(catalog.routes.get(map+'.add').mode,'confirm')
 assert.equal(catalog.routes.get(map+'.remove').mode,'confirm')
 assert.equal(catalog.routes.get(box+'.counts').mode,'read')
 assert.deepEqual(names(shortlist(catalog,[map],'把这一块换成别的',null,6)).sort(),[map+'.add',map+'.create',map+'.inspect',map+'.remove',map+'.rename'])
 assert.deepEqual(Object.keys(catalog.routes.get(box+'.counts').fields),['status'])
})
test('停用和指定范围优先于历史追问',()=>{
 const only=shortlist(catalog,['lime-room'],'轻发，继续存草稿','dsh-qingfa.create')
 assert.equal(only.length,4);assert.ok(only.every(x=>x.app==='lime-room'))
 assert.deepEqual(shortlist(catalog,[],'记录一下'),[])
})
test('模拟 50 个工作台，模型首轮最多收到四条操作，不含页面代码和引导',()=>{
 const c={apps:new Map(catalog.apps),routes:new Map(catalog.routes)}
 for(let i=0;i<46;i++){
  const app='lab-'+i,name=app+'.run'
  c.apps.set(app,{title:'测试'+i,description:'图片去重'})
  c.routes.set(name,{app,name,fields:{},summary:'查找重复照片',mode:'read'})
 }
 const ops=descriptions(c,shortlist(c,[...c.apps.keys()],'我想给照片去重'))
 assert.ok(ops.length>0&&ops.length<=4)
 assert.doesNotMatch(JSON.stringify(ops),/examples|<html|app\.html/)
})
test('普通文本不显示伪造工具调用',()=>assert.equal(cleanText('to=bash (json {"cmd":"pwd"})\n这里是原文'),'这里是原文'))
test('没有随包交付平台发布连接',()=>assert.doesNotMatch(readFileSync('overlays/@deepseek-ai/dsh-web-frontend/dist/assets/virtual-qingfa.html','utf8'),/127\.0\.0\.1:4110/))
test('轻发只内嵌已核对的纸飞机示例图，个人主页不携带照片或真实统计', async()=>{
 const {createHash}=await import('node:crypto')
 const html=readFileSync('overlays/@deepseek-ai/dsh-web-frontend/dist/assets/virtual-qingfa.html','utf8')
 const images=[...html.matchAll(/data:image\/(?!svg\+xml)([\w+-]+);base64,([A-Za-z0-9+/=]+)/g)]
 assert.deepEqual(images.map(([,type,encoded])=>[type,createHash('sha256').update(Buffer.from(encoded,'base64')).digest('hex')]),[
  ['webp','861f4b68ccc5b54bfc12aaf79a330c6ba6dca46ab37ab6a32034741940697c79']
 ])
 const stats=html.match(/<div class="rn-stats">(.+?)<\/div>/)?.[1]
 assert.ok(stats)
 assert.equal((stats.match(/<b>—<\/b>/g)||[]).length,3)
 assert.doesNotMatch(stats,/\d/)
})

test('留座的改期和取消按原会议确认，不覆盖冲突、重名或已改变的预订',async()=>{
 const {runInNewContext}=await import('node:vm')
 const html=catalog.apps.get('lime-room').html
 // Use the same application entry point that a sandboxed renderer receives.
 const {invoke,day}=runInNewContext(html.split('<script>')[1].split('</script>')[0]+'\n;({invoke,day})',{
   document:{addEventListener(){}},window:{addEventListener(){}}
 },{timeout:1000})
 const first={topic:'设计讨论',room:'听雨',date:day(1),start:14,minutes:60,people:5}
 const second={...first,topic:'团队同步',start:16}
 const mine=[first,second]
 const call=(action,data,phase='preview')=>invoke({db:{rev:1,state:{mine}},action,phase,data})
 assert.ok(call('cancel',{}).ask)
 assert.ok(call('reschedule',{topic:first.topic,time:'16:00'}).ask)
 assert.ok(call('reschedule',{topic:first.topic,time:'14:13'}).ask)
 assert.ok(call('reschedule',{topic:first.topic,people:9}).ask)
 const next={topic:first.topic,time:'13:30',people:4}
 const plan=call('reschedule',next)
 assert.ok(plan.confirm&&!plan.state)
 const moved=call('reschedule',next,'confirm')
 assert.equal(moved.target,plan.target)
 assert.equal(moved.state.mine[0].start,13.5)
 assert.equal(moved.state.mine[0].people,4)
 assert.equal(first.start,14)
 assert.equal(moved.state.mine[1],second)
 assert.ok(call('cancel',{topic:first.topic}).confirm)
 assert.equal(call('cancel',{topic:first.topic},'confirm').state.mine.length,1)
 mine.push({...first,date:day(2)})
 assert.ok(call('cancel',{topic:first.topic}).ask)
 assert.ok(call('reschedule',next).ask)
 assert.ok(call('reschedule',{...next,originalDate:first.date}).confirm)
})
