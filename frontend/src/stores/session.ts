import { defineStore } from 'pinia'
import { ref } from 'vue'
import { ApiError, apiGet, apiPost } from '../api/client'
import type { Role } from '../utils/roles'

export type SessionUser = {
  id: number
  name: string
  username: string
  role: Role
  // Null untuk Direksi, Admin, dan akun layanan (revisi 63).
  division_id: number | null
  division_name?: string
  job_title: string | null
  avatar_id: string | null
  must_change_password: boolean
  // Dihitung server (revisi 27): Staf dan Manajer boleh membuat task, Admin tidak. Frontend tidak menulis
  // sendiri daftar perannya.
  can_create_task: boolean
  // Dihitung server: boleh mengunggah lampiran brief task (hanya Manajer, FR-TASK-23).
  can_edit_brief: boolean
  // Revisi 60: akun layanan (agen AI cocom) berperan Manajer dan juga membuka halaman khusus Admin. service_ids:
  // semua akun layanan, untuk label "AI" di nama dan avatar pelaku.
  is_service: boolean
  service_ids?: number[]
  // Revisi 63, dihitung server dari paket access. module_role: peran yang dipakai modul task, Aktivitas,
  // Timeline, dan Whiteboard sampai tahap O2 (Direksi seperti Manajer, SPV seperti Staf). assignable_roles: peran
  // yang boleh diberikan akun ini di halaman Pengguna.
  modify_all: boolean
  modify_divisions: number[]
  assignable_roles: Role[]
  module_role: 'admin' | 'manager' | 'staff'
}

export const useSessionStore = defineStore('session', () => {
  const user = ref<SessionUser | null>(null)
  const checked = ref(false)
  // Password login disimpan sebentar di memori khusus untuk layar Buat password baru, supaya password
  // sementara tidak perlu diketik dua kali. Tidak pernah ditulis ke localStorage atau sessionStorage.
  const pendingPassword = ref<string | null>(null)

  async function fetchMe() {
    try {
      const res = await apiGet<{ user: SessionUser }>('/auth/me')
      user.value = res.user
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        user.value = null
        return
      }
      throw err
    } finally {
      checked.value = true
    }
  }

  async function login(username: string, password: string) {
    const res = await apiPost<{ user: SessionUser }>('/auth/login', { username, password })
    pendingPassword.value = res.user.must_change_password ? password : null
    // /auth/me dipanggil ulang karena hanya endpoint itu yang membawa nama divisi.
    await fetchMe()
  }

  async function logout() {
    try {
      await apiPost('/auth/logout')
    } catch (err) {
      // Sesi yang sudah berakhir di server tetap dianggap berhasil keluar.
      if (!(err instanceof ApiError && err.status === 401)) throw err
    }
    clear()
  }

  async function changePassword(currentPassword: string, newPassword: string) {
    await apiPost('/auth/change-password', { current_password: currentPassword, new_password: newPassword })
    pendingPassword.value = null
    await fetchMe()
  }

  function clear() {
    user.value = null
    pendingPassword.value = null
  }

  // Akses halaman dan menu: akun layanan lolos peran Admin juga, sama dengan requireRole di server.
  function hasRole(roles: Role[]) {
    const u = user.value
    return !!u && (roles.includes(u.role) || (u.is_service && roles.includes('admin')))
  }
  function isService(id: number) {
    return !!user.value?.service_ids?.includes(id)
  }

  return { user, checked, pendingPassword, fetchMe, login, logout, changePassword, clear, hasRole, isService }
})
