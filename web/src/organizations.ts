import type { Data } from './model.ts'
import { initial } from './model.ts'
import { newStudio } from './studio.ts'
import { emptyArea, ensureSpaces } from './workspaces.ts'

export const organizations = [
  { id: 'yuanfan', name: '远帆科技', domain: 'yuanfan.example', space: 'qingyu' },
  { id: 'yunqi', name: '云栖设计', domain: 'yunqi.example', space: 'design' },
] as const
export type Organization = (typeof organizations)[number]
export const organizationOf = (id?: string | null) => organizations.find((x) => x.id === id)
export const orgKey = (org: Organization, key: string) => key + (org.id === 'yuanfan' ? '' : '.' + org.id)

export function newCleanOrganization(org: Organization): Data {
  const area = emptyArea()
  const studio = newStudio()
  studio.active = org.space
  studio.spaces = [
    {
      id: org.space,
      name: org.id === 'yuanfan' ? '青屿项目' : '设计协作',
      admin: 'lin',
      members: org.id === 'yuanfan' ? ['lin', 'zhou', 'chen', 'su', 'xu'] : ['lin', 'su', 'zhou'],
    },
  ]
  studio.defaultDisconnected = true
  return { schema: 1, ...area.data, studio }
}

export function newOrganization(org: Organization): Data {
  if (org.id === 'yuanfan') {
    const d = initial()
    ensureSpaces(d)
    return d
  }
  const area = emptyArea()
  const studio = newStudio()
  studio.extraSpaces = true
  studio.active = org.space
  studio.spaces = [{ id: org.space, name: '设计协作', admin: 'lin', members: ['lin', 'su', 'zhou'] }]
  // A different organization never inherits another organization's snapshots.
  studio.defaultDisconnected = true
  return { schema: 1, ...area.data, studio }
}
