import { test } from 'node:test'
import assert from 'node:assert/strict'
import { translator, people, channels } from '../src/model.ts'
import { newLocalOrganization, organizations } from '../src/organizations.ts'
import { switchArea } from '../src/workspaces.ts'
import { createSeededTestData as initial, ensureTestSpaces as ensureSpaces } from './fixtures.ts'
import { answer, submitTemplate, withdrawTemplate } from '../src/policy.ts'
import { scheduleIssues, trigger } from '../src/studio.ts'
import { published, canUseMethod } from '../src/publishing.ts'
import { previewKey, lineStarts, scanPreviews, holdPreview, resetPreviews } from '../src/previews.ts'

function sample() {
  const d = initial()
  ensureSpaces(d)
  const m = {
    id: 'approved',
    by: 'lin',
    name: 'Routine',
    prompt: 'Review risks',
    tools: ['github'],
    lang: 'en',
  }
  d.studio.templates.push(m)
  return { d, m }
}

test('template reviews are workspace- and version-bound, with no self approvals or inherited source permissions', () => {
  const { d, m } = sample()
  const preview = { ...m, files: ['contract'], session: 'S-01' }
  const id = submitTemplate(d, 'lin', preview, 'Every Friday')
  assert(id)
  assert(!submitTemplate(d, 'lin', preview, 'Double click'))
  const request = d.studio.requests.find((r) => r.id === id)
  assert.deepEqual(request.method, m)
  assert(!request.method.files && !request.method.session)
  assert(!answer(d, id, 'lin', 'accepted'))
  assert(!canUseMethod(d, m, 'zhou'))
  assert(answer(d, id, 'zhou', 'accepted'))
  assert(published(d, m, 'zhou'))
  switchArea(d, 'studio')
  assert(!canUseMethod(d, m, 'zhou'))
  switchArea(d, 'test-space')
  assert(published(d, m, 'zhou'))
  d.studio.templates[0].prompt = 'Changed'
  assert(!published(d, m, 'zhou'))
})
test('rejecting a template does not destroy its private copy and later approval cannot restart a withdrawn schedule', () => {
  const { d, m } = sample()
  const first = submitTemplate(d, 'lin', m, 'Friday')
  assert(answer(d, first, 'zhou', 'declined'))
  assert(canUseMethod(d, m, 'lin'))
  const second = submitTemplate(d, 'lin', m, 'Friday', first)
  assert(answer(d, second, 'zhou', 'accepted'))
  const schedule = {
    ...d.studio.schedules[0],
    tools: m.tools,
    prompt: m.prompt,
    approvalId: second,
    owner: 'zhou',
    enabled: true,
  }
  d.studio.schedules.push(schedule)
  assert.deepEqual(scheduleIssues(d, schedule, translator('en')), [])
  assert(!withdrawTemplate(d, second, 'chen'))
  assert(withdrawTemplate(d, second, 'lin'))
  assert.equal(schedule.enabled, false)
  const third = submitTemplate(d, 'lin', m, 'Reapprove', second)
  assert(answer(d, third, 'zhou', 'accepted'))
  assert.equal(published(d, m, 'zhou').sourceVersion, 3)
  assert(!trigger(d, schedule))
  assert.match(scheduleIssues(d, schedule, translator('en'))[0], /unavailable/)
})
test('local preview cleanup skips held versions and other profiles and organizations', () => {
  const hold = (org, who) => {
    const key = previewKey(org, who, 's', 'id', 2)
    const offsets = lineStarts(key, '一\n二\n三')
    assert.deepEqual([...offsets], [0, 2, 4])
    return holdPreview(key, org, who, offsets)
  }
  const close = hold('a', 'lin')
  hold('b', 'lin')()
  hold('a', 'zhou')()
  assert.deepEqual(scanPreviews('a', 'lin', true), { bytes: 0, busy: 1, free: 0 })
  close()
  assert.deepEqual(scanPreviews('a', 'lin', true), { bytes: 12, busy: 0, free: 1 })
  assert.equal(scanPreviews('a', 'lin').free, 0)
  assert.equal(scanPreviews('a', 'zhou').free, 1)
  resetPreviews('a')
  assert.equal(scanPreviews('a', 'zhou').free, 0)
  assert.equal(scanPreviews('b', 'lin').free, 1)
  resetPreviews('b')
})

test('production clean workspace starts with local owner only and zero fabricated demo data', () => {
  const clean = newLocalOrganization()
  assert.equal(organizations.length, 1)
  assert.equal(organizations[0].id, 'local')
  assert.equal(clean.works.length, 0)
  assert.equal(clean.docs.length, 0)
  assert.equal(clean.messages.length, 0)
  assert.equal(clean.studio.runs.length, 0)
  assert.equal(clean.studio.schedules.length, 0)
  assert.deepEqual(clean.studio.admins, ['owner'])
  assert.equal(clean.studio.spaces.length, 1)
  assert.equal(clean.studio.spaces[0].id, 'local')
  assert.deepEqual(clean.studio.spaces[0].members, ['owner'])
})

test('desktop workspaces stay isolated per node and preserve existing local keys', async () => {
  const { orgKey, selectWorkspaceNode, localOrganization } = await import('../src/organizations.ts')
  const key = () => orgKey(localOrganization, 'argo.workspace.clean.1')
  const local = key()
  try {
    assert.equal(local, 'argo.workspace.clean.1.local')
    selectWorkspaceNode('remote-a')
    const first = key()
    selectWorkspaceNode('remote-b')
    assert.notEqual(first, local)
    assert.notEqual(key(), first)
    selectWorkspaceNode('remote-a')
    assert.equal(key(), first)
  } finally {
    selectWorkspaceNode('local')
  }
  assert.equal(key(), local)
})
