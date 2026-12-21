<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import UserAvatar from './UserAvatar.vue'
import ThemeToggle from './ThemeToggle.vue'
import BrandLogo from './BrandLogo.vue'
import NotificationBell from './NotificationBell.vue'
import PushGate from './PushGate.vue'
import CallToast from './CallToast.vue'
import VersionBanner from './VersionBanner.vue'
import AccessRequestDialog from './AccessRequestDialog.vue'
import TodoPanel from './TodoPanel.vue'
import PanggilPanel from './PanggilPanel.vue'
import { useSessionStore } from '../stores/session'
import { useLogout } from '../composables/useLogout'
import { roleLabel, type Role } from '../utils/roles'

type NavItem = {
  to: string
  label: string
  iconPath: string
  roles?: Role[]
  // Revisi 73: tampil hanya bila nilai ini true dari server.
  flag?: 'can_see_status' | 'can_see_aktivitas'
  primary?: boolean
  access?: boolean
}

// Hanya halaman yang sudah ada yang boleh masuk sini. primary: tampil di bar bawah, sisanya di menu Lainnya.
// Revisi 65 M1: bar bawah lima item (Timeline, Task, Aktivitas, Whiteboard, Lainnya), batas yang masih terbaca dengan
// label di 320 px. Aktivitas diisi setiap hari dan Whiteboard dibuka dari rapat; Arsip jarang dibuka, jadi ke Lainnya.
const navItems: NavItem[] = [
  {
    to: '/timeline',
    label: 'Timeline',
    primary: true,
    iconPath: 'M8 2v4M16 2v4M4 6h16a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1M3 10h18',
  },
  {
    to: '/task',
    label: 'Task',
    primary: true,
    iconPath: 'M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11',
  },
  {
    to: '/aktivitas',
    label: 'Aktivitas',
    primary: true,
    flag: 'can_see_aktivitas',
    iconPath: 'M12 8v4l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18',
  },
  {
    to: '/whiteboard',
    label: 'Whiteboard',
    primary: true,
    iconPath: 'M3 4h18v12H3zM8 20h8M12 16v4M7 8h5M7 11h3',
  },
  // Revisi 68: izin lihat divisi lain. Ikon mata karena izinnya hanya untuk melihat.
  {
    to: '/akses',
    label: 'Akses',
    access: true,
    iconPath: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
  },
  {
    to: '/arsip',
    label: 'Arsip',
    iconPath:
      'M3 3h18a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4',
  },
  {
    to: '/pengguna',
    label: 'Pengguna',
    roles: ['direksi', 'sekretaris', 'admin', 'manager'],
    iconPath:
      'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  },
  {
    to: '/pengaturan',
    label: 'Pengaturan',
    roles: ['direksi', 'sekretaris', 'admin', 'manager'],
    iconPath: 'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6',
  },
  {
    to: '/audit-log',
    label: 'Audit Log',
    roles: ['direksi', 'sekretaris', 'admin', 'manager'],
    iconPath:
      'M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M9 5a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2M9 5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2M9 12h6M9 16h6',
  },
  // Revisi 23 dan 73: Status hanya untuk Admin manusia, di top bar desktop maupun menu Lainnya.
  { to: '/status', label: 'Status', flag: 'can_see_status', iconPath: 'M3 12h4l3-8 4 16 3-8h4' },
  {
    to: '/profil',
    label: 'Profil',
    iconPath: 'M20 21a8 8 0 0 0-16 0M12 13a4 4 0 1 0 0-8 4 4 0 0 0 0 8',
  },
]

const session = useSessionStore()
const route = useRoute()
const router = useRouter()
const { logout, loggingOut, logoutError } = useLogout()

const visibleNav = computed(() =>
  navItems.filter(
    (item) =>
      (!item.roles || session.hasRole(item.roles)) &&
      (!item.flag || !!session.user?.[item.flag]) &&
      (!item.access || !!session.user?.can_ask_access || !!session.user?.can_decide_access),
  ),
)
// Menu atas 1280 px sudah penuh untuk Direksi dan Admin, jadi Akses di sana hanya untuk Manajer (penyetuju utama).
// Peran lain membukanya dari lonceng, Profil, atau menu Lainnya (docs/akses.md bagian 11).
const topNav = computed(() => visibleNav.value.filter((i) => !i.access || session.hasRole(['manager'])))

// RouterLink hanya menandai rute yang persis sama, padahal /task/:id rute terpisah dan tetap bagian dari Task.
function isCurrent(to: string): 'page' | undefined {
  return route.path === to || route.path.startsWith(`${to}/`) ? 'page' : undefined
}

// Revisi 77: tombol Dashboard untuk semua akun manusia (show_dashboard dari server). Admin tetap ke NVM Launcher
// (revisi 74, alamat dari VITE_DASHBOARD_URL; kosong di dev berarti tombolnya tidak tampil untuk Admin). Akun lain ke
// tautan divisinya; Commerce sudah berisi tautan Launcher dari migrasi 000044.
const launcherUrl = (import.meta.env.VITE_DASHBOARD_URL ?? '').trim()
const dashboardUrl = computed(() =>
  session.user?.role === 'admin' ? launcherUrl : (session.user?.dashboard_url ?? ''),
)
const showDashboard = computed(
  () => !!session.user?.show_dashboard && (session.user.role !== 'admin' || launcherUrl !== ''),
)
// Tautan kosong: tombol tidak membuka apa pun, hanya pemberitahuan di kolom pemberitahuan (terlihat di semua lebar
// walau halaman sudah digulir, karena top bar tidak menempel).
const dashboardEmpty = ref(false)
function openDashboardEmpty() {
  closeMore(false)
  dashboardEmpty.value = true
}
const dashboardAttrs = computed(() =>
  dashboardUrl.value
    ? { href: dashboardUrl.value, target: '_blank', rel: 'noopener noreferrer' }
    : { type: 'button' },
)
// Penanda dari router saat ?kembali= ke dashboard diabaikan untuk akun tanpa akses (router/home.ts).
const dashboardDenied = computed(() => route.query.dashboard === 'ditolak')
function closeDashboardDenied() {
  const query = { ...route.query }
  delete query.dashboard
  void router.replace({ query })
}
const dashboardIcon = 'M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z'

// Revisi 73: tanpa Aktivitas (Direksi), Arsip mengisi tempatnya di bar bawah supaya tetap lima item.
const isPrimary = (i: NavItem) => i.primary || (i.to === '/arsip' && !session.user?.can_see_aktivitas)
const primaryNav = computed(() => visibleNav.value.filter(isPrimary))
const moreNav = computed(() => visibleNav.value.filter((i) => !isPrimary(i)))
const moreCurrent = computed(() => moreNav.value.some((i) => isCurrent(i.to)))

// Menu Lainnya di ponsel: pola disclosure (tombol dan daftar tautan biasa), jadi cukup Tab, Enter, dan Escape.
const moreOpen = ref(false)
const moreToggle = ref<HTMLButtonElement | null>(null)
const moreMenu = ref<HTMLElement | null>(null)

async function toggleMore() {
  moreOpen.value = !moreOpen.value
  if (moreOpen.value) {
    await nextTick()
    moreMenu.value?.querySelector<HTMLElement>('a, button')?.focus()
  }
}

// To Do di ponsel dibuka dari menu Lainnya (revisi 65 M2); di papan desktop tetap tombolnya sendiri.
const todo = ref<InstanceType<typeof TodoPanel> | null>(null)
function openTodo() {
  closeMore(false)
  void todo.value?.openSheet()
}

// Revisi 69: Panggil di ponsel juga lewat menu Lainnya, sama dengan To Do.
const panggil = ref<InstanceType<typeof PanggilPanel> | null>(null)
function openPanggil() {
  closeMore(false)
  void panggil.value?.openSheet()
}

function closeMore(returnFocus: boolean) {
  if (!moreOpen.value) return
  moreOpen.value = false
  if (returnFocus) moreToggle.value?.focus()
}

// Fokus atau klik di luar tombol dan menu menutup menu, supaya tidak tertinggal terbuka di atas konten.
function onMoreFocusOut(e: FocusEvent) {
  const wrapper = e.currentTarget as HTMLElement
  if (!wrapper.contains(e.relatedTarget as Node | null)) closeMore(false)
}

watch(
  () => route.fullPath,
  () => {
    closeMore(false)
    dashboardEmpty.value = false
  },
)

// Satu sumber padding kiri dan kanan untuk top bar dan wadah konten (Sprint 11c): selebar layar dan tanpa
// mx-auto, jadi tepi kiri judul halaman sejajar dengan logo dan posisi top bar tidak berubah antar halaman.
// Revisi 65 M1: area aman kiri dan kanan untuk ponsel berponi dalam posisi mendatar (aplikasi terpasang).
const gutter =
  'pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] md:pl-[max(2rem,env(safe-area-inset-left))] md:pr-[max(2rem,env(safe-area-inset-right))]'

// Papan butuh seluruh lebar layar untuk empat kolom. Halaman lain ditengahkan dan dibatasi lebarnya,
// karena tabel dan form yang direntang sampai 1920 px menyisakan ruang kosong besar di kanan.
// Top bar tetap selebar layar di semua rute, jadi logo dan menu tidak pernah berpindah (Sprint 11c).
// Lebar penuh hanya untuk halaman yang kolomnya memang butuh seluruh layar: papan (empat kolom status) dan
// Aktivitas Harian (satu kolom per Staf, revisi 21), dan Timeline (grid tujuh hari plus kolom catatan, revisi 30).
// Sisanya ditengahkan, lihat Keputusan Sprint 11c.
const fullWidth = ['tasks', 'activity', 'timeline']
const contentWidth = computed(() =>
  fullWidth.includes(String(route.name)) ? 'w-full' : 'mx-auto w-full max-w-6xl',
)
</script>

<template>
  <div class="min-h-dvh">
    <a
      href="#konten"
      class="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-card focus:bg-surface focus:px-4 focus:py-3"
    >
      Lewati ke konten
    </a>

    <!-- pt area aman atas: di mode standalone iPhone, top bar tidak tertutup poni dan bar status. -->
    <header class="border-b border-line bg-surface pt-[env(safe-area-inset-top)]">
      <div class="flex h-14 items-center gap-4 lg:gap-6" :class="gutter">
        <!-- Logo resmi NVM diikuti "Internal". -->
        <!-- Logo mengarah ke halaman awal, Timeline (revisi 39). -->
        <RouterLink
          :to="{ name: 'timeline' }"
          aria-label="NVM Internal, ke Timeline"
          class="flex min-h-11 shrink-0 items-center gap-2 rounded-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark"
        >
          <BrandLogo class="h-5" />
          <span class="font-bold whitespace-nowrap">Internal</span>
        </RouterLink>
        <!-- Menu atas baru dipakai mulai 1280 px. Sepuluh item Admin (sembilan Manajer) sejak Whiteboard tidak muat di
             768 dan 1024 px (terukur 962 dan 1201 px; sudah meluap sebelum Whiteboard), jadi di bawah 1280 px
             navigasi memakai bar bawah dan menu Lainnya seperti di ponsel. -->
        <nav aria-label="Navigasi utama" class="hidden xl:flex xl:gap-1">
          <RouterLink
            v-for="item in topNav"
            :key="item.to"
            :to="item.to"
            :aria-current="isCurrent(item.to)"
            class="inline-flex min-h-11 items-center rounded-card px-2 text-sm whitespace-nowrap text-ink-muted 2xl:px-3 2xl:text-base hover:bg-canvas hover:text-ink active:bg-canvas aria-[current=page]:font-medium aria-[current=page]:text-ink"
          >
            {{ item.label }}
          </RouterLink>
        </nav>

        <!-- Lonceng tampil di semua lebar (revisi 64); di bawah 1280 px satu-satunya isi kanan top bar. -->
        <NotificationBell v-if="session.user" class="ml-auto" />
        <div v-if="session.user" class="hidden items-center gap-3 xl:flex">
          <component
            :is="dashboardUrl ? 'a' : 'button'"
            v-if="showDashboard"
            v-bind="dashboardAttrs"
            :aria-label="dashboardUrl ? 'Dashboard (buka di tab baru)' : 'Dashboard'"
            data-testid="dashboard-top"
            class="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-card border border-line px-2 text-sm font-medium hover:bg-canvas active:translate-y-px lg:px-3"
            @click="dashboardUrl || openDashboardEmpty()"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              class="size-5 shrink-0"
              fill="none"
              stroke="currentColor"
              stroke-width="1.75"
              stroke-linejoin="round"
            >
              <path :d="dashboardIcon" />
            </svg>
            <!-- Di lebar md hanya ikon, supaya top bar tujuh item tetap muat; nama aksesibel dari aria-label. -->
            <span class="hidden lg:inline">Dashboard</span>
          </component>
          <ThemeToggle variant="icon" />
          <!-- Di lebar md foto disembunyikan: tujuh item navigasi, Dashboard, dan tombol mode tidak muat bersamanya di 768 px

               (terukur meluap 12 px, Sprint 13). Foto ini dekoratif; nama tetap ada untuk pembaca layar. -->
          <UserAvatar
            class="max-lg:hidden"
            :user-id="session.user.id"
            :name="session.user.name"
            :avatar-id="session.user.avatar_id"
            size="md"
            decorative
          />
          <!-- Nama dan peran baru tampil mulai 1536 px: di 1280 px sebelas item menu Direksi, lonceng (revisi 64), dan nama
               meluap 64 px (Admin 42 px). Foto tetap tampil; nama tetap dibaca pembaca layar. -->
          <span class="sr-only text-right text-sm leading-tight 2xl:not-sr-only">
            <span class="block font-medium">{{ session.user.name }}</span>
            <span class="block text-ink-muted">{{ roleLabel(session.user.role) }}</span>
          </span>
          <button
            type="button"
            :disabled="loggingOut"
            class="inline-flex min-h-11 items-center rounded-card border border-line px-3 text-sm font-medium hover:bg-canvas active:translate-y-px disabled:opacity-60"
            @click="logout"
          >
            Keluar
          </button>
        </div>
      </div>
      <p v-if="logoutError" role="alert" class="pb-3 text-sm text-danger" :class="gutter">
        {{ logoutError }}
      </p>
      <div role="status" :class="gutter">
        <div
          v-if="dashboardDenied"
          class="mb-3 flex items-center gap-3 rounded-card border border-line bg-canvas py-1 pr-1 pl-3"
          data-testid="dashboard-ditolak"
        >
          <p class="min-w-0 flex-1 text-sm">Dashboard hanya untuk divisi Commerce dan Admin.</p>
          <button
            type="button"
            class="inline-flex size-11 shrink-0 items-center justify-center rounded-card hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark"
            aria-label="Tutup pemberitahuan Dashboard"
            @click="closeDashboardDenied"
          >
            <svg
              viewBox="0 0 24 24"
              class="size-5"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>
    </header>

    <PushGate :inner="[gutter, contentWidth]" />
    <!-- Kolom pemberitahuan: di atas bar bawah ponsel (5rem) dan di bawah menu serta sheet (z-40 ke atas). Banner versi
         dan toast panggilan ditumpuk di sini supaya tidak saling menutupi; gerbang notifikasi dialog modal di atas semua.
         Kolom kosong tetap setinggi celah antar anak, jadi hanya anaknya yang menerima ketukan. -->
    <div
      class="pointer-events-none fixed inset-x-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-30 flex flex-col gap-2 *:pointer-events-auto sm:left-auto sm:w-96 xl:bottom-4"
    >
      <VersionBanner />
      <div role="status">
        <div
          v-if="dashboardEmpty"
          class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-card border border-line bg-surface p-3 text-ink shadow-menu"
          data-testid="dashboard-kosong"
        >
          <p class="min-w-0 flex-1 basis-48 text-sm font-medium break-words">
            Tautan Dashboard divisi belum diatur.<template v-if="!session.user?.can_edit_dashboard">
              Minta Manajer mengisinya di Pengaturan.</template
            >
          </p>
          <RouterLink
            v-if="session.user?.can_edit_dashboard"
            to="/pengaturan"
            class="inline-flex min-h-11 shrink-0 items-center rounded-card bg-accent px-4 text-sm font-medium text-on-accent hover:bg-accent-hover active:translate-y-px"
          >
            Atur di Pengaturan
          </RouterLink>
          <button
            type="button"
            class="-m-1 ml-auto inline-flex size-11 shrink-0 items-center justify-center rounded-card hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark"
            aria-label="Tutup pemberitahuan Dashboard"
            @click="dashboardEmpty = false"
          >
            <svg
              viewBox="0 0 24 24"
              class="size-5"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>
      <CallToast />
    </div>
    <AccessRequestDialog v-if="session.user?.can_ask_access" />

    <!-- Padding bawah di mobile memberi ruang untuk bottom nav dan area aman layar. -->
    <!-- Rute kanvas (Whiteboard) mengisi sisa layar tanpa padding; tingginya diatur .wb-main di style.css. -->
    <main
      id="konten"
      tabindex="-1"
      :class="
        route.meta.canvas
          ? 'wb-main'
          : [gutter, contentWidth, 'pt-6 pb-[calc(5rem+env(safe-area-inset-bottom))] xl:pb-10']
      "
      class="outline-none"
    >
      <slot />
    </main>

    <!-- z-15: di atas elemen lengket halaman (z-10) dan aksi utama (12), di bawah menu baris (RowMenu z-20) yang
         terbuka dekat dasar layar, supaya item terbawahnya tetap bisa diketuk. -->
    <nav
      aria-label="Navigasi utama"
      class="bar-bawah fixed inset-x-0 bottom-0 z-15 border-t border-line bg-surface pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] xl:hidden"
    >
      <!-- Lima item termasuk Lainnya (revisi 65 M1); halaman lain dan Keluar ada di menu Lainnya. Kolom sama lebar,
           kecuali label yang lebih panjang dari bagiannya: di 320 px "Whiteboard" butuh 70 px dari 64 px. -->
      <ul class="grid auto-cols-[minmax(min-content,1fr)] grid-flow-col">
        <li v-for="item in primaryNav" :key="item.to">
          <RouterLink
            :to="item.to"
            :aria-current="isCurrent(item.to)"
            class="flex min-h-14 flex-col items-center justify-center gap-1 text-xs text-ink-muted active:bg-canvas aria-[current=page]:font-medium aria-[current=page]:text-mark"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              class="size-5"
              fill="none"
              stroke="currentColor"
              stroke-width="1.75"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path :d="item.iconPath" />
            </svg>
            <span class="max-w-full truncate px-0.5">{{ item.label }}</span>
          </RouterLink>
        </li>
        <li class="relative" @focusout="onMoreFocusOut" @keydown.esc="closeMore(true)">
          <button
            ref="moreToggle"
            type="button"
            class="flex min-h-14 w-full flex-col items-center justify-center gap-1 text-xs active:bg-canvas"
            :class="moreCurrent || moreOpen ? 'font-medium text-mark' : 'text-ink-muted'"
            :aria-expanded="moreOpen"
            aria-controls="menu-lainnya"
            @click="toggleMore"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              class="size-5"
              fill="none"
              stroke="currentColor"
              stroke-width="1.75"
              stroke-linecap="round"
            >
              <path d="M4 6h16M4 12h16M4 18h16" />
            </svg>
            <span class="max-w-full truncate px-0.5">Lainnya</span>
          </button>
          <Transition name="pop">
            <div
              v-if="moreOpen"
              id="menu-lainnya"
              ref="moreMenu"
              class="absolute right-2 bottom-full mb-2 w-60 rounded-card border border-line bg-surface py-1 shadow-menu"
            >
              <ul>
                <li v-for="item in moreNav" :key="item.to">
                  <RouterLink
                    :to="item.to"
                    :aria-current="isCurrent(item.to)"
                    class="flex min-h-11 items-center gap-3 px-4 text-ink hover:bg-canvas aria-[current=page]:font-medium aria-[current=page]:text-mark"
                  >
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 24 24"
                      class="size-5 shrink-0 text-ink-muted"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.75"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    >
                      <path :d="item.iconPath" />
                    </svg>
                    {{ item.label }}
                  </RouterLink>
                </li>
              </ul>
              <button
                v-if="session.user"
                type="button"
                class="flex min-h-11 w-full items-center gap-3 px-4 text-left text-ink hover:bg-canvas md:hidden"
                @click="openTodo"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  class="size-5 shrink-0 text-ink-muted"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.75"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <path d="M4 7h3l2 2 5-5M4 12h16M4 17h16" />
                </svg>
                To Do
              </button>
              <button
                v-if="session.user && !session.user.is_service"
                type="button"
                class="flex min-h-11 w-full items-center gap-3 px-4 text-left text-ink hover:bg-canvas md:hidden"
                @click="openPanggil"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  class="size-5 shrink-0 text-ink-muted"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.75"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <path
                    d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0M2 4l2 2M22 4l-2 2"
                  />
                </svg>
                Panggil
              </button>
              <component
                :is="dashboardUrl ? 'a' : 'button'"
                v-if="showDashboard"
                v-bind="dashboardAttrs"
                data-testid="dashboard-lainnya"
                class="flex min-h-11 w-full items-center gap-3 px-4 text-left text-ink hover:bg-canvas"
                @click="dashboardUrl || openDashboardEmpty()"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  class="size-5 shrink-0 text-ink-muted"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.75"
                  stroke-linejoin="round"
                >
                  <path :d="dashboardIcon" />
                </svg>
                Dashboard<span v-if="dashboardUrl" class="sr-only"> (buka di tab baru)</span>
              </component>
              <ThemeToggle variant="row" />
              <div v-if="session.user" class="mt-1 border-t border-line pt-1">
                <p class="truncate px-4 pt-1 text-sm text-ink-muted">
                  {{ session.user.name }}, {{ roleLabel(session.user.role) }}
                </p>
                <button
                  type="button"
                  :disabled="loggingOut"
                  class="flex min-h-11 w-full items-center gap-3 px-4 text-left text-ink hover:bg-canvas disabled:opacity-60"
                  @click="logout"
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    class="size-5 shrink-0 text-ink-muted"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.75"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />
                  </svg>
                  {{ loggingOut ? 'Keluar...' : 'Keluar' }}
                </button>
              </div>
            </div>
          </Transition>
        </li>
      </ul>
    </nav>
    <TodoPanel v-if="session.user" ref="todo" menu class="md:hidden" @closed="moreToggle?.focus()" />
    <PanggilPanel
      v-if="session.user && !session.user.is_service"
      ref="panggil"
      menu
      class="md:hidden"
      @closed="moreToggle?.focus()"
    />
  </div>
</template>
