import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createSeededTestData as initial } from './fixtures.ts'
import {
  destination,
  scheduleSuggestion,
  makeRun,
  moveRun,
  advance,
  duration,
  sourceTime,
  nextWake,
  saveReport,
  planSources,
  occurrences,
  trigger,
  normalize,
} from '../src/studio.ts'

const db0 = () => {
  const db = initial()
  db.studio.runs = []
  return db
}
function newRun(db, prompt = '整理 GitHub 和 Jira 的进度') {
  const r = makeRun({ who: 'lin', prompt, lang: 'zh' }, 1)
  db.studio.runs.push(r)
  return r
}
test('migrates old persisted workspaces cleanly without injecting demo runs or touching tasks', () => {
  const d = db0(),
    copy = JSON.stringify(d.works)
  delete d.studio
  normalize(d)
  normalize(d)
  assert.equal(d.studio.runs.length, 0)
  assert.equal(JSON.stringify(d.works), copy)
})
test('matching, preview, manual start, parallel snapshots, citations & idempotent save', () => {
  const d = db0(),
    r = newRun(d)
  assert.deepEqual(r.tools, ['github', 'jira'])
  assert.deepEqual(planSources('meeting agenda'), ['calendar', 'feishu'])
  assert.equal(nextWake(d), Infinity)
  assert(!moveRun(d, r.id, 'zhou', 'start', 5))
  assert(moveRun(d, r.id, 'lin', 'start', 5))
  assert(!moveRun(d, r.id, 'lin', 'start', 5))
  assert.equal(nextWake(d), 5 + sourceTime(0))
  advance(d, 5 + sourceTime(0))
  assert.equal(r.evidence.length, 1)
  assert(!r.output)
  advance(d, 5 + duration(r))
  assert.equal(r.status, 'done')
  assert.match(r.output, /\[2\]/)
  const saved = saveReport(d, r.id, 'lin')
  assert(saved)
  assert.equal(saveReport(d, r.id, 'lin'), saved)
  assert(!saveReport(d, r.id, 'zhou'))
  assert.equal(d.docs.filter((f) => f.id === saved).length, 1)
})
test('paused time does not count toward completion and stopping produces no late deliverable', () => {
  const d = db0(),
    r = newRun(d)
  moveRun(d, r.id, 'lin', 'start', 10)
  moveRun(d, r.id, 'lin', 'pause', 500)
  advance(d, 40000)
  assert.equal(r.status, 'paused')
  assert.equal(r.elapsed, 490)
  moveRun(d, r.id, 'lin', 'start', 50000)
  advance(d, 51000)
  assert(!r.output)
  moveRun(d, r.id, 'lin', 'stop', 52000)
  advance(d, 90000)
  assert.equal(r.status, 'stopped')
  assert(!r.output)
})
test('disconnect blocks a run, prevents silent restart, fresh authorized snapshot gets used', () => {
  const d = db0(),
    r = newRun(d)
  moveRun(d, r.id, 'lin', 'start', 50)
  advance(d, 1900)
  d.studio.integrations.lin = { github: { enabled: false, version: 1 } }
  advance(d, 2300)
  assert.equal(r.status, 'blocked')
  assert.deepEqual(r.evidence, [])
  d.studio.integrations.lin.github = { enabled: true, text: '本周已完成 3 项功能', version: 2 }
  advance(d, 7000)
  assert.equal(r.status, 'blocked')
  moveRun(d, r.id, 'lin', 'start', 7200)
  advance(d, 22000)
  assert.match(r.output, /已完成 3 项功能/)
  assert.equal(r.evidence[0].version, 2)
})
test('FIFO queue and reservation prevent exceeding daily budget', () => {
  const d = db0(),
    a = newRun(d),
    b = newRun(d),
    c = newRun(d)
  d.studio.concurrency = 1
  const now = Date.now()
  ;[a, b, c].forEach((r, i) => moveRun(d, r.id, 'lin', 'start', now + i))
  assert.deepEqual([a.status, b.status, c.status], ['running', 'queue', 'queue'])
  advance(d, now + 7000)
  assert.deepEqual([a.status, b.status, c.status], ['done', 'running', 'queue'])
  d.studio.limit = 2
  advance(d, now + 14000)
  assert.deepEqual([a.status, b.status, c.status], ['done', 'done', 'blocked'])
})
test('weekday scheduling, skipped execution after sleep and no duplicate manual run', () => {
  const d = db0(),
    s = d.studio.schedules[0]
  const friday = new Date(2026, 11, 18, 18).getTime()
  s.kind = 'weekdays'
  s.time = '17:00'
  const dates = occurrences(s, friday)
  assert.deepEqual(
    dates.map((x) => new Date(x).getDay()),
    [1, 2, 3],
  )
  s.enabled = true
  s.next = dates[0]
  advance(d, dates[0] + 60001)
  assert.equal(d.studio.runs.length, 0)
  advance(d, s.next)
  assert.equal(d.studio.runs.length, 1)
  assert.equal(trigger(d, s), undefined)
})
test('schedule pins the chosen library versions and pauses for explicit review after an update', () => {
  const d = db0(),
    s = d.studio.schedules[0],
    f = d.docs[0]
  s.files = [f.id]
  s.versions = { [f.id]: f.v }
  s.enabled = true
  const id = trigger(d, s, 10)
  const r = d.studio.runs.find((r) => r.id === id)
  assert.deepEqual(r.files, s.files)
  advance(d, 10 + duration(r))
  assert.equal(r.evidence.at(-1).version, f.v)
  f.v++
  advance(d, 50000)
  assert.equal(s.enabled, false)
  assert.equal(trigger(d, s, 50001), undefined)
  s.versions[f.id] = f.v
  assert(trigger(d, s, 50002))
})
test('queue, paused and running tasks cannot mix two revisions in a single result', () => {
  for (const status of ['queue', 'running', 'paused']) {
    const d = db0(),
      r = newRun(d)
    moveRun(d, r.id, 'lin', 'start', 5)
    advance(d, 1800)
    assert.equal(r.evidence.length, 1)
    r.status = status
    d.studio.integrations.lin = { github: { enabled: true, text: 'new evidence', version: 2 } }
    advance(d, 10000)
    assert.equal(r.status, 'blocked')
    assert.equal(r.stale, true)
    assert.equal(r.evidence.length, 0)
    moveRun(d, r.id, 'lin', 'start', 11000)
    advance(d, 20000)
    assert.match(r.output, /new evidence/)
  }
})
test('routes read sources separately from an explicitly requested destination and never schedules by itself', () => {
  const brief = '每周五下午三点更新 GitHub 和 Jira，写回飞书'
  assert.deepEqual(scheduleSuggestion(brief), { kind: 'weekly', day: 5, time: '15:00' })
  assert.deepEqual(planSources(brief), ['github', 'jira'])
  assert.equal(destination(brief), 'feishu')
  assert.deepEqual(planSources('不要用 Slack，核对 GitHub 和 Jira'), ['github', 'jira'])
  assert.equal(destination('不要发到飞书'), undefined)
  assert.equal(destination('Send to Notion'), 'notion')
  assert.deepEqual(scheduleSuggestion('每周五下午3点半同步'), { kind: 'weekly', day: 5, time: '15:30' })
  assert.deepEqual(scheduleSuggestion('Every Monday at 2:15 pm'), { kind: 'weekly', day: 1, time: '14:15' })
  assert.deepEqual(scheduleSuggestion('工作日例会'), undefined)
  assert.deepEqual(scheduleSuggestion('每个工作日早上8点'), { kind: 'weekdays', day: 1, time: '08:00' })
  assert.equal(scheduleSuggestion('每周一 29:78'), undefined)
  assert.equal(scheduleSuggestion('不要每天执行'), undefined)
  assert.equal(makeRun({ who: 'lin', lang: 'zh', prompt: brief }).status, 'plan')
})
test('reusing a run never hands off an independent edit made later in the library', () => {
  const d = db0(),
    r = newRun(d)
  moveRun(d, r.id, 'lin', 'start', 1)
  advance(d, 10000)
  const id = saveReport(d, r.id, 'lin')
  const edited = d.docs.find((f) => f.id === id)
  edited.v = 2
  edited.body = 'unrelated edits'
  const copy = saveReport(d, r.id, 'lin')
  assert.notEqual(id, copy)
  assert.equal(edited.body, 'unrelated edits')
  assert(d.docs.find((f) => f.id === copy).body.startsWith(r.output))
  assert.equal(saveReport(d, r.id, 'lin'), copy)
})
