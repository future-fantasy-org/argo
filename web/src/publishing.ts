import type { Data } from './model.ts'
import type { Method, Request, Schedule } from './studio.ts'

const current = (d: Data) => d.studio.spaces.find((s) => s.id === (d.studio.active || 'qingyu'))
function member(d: Data, id: string) {
  const s = current(d)
  return !!s && !s.locked && s.members.includes(id) && !d.studio.disabled.includes(id)
}
// The demo designates the space lead, or the independent reviewer for that lead.
export function methodReviewer(d: Data, by: string) {
  const admin = current(d)?.admin
  return [admin, 'zhou', 'lin'].find((x) => x && x !== by && member(d, x))
}
export function latestSubmission(d: Data, m: Method) {
  return d.studio.requests.find(
    (r) => r.kind === 'template' && r.target === m.id && r.space === current(d)?.id && r.owner === m.by,
  )
}
export function validSubmission(d: Data, r: Request) {
  const m = d.studio.templates.find((x) => x.id === r.target && x.by === r.owner)
  return (
    r.kind === 'template' &&
    !!m &&
    r.space === current(d)?.id &&
    latestSubmission(d, m)?.id === r.id &&
    !!m.prompt.trim() &&
    !!m.name.trim() &&
    (!m.tasks || (m.tasks.length > 0 && m.tasks.every((a) => a.title.trim()))) &&
    member(d, r.owner) &&
    member(d, r.to) &&
    r.to !== r.owner &&
    !!r.detail?.trim() &&
    JSON.stringify(r.method) === JSON.stringify(m)
  )
}
export function published(d: Data, m: Method, who: string) {
  const r = latestSubmission(d, m)
  if (r?.state === 'accepted' && validSubmission(d, r) && member(d, who)) return r
}
export const canUseMethod = (d: Data, m: Method, who: string) =>
  member(d, who) && (m.by === who || !!published(d, m, who))
export function approvedSchedule(d: Data, s: Schedule) {
  if (!s.approvalId) return true
  const r = d.studio.requests.find((r) => r.id === s.approvalId)
  const m = r?.method
  return (
    !!m &&
    !m.tasks &&
    published(d, m, s.owner)?.id === s.approvalId &&
    m.prompt === s.prompt &&
    JSON.stringify(m.tools) === JSON.stringify(s.tools)
  )
}
