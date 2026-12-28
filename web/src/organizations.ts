import type { Data } from './model.ts'
import { newStudio } from './studio.ts'
import { emptyArea } from './workspaces.ts'

export const localOrganization = {
  id: 'local',
  name: '本机',
  domain: '',
  space: 'local',
} as const

export const organizations = [localOrganization] as const
export type Organization = (typeof organizations)[number]
export const organizationOf = (id?: string | null): Organization | undefined =>
  organizations.find((x) => x.id === id)
let nodeSuffix = ''
export function selectWorkspaceNode(id: string) {
  nodeSuffix = id === 'local' ? '' : '.node.' + id
}
export const orgKey = (org: Organization, key: string) => key + '.' + org.id + nodeSuffix

export function newLocalOrganization(): Data {
  const area = emptyArea()
  const studio = newStudio()
  studio.active = 'local'
  studio.admins = ['owner']
  studio.spaces = [{ id: 'local', name: '个人空间', admin: 'owner', members: ['owner'] }]
  studio.defaultDisconnected = true
  return { schema: 1, ...area.data, studio }
}

export function newCleanOrganization(_org: Organization): Data {
  return newLocalOrganization()
}
