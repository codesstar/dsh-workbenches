/**
 * DSH 思维导图工作台 · 服务端入口。
 *
 * 职责只有两件事：
 *   1. 把 `app/` 下已经构建好的画布静态应用托管在本工作台自己的
 *      `/api/dsh-mind-workbench/app/` 路径前缀下。宿主渲染进程与 Harness
 *      WebServer 同源，因此工作台面板里的 iframe 属于同源文档，可以直接调用
 *      下面的文档接口，不需要额外的跨源协商。
 *   2. 提供确定性的文档存取接口，让思维导图数据落在 DSH 数据目录
 *      （`cordis.patch.yml` 里的 `dshHomePath('mind-workbench')`）中，
 *      而不是浏览器的 localStorage 里。
 *
 * 静态路由在插件装载时按文件逐个注册：工作台的 fetch 路由按精确路径匹配，
 * 没有目录级通配，因此这里在装载期枚举 `app/` 并一一登记。
 */
import Schema from '@deepseek-ai/schemastery'

import { mkdir, readFile, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { readdirSync } from 'node:fs'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const name = 'dsh-mind-workbench'
// 模块级声明依赖，apply 里直接使用 —— 与 @deepseek-ai/dsh-image-generation 完全相同
// 的写法。tools / systemPrompt 是 Harness 的核心服务：只有这样才能让注册出来的工具
// 真正进入会话的能力清单（用 ctx.inject(['tools'], …) 注册到子作用域是不够的）。
export const inject = ['connection', 'tools', 'systemPrompt']
export const Config = Schema.object({
  root: Schema.string().required()
})

const API = '/api/dsh-mind-workbench'
const APP_URL = `${API}/app`
const APP_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'app')
// mindmap_read 的返回会整段进入对话上下文，必须设上限（见工具实现）。
const MAX_OUTLINE_LINES = 400

const STATE_FILE = 'state.json'
const DOCUMENTS_DIR = 'documents'
const DEFAULT_DOCUMENT_ID = 'default'
const DOCUMENT_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/
const MAX_BODY_BYTES = 8 * 1024 * 1024
const MAX_NAME_LENGTH = 120

const MIME_TYPES = new Map(Object.entries({
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.eot': 'application/vnd.ms-fontobject',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm'
}))

class WorkbenchError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}

export function contentTypeFor(file) {
  return MIME_TYPES.get(extname(file).toLowerCase()) || 'application/octet-stream'
}

function cacheControlFor(file) {
  const extension = extname(file).toLowerCase()
  // 入口页必须每次校验，其余构建产物带 query hash，但仍保持可校验以支持本地重建。
  if (extension === '.html' || extension === '.htm') return 'no-store'
  return 'no-cache'
}

/**
 * Harness 的精确 fetch 路由要求 `/api/` 之后的**每一段路径**都匹配
 * `ENDPOINT_SEGMENT_PATTERN = /^[A-Za-z0-9_$.-]+$/`（依据已安装应用内的 connection 实现）。
 *
 * 百分号编码、空格、非 ASCII 一律会被判为 `invalid exact Fetch route`。
 * 更严重的是：这个校验失败如果发生在**异步链**里，会升级成 unhandled rejection，
 * 进而 `dsh: fatal load failure` 打死整个 Harness（不是只让本插件失效）。
 * 因此登记前必须同步筛一遍：只登记合规路径，其余记录后跳过，绝不抛错。
 */
const ROUTE_SEGMENT_PATTERN = /^[A-Za-z0-9_$.-]+$/

function isRegistrableAppPath(relative) {
  if (!relative || relative.startsWith('/') || relative.includes('\\')) return false
  return relative
    .split('/')
    .every((segment) => segment !== '' && segment !== '.' && segment !== '..' && ROUTE_SEGMENT_PATTERN.test(segment))
}

function collectFilesSync(directory, prefix = '') {
  let entries
  try {
    entries = readdirSync(directory, { withFileTypes: true })
  } catch {
    return []
  }
  const collected = []
  for (const entry of entries) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) collected.push(...collectFilesSync(join(directory, entry.name), relative))
    else if (entry.isFile()) collected.push(relative)
  }
  return collected
}

async function collectFiles(directory, prefix = '') {
  let entries
  try {
    entries = await readdir(directory, { withFileTypes: true })
  } catch {
    return []
  }
  const collected = []
  for (const entry of entries) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) collected.push(...(await collectFiles(join(directory, entry.name), relative)))
    else if (entry.isFile()) collected.push(relative)
  }
  return collected
}

function staticRoute(relative) {
  const file = join(APP_ROOT, relative)
  // 路径必须原样使用：调用方已保证每段都合规（ASCII），不需要也不能做百分号编码。
  const path = `${APP_URL}/${relative}`
  return {
    path,
    methods: ['GET', 'HEAD'],
    requestBody: 'buffered',
    async fetch(request) {
      let payload
      try {
        payload = await readFile(file)
      } catch {
        return new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } })
      }
      const headers = {
        'content-type': contentTypeFor(relative),
        'cache-control': cacheControlFor(relative),
        'content-length': String(payload.byteLength)
      }
      if (request.method === 'HEAD') return new Response(null, { status: 200, headers })
      return new Response(payload, { status: 200, headers })
    }
  }
}

async function readJson(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch {
    return null
  }
}

async function writeJsonAtomic(file, value) {
  await mkdir(dirname(file), { recursive: true })
  const temporary = `${file}.tmp-${process.pid}-${Date.now()}`
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  await rename(temporary, file)
}

function documentFile(root, id) {
  return join(root, DOCUMENTS_DIR, `${id}.json`)
}

async function readBody(request) {
  const declared = Number(request.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) throw new WorkbenchError('请求内容过大。', 413)
  const text = await request.text()
  if (text.length > MAX_BODY_BYTES) throw new WorkbenchError('请求内容过大。', 413)
  if (!text) throw new WorkbenchError('请求需要 JSON 正文。')
  try {
    return JSON.parse(text)
  } catch {
    throw new WorkbenchError('请求正文不是合法 JSON。')
  }
}

function normalizeName(value, fallback) {
  const name = typeof value === 'string' ? value.trim() : ''
  if (!name) return fallback
  if (name.length > MAX_NAME_LENGTH) throw new WorkbenchError(`名称不能超过 ${MAX_NAME_LENGTH} 个字符。`)
  return name
}

function normalizeDocumentId(value) {
  if (value === undefined || value === null || value === '') return DEFAULT_DOCUMENT_ID
  if (typeof value !== 'string' || !DOCUMENT_ID_PATTERN.test(value)) throw new WorkbenchError('文档标识不合法。')
  return value
}

function normalizeData(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new WorkbenchError('思维导图数据必须是对象。')
  if (!value.root || typeof value.root !== 'object') throw new WorkbenchError('思维导图数据缺少根节点。')
  return value
}

function normalizeState(stored) {
  return {
    version: 1,
    activeDocumentId: normalizeDocumentId(stored?.activeDocumentId),
    language: typeof stored?.language === 'string' && stored.language ? stored.language : 'zh',
    mindMapConfig: stored?.mindMapConfig && typeof stored.mindMapConfig === 'object' ? stored.mindMapConfig : {},
    localConfig: stored?.localConfig && typeof stored.localConfig === 'object' ? stored.localConfig : null,
    updatedAt: typeof stored?.updatedAt === 'string' ? stored.updatedAt : null
  }
}

function readState(root) {
  return readJson(join(root, STATE_FILE)).then(normalizeState)
}

async function writeState(root, state) {
  const next = { ...normalizeState(state), updatedAt: new Date().toISOString() }
  await writeJsonAtomic(join(root, STATE_FILE), next)
  return next
}

function readDocument(root, id) {
  return readJson(documentFile(root, id))
}

async function writeDocument(root, document) {
  const next = { ...document, version: 1, updatedAt: new Date().toISOString() }
  await writeJsonAtomic(documentFile(root, document.id), next)
  return next
}

async function listDocuments(root) {
  const directory = join(root, DOCUMENTS_DIR)
  const files = await collectFiles(directory)
  const documents = []
  for (const file of files) {
    if (!file.endsWith('.json')) continue
    const id = file.slice(0, -'.json'.length)
    if (!DOCUMENT_ID_PATTERN.test(id)) continue
    const stored = await readJson(join(directory, file))
    if (!stored || !stored.data) continue
    let size = 0
    try {
      size = (await stat(join(directory, file))).size
    } catch {
      size = 0
    }
    documents.push({
      id,
      name: typeof stored.name === 'string' && stored.name ? stored.name : id,
      createdAt: stored.createdAt || null,
      updatedAt: stored.updatedAt || null,
      size
    })
  }
  documents.sort((left, right) => String(right.updatedAt || '').localeCompare(String(left.updatedAt || '')))
  return documents
}

function exampleDocument(id, name) {
  return {
    id,
    name,
    createdAt: new Date().toISOString(),
    data: {
      root: id===DEFAULT_DOCUMENT_ID ? styleMap(outlineToMindMap("# 周末城市漫游\n- 沿着河岸\n  - 清晨骑行\n  - 看渡船靠岸\n- 巷子里的店\n  - 买一只刚出炉的可颂\n  - 逛独立书店\n- 带上相机\n  - 收集路牌与招贴\n  - 拍一张合影\n- 日落之前\n  - 在老桥上等晚霞\n  - 选九张照片做成相册")) : { data: { text: name }, children: [] },
      theme: mapLook(),
      layout: 'mindMap',
      config: {},
      view: null
    }
  }
}

function newDocumentId() {
  return `map-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

/**
 * 保证「默认文档」永远存在，并返回它与归一化后的状态。
 * 默认文档被删除或首次启动时都会在这里补齐；它不可被删除。
 */
async function ensureDefaultDocument(root) {
  const state = await readState(root)
  let document = await readDocument(root, state.activeDocumentId)
  if (!document) {
    if (state.activeDocumentId !== DEFAULT_DOCUMENT_ID) {
      state.activeDocumentId = DEFAULT_DOCUMENT_ID
      await writeState(root, state)
    }
    document = (await readDocument(root, DEFAULT_DOCUMENT_ID))
      || (await writeDocument(root, exampleDocument(DEFAULT_DOCUMENT_ID, '周末城市漫游')))
  }
  return { document, state }
}

function failure(error, fallback) {
  const message = error instanceof WorkbenchError ? error.message : fallback
  const status = error instanceof WorkbenchError ? error.status : 500
  return Response.json({ error: message }, { status, headers: { 'cache-control': 'no-store' } })
}

function json(value) {
  return Response.json(value, { headers: { 'cache-control': 'no-store' } })
}

function route(path, methods, fetch) {
  return { path: `${API}/${path}`, methods, requestBody: 'buffered', fetch }
}

// ============================================================ AI 供应商配置 ==
//
// 画布源码画布的 AI 请求并不是直连模型厂商：它把
//   { api, method, headers: { Authorization }, data: { model, stream, messages } }
// POST 到「本地桥」（默认 http://localhost:3456/ai/chat，闭源客户端提供）。
// 也就是说这个桥**就是个通用转发器**。于是本工作台自己实现这个桥
// （scripts/sync-app.mjs 会把画布里的地址改成本包的同源路径），
// 并在转发前按用户选择的供应商覆盖 api / 鉴权 / 模型名。
// 各家主流厂商都提供 OpenAI 兼容的 /chat/completions，所以不需要逐家写适配。

export function mapLook(relations=false){
  return {template:'default',config:{
    backgroundColor:'#f8f9fc',lineColor:'#99a4d2',lineWidth:2,lineStyle:'curve',
    lineRadius:8,rootLineKeepSameInCurve:true,rootLineStartPositionKeepSameInCurve:true,
    paddingX:15,paddingY:9,
    root:{fillColor:'#5642b2',color:'#ffffff',borderWidth:0,borderRadius:11,fontSize:21,fontWeight:'bold'},
    second:{fillColor:'#eae6fd',color:'#433587',borderWidth:0,borderRadius:9,fontSize:17,fontWeight:'bold',marginX:relations?156:62,marginY:relations?88:43},
    node:{fillColor:'transparent',borderWidth:0,color:'#344056',fontSize:15,marginX:relations?32:37,marginY:relations?44:17},
    associativeLineColor:'#7650b6',associativeLineWidth:1.8,associativeLineDasharray:'4,4',associativeLineTextColor:'#4c3588',associativeLineTextFontSize:14
  }}
}
function styleMap(tree){
  const ink=[['#e8e5ff','#43338d','#9688e5'],['#d8f3ed','#136659','#5cb6a8'],['#e1edff','#275991','#7da9df'],['#ffe7d8','#93441e','#df9e77'],['#f5e5f4','#893e75','#c892bb']]
  const all=new Map()
  const visit=(node,i,level)=>{
    all.set(node.data.uid,i)
    const [fillColor,color,lineColor]=ink[i%ink.length]
    Object.assign(node.data,level===1?{fillColor,color,lineColor}:{lineColor})
    node.children.forEach(c=>visit(c,i,level+1))
  }
  tree.children.forEach((c,i)=>visit(c,i,1))
  const counter=new Map()
  // Keep labels off the main spine; non-neighbour links arc under the row of nodes.
  const arc=node=>{
    const d=node.data
    if(d.associativeLineTargets){
      d.associativeLinePoint=[];d.associativeLineTargetControlOffsets=[]
      for(const other of d.associativeLineTargets){
        const a=all.get(d.uid),b=all.get(other)
        if(a===undefined||b===undefined){d.associativeLinePoint.push({});d.associativeLineTargetControlOffsets.push(null);continue}
        const sign=a<b?1:-1,gap=Math.abs(a-b)
        const pair=[a,b].sort().join('.'),n=counter.get(pair)||0;counter.set(pair,n+1)
        const adjacent=gap===1&&!n
        const start=adjacent?(sign>0?'right':'left'):'bottom',end=adjacent?(sign>0?'left':'right'):'bottom'
        const y=adjacent?0:172+gap*34+54*n,dx=sign*(adjacent?32:94)
        d.associativeLinePoint.push({startPoint:{dir:start,range:adjacent?0:-sign*14},endPoint:{dir:end,range:adjacent?0:sign*14}})
        d.associativeLineTargetControlOffsets.push([{x:dx,y},{x:-dx,y}])
      }
    }
    node.children.forEach(arc)
  }
  arc(tree)
  return tree
}

export function outlineToMindMap(outline, fallbackTitle = '思维导图') {
  const text = typeof outline === 'string' ? outline : ''
  const root = { data: { text: fallbackTitle }, children: [] }
  const stack = [{ level: -1, node: root }]
  let rootNamed = false

  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (!raw.trim()) continue
    if (/^\s*```/.test(raw)) continue

    const heading = /^(#{1,6})\s+(.*)$/.exec(raw.trim())
    const bullet = /^(\s*)[-*+]\s+(.*)$/.exec(raw)
    let level
    let label

    if (heading) {
      level = heading[1].length - 1
      label = heading[2].trim()
      if (level === 0 && !rootNamed && root.children.length === 0) {
        root.data.text = label || root.data.text
        rootNamed = true
        continue
      }
      if (level === 0) level = 1
    } else if (bullet) {
      level = Math.floor(bullet[1].replace(/\t/g, '  ').length / 2) + 1
      label = bullet[2].trim()
    } else {
      level = 1
      label = raw.trim()
    }

    if (!label) continue
    while (stack.length > 1 && stack[stack.length - 1].level >= level) stack.pop()
    const parent = stack[stack.length - 1].node
    const node = { data: { text: label }, children: [] }
    parent.children.push(node)
    stack.push({ level, node })
  }
  return root
}

export function mindMapToOutline(root, depth = 0) {
  const lines = []
  const walk = (node, level) => {
    if (!node || !node.data) return
    const text = String(node.data.text ?? '').trim()
    if (text) {
      if (level === 0) lines.push(`# ${text}`)
      else if (level === 1) lines.push(`## ${text}`)
      else lines.push(`${'  '.repeat(level - 2)}- ${text}`)
    }
    for (const child of node.children || []) walk(child, level + 1)
  }
  walk(root, depth)
  return lines.join('\n')
}

export function apply(ctx, config) {
  const root = resolve(config.root)
  const hosted = { files: 0, skipped: [], rejected: [] }

  // 静态应用：**同步**枚举 `app/` 并逐文件登记精确路由。
  //
  // 三个必须遵守的约束（每一条都踩过）：
  //   1. 一个路径只能登记一次（Harness 的 fetch 路由表按 pathname 唯一，重复登记抛错）；
  //   2. 路径每一段必须匹配 `[A-Za-z0-9_$.-]`，否则判为 invalid exact Fetch route；
  //   3. 任何抛错都必须在插件自己的 effect 内发生 —— 抛在异步链里会变成
  //      unhandled rejection，最终 `dsh: fatal load failure` 打死整个 Harness。
  // 因此这里同步枚举、登记前校验、不合规/重复的路径只记录并跳过，绝不抛错。
  ctx.effect(() => {
    const disposers = []
    const registered = new Set()
    const register = (entry) => {
      if (registered.has(entry.path)) return false
      // 兜底：白名单已按段过滤，但路由表校验由宿主实现，规则可能比文档更严。
      // 曾经 1.0.1 就是因为这里抛出非法路由而在异步链里升级为 fatal load failure，
      // 直接把整台 Harness 打死——所以任何登记失败都只记录、不上抛。
      try {
        const dispose = ctx.connection.fetch.register(entry)
        registered.add(entry.path)
        if (typeof dispose === 'function') disposers.push(dispose)
        return true
      } catch (error) {
        const reason = (error && error.message) || String(error)
        hosted.rejected.push(`${entry.path}（${reason}）`)
        return false
      }
    }

    for (const file of collectFilesSync(APP_ROOT)) {
      if (!isRegistrableAppPath(file)) {
        hosted.skipped.push(file)
        continue
      }
      if (register(staticRoute(file))) hosted.files += 1
    }
    if (hosted.skipped.length) {
      // 跳到 stdout 便于在 harness.log 里定位；同时通过 /health 暴露给自检。
      console.warn(`[dsh-mind-workbench] 跳过 ${hosted.skipped.length} 个非法静态路径（需为 [A-Za-z0-9_$.-]）：${hosted.skipped.slice(0, 5).join('、')}`)
    }
    if (hosted.rejected.length) {
      console.warn(`[dsh-mind-workbench] 被宿主拒绝的静态路由 ${hosted.rejected.length} 条（已跳过，不影响其他路由）：${hosted.rejected.slice(0, 5).join('、')}`)
    }

    return () => {
      for (const dispose of disposers) {
        if (typeof dispose === 'function') dispose()
      }
    }
  }, 'mind-workbench: static app routes')

  // 业务接口：同样登记在 effect 内，插件重载/卸载时才会撤销旧路由。
  ctx.effect(() => {
    const disposers = []
    const register = (entry) => {
      // 业务接口的路径都是本插件写死的 ASCII，但仍不上抛：装载期任何抛错都可能
      // 变成 fatal load failure，代价是整台 Harness 起不来。
      try {
        const dispose = ctx.connection.fetch.register(entry)
        if (typeof dispose === 'function') disposers.push(dispose)
      } catch (error) {
        console.warn(`[dsh-mind-workbench] 接口路由 ${entry.path} 登记失败：${(error && error.message) || error}`)
      }
    }

    register(route('health', ['GET'], async () => {
      let documents = 0
      try {
        documents = (await listDocuments(root)).length
      } catch {
        documents = 0
      }
      return json({
        ok: true,
        name,
        app: `${APP_URL}/index.html`,
        root,
        files: hosted.files,
        skipped: hosted.skipped,
        documents
      })
    }))

    // 应用启动时读取当前文档与偏好设置（接管模式的数据源）。
    register(route('session', ['GET'], async (request) => {
      try {
        const { document: current, state } = await ensureDefaultDocument(root)
        const wanted=new URL(request.url,'http://localhost').searchParams.get('id')
        const document=wanted ? await readDocument(root,normalizeDocumentId(wanted)) : current
        if(!document)throw new WorkbenchError('导图不存在。',404)
        return json({
          documentId: document.id,
          document: { id: document.id, name: document.name, data: document.data },
          language: state.language,
          mindMapConfig: state.mindMapConfig,
          localConfig: state.localConfig,
          updatedAt: document.updatedAt || null
        })
      } catch (error) {
        return failure(error, '无法读取思维导图数据。')
      }
    }))

    // 应用在画布变更后回写当前文档数据。
    register(route('session/data', ['POST'], async (request) => {
      try {
        const payload = await readBody(request)
        const id = normalizeDocumentId(payload.documentId)
        const data = normalizeData(payload.data)
        const existing = await readDocument(root, id)
        // 只有 documents 接口与 mindmap_write 能创建文档；这条路由只保存**已存在**的文档。
        // 早期版本在这里兜底创建（`|| exampleDocument(id, id)`），代价有两个：
        //   1. 删除文档的瞬间画布仍在自动保存（400ms 防抖 + 卸载时 sendBeacon），
        //      被删掉的文档会带着空数据复活，并且名字变成它的 id（就是列表里
        //      `map-xxxx-yyyy` 那种条目的来源）；
        //   2. 用 activeDocumentId 当放行条件也拦不住——删除动作里「删文件」与
        //      「移开当前指针」之间有个窗口，恰好落在这个窗口里的保存会把文档写回来。
        // 现在无条件要求文档已存在，这条竞态从根上没有了。
        if (!existing) throw new WorkbenchError('文档不存在。', 404)
        const document = await writeDocument(root, { ...existing, id, data })
        // 这里**不能**顺手把 activeDocumentId 改成 id：切换文档时，旧画布会在卸载阶段
        // 用 sendBeacon 把旧文档补写一次，若在此处抢 active，刚切过去的新文档会被立刻
        // 抢回旧文档（表现为「新建的导图打不开，永远打开第一个」）。
        // 谁是当前文档只由 documents 接口的显式动作（open/create/import/duplicate）决定。
        return json({ ok: true, documentId: id, updatedAt: document.updatedAt })
      } catch (error) {
        return failure(error, '无法保存思维导图数据。')
      }
    }))

    // ---------------------------------------------------------- AI 供应商配置 --
    register(route('ai/providers', ['GET'], async () => json({ providers: [] })))
    register(route('ai/settings', ['GET'], async () => json({})))
    register(route('session/preferences', ['POST'], async (request) => {
      try {
        const payload = await readBody(request)
        const state = await readState(root)
        if (payload.language !== undefined) {
          if (typeof payload.language !== 'string' || !payload.language) throw new WorkbenchError('语言设置不合法。')
          state.language = payload.language
        }
        if (payload.mindMapConfig !== undefined) {
          if (!payload.mindMapConfig || typeof payload.mindMapConfig !== 'object') throw new WorkbenchError('实例化配置必须是对象。')
          state.mindMapConfig = payload.mindMapConfig
        }
        if (payload.localConfig !== undefined) {
          state.localConfig = payload.localConfig && typeof payload.localConfig === 'object' ? payload.localConfig : null
        }
        const next = await writeState(root, state)
        return json({ ok: true, updatedAt: next.updatedAt })
      } catch (error) {
        return failure(error, '无法保存偏好设置。')
      }
    }))

    // 文档接口：GET 读取列表，POST 执行 create / open / rename / duplicate / import / delete。
    // connection 的 fetch 路由按「精确路径」登记，同路径只能登记一次（不按方法区分），
    // 因此 GET 与 POST 必须合并为一条多方法路由，再按 request.method 分派。
    // 拆成两条 register 时，第二条会抛
    // `connection: exact Fetch route "/api/dsh-mind-workbench/documents" is already registered`。
    register(route('documents', ['GET', 'POST'], async (request) => {
      if (request?.method !== 'POST') {
        try {
          const { state } = await ensureDefaultDocument(root)
          return json({ documents: await listDocuments(root), activeDocumentId: state.activeDocumentId })
        } catch (error) {
          return failure(error, '无法读取文档列表。')
        }
      }

      try {
        const payload = await readBody(request)
        const action = payload.action
        const state = await readState(root)
        let activeDocumentId = state.activeDocumentId
        let document = null

        if (action === 'create') {
          const id = newDocumentId()
          document = await writeDocument(root, exampleDocument(id, normalizeName(payload.name, '未命名导图')))
          activeDocumentId = id
        } else if (action === 'import') {
          const id = newDocumentId()
          document = await writeDocument(root, {
            id,
            name: normalizeName(payload.name, '导入的导图'),
            createdAt: new Date().toISOString(),
            data: normalizeData(payload.data)
          })
          activeDocumentId = id
        } else if (action === 'open') {
          const id = normalizeDocumentId(payload.id)
          document = await readDocument(root, id)
          if (!document) throw new WorkbenchError('文档不存在。', 404)
          activeDocumentId = id
        } else if (action === 'rename') {
          const id = normalizeDocumentId(payload.id)
          const existing = await readDocument(root, id)
          if (!existing) throw new WorkbenchError('文档不存在。', 404)
          document = await writeDocument(root, { ...existing, name: normalizeName(payload.name, existing.name) })
        } else if (action === 'duplicate') {
          const source = await readDocument(root, normalizeDocumentId(payload.id))
          if (!source) throw new WorkbenchError('文档不存在。', 404)
          const id = newDocumentId()
          document = await writeDocument(root, {
            id,
            name: normalizeName(payload.name, `${source.name} 副本`),
            createdAt: new Date().toISOString(),
            data: source.data
          })
          activeDocumentId = id
        } else if (action === 'delete') {
          const id = normalizeDocumentId(payload.id)
          if (id === DEFAULT_DOCUMENT_ID) throw new WorkbenchError('默认文档不可删除。')
          const existing = await readDocument(root, id)
          if (!existing) throw new WorkbenchError('文档不存在。', 404)
          // 先把「当前文档」移开，再删文件：反过来会给正在自动保存的画布留一个窗口，
          // 落在窗口里的保存请求会把刚删掉的文档写回来（删除后自动恢复的直接原因）。
          if (activeDocumentId === id) {
            activeDocumentId = DEFAULT_DOCUMENT_ID
            state.activeDocumentId = DEFAULT_DOCUMENT_ID
            await writeState(root, state)
          }
          await unlink(documentFile(root, id))
          document = (await ensureDefaultDocument(root)).document
        } else {
          throw new WorkbenchError('不支持的文档操作。')
        }

        if (state.activeDocumentId !== activeDocumentId) {
          state.activeDocumentId = activeDocumentId
          await writeState(root, state)
        }
        return json({
          ok: true,
          action,
          activeDocumentId,
          document: document ? { id: document.id, name: document.name, data: document.data } : null,
          documents: await listDocuments(root)
        })
      } catch (error) {
        return failure(error, '文档操作失败。')
      }
    }))

    return () => {
      for (const dispose of disposers) {
        if (typeof dispose === 'function') dispose()
      }
    }
  }, 'mind-workbench: api routes')

  // -------------------------------------------------------- Agent 可调用工具 --
  //
  // 桌面会话里的 Agent 要能"用对话框把导图画出来"，就必须有可调用的接口——
  // 只注册客户端面板是不够的（面板是本插件自己的 UI，不在 Agent 的能力清单里）。
  // 这里把导图读写注册成 DSH 工具。
  //
  // 写法与 @deepseek-ai/dsh-image-generation 一致：模块级 inject 声明 tools /
  // systemPrompt，然后在 apply 里直接 ctx.tools.register(...)。
  // 早期版本写成 ctx.inject(['tools'], scope => scope.tools.register(...))：工具确实进了
  // 注册表（日志也打印了），但注册在子作用域里，**没进会话的能力清单**，所以对话框里调不到。
}
