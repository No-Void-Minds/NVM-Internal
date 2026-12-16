import type { RouteLocationRaw, Router } from 'vue-router'
import type { SessionUser } from '../stores/session'
import { blockedDashboard, returnTarget } from './redirect'

// Halaman awal semua peran adalah Timeline (revisi 39); sebelumnya Admin ke Pengguna, Manajer dan Staf ke Papan
// Task. Semua peran boleh membaca Timeline.
export function homeFor(user: SessionUser | null): RouteLocationRaw {
  return user ? { name: 'timeline' } : { name: 'login' }
}

// Setelah login atau ganti password paksa: ke ?kembali= bila sah, selain itu ke halaman awal.
// Tujuan di luar aplikasi (dashboard, studio) dibuka sebagai navigasi browser biasa, bukan lewat router.
export async function goAfterLogin(router: Router, kembali: unknown, user: SessionUser | null) {
  const target = returnTarget(kembali)
  if (target && 'external' in target) {
    if (blockedDashboard(target.external, !!user?.can_open_dashboard)) {
      await router.replace(dashboardDenied(user))
      return
    }
    window.location.assign(target.external)
    return
  }
  await router.replace(target?.internal ?? homeFor(user))
}

// Halaman awal dengan penanda ?dashboard=ditolak; AppShell menampilkan pemberitahuannya (revisi 74).
export function dashboardDenied(user: SessionUser | null): RouteLocationRaw {
  return user ? { name: 'timeline', query: { dashboard: 'ditolak' } } : { name: 'login' }
}

// ?kembali= ikut dibawa ke halaman ganti password paksa, supaya tujuan awal tidak hilang.
export function keepKembali(kembali: unknown): Record<string, string> {
  return typeof kembali === 'string' && kembali ? { kembali } : {}
}
