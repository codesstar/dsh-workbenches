import {open} from './common.mjs'
import assert from 'node:assert/strict'
export async function check(t){
 const {p,wait,snap}=t
 const {l,tap,send,until,resize}=await open(t)
 await p.getByText('新会话',{exact:true}).filter({visible:true}).first().click()
 await l('[class*="_heroWorkspaceRow"]').first().waitFor()
 await wait(550)
 const prompt=process.env.REL?'新建一张产品小组关系图，林悠负责设计，陈晓负责开发，罗晴负责测试，设计给开发交稿，开发向测试提测，测试向设计反馈。请在图上画出三个人的直接关系。':'帮我画张思维导图，主题是「第一次去京都」，分成交通、散步路线、吃什么和行前准备，每个分支帮我想两个具体要点。'
 await send(prompt)
 const tag=process.env.REL?'关系':'导图'
 await until('[data-map=open]',tag+'对话新建')
 await wait(1700);await snap(tag+'卡片')
 const doc=await l('[data-map-doc]').last().getAttribute('data-map-doc')
 await tap('[data-map=open]')
 await l('.mapFrame').waitFor()
 await wait(2410);await snap(tag+'生成结果')
 const info=()=>l('.mapFrame').evaluate(e=>{const w=e.contentWindow,m=w.dshMindWorkbench.mindMap;return [w.dshMindWorkbench.state.documentId,m.draw.rbox().x,m.draw.rbox().y,m.draw.rbox().w,m.draw.rbox().h,m.view.x,m.view.y,m.view.scale,m.width,m.height,!!m.associativeLine]})
 console.log('first',JSON.stringify(await info()))
 assert.equal((await info())[0],doc)
 const count=await p.frameLocator('.mapFrame').locator('.smm-node').count()
 assert.ok(count>=4, 'editor should contain editable nodes')
 // SVG groups may have no innerText. Read the mounted editor's live tree.
 const tree=await l('.mapFrame').evaluate(e=>e.contentWindow.dshMindWorkbench.mindMap.getData(false))
 assert.ok(tree.children?.length>=2)
 const content=JSON.stringify(tree)
 assert.match(content,process.env.REL?/林悠|陈晓|罗晴/:/京都/)
 if(process.env.REL)assert.match(content,/associativeLineTargets/)
 console.log('canvas',count)
 if(await l('.tsTry:visible').count())await tap('.tsTry')
 else await tap('.tsTitle')
 await l('.tsTab:visible').first().waitFor()
 await snap(tag+'切换')
 await p.keyboard.press('Escape')
 await l('.mapFrame').evaluate(e=>e.contentWindow.dshMindWorkbench.mindMap.view.fit(()=>{},false,94))
 await wait(450);await snap(tag+'适配')
 console.log('fit',JSON.stringify(await info()))
 await resize(432,790);await wait(940);await snap(tag+'窄屏结果')
}
