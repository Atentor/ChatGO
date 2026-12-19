import type { RestGoApi } from './api'
import type { Attendance, AttendanceHistory, ListPage } from './contracts'

export interface MasterDepartment {
  id: number
  name: string
  description: string
  active: boolean
}

export interface MasterAttendantUser {
  id: string
  fullName: string
  email: string
}

export interface MasterAttendant {
  userId: string
  fullName: string
  email: string
  signatureName: string
  active: boolean
  isMaster: boolean
  userActive: boolean
  departmentIds: number[]
}

export interface MasterAttendantInput {
  userId: string
  departmentIds: number[]
  signatureName?: string
  active: boolean
}

export async function masterDepartments(api: RestGoApi, signal?: AbortSignal) {
  return (await api.masterRequest<{ data: MasterDepartment[] }>('departments', { signal })).data
}

export async function masterAttendants(api: RestGoApi, signal?: AbortSignal) {
  return (await api.masterRequest<{ data: MasterAttendant[] }>('attendants', { signal })).data
}

export function masterAttendantUsers(api: RestGoApi, { q, page }: { q: string; page: number }, signal?: AbortSignal) {
  const search = new URLSearchParams({ q: q.trim(), page: String(page), page_size: '20' })
  return api.masterRequest<ListPage<MasterAttendantUser>>(`attendant-users?${search}`, { signal })
}

export async function saveMasterAttendant(api: RestGoApi, input: MasterAttendantInput, create: boolean, signal?: AbortSignal) {
  const resource = create ? 'attendants' : `attendants/${encodeURIComponent(input.userId)}`
  const { data } = await api.masterRequest<{ data: MasterAttendant }>(resource, {
    method: create ? 'POST' : 'PUT',
    body: { userId: input.userId, departmentIds: input.departmentIds, signatureName: input.signatureName, active: input.active },
    signal,
  })
  return data
}

export async function saveMasterDepartment(api: RestGoApi, department: Omit<MasterDepartment, 'id'>, id?: number, signal?: AbortSignal) {
  const create = id === undefined
  const { data } = await api.masterRequest<{ data: MasterDepartment }>(create ? 'departments' : `departments/${id}`, {
    method: create ? 'POST' : 'PUT',
    body: { name: department.name, description: department.description, active: department.active },
    signal,
  })
  return data
}

export interface MasterOverview {
  queue: ListPage<Attendance>
  mine: ListPage<Attendance>
  history: ListPage<AttendanceHistory>
}

export async function loadMasterOverview(api: RestGoApi, slug: string, signal: AbortSignal): Promise<MasterOverview> {
  const [queue, mine, history] = await Promise.all([
    api.attendance(slug, { assignment: 'queue' }, signal),
    api.attendance(slug, { assignment: 'mine' }, signal),
    api.history(slug, {}, signal),
  ])
  return { queue, mine, history }
}
