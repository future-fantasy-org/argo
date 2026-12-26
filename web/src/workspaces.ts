import type { Data } from './model.ts'
import type { Studio } from './studio.ts'
import { advance, nextWake, event, hasAdmin } from './studio.ts'
import { tick } from './workflow.ts'
type AreaData = Pick<Data, 'works' | 'personal' | 'docs' | 'messages' | 'drafts' | 'unsent' | 'pins' | 'mute'>
type AreaStudio = Pick<Studio, 'runs' | 'integrations' | 'schedules' | 'views' | 'templates' | 'groups'>
export type Area = { data: AreaData; studio: AreaStudio }
export const emptyArea = (): Area => ({
  data: { works: [], personal: [], docs: [], messages: [], drafts: {}, unsent: {}, pins: {}, mute: {} },
  studio: { runs: [], integrations: {}, schedules: [], views: {}, templates: [], groups: [] },
})
export const currentSpace = (d: Data) =>
  d.studio.spaces.find((x) => x.id === d.studio.active) ?? d.studio.spaces[0]
export function canEnter(d: Data, who: string) {
  const s = currentSpace(d)
  return !s.locked && s.members.includes(who) && !d.studio.disabled.includes(who)
}
export const inSpace = (d: Data, who: string) =>
  currentSpace(d).members.includes(who) && !d.studio.disabled.includes(who)
export function switchArea(d: Data, id: string) {
  const from = currentSpace(d)
  if (!d.studio.spaces.some((x) => x.id === id) || id === from.id) return false
  const { works, personal, docs, messages, drafts, unsent, pins, mute } = d
  const { runs, integrations, schedules, views, templates, groups } = d.studio
  const store = (d.areas ??= {})
  store[from.id] = {
    data: { works, personal, docs, messages, drafts, unsent, pins, mute },
    studio: { runs, integrations, schedules, views, templates, groups },
  }
  const next = store[id] ?? emptyArea()
  Object.assign(d, next.data)
  Object.assign(d.studio, next.studio)
  d.studio.active = id
  delete store[id]
  return true
}
// Runs in background spaces keep the same lifecycle. Space access only changes the view.
export function changeAccount(d: Data, actor: string, id: string, disable: boolean) {
  const s = d.studio
  if (
    !hasAdmin(d, actor) ||
    actor === id ||
    s.disabled.includes(id) === disable ||
    (disable && s.spaces.some((a) => a.admin === id))
  )
    return false
  s.disabled = disable ? [...s.disabled, id] : s.disabled.filter((x) => x !== id)
  if (disable) {
    for (const req of s.requests)
      if (req.owner === id || req.to === id) {
        if (req.state === 'waiting') req.state = 'withdrawn'
        if (['tool', 'export', 'share'].includes(req.kind) && (!req.executed || req.kind === 'share'))
          req.voided = Date.now()
      }
    wakeAll(d)
  }
  event(d, actor, disable ? '停用账号' : '重新启用账号', disable ? 'Disabled account' : 'Enabled account', id)
  return true
}
export function wakeAll(d: Data) {
  const start = currentSpace(d).id
  let dirty = false
  for (const id of [start, ...Object.keys(d.areas ?? {})]) {
    switchArea(d, id)
    const a = tick(d),
      b = advance(d)
    dirty = dirty || a || b
  }
  switchArea(d, start)
  return dirty
}
export function wakeAt(d: Data) {
  return Math.min(
    nextWake(d),
    ...Object.values(d.areas ?? {}).map((a) =>
      nextWake({ ...d, ...a.data, studio: { ...d.studio, ...a.studio } }),
    ),
  )
}
export function ensureSpaces(d: Data) {
  const s = d.studio
  s.active ??= 'qingyu'
  if (!s.extraSpaces) {
    s.extraSpaces = true
    s.spaces.push(
      { id: 'studio', name: '产品与设计', admin: 'lin', members: ['lin', 'zhou', 'su'] },
      { id: 'growth', name: '增长研究', admin: 'chen', members: ['chen', 'li'] },
    )
  }
}
