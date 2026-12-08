import { apiGet, apiPost, apiPut } from './client'
import type { Role } from '../utils/roles'

export type UserStatus = 'aktif' | 'terkunci' | 'nonaktif'

export type UserItem = {
  id: number
  name: string
  username: string
  role: Role
  division_id: number
  division_name: string
  status: UserStatus
  locked_until: string | null
  last_login_at: string | null
  job_title: string | null
  avatar_id: string | null
  // Revisi 60: akun layanan (agen AI cocom), berperan Manajer dengan sesi tanpa umur mutlak.
  is_service: boolean
} & UserAccess

// Akses tambahan per pengguna (revisi 38). Tersimpan hanya untuk Staf; Manajer selalu punya keduanya.
export type UserAccess = {
  can_manage_timeline: boolean
  can_manage_notes: boolean
}

export type UserProfileInput = { name: string; role: Role; division_id: number } & UserAccess
export type NewUserInput = UserProfileInput & { username: string; password: string }

export async function listUsers(): Promise<UserItem[]> {
  const res = await apiGet<{ users: UserItem[] }>('/users')
  return res.users
}

export function createUser(input: NewUserInput) {
  return apiPost<{ id: number }>('/users', input)
}

export function updateUser(id: number, input: UserProfileInput) {
  return apiPut<void>(`/users/${id}`, input)
}

export function setUserActive(id: number, active: boolean) {
  return apiPost<void>(`/users/${id}/${active ? 'activate' : 'deactivate'}`)
}

export function resetUserPassword(id: number, password: string) {
  return apiPost<void>(`/users/${id}/reset-password`, { password })
}

// Revisi 60: mengakhiri semua sesi akun itu, termasuk WebSocket yang sedang terbuka.
export function revokeSessions(id: number) {
  return apiPost<void>(`/users/${id}/revoke-sessions`)
}

// Revisi 60: penanda akun layanan, hanya Admin manusia (dicek server).
export function setUserService(id: number, on: boolean) {
  return apiPost<void>(`/users/${id}/service`, { on })
}

export function unlockUser(id: number) {
  return apiPost<void>(`/users/${id}/unlock`)
}
