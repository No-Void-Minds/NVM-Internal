<script setup lang="ts">
// Gerbang notifikasi wajib (revisi 69, docs/notifikasi.md bagian 13). Menggantikan ajakan revisi 64 yang bisa
// ditunda. Gerbang layar penuh menutup aplikasi sampai perangkat ini terdaftar; tidak ada tombol Nanti. Perangkat
// yang memang tidak bisa menerima push (iPhone belum dipasang, iOS lama, browser tanpa PushManager) boleh masuk
// setelah membaca panduannya, dengan banner yang tidak bisa ditutup. Gangguan server tidak pernah mengunci pengguna:
// banner peringatan tampil dan pendaftaran dicoba lagi tiap menit.
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ApiError } from '../api/client'
import { getPushKey } from '../api/push'
import { useSessionStore } from '../stores/session'
import {
  browserName,
  enablePush,
  iosNeedsInstall,
  iosTooOld,
  PushDenied,
  pushSupport,
  refreshPush,
  type BrowserName,
} from '../utils/pushDevice'

defineProps<{ inner: string[] }>()

type State = 'off' | 'ask' | 'denied' | 'failed' | 'install' | 'update' | 'unsupported' | 'server'

// Panduan perangkat tanpa dukungan cukup dibaca sekali per tab; sesudahnya banner yang mengingatkan.
const GUIDED_KEY = 'nvm-push-panduan'
const RETRY_MS = 60_000

const uid = useId()
const session = useSessionStore()
const state = ref<State>('off')
const busy = ref(false)
const message = ref('')
const announce = ref('')
const dlg = ref<HTMLDialogElement | null>(null)
const guided = ref(readGuided())
const browser = browserName()
let retry: number | undefined
let run = 0

// Hanya build dev (Vite): browser otomasi (navigator.webdriver) tidak punya layanan push, jadi uji E2E yang tidak
// menguji notifikasi melewati gerbang. Uji gerbang memasang nvm-e2e-gerbang untuk mengaktifkannya. Build produksi
// membuang cabang ini, jadi pengguna tidak bisa melewatinya.
function e2eSkip(): boolean {
  if (!import.meta.env.DEV || !navigator.webdriver) return false
  try {
    return localStorage.getItem('nvm-e2e-gerbang') !== '1'
  } catch {
    return true
  }
}

function readGuided(): boolean {
  try {
    return sessionStorage.getItem(GUIDED_KEY) === '1'
  } catch {
    return false
  }
}

const noPush = computed(() => ['install', 'update', 'unsupported'].includes(state.value))
const blocking = computed(
  () => ['ask', 'denied', 'failed'].includes(state.value) || (noPush.value && !guided.value),
)
// Kanvas Whiteboard menghitung tingginya dari layar, jadi banner tidak ditampilkan di sana (sama dengan ajakan
// revisi 64); gerbang layar penuh tetap berlaku di semua rute.
const route = useRoute()
const banner = computed(
  () => !route.meta.canvas && (state.value === 'server' || (noPush.value && guided.value)),
)

// Hanya galat server (5xx) atau jaringan yang dianggap gangguan; pengguna tidak dikunci karenanya.
function serverDown(e: unknown): boolean {
  return e instanceof ApiError && (e.status === 0 || e.status >= 500)
}

function stopRetry() {
  if (retry !== undefined) window.clearTimeout(retry)
  retry = undefined
}

function settle(next: State) {
  state.value = next
  stopRetry()
  if (next === 'server') retry = window.setTimeout(evaluate, RETRY_MS)
}

// Kegagalan yang bukan gangguan server: 4xx dari server berarti layanan push browser ini ditolak (perangkat tanpa
// dukungan), selain itu browser menolak mendaftar (mis. Brave dengan layanan push Google mati).
function fail(e: unknown) {
  if (serverDown(e)) return settle('server')
  if (e instanceof ApiError) {
    message.value = e.message
    return settle('unsupported')
  }
  settle('failed')
}

async function evaluate() {
  const id = ++run
  const u = session.user
  message.value = ''
  if (!u || u.is_service || u.must_change_password || e2eSkip()) return settle('off')
  let next: State = 'off'
  try {
    if (!(await getPushKey()).enabled) next = 'off'
    else if (iosNeedsInstall()) next = 'install'
    else if (iosTooOld()) next = 'update'
    else if (pushSupport() !== 'ok') next = 'unsupported'
    else if (Notification.permission === 'denied') next = 'denied'
    else if (Notification.permission === 'default') next = 'ask'
    else await refreshPush()
  } catch (e) {
    if (id === run) fail(e)
    return
  }
  if (id === run) settle(next)
}

async function activate() {
  if (busy.value) return
  busy.value = true
  message.value = ''
  try {
    await enablePush()
    settle('off')
    announce.value = 'Notifikasi aktif di perangkat ini.'
  } catch (e) {
    if (e instanceof PushDenied) {
      if (Notification.permission === 'denied') settle('denied')
      else
        message.value =
          'Izin belum diberikan. Klik Aktifkan notifikasi, lalu pilih Izinkan di dialog browser.'
    } else fail(e)
  } finally {
    busy.value = false
  }
}

function proceed() {
  guided.value = true
  try {
    sessionStorage.setItem(GUIDED_KEY, '1')
  } catch {
    // Tanpa sessionStorage panduan muncul lagi di muat berikutnya; tetap tidak mengunci.
  }
}

watch(() => [session.user?.id, session.user?.must_change_password], evaluate, { immediate: true })

watch(blocking, async (on) => {
  await nextTick()
  const d = dlg.value
  if (!d) return
  if (on && !d.open) {
    d.showModal()
    d.querySelector<HTMLElement>('h2')?.focus()
  } else if (!on && d.open) {
    d.close()
    document.getElementById('konten')?.focus()
  }
})

onBeforeUnmount(stopRetry)

const guides: Record<Exclude<BrowserName, 'lain'>, { name: string; steps: string[] }> = {
  chrome: {
    name: 'Chrome',
    steps: [
      'Klik ikon pengaturan situs di kiri bilah alamat.',
      'Pilih Setelan situs, lalu ubah Notifikasi menjadi Izinkan.',
      'Kembali ke tab ini, lalu klik Cek lagi.',
    ],
  },
  edge: {
    name: 'Edge',
    steps: [
      'Klik ikon gembok di kiri bilah alamat.',
      'Pilih Izin untuk situs ini, lalu ubah Notifikasi menjadi Izinkan.',
      'Kembali ke tab ini, lalu klik Cek lagi.',
    ],
  },
  brave: {
    name: 'Brave',
    steps: [
      'Buka brave://settings/privacy, lalu nyalakan Gunakan layanan Google untuk pesan push. Tutup dan buka lagi Brave.',
      'Klik ikon di kiri bilah alamat, lalu ubah Notifikasi menjadi Izinkan.',
      'Kembali ke tab ini, lalu klik Cek lagi.',
    ],
  },
  firefox: {
    name: 'Firefox',
    steps: [
      'Klik ikon gembok di kiri bilah alamat.',
      'Di bagian Izin, hapus blokir Kirim notifikasi dengan tombol silang di sampingnya.',
      'Kembali ke tab ini, klik Cek lagi, lalu pilih Izinkan saat ditanya.',
    ],
  },
}
const mainGuide = computed(() => guides[browser === 'lain' ? 'chrome' : browser])
const otherGuides = computed(() => Object.values(guides).filter((g) => g !== mainGuide.value))

const primary =
  'inline-flex min-h-11 w-full items-center justify-center rounded-card bg-accent px-4 font-medium text-on-accent hover:bg-accent-hover active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto'
</script>

<template>
  <p class="sr-only" role="status">{{ announce }}</p>

  <div
    v-if="banner"
    role="region"
    :aria-labelledby="`${uid}-banner`"
    class="border-b border-line bg-surface"
    data-testid="push-banner"
  >
    <div class="flex flex-wrap items-center gap-x-3 gap-y-1 py-2" :class="inner">
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        class="size-5 shrink-0 text-urgent"
        fill="none"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path
          d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"
        />
      </svg>
      <p :id="`${uid}-banner`" class="min-w-0 flex-1 basis-56 text-sm">
        <template v-if="state === 'server'">
          Notifikasi perangkat belum bisa disiapkan karena server sedang bermasalah. NVM mencoba lagi tiap
          menit.
        </template>
        <template v-else-if="state === 'install'">
          Notifikasi belum aktif di iPhone ini. Pasang NVM ke Layar Utama, lalu buka dari ikonnya.
        </template>
        <template v-else-if="state === 'update'">
          Notifikasi tidak tersedia di iOS ini. Perbarui ke iOS 16.4 atau lebih baru.
        </template>
        <template v-else>
          Browser ini tidak menerima notifikasi NVM. Pakai Chrome, Edge, atau Firefox versi terbaru.
        </template>
      </p>
      <button
        v-if="state === 'server'"
        type="button"
        class="inline-flex min-h-11 items-center rounded-card border border-line px-3 text-sm font-medium hover:bg-canvas"
        @click="evaluate"
      >
        Coba sekarang
      </button>
    </div>
  </div>

  <!-- Dialog modal native: isi aplikasi di belakangnya inert, jadi fokus terkunci di gerbang. Escape dicegat
       karena gerbang ini tidak boleh ditutup sebelum notifikasi aktif. -->
  <dialog
    ref="dlg"
    :aria-labelledby="`${uid}-judul`"
    :aria-describedby="`${uid}-isi`"
    class="m-0 h-dvh max-h-none w-full max-w-none overflow-y-auto bg-canvas p-0 text-ink backdrop:bg-canvas"
    data-testid="push-gate"
    @cancel.prevent
  >
    <div
      class="mx-auto flex min-h-full max-w-lg flex-col justify-center gap-4 px-4 py-10 pb-[calc(2.5rem+env(safe-area-inset-bottom))]"
    >
      <p class="font-mono text-sm text-ink-muted">NVM Internal</p>

      <template v-if="state === 'ask'">
        <h2 :id="`${uid}-judul`" tabindex="-1" class="text-2xl font-semibold outline-none">
          Aktifkan notifikasi untuk memakai NVM
        </h2>
        <p :id="`${uid}-isi`">
          Panggilan tim, PIC baru, dan permintaan persetujuan dikirim lewat notifikasi perangkat. NVM bisa
          dipakai setelah notifikasi aktif di perangkat ini.
        </p>
        <button type="button" :class="primary" :disabled="busy" @click="activate">
          {{ busy ? 'Mengaktifkan...' : 'Aktifkan notifikasi' }}
        </button>
        <p class="text-sm text-ink-muted">Browser akan bertanya. Pilih Izinkan.</p>
      </template>

      <template v-else-if="state === 'denied' || state === 'failed'">
        <h2 :id="`${uid}-judul`" tabindex="-1" class="text-2xl font-semibold outline-none">
          {{ state === 'denied' ? 'Izin notifikasi diblokir' : 'Notifikasi belum bisa diaktifkan' }}
        </h2>
        <p :id="`${uid}-isi`">
          {{
            state === 'denied'
              ? 'Browser ini memblokir notifikasi dari NVM. Buka blokirnya dengan langkah di bawah, lalu klik Cek lagi.'
              : 'Browser ini menolak mendaftarkan perangkat untuk notifikasi. Periksa langkah di bawah, lalu klik Coba lagi.'
          }}
        </p>
        <section :aria-labelledby="`${uid}-panduan`" class="rounded-card border border-line bg-surface p-4">
          <h3 :id="`${uid}-panduan`" class="font-semibold">{{ mainGuide.name }}</h3>
          <ol class="mt-2 list-decimal space-y-1 pl-5 text-sm">
            <li v-for="s in mainGuide.steps" :key="s">{{ s }}</li>
          </ol>
        </section>
        <details class="rounded-card border border-line bg-surface">
          <summary class="flex min-h-11 cursor-pointer items-center px-4 text-sm font-medium">
            Panduan browser lain
          </summary>
          <div class="space-y-3 px-4 pb-4">
            <section v-for="g in otherGuides" :key="g.name">
              <h3 class="text-sm font-semibold">{{ g.name }}</h3>
              <ol class="mt-1 list-decimal space-y-1 pl-5 text-sm">
                <li v-for="s in g.steps" :key="s">{{ s }}</li>
              </ol>
            </section>
          </div>
        </details>
        <button
          type="button"
          :class="primary"
          :disabled="busy"
          @click="state === 'denied' ? evaluate() : activate()"
        >
          {{ busy ? 'Memeriksa...' : state === 'denied' ? 'Cek lagi' : 'Coba lagi' }}
        </button>
      </template>

      <template v-else-if="noPush">
        <h2 :id="`${uid}-judul`" tabindex="-1" class="text-2xl font-semibold outline-none">
          {{
            state === 'install'
              ? 'Pasang NVM ke Layar Utama'
              : state === 'update'
                ? 'Perbarui iOS untuk notifikasi'
                : 'Browser ini tidak mendukung notifikasi'
          }}
        </h2>
        <div :id="`${uid}-isi`">
          <ol v-if="state === 'install'" class="list-decimal space-y-1 pl-5">
            <li>Ketuk Bagikan di Safari.</li>
            <li>Pilih Tambah ke Layar Utama.</li>
            <li>Buka NVM dari ikon di Layar Utama, lalu aktifkan notifikasi.</li>
          </ol>
          <p v-else-if="state === 'update'">
            Notifikasi NVM butuh iOS 16.4 atau lebih baru. Buka Pengaturan, Umum, Pembaruan Perangkat Lunak.
          </p>
          <p v-else>
            Supaya tidak ketinggalan panggilan dan persetujuan, buka NVM di Chrome, Edge, atau Firefox versi
            terbaru.
          </p>
          <p v-if="message" class="mt-2 text-sm text-ink-muted">{{ message }}</p>
        </div>
        <p class="text-sm text-ink-muted">
          Sampai notifikasi aktif, NVM tetap bisa dipakai dengan pengingat di bagian atas layar.
        </p>
        <button type="button" :class="primary" @click="proceed">Lanjut ke NVM tanpa notifikasi</button>
      </template>

      <p v-if="message && !noPush" role="alert" class="rounded-card bg-danger-bg p-3 text-sm text-danger">
        {{ message }}
      </p>
    </div>
  </dialog>
</template>
