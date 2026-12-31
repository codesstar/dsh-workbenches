// Real, empty, locally installed tools. These recipes never include business records.
const field=(id,label,type='text',extra={})=>({id,label,type,...extra})
const memo=(label='备注')=>field('note',label,'memo')
const date=label=>field('date',label,'date')
const person=field('owner','负责人')
const stage=(label,...options)=>field('stage',label,'select',{options})
const value=(label,unit)=>field('amount',label,'number',{unit,min:0})
const sum=label=>({label,op:'sum',field:'amount'})
const count={label:'总条数',op:'count'}
const due={label:'今天到期',op:'today',field:'date'}
const move=label=>({label,op:'next',field:'stage'})
const close=label=>({label,op:'toggle',field:'done'})
const check=field('done','完成','check')
const recipe=(id,name,category,subtitle,noun,layout,title,fields,actions=[],metrics=[],ink='blue')=>({
  id:'studio-'+id,category,ink,spec:{name,subtitle,noun,layout,fields:[field('title',title),...fields],
  group:fields.find(f=>f.type==='select')?.id||'',actions,metrics:[count,...metrics]}})
export const recipes=[
  recipe('meet','会议纪要','效率','记下决议、负责人和到期日','决议','table','会议决议',[person,date('到期日'),check,memo('会议原文')],[close('切换完成')],[due],'rose'),
  recipe('pr','项目进度','协作','跟踪里程碑、风险与负责人','里程碑','board','里程碑',[stage('进度','待开始','进行中','已交付'),person,date('到期日'),memo('风险')],[move('推进')],[due],'violet'),
  recipe('slides','演示提纲','创作','按页整理主旨、讲稿和作图思路','页面','cards','页面标题',[field('message','核心信息'),memo('讲稿'),field('visual','作图思路','memo'),check],[close('切换完稿')],[],'amber'),
  recipe('xz','门店选址','业务','比较地段、租金、客流与考察进展','地址','table','地点',[value('月租金','元'),field('visits','日客流','number',{min:0}),stage('进展','待考察','跟进中','备选','放弃'),memo()],[move('推进')],[{label:'平均租金',op:'avg',field:'amount'}],'aqua'),
  recipe('board','账号看板','业务','汇总各平台阅读量和互动量','发布记录','table','作品标题',[field('channel','平台'),date('发布日期'),value('阅读量','次'),field('likes','互动量','number',{min:0})],[],[sum('总阅读量'),{label:'总互动量',op:'sum',field:'likes'}],'blue'),
  recipe('canvas','灵感墙','创作','用便签整理点子和素材线索','灵感','cards','想法',[memo('灵感细节'),field('source','来源'),stage('状态','待整理','可用','已采用')],[move('推进')],[],'violet'),
  recipe('gz','更新追踪','效率','记录各产品的版本和重要变化','版本','table','产品或功能',[field('version','版本'),date('更新日'),memo('变化'),check],[close('切换已读')],[],'mint'),
  recipe('school','学习计划','学习','安排知识点和复习日期','知识点','board','要学的内容',[stage('掌握程度','待学习','在学','已掌握'),date('复习日'),memo('学习笔记')],[move('推进')],[{...due,label:'今天复习'}],'blue'),
  recipe('museum','探馆清单','生活','安排想看的展览，记录看展心得','展览','cards','展览名称',[field('place','场馆'),date('参观日'),memo('笔记'),check],[close('切换已看')],[],'sand'),
  recipe('video','分镜脚本','创作','编排画面和旁白，合计视频时长','镜头','table','镜头内容',[memo('旁白'),value('时长','秒'),check],[close('切换完成')],[sum('总时长')],'slate'),
  recipe('personal','个人任务','效率','把待办排进今天，记录完成情况','任务','board','任务名称',[stage('状态','待办','进行中','已完成'),date('到期日'),memo()],[move('推进')],[due,{label:'已完成',op:'eq',field:'stage',value:'已完成'}],'blue')
]
export function registerStudio(registry){
  registry.apps.set('studio-home',{id:'studio-home',studio:true,title:'工作台工坊',description:'继续调整正在制作的工作台草稿。'})
  registry.routes.set('studio-home.design',{app:'studio-home',key:'design',name:'studio-home.design',mode:'draft',
    summary:'只修改当前制作的设计草稿。要试填记录时先出确认框，禁止操作安装版。',
    fields:{spec:'修改后的完整工作台结构',summary:'本次修改',rows:'仅试填时传一条',kind:'仅试填时用 trial'}})
  for(const item of [...recipes,...Array.from({length:24},(_,n)=>({id:'studio-live-'+(n+1)}))]){
    const {id,spec}=item
    const title=spec?.name||'自建工作台'
    registry.apps.set(id,{id,title,studio:true,category:item.category,description:spec?.subtitle||'在当前工作台内查看或管理用户的记录。',version:'1.0.0',author:'DSH'})
    registry.routes.set(id+'.manage',{app:id,key:'manage',name:id+'.manage',mode:'confirm',
      summary:'操作当前工作台，查询由本地执行，新增、修改和删除均需界面确认。',fields:{kind:'按当前工作台结构提交单个操作计划'}})
  }
}
