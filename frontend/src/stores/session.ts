import { defineStore } from 'pinia'
import { ref } from 'vue'
import { ApiError, apiGet, apiPost } from '../api/client'
import type { Role } from '../utils/roles'
import { forgetPushHere } from '../utils/pushDevice'

export type SessionUser = {
  id: number
  name: string
  username: string
  role: Role
  // Null hanya untuk Admin manusia (revisi 73). Direksi dan Sekretaris di divisi direksi, akun layanan di Commerce.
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
  // Revisi 63, dihitung server dari paket access. assignable_roles: peran yang boleh diberikan akun ini di halaman
  // Pengguna.
  modify_all: boolean
  modify_divisions: number[]
  assignable_roles: Role[]
  // Revisi 63 O2 dan 73: peran dasar task dan Aktivitas. manager untuk Admin, Direksi, Manajer, dan SPV; admin untuk
  // akun layanan (hanya baca). Hak per task tetap dari can.* dan move_to (dihitung server terhadap divisi task).
  task_role: 'admin' | 'manager' | 'staff'
  // Revisi 68 dan 73, dari server: sees_all hanya untuk Admin manusia (semua jenis); sees_all_kinds jenis yang
  // terlihat untuk semua divisi (Direksi: task, arsip, timeline); grants: izin lihat divisi lain yang berlaku.
  // can_ask_access dan can_decide_access mengatur isi halaman Akses.
  sees_all: boolean
  sees_all_kinds: AccessKind[]
  can_see_hub: boolean
  // Revisi 73: Status hanya Admin manusia; Aktivitas tertutup untuk Direksi.
  can_see_status: boolean
  can_see_aktivitas: boolean
  can_ask_access: boolean
  can_decide_access: boolean
  // Revisi 74: akses NVM Launcher (Admin manusia dan anggota manusia Commerce), dipakai pengaman ?kembali=. Server
  // menegakkannya lewat /api/auth/verify?app=dashboard. Revisi 77 mengganti namanya dari can_open_dashboard.
  can_open_launcher: boolean
  // Revisi 77: tombol Dashboard (semua akun manusia), tautan divisinya (kosong berarti belum diatur), dan apakah akun
  // ini boleh mengaturnya di Pengaturan.
  show_dashboard: boolean
  dashboard_url: string
  can_edit_dashboard: boolean
  grants: AccessGrant[]
  // Revisi 78, dari server: divisi yang terlihat per jenis (divisi sendiri, daftar lihat divisi direksi, divisi
  // direksi lain, izin); direksi_sees daftar lihat divisi direksi akun ini; can_manage_direksi membuat dan mengatur
  // divisi direksi (Admin dan Direksi).
  view_divisions?: Partial<Record<AccessKind, number[]>>
  direksi_sees?: number[]
  can_manage_direksi?: boolean
}

export type AccessKind = 'task' | 'arsip' | 'aktivitas' | 'timeline' | 'whiteboard'
export type AccessGrant = { kind: AccessKind; division_id: number; until: string }

// Divisi terlihat menurut izin dari server, untuk tanda "Perlu izin" di filter. Server tetap memeriksa ulang.
export function canSeeDivision(u: SessionUser | null, kind: AccessKind, division: number): boolean {
  if (!u) return false
  if (seesAllOf(u, kind) || u.division_id === division || viewsDivision(u, kind, division)) return true
  return u.grants.some(
    (g) => g.kind === kind && g.division_id === division && Date.parse(g.until) > Date.now(),
  )
}

// Pilihan "Semua divisi" di filter: jenis ini terlihat untuk semua divisi.
export function seesAllOf(u: SessionUser | null, kind: AccessKind): boolean {
  return !!u && (u.sees_all || (u.sees_all_kinds ?? []).includes(kind))
}

// Revisi 78: divisi terlihat lewat aturan server tanpa izin (daftar lihat divisi direksi dan divisi direksi lain).
export function viewsDivision(u: SessionUser | null, kind: AccessKind, division: number): boolean {
  return !!u?.view_divisions?.[kind]?.includes(division)
}

// Revisi 73 dan 78: divisi direksi tidak menerima permintaan akses, jadi di pemilih hanya untuk yang melihatnya
// (Admin, anggotanya, dan divisi direksi lain). Aktivitas tidak punya data divisi direksi.
export function choosableDivisions<T extends { id: number; is_direksi?: boolean }>(
  u: SessionUser | null,
  kind: AccessKind,
  list: T[],
): T[] {
  return list.filter(
    (d) =>
      !d.is_direksi ||
      (kind !== 'aktivitas' && (u?.sees_all || u?.division_id === d.id || viewsDivision(u, kind, d.id))),
  )
}

export function grantFor(u: SessionUser | null, kind: AccessKind, division: number): AccessGrant | undefined {
  return u?.grants.find((g) => g.kind === kind && g.division_id === division)
}

// Daftar akun (/api/users) hanya terbuka untuk pengelola akun (Direksi, Admin, Manajer, AI). SPV memimpin task
// divisinya, tetapi memilih PIC dari /api/people seperti Staf.
export function canListUsers(u: SessionUser | null): boolean {
  return (u?.assignable_roles.length ?? 0) > 0
}

// Hanya Staf dan SPV manusia yang punya tabel aktivitas harian (revisi 21, 63). Sama dengan activity.OwnsRows.
export function ownsActivityRows(u: SessionUser | null): boolean {
  return !!u && !u.is_service && (u.role === 'staff' || u.role === 'spv')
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
    // Server sudah menghapus langganan push akun ini; langganan di browser dicabut supaya PC bersama tidak lagi
    // menerima notifikasi orang yang sudah keluar (jawaban N0 nomor 6).
    await forgetPushHere()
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
