/*
 * DSH 思维导图工作台 · 应用侧接管桥。
 *
 * 内嵌画布应用内建了「接管模式」扩展点：只要在应用启动前把
 * `window.takeOverApp` 置为 true，并实现 `window.takeOverAppMethods`
 * 的 8 个存取函数，应用就会把内存中的全部状态（导图数据、实例化配置、
 * 语言、本地配置）交给宿主读写，不再使用 localStorage。
 *
 * 本文件即该契约的实现：数据落到工作台自己的服务端接口
 * `/api/dsh-mind-workbench/...`（同源，因此直接带 cookie 请求），
 * 并通过 postMessage 与 DSH 工作台面板通信。
 * 它不修改应用构建产物中的任何业务代码。
 */
(function () {
  'use strict'

  var API = '/api/dsh-mind-workbench'
  var CHANNEL = 'dsh-mind-workbench'
  var SAVE_DELAY = 400
  var PREFERENCE_DELAY = 600

  var state = {
    documentId: null,
    data: null,
    language: 'zh',
    mindMapConfig: null,
    localConfig: null,
    offline: false
  }

  var saveTimer = null
  var preferenceTimer = null
  var pendingPreferences = {}
  var saving = false, pendingWrite = Promise.resolve(), failedWrite = null
  var saveQueued = false
  var dirtyNotified = false

  function fallbackDocument() {
    return {
      root: { data: { text: 'DSH 思维导图' }, children: [] },
      theme: { template: 'avocado', config: {} },
      layout: 'logicalStructure',
      config: {},
      view: null
    }
  }

  function notify(type, detail) {
    var message = { channel: CHANNEL, type: type }
    if (detail) {
      for (var key in detail) {
        if (Object.prototype.hasOwnProperty.call(detail, key)) message[key] = detail[key]
      }
    }
    try {
      window.parent.postMessage(message, window.location.origin)
    } catch (error) {
      /* 宿主不是同源父窗口时忽略，应用自身仍可正常工作 */
    }
  }

  function reportError(scope, error) {
    notify('error', { scope: scope, message: String((error && error.message) || error) })
  }

  function flushSave() {
    if (state.offline || !state.data || !state.documentId) return
    if (saving) {
      saveQueued = true
      return
    }
    saving = true
    clearTimeout(saveTimer)
    pendingWrite = fetch(API + '/session/data', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ documentId: state.documentId, data: state.data })
    })
      .then(function (response) {
        if (!response.ok) throw new Error('HTTP ' + response.status)
        return response.json()
      })
      .then(function (payload) {
        failedWrite=null
        if(saveQueued)return
        dirtyNotified = false
        notify('saved', { documentId: state.documentId, updatedAt: payload.updatedAt || null })
      })
      .catch(function (error) {
        failedWrite=error
        reportError('save', error)
      })
      .then(function () {
        saving = false
        if (saveQueued) {
          saveQueued = false
          scheduleSave()
        }
      })
  }

  function scheduleSave() {
    clearTimeout(saveTimer)
    saveTimer = setTimeout(flushSave, SAVE_DELAY)
  }

  // 有未落盘改动时通知一次宿主，用于面板上的「正在保存」状态与关闭前刷新。
  function markDirty() {
    if (dirtyNotified) return
    dirtyNotified = true
    notify('dirty')
  }

  // 页面隐藏或卸载时用 sendBeacon 尽力补一次落盘：同步 fetch 在卸载阶段不可靠。
  function flushBeacon() {
    if (state.offline || !state.data || !state.documentId) return
    var body = JSON.stringify({ documentId: state.documentId, data: state.data })
    try {
      if (navigator.sendBeacon) navigator.sendBeacon(API + '/session/data', new Blob([body], { type: 'application/json' }))
      else flushSave()
    } catch (error) {
      /* 卸载阶段的尽力而为，失败即放弃 */
    }
  }

  function flushPreferences() {
    if (state.offline) return
    var payload = pendingPreferences
    pendingPreferences = {}
    if (!Object.keys(payload).length) return
    fetch(API + '/session/preferences', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload)
    })
      .then(function (response) {
        if (!response.ok) throw new Error('HTTP ' + response.status)
        return response.json()
      })
      .then(function () {
        notify('preferences-saved')
      })
      .catch(function (error) {
        reportError('preferences', error)
      })
  }

  function schedulePreferences(patch) {
    for (var key in patch) {
      if (Object.prototype.hasOwnProperty.call(patch, key)) pendingPreferences[key] = patch[key]
    }
    clearTimeout(preferenceTimer)
    preferenceTimer = setTimeout(flushPreferences, PREFERENCE_DELAY)
  }

  // 接管模式开关必须在应用脚本执行前生效；index.html 的 head 里已置位，
  // 这里再置一次，避免桥被单独引入时行为不一致。
  window.takeOverApp = true

  // 画布源码在首次打开时会弹「网页版仅供试用，请下载客户端」的提示框。
  // 内置工作台是完整功能，这里预置它自己的去重标志，避免每次新环境都弹一次。
  try {
    if (!window.localStorage.getItem('webUseTip')) window.localStorage.setItem('webUseTip', '1')
  } catch (error) {
    /* localStorage 不可用时忽略，仅表现为多弹一次提示 */
  }

  window.takeOverAppMethods = {
    getMindMapData: function () {
      return state.data
    },
    saveMindMapData: function (data) {
      state.data = data
      markDirty()
      scheduleSave()
    },
    getMindMapConfig: function () {
      return state.mindMapConfig
    },
    saveMindMapConfig: function (config) {
      state.mindMapConfig = config
      schedulePreferences({ mindMapConfig: config })
    },
    getLanguage: function () {
      return state.language
    },
    saveLanguage: function (language) {
      state.language = language
      schedulePreferences({ language: language })
    },
    getLocalConfig: function () {
      return state.localConfig
    },
    saveLocalConfig: function (config) {
      state.localConfig = config
      schedulePreferences({ localConfig: config })
    }
  }

  function boot() {
    return fetch(API + '/session' + location.search, { credentials: 'same-origin', cache: 'no-store' })
      .then(function (response) {
        if (!response.ok) throw new Error('HTTP ' + response.status)
        return response.json()
      })
      .then(function (payload) {
        state.documentId = payload.documentId
        state.data = (payload.document && payload.document.data) || fallbackDocument()
        state.language = payload.language || 'zh'
        state.mindMapConfig = payload.mindMapConfig || null
        state.localConfig = payload.localConfig || null
      })
      .catch(function (error) {
        state.offline = true
        state.documentId = null
        state.data = fallbackDocument()
        reportError('boot', error)
      })
  }

  // Geometry is used only at capture time. An edit always targets a document
  // and a stable node uid, never whichever label occupies the old pixels.
  function plainName(data) {
    if (!data.richText) return String(data.text || '').trim()
    const template = document.createElement('template')
    template.innerHTML = String(data.text || '')
    return template.content.textContent.trim()
  }
  function snapshotNodes(rect) {
    const map = window.dshMindWorkbench.mindMap
    if (!map || state.offline || !state.documentId) return null
    const nodes = []
    const active = new Set(map.renderer.activeNodeList.map(node => node.uid))
    function visit(node, parent) {
      const { uid } = node.data
      const label = plainName(node.data)
      let include = !rect
      if (rect && uid) {
        const box = map.renderer.findNodeByUid(uid)?.group?.node?.getBoundingClientRect()
        if (box?.width && box.height) {
          const [x,y,w,h] = rect
          const dx = Math.min(x+w,box.right)-Math.max(x,box.left)
          const dy = Math.min(y+h,box.bottom)-Math.max(y,box.top)
          include = dx>0 && dy>0 && dx*dy >= box.width*box.height*0.45
        }
      }
      if (include && uid && label) nodes.push({uid,label,parent,active:active.has(uid),children:node.children?.length || 0})
      for (const child of node.children || []) visit(child, {uid,label})
    }
    const tree=map.getData(false)
    visit(tree, null)
    return {doc:state.documentId, cropped:!!rect, nodes, revision:removalRevision(tree)}
  }

  function lookupNode(doc, uid) {
    const map = window.dshMindWorkbench.mindMap
    if (state.offline || state.documentId !== doc || !map) return null
    const node = map.renderer.findNodeByUid(uid)
    return node?.uid === uid ? node : null
  }
  function locateNode(doc, uid) {
    if (!lookupNode(doc,uid)) return false
    window.dshMindWorkbench.mindMap.execCommand('GO_TARGET_NODE', uid)
    return true
  }

  // Use the editor command so layout, edges, undo history and autosave agree.
  // Do not report success until the editor has exported the change AND saved it.
  let changingNode = false
  const previousLabels = new Map()
  async function renameNode(doc, uid, before, after, request, undo) {
    const api = window.dshMindWorkbench
    if (changingNode || typeof after!=='string' || !after.trim() || after.length>160 || /[<>\u0000-\u001f]/.test(after)) return 'invalid'
    const node = lookupNode(doc, uid)
    if (!node || plainName(node.getData()) !== before) return 'changed'
    if (api.mindMap.renderer.textEdit?.isShowTextEdit()) return 'editing'
    changingNode = true
    try {
      const rich = !!node.getData('richText')
      const original = node.getData('text')
      const previous = previousLabels.get(request)
      let text = after
      if (undo && previous?.uid === uid && previous.value === original) {
        text = previous.original
      } else if (rich) {
        // Preserve inline styles. Never interpret model output as markup.
        const template = document.createElement('template')
        template.innerHTML = original
        const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_TEXT)
        let part, first = true
        while ((part = walker.nextNode())) {
          if (!part.nodeValue.trim()) continue
          part.nodeValue = first ? after : ''
          first = false
        }
        if (first) return 'invalid'
        text = template.innerHTML
      }
      node.setText(text, rich)
      const exported = n => n && (n.data?.uid === uid ? plainName(n.data) === after : n.children?.some(exported))
      for (let i=0; i<120 && !exported(state.data?.root); i++) {
        await new Promise(resolve=>setTimeout(resolve,25))
      }
      if (!exported(state.data?.root)) return 'unsaved'
      await api.settle()
      const latest = lookupNode(doc,uid)
      if (!latest || plainName(latest.getData()) !== after) return 'changed'
      if (undo) previousLabels.delete(request)
      else {
        if (previousLabels.size >= 50) previousLabels.delete(previousLabels.keys().next().value)
        previousLabels.set(request, {uid, original, value:latest.getData('text')})
      }
      return 'saved'
    } catch {
      return 'unsaved'
    } finally {
      changingNode = false
    }
  }

  function treeEntry(root, uid, parent=null) {
    if (!root) return
    if (root.data?.uid===uid) return {node:root,parent}
    for (const item of root.children||[]) {
      const found=treeEntry(item,uid,root)
      if (found) return found
    }
  }
  function pointsTo(root, uid) {
    return root.data.associativeLineTargets?.includes(uid) ||
      root.children?.some(item=>pointsTo(item,uid))
  }
  function branchRevision(node,autoDirection=false) {
    // Moving the selection, collapsing a node or reopening the editor is not
    // a content edit. Include labels, formatting, notes, images and links.
    const {isActive,expand,...data}=node.data
    if (autoDirection) delete data.dir
    if (data.imgMap && !Object.keys(data.imgMap).length) delete data.imgMap
    return JSON.stringify(Object.keys(data).sort().map(k=>[k,data[k]]))
  }
  // Address precisely one parent in the document captured at send time. Undo
  // removes only that inserted leaf, never the last arbitrary canvas command.
  async function changeBranch({doc,uid,parentId,ancestor,before,after,revision},undo) {
    const api=window.dshMindWorkbench, map=api.mindMap
    if (changingNode || !uid || !parentId || typeof after!=='string' || !after.trim() ||
        after.length>160 || /[<>\u0000-\u001f]/.test(after)) return {status:'invalid'}
    const target=lookupNode(doc,parentId)
    if (!target || target.isGeneralization) return {status:'changed'}
    if (map.renderer.textEdit?.isShowTextEdit()) return {status:'editing'}
    changingNode=true
    try {
      const tree=map.getData(false)
      const parent=treeEntry(tree,parentId)
      if (!parent || plainName(parent.node.data)!==before || (parent.parent?.data.uid||null)!==ancestor)
        return {status:'changed'}
      const child=treeEntry(tree,uid)
      if (undo) {
        const node=lookupNode(doc,uid)
        if (!node || node.isRoot || child?.parent?.data.uid!==parentId ||
            child.node.children?.length || pointsTo(tree,uid) || branchRevision(child.node)!==revision)
          return {status:'branchEdited'}
        map.execCommand('REMOVE_NODE',[node])
      } else {
        if (child || parent.node.children?.some(n=>plainName(n.data).replace(/\s+/g,'')===after.replace(/\s+/g,'')))
          return {status:'duplicateNode'}
        const label=document.createElement('p')
        label.textContent=after
        const rich=map.renderer.hasRichTextPlugin()
        map.execCommand('INSERT_CHILD_NODE',false,[target],{
          uid,text:rich?label.outerHTML:after,richText:rich,isActive:false
        })
      }
      const matches=root=>{
        if (!root || state.documentId!==doc) return false
        const found=treeEntry(root,uid)
        return undo?!found:found?.parent?.data.uid===parentId&&plainName(found.node.data)===after
      }
      for (let i=0;i<120&&!matches(state.data?.root);i++) {
        await new Promise(resolve=>setTimeout(resolve,25))
      }
      if (!matches(state.data?.root)) return {status:'unsaved'}
      await api.settle()
      const saved=map.getData(false)
      if (!matches(saved)||!matches(state.data?.root)) return {status:'changed'}
      return {status:'saved',revision:undo?undefined:branchRevision(treeEntry(saved,uid).node)}
    } catch {
      return {status:'unsaved'}
    } finally {
      changingNode=false
    }
  }

  // Keep the actual tree and its comparison data inside the editor. A message
  // may contain a preview, never the backup of a deleted branch.
  let comparedTree, revisionId, lastRemoval
  function contentKey(tree) {
    if (!tree) return
    // In a two-sided layout the editor redistributes first-level branches
    // after insert/remove. Compare the ordered nodes, not that derived side.
    const balanced=window.dshMindWorkbench.mindMap?.getLayout()==='mindMap'
    function signature(node,depth) {
      return [branchRevision(node,balanced&&depth===1),
        (node.children||[]).map(child=>signature(child,depth+1))]
    }
    return JSON.stringify(signature(tree,0))
  }
  function removalRevision(tree) {
    const key=contentKey(tree)
    if (key!==comparedTree) {
      comparedTree=key
      revisionId=crypto.randomUUID()
    }
    return revisionId
  }
  // Collapse nested selections into disjoint subtrees and count even hidden
  // descendants. An overlap with the map centre can never select the root.
  function removalScope(tree, ids) {
    const targets=new Set(ids), seen=new Set(), removed=new Set(), branches=[]
    if (!targets.size || targets.has(tree.data.uid)) return
    let valid=true, links=0
    function visit(n,parent,branch) {
      const id=n.data.uid
      if (!id || seen.has(id)) valid=false
      seen.add(id)
      if (!branch && targets.has(id)) {
        branch={uid:id,label:plainName(n.data),parent:plainName(parent.data),count:0}
        branches.push(branch)
      }
      if (branch) { removed.add(id); branch.count++ }
      for (const child of n.children||[]) visit(child,n,branch)
    }
    visit(tree)
    if (!valid||ids.some(id=>!removed.has(id))) return
    function countLinks(n) {
      for (const id of n.data.associativeLineTargets||[])
        if (removed.has(id)||removed.has(n.data.uid)) links++
      for (const c of n.children||[]) countLinks(c)
    }
    countLinks(tree)
    return {branches,links,total:removed.size,removed}
  }
  function previewRemoval(doc,revision,ids,visible) {
    const map=window.dshMindWorkbench.mindMap
    if (!map||state.offline||state.documentId!==doc) return
    const tree=map.getData(false)
    if (revision!==removalRevision(tree)) return
    const scope=removalScope(tree,ids)
    if (!scope) return
    const {branches,links,total}=scope
    const outside=visible?total-visible.filter(id=>scope.removed.has(id)).length:0
    return {branches,links,total,revision,doc,outside}
  }
  function pruneBranches(node,removed) {
    const d=node.data
    for (let i=(d.associativeLineTargets?.length||0)-1;i>=0;i--) {
      const id=d.associativeLineTargets[i]
      if (!removed.has(id)) continue
      d.associativeLineTargets.splice(i,1)
      d.associativeLinePoint?.splice(i,1)
      d.associativeLineTargetControlOffsets?.splice(i,1)
      delete d.associativeLineText?.[id]
      delete d.associativeLineStyle?.[id]
    }
    if (node.children) {
      node.children=node.children.filter(c=>!removed.has(c.data.uid))
      node.children.forEach(c=>pruneBranches(c,removed))
    }
  }
  async function changeRemoval({doc,revision,branches,total,links},request,undo) {
    const api=window.dshMindWorkbench,map=api.mindMap
    if (changingNode||!map||state.offline||state.documentId!==doc) return 'changed'
    if (map.renderer.textEdit?.isShowTextEdit()) return 'editing'
    const original=map.getData(false)
    const current=removalRevision(original)
    let next
    if (undo) {
      if (lastRemoval?.request!==request||lastRemoval?.after!==current) return 'removalExpired'
      next=structuredClone(lastRemoval.tree)
    } else {
      if (current!==revision) return 'removalStale'
      const scope=removalScope(original,branches.map(b=>b.uid))
      if (!scope||scope.total!==total||scope.links!==links||
        JSON.stringify(scope.branches)!==JSON.stringify(branches)) return 'removalStale'
      next=structuredClone(original)
      pruneBranches(next,scope.removed)
    }
    const expected=contentKey(next)
    changingNode=true
    try {
      // One editor history entry for the complete set, including incoming
      // connectors. Never dispatch a blind "undo last command".
      map.execCommand('CLEAR_ACTIVE_NODE')
      map.updateData(next)
      for (let i=0;i<120&&contentKey(state.data?.root)!==expected;i++)
        await new Promise(resolve=>setTimeout(resolve,25))
      if (contentKey(state.data?.root)!==expected) throw Error('Export not ready')
      await api.settle()
      const saved=map.getData(false)
      if (state.documentId!==doc||contentKey(saved)!==expected||contentKey(state.data?.root)!==expected)
        return 'changed'
      lastRemoval=undo?null:{request,after:removalRevision(saved),tree:original}
      return 'saved'
    } catch {
      if (state.documentId===doc&&contentKey(map.getData(false))===expected) {
        map.updateData(original)
      }
      return 'unsaved'
    } finally {
      changingNode=false
    }
  }

  window.dshMindWorkbench = {
    snapshotNodes, locateNode, renameNode, changeBranch, previewRemoval, changeRemoval,
    state: state,
    flush: flushSave,
    settle: async function(){
      if(saving)await pendingWrite
      if(dirtyNotified){flushSave(); await pendingWrite}
      if(failedWrite || dirtyNotified)throw Error('还有改动未保存，暂未切换导图。')
    },
    reload: function () {
      window.location.reload()
    }
  }

  window.addEventListener('message', function (event) {
    if (event.origin !== window.location.origin) return
    var message = event.data
    if (!message || message.channel !== CHANNEL) return

    if (message.type === 'snapshot') {
      flushSave()
      notify('snapshot', {
        requestId: message.requestId || null,
        documentId: state.documentId,
        data: state.data,
        offline: state.offline
      })
    } else if (message.type === 'flush') {
      flushSave()
    } else if (message.type === 'reload') {
      window.location.reload()
    } else if (message.type === 'command' && typeof message.command === 'string') {
      if (window.$bus && typeof window.$bus.$emit === 'function') {
        window.$bus.$emit('execCommand', message.command)
      }
    }
  })

  window.addEventListener('pagehide', flushBeacon)
  if (typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') flushBeacon()
    })
  }

  // 「教程」等包内文档链接：在画布内以浮层打开。
  // 画布源码用的是 target="_blank"，在桌面壳里会被 window.open 策略拦掉（点了没反应），
  // 所以这里自己接管，保证一定打得开，而且不丢画布状态。
  var DOC_PREFIX = API + '/app/docs/'

  function openDocOverlay(href) {
    var existing = document.getElementById('dshMindDocOverlay')
    if (existing && existing.parentNode) existing.parentNode.removeChild(existing)

    var overlay = document.createElement('div')
    overlay.id = 'dshMindDocOverlay'
    overlay.setAttribute('style', 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:2147483000;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:24px')

    var panel = document.createElement('div')
    panel.setAttribute('style', 'position:relative;width:100%;max-width:920px;height:100%;max-height:80vh;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 24px 64px rgba(0,0,0,.32)')

    var close = document.createElement('button')
    close.type = 'button'
    close.textContent = '关闭'
    close.setAttribute('style', 'position:absolute;top:10px;right:12px;z-index:2;padding:4px 12px;font:inherit;font-size:13px;line-height:20px;cursor:pointer;color:#1f2329;background:#fff;border:1px solid #dcdfe6;border-radius:6px')
    close.onclick = function () {
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay)
    }

    var frame = document.createElement('iframe')
    frame.src = href
    frame.setAttribute('title', '教程')
    frame.setAttribute('style', 'width:100%;height:100%;border:0;background:#fff')

    panel.appendChild(close)
    panel.appendChild(frame)
    overlay.appendChild(panel)
    overlay.addEventListener('click', function (event) {
      if (event.target === overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay)
    })
    document.body.appendChild(overlay)
  }

  // 捕获阶段拦截，避免画布的 target="_blank" 先被处理。
  document.addEventListener('click', function (event) {
    var node = event.target
    while (node && node !== document.body) {
      if (node.tagName === 'A') break
      node = node.parentNode
    }
    if (!node || node.tagName !== 'A') return
    var href = node.getAttribute('href') || ''
    if (href.indexOf(DOC_PREFIX) !== 0) return
    event.preventDefault()
    openDocOverlay(href)
  }, true)

  window.onload = function () {
    boot().then(function () {
      if (typeof window.initApp !== 'function') {
        notify('error', { scope: 'boot', message: '应用初始化入口不可用。' })
        return
      }
      if (window.$bus && typeof window.$bus.$on === 'function') {
        window.$bus.$on('app_inited', function (mindMap) {
          window.dshMindWorkbench.mindMap = mindMap
          window.bindDSHCanvas()
          notify('ready', {
            documentId: state.documentId,
            language: state.language,
            offline: state.offline
          })
        })
      }
      function start(){if(innerWidth<2 || innerHeight<2){requestAnimationFrame(start);return} window.initApp()}
      requestAnimationFrame(start)
    })
  }
})()

// Retain the editor's own shortcuts, node operations, themes and exports.
// The DSH header owns the document; the DSH bubble owns model access.
;(function(){
  const disable=new Set(['目录','新建','打开','另存为','导入','AI','AI助手','AI 对话','AI对话','AI一键生成','AI 生成','AI生成','New','Open','Import','Save as','Save As','Catalog'])
  function tools(){
    for(const button of document.querySelectorAll('.toolbarBtn,.el-dropdown-menu__item')){
      const name=button.textContent.trim().replace(/\s+/g,' ')
      if(!name||button.dataset.local==='hidden'||button.dataset.local===name)continue
      if(disable.has(name))button.style.setProperty('display','none','important')
      button.dataset.local=disable.has(name)?'hidden':name
    }
  }

  let scheduled=false
  const observer=new MutationObserver(records=>{
    if(scheduled)return
    for(const record of records)for(const n of record.addedNodes){
      if(n.nodeType!==1||!(n.matches('.toolbarBtn,.el-dropdown-menu__item')||n.querySelector('.toolbarBtn,.el-dropdown-menu__item')))continue
      scheduled=true;requestAnimationFrame(()=>{scheduled=false;tools()});return
    }
  })
  observer.observe(document.body,{childList:true,subtree:true})
  let x=0,y=0,scale=1,auto=false,seq=0,lastW=0,lastH=0
  function fit(){
    const m=window.dshMindWorkbench?.mindMap
    if(!m||innerWidth<48||innerHeight<70)return
    m.resize()
    if(!m.draw.rbox().width)return
    m.view.fit(()=>{},false,Math.max(10,Math.min(innerWidth<630?30:96,(innerHeight-130)/3)))
    x=m.view.x;y=m.view.y;scale=m.view.scale;auto=true
    lastW=innerWidth;lastH=innerHeight
  }
  function onReady(){
    const api=window.dshMindWorkbench
    const m=api.mindMap
    if(!m)return
    api.fit=fit;tools()
    const restored=!!api.state?.data?.view
    let checks=0
    const measured=()=>{
      if(++checks>100)return
      const box=m.draw.rbox()
      if(box.width<8||box.height<8||!innerWidth||!innerHeight){requestAnimationFrame(measured);return}
      if(!restored||box.right<40||box.bottom<60||box.left>innerWidth-40||box.top>innerHeight-40)fit()
      lastW=innerWidth;lastH=innerHeight
    }
    requestAnimationFrame(()=>requestAnimationFrame(measured))
    addEventListener('resize',()=>{
      if(innerWidth<=0||innerHeight<=0)return
      clearTimeout(seq)
      seq=setTimeout(()=>{
        if(!innerWidth||!innerHeight||(lastW===innerWidth&&lastH===innerHeight))return
        const unchanged=auto&&Math.abs(m.view.x-x)<2&&Math.abs(m.view.y-y)<2&&Math.abs(m.view.scale-scale)<.01
        m.resize()
        if(unchanged)fit()
        lastW=innerWidth;lastH=innerHeight
      },125)
    })
  }
  window.bindDSHCanvas=onReady
})()
