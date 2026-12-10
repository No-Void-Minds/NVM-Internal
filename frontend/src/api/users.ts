import { apiGet, apiPost, apiPut } from './client'
import type { Role } from '../utils/roles'

export type UserStatus = 'aktif' | 'terkunci' | 'nonaktif'

export type UserItem = {
  id: number
  name: string
  username: string
  role: Role
  // Null untuk Direksi, Admin, dan akun layanan (revisi 63).
  division_id: number | null
  division_name: string
  status: UserStatus
  locked_until: string | null
  last_login_at: string | null
  job_title: string | null
  avatar_id: string | null
  // Revisi 60: akun layanan (agen AI cocom), berperan Manajer dengan sesi tanpa umur mutlak.
  is_service: boolean
  // Dihitung server dari aturan level (revisi 63); menu baris mengikuti nilai ini.
  can_manage: boolean
  can_set_service: boolean
  // Revisi 66: akun nonaktif yang boleh dihapus pelaku.
  can_delete?: boolean
} & UserAccess

// Akses tambahan per pengguna (revisi 38). Tersimpan hanya untuk Staf; Manajer selalu punya keduanya.
export type UserAccess = {
  can_manage_timeline: boolean
  can_manage_notes: boolean
}

export type UserProfileInput = { name: string; role: Role; division_id: number | null } & UserAccess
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

// Revisi 66: confirm adalah username yang diketik ulang, diperiksa juga di server.
export function deleteUser(id: number, confirm: string) {
  return apiPost<void>(`/users/${id}/delete`, { confirm })
}

export function resetUserPassword(id: number, password: string) {
  return apiPost<void>(`/users/${id}/reset-password`, { password })
}

// Revisi 60: mengakhiri semua sesi akun itu, termasuk WebSocket yang sedang terbuka.
export function revokeSessions(id: number) {
  return apiPost<void>(`/users/${id}/revoke-sessions`)
}

// Penanda akun layanan (revisi 60, 61, 63). Mematikan wajib membawa peran baru dan divisinya; hak dicek server.
export type ServiceOffInput = { role: Role; division_id: number | null }

export function setUserService(id: number, on: boolean, off?: ServiceOffInput) {
  return apiPost<void>(`/users/${id}/service`, { on, ...off })
}

export function unlockUser(id: number) {
  return apiPost<void>(`/users/${id}/unlock`)
}
