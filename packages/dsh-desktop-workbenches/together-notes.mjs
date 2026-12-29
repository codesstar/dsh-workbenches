import { defineTool } from '@deepseek-ai/dsh-tools'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const NOTE_LIMIT = 200
const TITLE_LIMIT = 50
const BODY_LIMIT = 5000

class ReviewNoteError extends Error {
  constructor(message, status = 400) { super(message); this.status = status }
}

function noteText(value, limit, label) {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') throw new ReviewNoteError(label + '必须是文本。')
  if (value.length > limit) throw new ReviewNoteError(label + '不能超过 ' + limit + ' 个字。')
  return value
}
const noteTitle = value => noteText(value, TITLE_LIMIT, '标题').trim()
const noteBody = value => noteText(value, BODY_LIMIT, '正文')
function noteDone(value) {
  if (value === undefined) return false
  if (typeof value !== 'boolean') throw new ReviewNoteError('“已讨论”必须是 true 或 false。')
  return value
}

function importedNotes(value) {
  if (!Array.isArray(value)) throw new ReviewNoteError('手记列表格式不正确。')
  const seen = new Set()
  const notes = []
  for (const row of value) {
    if (!row || typeof row !== 'object') continue
    let id = typeof row.id === 'string' && row.id.trim() ? row.id.trim() : randomUUID()
    if (seen.has(id)) id = randomUUID()
    seen.add(id)
    notes.push({ id, title: noteTitle(row.title), body: noteBody(row.body), done: noteDone(row.done) })
    if (notes.length >= NOTE_LIMIT) break
  }
  return notes
}

/** Host-owned review notes, one collection per workspace. */
export function createReviewNotesStore(root) {
  const file = join(root, 'together-notes.json')
  let queue = Promise.resolve()
  const serial = task => {
    const run = queue.then(task, task)
    queue = run.then(() => {}, () => {})
    return run
  }
  async function readAll() {
    let raw
    try { raw = await readFile(file, 'utf8') }
    catch (error) { if (error.code === 'ENOENT') return { workspaces: {} }; throw error }
    const data = JSON.parse(raw)
    if (!data || typeof data !== 'object' || !data.workspaces || typeof data.workspaces !== 'object' || Array.isArray(data.workspaces)) {
      throw new ReviewNoteError('评审手记数据文件格式不正确。', 500)
    }
    return data
  }
  async function writeAll(data) {
    await mkdir(root, { recursive: true })
    const temp = file + '.' + randomUUID() + '.tmp'
    try {
      await writeFile(temp, JSON.stringify(data, null, 2))
      await rename(temp, file)
    } catch (error) {
      try { await unlink(temp) } catch {}
      throw error
    }
  }
  function view(entry) {
    return {
      initialized: !!entry,
      revision: entry?.revision || 0,
      migrated: entry?.migrated === true,
      notes: entry ? entry.notes.map(row => ({ ...row })) : []
    }
  }
  async function list(workspaceId) {
    const entry = (await readAll()).workspaces[workspaceId]
    return view(entry)
  }
  async function mutate(workspaceId, action, payload = {}) {
    if (!['import', 'create', 'update'].includes(action)) throw new ReviewNoteError('不支持的手记操作。')
    return serial(async () => {
      const data = await readAll()
      let entry = data.workspaces[workspaceId]
      if (action === 'import') {
        const incoming = importedNotes(payload.notes)
        if (!entry) {
          entry = { revision: 1, migrated: true, notes: incoming }
          data.workspaces[workspaceId] = entry
          await writeAll(data)
          return view(entry)
        }
        // A tool may have written notes before the panel first loaded the old local notes.
        // Merge once, then the host copy is authoritative.
        if (entry.migrated !== true) {
          const seen = new Set(entry.notes.map(row => row.title + '\u0000' + row.body))
          const merged = entry.notes.map(row => ({ ...row }))
          for (const row of incoming) {
            const key = row.title + '\u0000' + row.body
            if (seen.has(key)) continue
            seen.add(key)
            merged.push(row)
            if (merged.length >= NOTE_LIMIT) break
          }
          entry = { revision: (entry.revision || 0) + 1, migrated: true, notes: merged }
          data.workspaces[workspaceId] = entry
          await writeAll(data)
        }
        return view(entry)
      }
      if (!entry) entry = { revision: 0, migrated: false, notes: [] }
      const notes = entry.notes.map(row => ({ ...row }))
      if (action === 'create') {
        if (notes.length >= NOTE_LIMIT) throw new ReviewNoteError('手记数量已达上限。')
        const title = noteTitle(payload.title)
        const body = noteBody(payload.body)
        if (!title.trim() && !body.trim()) throw new ReviewNoteError('新建手记至少需要标题或正文。')
        const id = randomUUID()
        notes.unshift({ id, title, body, done: noteDone(payload.done) })
        entry = { revision: (entry.revision || 0) + 1, migrated: entry.migrated === true, notes }
        data.workspaces[workspaceId] = entry
        await writeAll(data)
        return { ...view(entry), noteId: id }
      }
      const noteId = payload.id
      if (typeof noteId !== 'string' || !noteId) throw new ReviewNoteError('更新手记需要 id。')
      const index = notes.findIndex(row => row.id === noteId)
      if (index < 0) throw new ReviewNoteError('找不到这条手记：' + noteId + '。请先列出手记。', 404)
      let changed = false
      if (payload.title !== undefined) { notes[index].title = noteTitle(payload.title); changed = true }
      if (payload.body !== undefined) { notes[index].body = noteBody(payload.body); changed = true }
      if (payload.done !== undefined) { notes[index].done = noteDone(payload.done); changed = true }
      if (!changed) throw new ReviewNoteError('至少提供标题、正文或“已讨论”中的一项。')
      entry = { revision: (entry.revision || 0) + 1, migrated: entry.migrated === true, notes }
      data.workspaces[workspaceId] = entry
      await writeAll(data)
      return { ...view(entry), noteId }
    })
  }
  return { list, mutate }
}

function reviewNotesTool(ctx, store) {
  return defineTool({
    name: 'review_notes',
    description: 'Read and edit the 评审手记 (review notes) of the current session\'s workspace. These are the notes shown in the 评审手记 workbench panel. Use action "list" first to get note ids; action "create" adds a note at the top; action "update" changes the title, body, or done state of one note by id. Changes are saved immediately and appear in the panel. Notes belong to one workspace; only the current session\'s workspace is touched.',
    parameters: {
      action: { type: 'string', enum: ['list', 'create', 'update'], required: true, description: 'list all notes, create a note, or update one note by id.' },
      id: { type: 'string', description: 'Note id from the list result. Required for update.' },
      title: { type: 'string', description: 'Note title for create or update, at most 50 characters.' },
      body: { type: 'string', description: 'Note body for create or update, at most 5000 characters.' },
      done: { type: 'boolean', description: 'Whether the note is marked 已讨论, for create or update.' }
    },
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    timeoutMs: 15_000,
    isConcurrencySafe: () => false,
    presentCall: args => ({ card: 'generic', kind: 'execute', title: '评审手记', rawInput: args }),
    async execute(args, exec) {
      const session = exec.agent?.session
      const sessionId = session?.id
      const cwd = session?.header?.cwd
      const workspaces = ctx.workspaceRegistry.list()
      const workspace = workspaces.find(row => sessionId && row.sessionIds?.includes(sessionId))
        || (cwd ? workspaces.find(row => row.path === cwd) : undefined)
      if (!workspace) throw new Error('当前会话不属于任何工作区，无法操作评审手记。')
      const label = { id: workspace.id, title: workspace.title }
      if (args.action === 'list') {
        return JSON.stringify({ workspace: label, ...await store.list(workspace.id) })
      }
      if (args.action === 'create') {
        if (!args.title?.trim() && !args.body?.trim()) throw new Error('新建手记至少需要 title 或 body。')
        const result = await store.mutate(workspace.id, 'create', args)
        return JSON.stringify({ workspace: label, ...result })
      }
      if (args.action === 'update') {
        if (!args.id) throw new Error('更新手记需要 id。先用 action="list" 查看现有手记。')
        if (args.title === undefined && args.body === undefined && args.done === undefined) {
          throw new Error('至少提供 title、body 或 done 中的一项。')
        }
        const result = await store.mutate(workspace.id, 'update', args)
        return JSON.stringify({ workspace: label, ...result })
      }
      throw new Error('不支持的手记操作。')
    }
  })
}

/** Register the shared notebook routes and the matching agent tool. */
export function registerReviewNotes(ctx, store, readPayload) {
  const route = '/api/desktop-workbenches/together-notes'
  const workspaceOf = id => {
    if (typeof id !== 'string' || !id) throw new ReviewNoteError('缺少工作区。')
    const workspace = ctx.workspaceRegistry.list().find(row => row.id === id)
    if (!workspace) throw new ReviewNoteError('工作区不可用。', 404)
    return workspace
  }
  const failure = (error, stage) => {
    const status = Number.isInteger(error?.status) ? error.status : 500
    if (status >= 500) ctx.logger?.warn?.('Together notes %s failed: %s', stage, error?.stack || error)
    return Response.json({ error: status >= 500 ? '评审手记操作失败，请稍后重试。' : (error?.message || '请求无效。') }, {
      status, headers: { 'cache-control': 'no-store' }
    })
  }
  ctx.connection.fetch.register({
    path: route, methods: ['POST'], requestBody: 'buffered',
    async fetch(request) {
      try {
        const payload = await readPayload(request, 131072, '评审手记内容过大。')
        const workspace = workspaceOf(payload?.workspaceId)
        return Response.json(payload.action==='list'?await store.list(workspace.id):await store.mutate(workspace.id, payload?.action, payload), { headers: { 'cache-control': 'no-store' } })
      } catch (error) { return failure(error, 'write') }
    }
  })
  ctx.inject(['tools'], scoped => { scoped.tools.register(reviewNotesTool(scoped, store)) })
}
