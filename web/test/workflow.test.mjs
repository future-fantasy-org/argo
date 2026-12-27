import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  pending,
  bot,
  unread,
  canApprove,
  done,
  markConversation,
  latest,
  isMember,
  canReadDoc,
  direct,
} from '../src/model.ts'
import { createSeededTestData as initial } from './fixtures.ts'
import { validate, emptyDraft, assign, start, tick, decide, setWork, reopen } from '../src/workflow.ts'

function sample() {
  const db = initial()
  const w = db.works[0]
  const [contract, copy] = w.tasks
  return { db, w, contract, copy }
}
function draftFor(db, n = 1) {
  const d = emptyDraft('lin', 'zh', 'work', '准备项目周报', [], db)
  d.rows[0].title = '核对数据'
  if (n > 1) d.rows.push({ title: '撰写说明', by: 'lin', reviewer: 'zhou', reference: 0 })
  db.drafts.lin = d
  return d
}
function prepare() {
  const x = sample()
  assert(start(x.db, 'T-2', 'lin', 1, '', 10))
  assert(tick(x.db, 3400))
  return x
}
function approved() {
  const x = prepare()
  assert(decide(x.db, 'T-2', 'zhou', 2, 'approve', '', latest(x.contract).approved))
  return x
}

test('The same task has separate private chats, read markers and pending requests', () => {
  const { db, w } = sample()
  assert.deepEqual(
    pending(db, 'lin').map((j) => j.type),
    ['revise'],
  )
  assert.equal(pending(db, 'zhou').length, 0)
  assert(isMember(w, 'zhou') && !isMember(w, 'xu'))
  for (let i = 0; i < 3; i++) markConversation(db, 'lin', bot('lin'), false)
  assert.equal(unread(db, 'lin', 'argo').length, 1)
  assert.equal(unread(db, 'zhou', 'argo').length, 0)
  markConversation(db, 'lin', bot('lin'), true)
  assert.equal(pending(db, 'lin').length, 1)
})
test('Only the assignee can revise. A refresh or second click does not repeat a run', () => {
  const { db, copy } = sample()
  assert(!start(db, 'T-2', 'zhou', 1, '', 100))
  assert(!start(db, 'T-2', 'lin', 0, '', 100))
  assert(start(db, 'T-2', 'lin', 1, '', 100))
  assert(!start(db, 'T-2', 'lin', 1, '', 100))
  assert.equal(copy.stage, 'run')
  assert(!tick(db, 3299))
  const restored = JSON.parse(JSON.stringify(db))
  assert(tick(restored, 3300))
  assert(!tick(restored, 9999))
  const a = restored.works[0].tasks[1]
  assert.equal(a.id, 'T-2')
  assert.deepEqual(
    a.versions.map((v) => v.session),
    ['S-02', 'S-02'],
  )
  assert.match(latest(a).text, /客户延期说明/)
  assert.deepEqual(
    restored.messages
      .filter((m) => m.version === 2)
      .map((m) => m.room)
      .sort(),
    [bot('lin'), bot('zhou')],
  )
  assert.equal(pending(restored, 'lin').length, 0)
  assert.deepEqual(
    pending(restored, 'zhou').map((a) => a.type),
    ['review'],
  )
})
test('Reject self-review, stale version, changed source and duplicate decision', () => {
  const { db, copy, contract, w } = prepare()
  const ref = latest(contract).approved
  assert(!decide(db, 'T-2', 'lin', 2, 'approve', '', ref))
  assert(!decide(db, 'T-2', 'zhou', 1, 'approve', '', ref))
  assert(!decide(db, 'T-2', 'zhou', 2, 'approve', '', ref - 1))
  assert(!decide(db, 'T-2', 'zhou', 2, 'return', '   ', ref))
  assert(canApprove(w, copy, 'zhou'))
  assert(decide(db, 'T-2', 'zhou', 2, 'approve', '', ref))
  assert(!decide(db, 'T-2', 'zhou', 2, 'return', 'new', ref))
  assert.deepEqual(
    pending(db, 'lin').map((a) => a.type),
    ['complete'],
  )
  assert.equal(pending(db, 'zhou').length, 0)
  assert(!w.completed)
})
test('Rejection creates an action and no automatic deliverable', () => {
  const { db, w, copy } = prepare()
  assert(decide(db, 'T-2', 'zhou', 2, 'return', '补充原日期'))
  assert(!tick(db, 999999))
  assert.equal(copy.versions.length, 2)
  assert.equal(latest(copy).note, '补充原日期')
  assert.equal(done(w), 1)
  assert(!setWork(db, w.id, 'lin', 'complete'))
  assert.equal(pending(db, 'lin')[0].type, 'revise')
})
test('Completion, archiving, restoring and reopening are four separate decisions', () => {
  const { db, w, copy } = approved()
  assert(!setWork(db, w.id, 'lin', 'archive'))
  assert(!setWork(db, w.id, 'zhou', 'complete'))
  assert(setWork(db, w.id, 'lin', 'complete'))
  assert(setWork(db, w.id, 'lin', 'archive'))
  assert(!reopen(db, copy.id, 'lin', 'amend'))
  assert(setWork(db, w.id, 'lin', 'unarchive'))
  assert(w.completed)
  assert.equal(done(w), 2)
  assert(reopen(db, copy.id, 'lin', 'amend'))
  assert(!w.completed)
  assert.equal(done(w), 1)
  assert.equal(copy.versions.length, 2)
  assert.equal(copy.stage, 'revise')
  assert(latest(copy).approved)
})
test('Reopening T-1 requires rechecking T-2 but keeps its version', () => {
  const { db, w, contract, copy } = approved()
  const oldRef = latest(contract).approved
  assert(reopen(db, 'T-1', 'lin', 'new schedule'))
  assert.equal(done(w), 0)
  assert.equal(copy.stage, 'review')
  assert(!canApprove(w, copy, 'zhou'))
  assert(start(db, 'T-1', 'lin', 1, '', 5000))
  tick(db, 9000)
  assert(decide(db, 'T-1', 'zhou', 2, 'approve', '', undefined, oldRef + 100))
  assert(!decide(db, 'T-2', 'zhou', 2, 'approve', '', oldRef))
  assert(decide(db, 'T-2', 'zhou', 2, 'approve', '', latest(contract).approved))
  assert.equal(copy.versions.length, 2)
  assert.equal(done(w), 2)
  assert.equal(copy.history.filter((l) => l.type === 'approved').length, 2)
})
test('Saving and previewing a draft do not start work. Reject invalid data', () => {
  const { db } = sample()
  const d = draftFor(db, 2)
  assert.equal(validate(d), undefined)
  d.rows[0].reviewer = 'lin'
  assert.equal(validate(d), 'people')
  d.rows[0].reviewer = 'zhou'
  d.rows[0].reference = 1
  assert.equal(validate(d), 'dependency')
  assert(!assign(db, d, 'lin'))
  assert.equal(db.works.length, 1)
  delete d.rows[0].reference
  d.due = '2001-01-01'
  assert.equal(validate(d), 'due')
})
test('One confirmation creates one work item and one independent run per assigned task', () => {
  const { db } = sample()
  const d = draftFor(db, 2)
  const w = assign(db, d, 'lin', 100)
  assert.equal(w.id, 'M-08')
  assert(!assign(db, d, 'lin', 101))
  assert.equal(db.works.length, 2)
  const [a, b] = w.tasks
  assert.notEqual(a.session, b.session)
  assert.equal(b.reference, a.id)
  assert.deepEqual([a.stage, b.stage], ['run', 'run'])
  assert.equal(pending(db, 'zhou').length, 0)
  tick(db, 2800)
  assert.deepEqual([a.stage, b.stage], ['review', 'run'])
  tick(db, 4000)
  assert.equal(pending(db, 'zhou').length, 2)
  assert(!canApprove(w, b, 'zhou'))
  assert(decide(db, a.id, 'zhou', 1, 'approve', ''))
  assert(canApprove(w, b, 'zhou'))
})
test('Another assignee explicitly authorizes their own first run', () => {
  const { db } = sample()
  const d = draftFor(db)
  d.rows[0].by = 'su'
  const w = assign(db, d, 'lin')
  assert.equal(w.tasks.length, 1)
  const a = w.tasks[0]
  assert.equal(a.stage, 'start')
  assert.equal(a.session, '')
  assert(!start(db, a.id, 'lin', 0, ''))
  assert(start(db, a.id, 'su', 0, ''))
  assert.equal(a.stage, 'run')
  assert.equal(pending(db, 'zhou').length, 0)
})
test('A local file stays in its original direct chat until attached to work', () => {
  const { db } = sample()
  const doc = { id: 'local', name: 'test.txt', type: 'text', body: 'sample', size: '1KB', v: 1, owner: 'lin' }
  db.docs.push(doc)
  db.messages.push({ room: direct('lin', 'su'), files: ['local'], read: [] })
  assert(canReadDoc(db, doc, 'lin'))
  assert(canReadDoc(db, doc, 'su'))
  assert(!canReadDoc(db, doc, 'zhou'))
  const draft = draftFor(db)
  draft.files = [doc.id]
  assign(db, draft, 'lin')
  assert(canReadDoc(db, doc, 'zhou'))
  assert(!canReadDoc(db, doc, 'xu'))
})
test('an individual task language overrides the work item default without changing other drafts', () => {
  const d = initial()
  const draft = emptyDraft('lin', 'zh', 'home', '核对资料，然后整理英文稿', [], d)
  d.unsent['lin/goal'] = draft.requirement
  draft.rows = [
    { title: '资料检查', by: 'lin', reviewer: 'zhou' },
    { title: 'English notes', by: 'lin', reviewer: 'zhou', language: 'en' },
  ]
  d.drafts.lin = draft
  const w = assign(d, draft, 'lin', 10)
  assert(!d.unsent['lin/goal'])
  assert.deepEqual(
    w.tasks.map((a) => a.language),
    ['zh', 'en'],
  )
  tick(d, 10000)
  assert.match(latest(w.tasks[0]).text, /本次工作/)
  assert.match(latest(w.tasks[1]).text, /Brief/)
})
