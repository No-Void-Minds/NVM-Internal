import { createRouter, createWebHistory } from 'vue-router'
import { setUnauthorizedHandler } from '../api/client'
import { prefetchBoard } from '../api/wbEarly'
import { useSessionStore } from '../stores/session'
import type { Role } from '../utils/roles'
import { dashboardDenied, homeFor, keepKembali } from './home'
import { blockedDashboard, returnTarget } from './redirect'
// Revisi 65 M1: hanya Login dan Timeline (halaman awal) di bundle awal. Halaman lain dimuat saat dibuka, supaya HP
// kelas bawah tidak mengurai kode semua halaman sebelum layar pertama tampil.
import LoginPage from '../pages/LoginPage.vue'
import TimelinePage from '../pages/TimelinePage.vue'
const ForcePasswordPage = () => import('../pages/ForcePasswordPage.vue')
const StatusPage = () => import('../pages/StatusPage.vue')
const ProfilePage = () => import('../pages/ProfilePage.vue')
const UsersPage = () => import('../pages/UsersPage.vue')
const NotFoundPage = () => import('../pages/NotFoundPage.vue')
const SettingsPage = () => import('../pages/SettingsPage.vue')
const AuditLogPage = () => import('../pages/AuditLogPage.vue')
const BoardPage = () => import('../pages/BoardPage.vue')
const TaskPage = () => import('../pages/TaskPage.vue')
const TaskNewPage = () => import('../pages/TaskNewPage.vue')
const ArchivePage = () => import('../pages/ArchivePage.vue')
const ActivityPage = () => import('../pages/ActivityPage.vue')
const WhiteboardPage = () => import('../pages/WhiteboardPage.vue')
const AccessPage = () => import('../pages/AccessPage.vue')

declare module 'vue-router' {
  interface RouteMeta {
    title?: string
    public?: boolean
    layout?: 'auth' | 'app'
    // Kosong berarti semua peran boleh membuka. Backend tetap menolak dengan 403 bila URL dipanggil langsung.
    roles?: Role[]
    // needsCreateTask: hanya akun yang boleh membuat task (can_create_task dari server).
    needsCreateTask?: boolean
    // flag: halaman hanya untuk akun yang nilai ini true dari server (revisi 73: Status, Aktivitas).
    flag?: 'can_see_status' | 'can_see_aktivitas'
    // Peran di luar roles melihat halaman 404, bukan dialihkan ke beranda, supaya keberadaan halaman ini tidak
    // terungkap (revisi 23).
    hideFromOthers?: boolean
    // canvas: halaman mengisi sisa layar di bawah navbar tanpa padding dan tanpa gulir halaman (Whiteboard).
    canvas?: boolean
  }
}

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/',
      name: 'login',
      component: LoginPage,
      meta: { title: 'Masuk', public: true, layout: 'auth' },
    },
    {
      path: '/ganti-password',
      name: 'force-password',
      component: ForcePasswordPage,
      meta: { title: 'Buat password baru', layout: 'auth' },
    },
    {
      path: '/status',
      name: 'status',
      component: StatusPage,
      meta: { title: 'Status sistem', flag: 'can_see_status', hideFromOthers: true },
    },
    {
      path: '/pengguna',
      name: 'users',
      component: UsersPage,
      meta: { title: 'Pengguna', roles: ['direksi', 'sekretaris', 'admin', 'manager'] },
    },
    { path: '/profil', name: 'profile', component: ProfilePage, meta: { title: 'Profil' } },
    {
      path: '/:pathMatch(.*)*',
      name: 'not-found',
      component: NotFoundPage,
      meta: { title: 'Halaman tidak ditemukan', public: true },
    },
    {
      path: '/pengaturan',
      name: 'settings',
      component: SettingsPage,
      meta: { title: 'Pengaturan', roles: ['direksi', 'sekretaris', 'admin', 'manager'] },
    },
    {
      path: '/audit-log',
      name: 'audit-log',
      component: AuditLogPage,
      meta: { title: 'Audit Log', roles: ['direksi', 'sekretaris', 'admin', 'manager'] },
    },
    { path: '/task', name: 'tasks', component: BoardPage, meta: { title: 'Papan Task' } },
    // Rute statis selalu menang atas /task/:id di vue-router, jadi "baru" tidak pernah terbaca sebagai ID task.
    // Yang boleh membuka ditentukan can_create_task dari server (revisi 27), bukan daftar peran di sini.
    // Yang tidak boleh melihat 404 dengan URL tetap sama (pola revisi 23).
    {
      path: '/task/baru',
      name: 'task-new',
      component: TaskNewPage,
      meta: { title: 'Buat task', needsCreateTask: true, hideFromOthers: true },
    },
    { path: '/task/:id', name: 'task-detail', component: TaskPage, meta: { title: 'Detail task' } },
    { path: '/arsip', name: 'archive', component: ArchivePage, meta: { title: 'Arsip' } },
    {
      path: '/aktivitas',
      name: 'activity',
      component: ActivityPage,
      meta: { title: 'Aktivitas Harian', flag: 'can_see_aktivitas', hideFromOthers: true },
    },
    { path: '/timeline', name: 'timeline', component: TimelinePage, meta: { title: 'Timeline' } },
    { path: '/akses', name: 'akses', component: AccessPage, meta: { title: 'Akses lihat' } },
    // /whiteboard membuka papan akar bersama, /whiteboard/:id papan lain di halaman yang sama.
    {
      path: '/whiteboard',
      name: 'whiteboard',
      component: WhiteboardPage,
      meta: { title: 'Whiteboard', canvas: true },
    },
    {
      path: '/whiteboard/:id',
      name: 'whiteboard-board',
      component: WhiteboardPage,
      meta: { title: 'Whiteboard', canvas: true },
    },
  ],
})

router.beforeEach(async (to) => {
  const session = useSessionStore()
  if (!session.checked) {
    try {
      await session.fetchMe()
    } catch {
      // Backend tidak bisa dihubungi: anggap belum masuk, pesan galatnya muncul saat mencoba login.
      session.clear()
    }
  }

  const user = session.user
  if (to.name === 'login') {
    if (!user) return true
    if (user.must_change_password) return { name: 'force-password', query: keepKembali(to.query.kembali) }
    // Sudah login tetapi dikirim ke sini oleh dashboard (mis. cookie lama): langsung ke tujuan bila sah.
    const target = returnTarget(to.query.kembali)
    if (target && 'external' in target) {
      if (blockedDashboard(target.external, user.can_open_launcher)) return dashboardDenied(user)
      window.location.assign(target.external)
      return false
    }
    return target?.internal ?? homeFor(user)
  }
  if (to.meta.public) return true
  if (!user) return { name: 'login', query: { kembali: to.fullPath } }
  // Password sementara wajib diganti sebelum halaman lain bisa dibuka (FR-AUTH-07).
  if (user.must_change_password && to.name !== 'force-password')
    return { name: 'force-password', query: keepKembali(to.fullPath) }
  if (!user.must_change_password && to.name === 'force-password') return homeFor(user)
  if (to.meta.needsCreateTask && !user.can_create_task) {
    return {
      name: 'not-found',
      params: { pathMatch: to.path.slice(1).split('/') },
      query: to.query,
    }
  }
  if ((to.meta.roles && !session.hasRole(to.meta.roles)) || (to.meta.flag && !user[to.meta.flag])) {
    if (!to.meta.hideFromOthers) return homeFor(user)
    // Tampilkan 404 yang sudah ada dengan URL tetap sama, seperti alamat yang memang tidak ada.
    return {
      name: 'not-found',
      params: { pathMatch: to.path.slice(1).split('/') },
      query: to.query,
      hash: to.hash,
      replace: true,
    }
  }
  // Revisi 80: papan Whiteboard diminta sebelum chunk halaman diunduh (chunk lazy baru dimuat setelah guard ini).
  // Hanya untuk yang sudah lolos guard, dan Hub tidak diminta bagi yang tidak boleh membukanya (aturan revisi 68:
  // halaman langsung mengarahkan ke papan divisi), supaya tidak ada permintaan yang pasti ditolak.
  const id = to.params.id
  if (to.name === 'whiteboard-board' && typeof id === 'string' && (id !== 'root' || user.can_see_hub))
    prefetchBoard(id)
  return true
})

// Papan Task paling sering dibuka sesudah halaman awal: kodenya diunduh saat browser diam, sekali per muat.
let prefetched = false

router.afterEach((to) => {
  document.title = to.meta.title ? `${to.meta.title} | NVM Internal` : 'NVM Internal'
  if (prefetched || !useSessionStore().user) return
  // Revisi 80: di Whiteboard unduhan ini berebut bandwidth dengan JSON papan (ponsel 1,6 Mbps), jadi ditunda sampai
  // pindah ke halaman lain.
  if (to.meta.canvas) return
  prefetched = true
  const idle = window.requestIdleCallback ?? ((cb: () => void) => setTimeout(cb, 2000))
  idle(() => void BoardPage().catch(() => {}))
})

// Sesudah rilis baru, tab yang masih terbuka meminta chunk halaman lama yang sudah tidak ada (nginx menjawab 404 untuk
// /assets/). Halaman tujuan dimuat ulang penuh sekali, supaya index.html dan chunk baru terpakai. Penanda di
// sessionStorage mencegah muat ulang berulang bila chunk memang gagal karena hal lain (jaringan putus).
router.onError((err, to) => {
  if (
    !/dynamically imported module|Importing a module script failed|error loading dynamically/i.test(
      String(err),
    )
  )
    return
  const key = 'nvm-muat-ulang-chunk'
  if (sessionStorage.getItem(key) === to.fullPath) return
  sessionStorage.setItem(key, to.fullPath)
  // Origin ditulis eksplisit: path seperti //evil.com akan dibaca browser sebagai alamat situs lain.
  window.location.assign(window.location.origin + to.fullPath)
})

// Sesi habis di tengah pemakaian (umur sesi 9 jam, logout di perangkat lain, akun dinonaktifkan).
setUnauthorizedHandler(() => {
  const session = useSessionStore()
  if (!session.user) return
  const current = router.currentRoute.value.fullPath
  session.clear()
  void router.replace({ name: 'login', query: { alasan: 'sesi-berakhir', kembali: current } })
})
