<script setup lang="ts">
// Ajakan mengaktifkan notifikasi perangkat (revisi 64, sesudah N5): sebelumnya hanya ada di Profil, jadi hampir tidak
// ada yang tahu. Satu strip di atas konten, bukan dialog. Izin browser tetap hanya diminta dari klik Aktifkan.
import { ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { ApiError } from '../api/client'
import { getPushKey } from '../api/push'
import { useSessionStore } from '../stores/session'
import { autoPushFailed, enablePush, iosNeedsInstall, PushDenied, pushSupport } from '../utils/pushDevice'

defineProps<{ inner: string[] }>()

const SNOOZE_KEY = 'nvm-push-ajakan'
const SNOOZE_MS = 7 * 24 * 60 * 60 * 1000

const session = useSessionStore()
const route = useRoute()
const visible = ref(false)
const busy = ref(false)
const message = ref<string | null>(null)
const blocked = ref(false)
const announce = ref('')
// iPhone di tab Safari: ajakan berisi langkah memasang aplikasi, karena push baru tersedia sesudah dipasang.
const install = ref(false)
// Revisi 67: pendaftaran ulang otomatis gagal walaupun izin sudah granted, jadi ajakannya "Aktifkan lagi".
const again = ref(false)
// Kunci server dicek sekali per muat halaman: enabled false berarti server tanpa VAPID.
let serverReady: Promise<boolean> | null = null

// localStorage bisa dilarang (mode privat ketat, kebijakan browser): ajakan tetap jalan, hanya tidak diingat.
function snoozed(): boolean {
  try {
    return Number(localStorage.getItem(SNOOZE_KEY) ?? 0) > Date.now()
  } catch {
    return false
  }
}

function snooze() {
  try {
    localStorage.setItem(SNOOZE_KEY, String(Date.now() + SNOOZE_MS))
  } catch {
    // Lihat snoozed(): tanpa localStorage ajakan muncul lagi di muat berikutnya.
  }
}

// Kanvas Whiteboard menghitung tingginya dari layar, dan Profil sudah punya bagian Notifikasi perangkat sendiri.
const hiddenRoute = () => !!route.meta.canvas || route.name === 'profile'

async function eligible(): Promise<boolean> {
  const u = session.user
  if (!u || u.is_service || hiddenRoute() || snoozed()) return false
  again.value = autoPushFailed.value && pushSupport() === 'ok' && Notification.permission === 'granted'
  if (again.value) return true
  install.value = iosNeedsInstall()
  if (install.value) return serverEnabled()
  if (pushSupport() !== 'ok' || Notification.permission !== 'default') return false
  // Izin "default" hampir pasti berarti belum berlangganan; dicek juga supaya langganan sisa tidak diajak ulang.
  const reg = await navigator.serviceWorker.getRegistration('/')
  if (await reg?.pushManager.getSubscription()) return false
  return serverEnabled()
}

function serverEnabled(): Promise<boolean> {
  serverReady ??= getPushKey().then(
    (r) => r.enabled,
    () => false,
  )
  return serverReady
}

async function check() {
  // Strip yang sedang menampilkan pesan galat tidak dihilangkan diam-diam saat pindah halaman, kecuali ke rute
  // yang memang tanpa ajakan.
  if (message.value && !hiddenRoute()) return
  message.value = null
  blocked.value = false
  visible.value = await eligible().catch(() => false)
}

watch(() => [session.user?.id, route.name, autoPushFailed.value], check, { immediate: true })

function moveFocus() {
  document.getElementById('konten')?.focus()
}

function later() {
  snooze()
  visible.value = false
  message.value = null
  moveFocus()
}

async function enable() {
  if (!session.user || busy.value) return
  busy.value = true
  message.value = null
  try {
    await enablePush()
    visible.value = false
    announce.value = 'Notifikasi aktif di perangkat ini.'
    moveFocus()
  } catch (err) {
    if (err instanceof PushDenied) {
      blocked.value = Notification.permission === 'denied'
      message.value = blocked.value
        ? 'Izin notifikasi diblokir di browser. Cara membukanya ada di Profil.'
        : 'Izin belum diberikan. Klik Aktifkan lagi bila ingin mengaktifkan.'
    } else {
      message.value =
        err instanceof ApiError
          ? err.message
          : 'Notifikasi tidak bisa diaktifkan di browser ini. Coba lagi nanti.'
    }
  } finally {
    busy.value = false
  }
}

const button =
  'inline-flex min-h-11 items-center rounded-card px-3 text-sm font-medium active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60'
</script>

<template>
  <p class="sr-only" role="status">{{ announce }}</p>
  <div
    v-if="visible"
    role="region"
    aria-labelledby="push-ajakan-teks"
    class="border-b border-line bg-surface"
    data-testid="push-prompt"
  >
    <div class="flex flex-wrap items-center gap-x-3 gap-y-1 py-1" :class="inner">
      <p v-if="install" id="push-ajakan-teks" class="min-w-0 flex-1 basis-56 py-2 text-sm">
        Untuk notifikasi task di iPhone, ketuk Bagikan di Safari, pilih Tambah ke Layar Utama, lalu buka NVM
        dari ikon itu.
      </p>
      <p v-else-if="again" id="push-ajakan-teks" class="min-w-0 flex-1 basis-56 py-2 text-sm">
        Notifikasi task di perangkat ini berhenti setelah login ulang dan tidak bisa dinyalakan otomatis.
      </p>
      <p v-else id="push-ajakan-teks" class="min-w-0 flex-1 basis-56 py-2 text-sm">
        Dapatkan notifikasi task di perangkat ini?
      </p>
      <div class="flex items-center gap-2">
        <button
          v-if="install"
          type="button"
          :class="[button, 'border border-line hover:bg-canvas']"
          @click="later"
        >
          Nanti
        </button>
        <template v-else-if="!blocked">
          <button
            type="button"
            :class="[button, 'bg-accent text-on-accent hover:bg-accent-hover']"
            :disabled="busy"
            @click="enable"
          >
            {{ busy ? 'Mengaktifkan...' : again ? 'Aktifkan lagi' : 'Aktifkan' }}
          </button>
          <button type="button" :class="[button, 'border border-line hover:bg-canvas']" @click="later">
            Nanti
          </button>
        </template>
        <RouterLink v-else to="/profil" :class="[button, 'border border-line hover:bg-canvas']">
          Buka Profil
        </RouterLink>
        <button
          type="button"
          class="inline-flex size-11 items-center justify-center rounded-card hover:bg-canvas"
          aria-label="Tutup ajakan notifikasi"
          @click="later"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            class="size-5"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
          >
            <path d="M6 6l12 12M18 6L6 18" stroke-linecap="round" />
          </svg>
        </button>
      </div>
      <p v-if="message" role="alert" class="w-full pb-2 text-sm text-danger">{{ message }}</p>
    </div>
  </div>
</template>
