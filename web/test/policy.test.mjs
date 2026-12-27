import { test } from 'node:test'
import assert from 'node:assert/strict'
import { latest, canReadDoc, bot } from '../src/model.ts'
import { createSeededTestData as initial, ensureTestSpaces as ensureSpaces } from './fixtures.ts'
import {
  removeMember,
  canSeeVersion,
  executeApproved,
  answer,
  ask,
  modifyTask,
  halt,
  updateSource,
  fileAt,
  reconcile,
  releaseAssignment,
} from '../src/policy.ts'
import { start, decide, tick } from '../src/workflow.ts'

function sample() {
  const d = initial()
  const [a, b] = d.works[0].tasks
  return { d, a, b }
}
test('stale source never silently replaces the reference and prior version can be read', () => {
  const { d, a, b } = sample(),
    doc = d.docs[1]
  const original = doc.body
  assert(start(d, b.id, 'lin', 1, '', 50))
  tick(d, 5200)
  assert(updateSource(d, 'lin', doc.id, 5, '新内容', 5300))
  assert(!updateSource(d, 'lin', doc.id, 5, '陈旧更新', 5350))
  assert.equal(fileAt(doc, 5).body, original)
  assert.equal(latest(b).sources.plan, 5)
  const approval = latest(a).approved
  assert(!decide(d, b.id, 'zhou', 2, 'approve', '', approval, 5400))
  assert(decide(d, b.id, 'zhou', 2, 'approve', '', approval, 5500, '本轮以原始排期为准'))
})
test('permission request cannot be self-approved or processed twice', () => {
  const { d } = sample(),
    f = d.docs[0]
  f.restricted = ['zhou']
  assert(!canReadDoc(d, f, 'zhou'))
  const id = ask(d, 'zhou', 'lin', 'source', f.id, '核对')
  assert.equal(id, ask(d, 'zhou', 'lin', 'source', f.id, '核对'))
  assert(!answer(d, id, 'zhou', 'accepted'))
  assert(answer(d, id, 'lin', 'accepted'))
  assert(!answer(d, id, 'lin', 'declined'))
  assert(canReadDoc(d, f, 'zhou'))
})
test('wrong user cannot stop or read the run, repair is idempotent, no new delivery', () => {
  const { d, b } = sample()
  start(d, b.id, 'lin', 1, '', 10)
  assert(!halt(d, b.id, 'zhou', 15))
  assert(halt(d, b.id, 'lin', 16))
  tick(d, 9000)
  assert.equal(b.versions.length, 1)
  start(d, b.id, 'lin', 1, '', 10000)
  tick(d, 20000)
  d.messages = d.messages.filter((m) => !(m.room === bot('lin') && m.kind === 'delivery' && m.version === 2))
  assert.equal(reconcile(d, b.id, 'lin'), 1)
  assert.equal(reconcile(d, b.id, 'lin'), 0)
  assert.equal(b.versions.length, 2)
})
test('reassignment requires new session consent, append / decline / cancel are independent', () => {
  const { d, b } = sample()
  const change = {
    title: b.title,
    by: 'chen',
    reviewer: 'zhou',
    files: b.files,
    note: '轮班交接',
    due: b.due,
  }
  assert(modifyTask(d, 'M-07', b.id, 'lin', change))
  assert(!start(d, b.id, 'chen', 1, '', 10))
  b.requested = 'ok'
  assert(start(d, b.id, 'chen', 1, '', 20))
  assert.notEqual(b.session, 'S-02')
  assert.equal(latest(b).session, 'S-02')
  assert(modifyTask(d, 'M-07', undefined, 'lin', { ...change, title: '追加工作' }))
  const extra = d.works[0].tasks.at(-1)
  assert(releaseAssignment(d, extra.id, 'chen', '请调整分工'))
  assert(modifyTask(d, 'M-07', extra.id, 'lin', change, true))
  assert.equal(extra.stage, 'canceled')
})
import { assign, emptyDraft } from '../src/workflow.ts'
import { pending, inChat } from '../src/model.ts'
import { changeAccount, currentSpace, switchArea, wakeAll } from '../src/workspaces.ts'
import { displayRun, makeRun, moveRun, advance, saveReport, sourceInfo, userAccess } from '../src/studio.ts'
import { translator } from '../src/model.ts'

test('assignment resolves an exact input version even if the owner updates it before delivery', () => {
  const { d } = sample()
  const file = {
    id: 'src',
    type: 'text',
    name: 'change.md',
    v: 1,
    owner: 'lin',
    size: '3 B',
    body: 'previous',
  }
  d.docs.push(file)
  const draft = (d.drafts.lin = emptyDraft('lin', 'zh', 'home', '梳理变更', ['src'], d))
  const work = assign(d, draft, 'lin', 100),
    task = work.tasks[0]
  assert(updateSource(d, 'lin', file.id, 1, 'updated', 120))
  tick(d, 7000)
  assert.equal(latest(task).text, 'previous')
  assert.equal(latest(task).sources.src, 1)
  assert(decide(d, task.id, 'zhou', 1, 'return', '请核对新版本', undefined, 8000))
  assert(start(d, task.id, 'lin', 1, '', 9000))
  tick(d, 14500)
  assert.match(latest(task).text, /updated.*\n+本轮修改要求\n请核对新版本/)
  assert.equal(latest(task).sources.src, 2)
})
test('a replacement session ID is never reused during allocation, stopped and declined tasks create distinct jobs', () => {
  const { d, b } = sample()
  b.newSession = true
  b.requested = 'once'
  assert(start(d, b.id, 'lin', 1, '', 100))
  assert(halt(d, b.id, 'lin', 110))
  assert.equal(pending(d, 'lin')[0].type, 'retry')
  const draft = (d.drafts.lin = emptyDraft('lin', 'zh', 'work', '演示', [], d))
  draft.rows = [
    { by: 'lin', reviewer: 'zhou', title: 'A' },
    { by: 'lin', reviewer: 'zhou', title: 'B' },
    { by: 'chen', reviewer: 'lin', title: 'C' },
  ]
  const [a, c, e] = assign(d, draft, 'lin', 200).tasks
  assert.equal(new Set([a.session, c.session, b.session]).size, 3)
  assert(releaseAssignment(d, e.id, 'chen', '重新安排', 500))
  assert.deepEqual(
    pending(d, 'lin').map((j) => j.type),
    ['reassign', 'retry'],
  )
})
test('workspace isolation covers reassignment, local drafts, private messages and pending background work', () => {
  const { d, b } = sample()
  ensureSpaces(d)
  const original = d.messages.length
  assert(start(d, b.id, 'lin', 1, '', 1))
  switchArea(d, 'growth')
  assert.equal(currentSpace(d).id, 'growth')
  assert.equal(d.messages.length, 0)
  const dr = (d.drafts.chen = emptyDraft('chen', 'zh', 'work', '处理需求', [], d))
  assert.equal(dr.rows[0].reviewer, 'li')
  const w = assign(d, dr, 'chen', 500)
  assert(
    !modifyTask(d, w.id, undefined, 'chen', {
      title: '不在本空间',
      by: 'lin',
      reviewer: 'zhou',
      files: [],
      due: '',
      note: 'out of scope',
    }),
  )
  wakeAll(d)
  assert.equal(w.tasks[0].stage, 'review')
  switchArea(d, 'test-space')
  assert.equal(d.works[0].tasks[1].stage, 'review')
  assert(d.messages.length > original)
  assert(!inChat(d, 'chen', 'argo').some((m) => m.body.includes('处理需求')))
})
test('restricting a file hides past run output and citations until access is restored', () => {
  const { d } = sample()
  const f = d.docs[0]
  const r = makeRun({ who: 'zhou', lang: 'zh', prompt: '检查', files: [f.id], tools: [] }, 1)
  d.studio.runs.unshift(r)
  moveRun(d, r.id, 'zhou', 'start', 2)
  advance(d, 10000)
  assert(r.output)
  f.restricted = ['zhou']
  assert.equal(displayRun(d, r).output, undefined)
  assert.deepEqual(displayRun(d, r).evidence, [])
  assert.equal(saveReport(d, r.id, 'zhou'), undefined)
  f.restricted = []
  assert.equal(displayRun(d, r).output, r.output)
})
test('tool approval appends to the selected destination even when that source was not part of the run', () => {
  const { d } = sample()
  d.studio.rules.writes = true
  const r = d.studio.runs[0]
  assert(!r.tools.includes('gmail'))
  const id = ask(
    d,
    'lin',
    'zhou',
    'tool',
    r.id,
    '目标',
    JSON.stringify({ app: 'gmail', version: 1, output: r.output }),
  )
  assert(answer(d, id, 'zhou', 'accepted'))
  assert.equal(userAccess(d, 'lin', 'gmail').version, 1)
  assert(!executeApproved(d, id, 'zhou'))
  assert(executeApproved(d, id, 'lin'))
  assert(!executeApproved(d, id, 'lin'))
  const a = userAccess(d, 'lin', 'gmail')
  assert.equal(a.text, sourceInfo(translator('zh')).gmail.sample + '\n' + r.output)
  assert.equal(a.version, 2)
  assert(!answer(d, id, 'zhou', 'accepted'))
})

import { requestDelivery, updateReceipt, validAction } from '../src/policy.ts'
import { reopen, setWork } from '../src/workflow.ts'
test('validity ends on target drift, source revocation, completion reversal or expiry', () => {
  const { d, b } = sample()
  d.studio.rules.writes = true
  const r = d.studio.runs[0]
  const id = ask(
    d,
    'lin',
    'zhou',
    'tool',
    r.id,
    'target',
    JSON.stringify({ app: 'jira', version: 1, output: r.output }),
  )
  assert(answer(d, id, 'zhou', 'accepted'))
  d.studio.integrations.lin = { jira: { version: 2, enabled: true, text: 'changed' } }
  assert(!executeApproved(d, id, 'lin'))
  assert.equal(userAccess(d, 'lin', 'jira').text, 'changed')
  const exp = requestDelivery(d, 'lin', 'T-1', 1, 'export', 'zhou', 'safe.txt', 600, 100)
  assert(exp)
  assert(answer(d, exp, 'zhou', 'accepted', 110))
  assert(!executeApproved(d, exp, 'lin', 701))
  const exp2 = requestDelivery(d, 'lin', 'T-1', 1, 'export', 'zhou', 'safe.txt', 10000, 1000)
  assert(answer(d, exp2, 'zhou', 'accepted', 1010))
  d.docs[0].restricted = ['lin']
  assert(!executeApproved(d, exp2, 'lin', 1020))
  d.docs[0].restricted = []
  assert(executeApproved(d, exp2, 'lin', 1030))
  assert(!executeApproved(d, exp2, 'lin', 1040))
  assert(updateReceipt(d, exp2, 'lin', 'received', 1050))
  assert(!updateReceipt(d, exp2, 'lin', 'void', 1055))
  d.studio.rules.external = true
  assert(!requestDelivery(d, 'lin', 'T-1', 1, 'share', 'zhou', '演示', 30000, 2000))
  assert(start(d, b.id, 'lin', 1, '', 2000))
  tick(d, 6000)
  assert(decide(d, b.id, 'zhou', 2, 'approve', '', latest(d.works[0].tasks[0]).approved, 6500))
  assert(setWork(d, 'M-07', 'lin', 'complete', 6700))
  const testId = requestDelivery(d, 'lin', b.id, 2, 'share', 'zhou', '演示', 30000, 7000)
  assert(testId)
  assert(answer(d, testId, 'zhou', 'accepted', 7100))
  assert(executeApproved(d, testId, 'lin', 7200))
  assert(!updateReceipt(d, testId, 'lin', 'received', 7250))
  assert(updateReceipt(d, testId, 'lin', 'open', 7300))
  assert(updateReceipt(d, testId, 'lin', 'received', 7400))
  assert(reopen(d, b.id, 'lin', '重新核对', 7500))
  assert(
    !validAction(
      d,
      d.studio.requests.find((r) => r.id === testId),
      7600,
    ),
  )
  assert(updateReceipt(d, testId, 'lin', 'void', 7700))
  assert(!updateReceipt(d, testId, 'lin', 'open', 7800))
})

import { activeChannels, canPost, makeMessage, unread, inThread } from '../src/model.ts'
test('invitation does not grant prior files, messages or threads and leaving removes search and posting access', () => {
  const { d } = sample()
  ensureSpaces(d)
  const id = 'ch-sample'
  d.studio.channels = [{ id, space: 'test-space', name: '试点', owner: 'lin', since: { lin: 1 } }]
  const message = makeMessage(id, 'lin', 'private', 30, { files: ['doc1'] })
  d.messages.push(message)
  const doc = { id: 'doc1', name: 'private.md', type: 'text', v: 1, body: 'draft', owner: 'lin' }
  d.docs.push(doc)
  const request = ask(d, 'lin', 'zhou', 'channel', id, 'invite', undefined, 40)
  assert(!activeChannels(d, 'zhou').some((c) => c.id === id))
  assert(answer(d, request, 'zhou', 'accepted', 50))
  d.messages.push(makeMessage(id, 'lin', 'older topic', 60, { thread: message.id }))
  assert(!canReadDoc(d, doc, 'zhou'))
  assert.equal(inThread(d, id, message.id, 'zhou').length, 0)
  d.messages.push(makeMessage(id, 'lin', 'visible', 70, {}))
  assert.deepEqual(
    inChat(d, 'zhou', id).map((m) => m.body),
    ['visible'],
  )
  assert.equal(unread(d, 'zhou', id).length, 1)
  doc.restricted = ['zhou']
  assert(!canPost(d, 'lin', id, [doc.id]))
  assert(canPost(d, 'lin', id, []))
  delete d.studio.channels[0].since.zhou
  assert.equal(inChat(d, 'zhou', id).length, 0)
  assert(!canPost(d, 'zhou', id, []))
  assert.equal(unread(d, 'zhou', id).length, 0)
})
test('a file request grants the requested revision only, even when a later edit precedes the decision', () => {
  const { d, a } = sample(),
    f = d.docs[0]
  f.restricted = ['zhou']
  const v = f.v
  const request = ask(d, 'zhou', 'lin', 'source', f.id, 'read')
  assert(request)
  assert(updateSource(d, 'lin', f.id, v, 'A different revision'))
  assert(answer(d, request, 'lin', 'accepted'))
  assert(canReadDoc(d, f, 'zhou', v))
  assert(!canReadDoc(d, f, 'zhou'))
  assert(canSeeVersion(d, a, 'zhou', a.versions[0]))
  assert(!ask(d, 'zhou', 'lin', 'source', f.id, 'bad request', undefined, Date.now(), 999))
})
test('disabling an assignee stops work now, and only their space admin can propose a successor', () => {
  const { d, b } = sample()
  ensureSpaces(d)
  d.studio.admins.push('chen')
  assert(!changeAccount(d, 'chen', 'lin', true), 'transfer admin roles first')
  for (const workspace of d.studio.spaces)
    if (workspace.admin === 'lin') workspace.admin = workspace.id === 'test-space' ? 'xu' : 'zhou'
  assert(!ask(d, 'xu', 'li', 'handoff', 'M-07', 'test'))
  assert(start(d, b.id, 'lin', 1, ''))
  switchArea(d, 'growth')
  assert(changeAccount(d, 'chen', 'lin', true))
  assert.equal(d.studio.active, 'growth')
  switchArea(d, 'test-space')
  assert.equal(b.stage, 'stopped')
  assert(!ask(d, 'chen', 'li', 'handoff', 'M-07', 'test'))
  const handoff = ask(d, 'xu', 'li', 'handoff', 'M-07', 'test')
  assert(handoff)
  assert.equal(d.works[0].owner, 'lin')
  assert(answer(d, handoff, 'li', 'accepted'))
  assert.equal(d.works[0].owner, 'li')
  assert.equal(d.works[0].tasks[0].stage, 'approved')
  assert.equal(b.session, 'S-02')
  assert(!start(d, b.id, 'lin', 1, ''))
  assert(
    modifyTask(d, 'M-07', b.id, 'li', {
      by: 'li',
      reviewer: 'zhou',
      files: b.files,
      title: b.title,
      due: '',
      note: 'reassign',
    }),
  )
  assert(b.newSession)
  assert(!start(d, b.id, 'li', 1, ''), 'must confirm a new session before running')
})
test('removing a member also clears private channel membership, invalidating old invitations', () => {
  const { d } = sample()
  ensureSpaces(d)
  d.studio.channels = [
    { id: 'ch-demo', owner: 'lin', space: 'test-space', since: { lin: 1, li: 2 }, name: 'demo' },
  ]
  assert(!removeMember(d, 'lin', 'zhou'))
  assert(!removeMember(d, 'li', 'xu'))
  assert(removeMember(d, 'lin', 'li'))
  assert(!currentSpace(d).members.includes('li'))
  assert(!d.studio.channels[0].since.li)
})

test('an occupied task session blocks a duplicate attempt, stale stop cannot cancel its successor', () => {
  const { d, a, b } = sample()
  const first = b.trace
  a.stage = 'run'
  a.session = b.session
  a.finish = 4000
  assert(!start(d, b.id, 'lin', 1, '', 1000))
  assert.equal(b.trace, first)
  assert(halt(d, a.id, 'lin', 1100))
  assert(start(d, b.id, 'lin', 1, '', 1200))
  const retry = b.trace
  assert.notEqual(retry, first)
  assert(halt(d, b.id, 'lin', 1300, retry))
  assert(start(d, b.id, 'lin', 1, '', 1400))
  assert(!halt(d, b.id, 'lin', 1500, retry))
  assert.equal(b.stage, 'run')
  tick(d, 5500)
  assert.equal(b.session, 'S-02')
  assert.equal(b.versions[1].trace, b.trace)
  assert.equal(b.versions.length, 2)
  assert.notEqual(b.trace, retry)
})
