<script setup lang="ts">
// Notifikasi perangkat di Profil (revisi 64 N3): aktifkan di perangkat ini dan daftar perangkat yang menerima push.
import { onMounted, ref } from 'vue'
import LoadingSkeleton from './LoadingSkeleton.vue'
import { ApiError } from '../api/client'
import { deletePushDevice, getPushKey, listPushDevices, type PushDevice } from '../api/push'
import { useSessionStore } from '../stores/session'
import { formatDateTime } from '../utils/format'
import { enablePush, PushDenied, pushSupport, refreshPush } from '../utils/pushDevice'

const session = useSessionStore()
const support = pushSupport()
const permission = ref<NotificationPermission>(support === 'ok' ? Notification.permission : 'default')
const serverOff = ref(false)
const devices = ref<PushDevice[]>([])
const currentId = ref<number | null>(null)
const loading = ref(true)
const error = ref<string | null>(null)
const busy = ref(false)
const actionError = ref<string | null>(null)
const status = ref<string | null>(null)
const heading = ref<HTMLElement | null>(null)

const buttonPrimary =
  'inline-flex min-h-11 items-center rounded-card bg-accent px-4 font-medium text-on-accent hover:bg-accent-hover active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60'
const buttonSecondary =
  'inline-flex min-h-11 items-center rounded-card border border-line bg-surface px-4 font-medium hover:bg-canvas active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60'

async function load() {
  const userId = session.user?.id
  if (!userId) return
  loading.value = true
  error.value = null
  try {
    serverOff.value = !(await getPushKey()).enabled
    // Gagal mendaftar ulang tidak menghalangi daftar perangkat; tombol aktifkan tetap tersedia.
    if (
      support === 'ok' &&
      !serverOff.value &&
      !session.user?.is_service &&
      Notification.permission === 'granted'
    ) {
      currentId.value = await refreshPush().catch(() => null)
    }
    devices.value = (await listPushDevices()).items
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : 'Daftar perangkat tidak bisa dimuat.'
  } finally {
    loading.value = false
  }
}

async function enable() {
  const userId = session.user?.id
  if (!userId || busy.value) return
  busy.value = true
  actionError.value = null
  status.value = null
  try {
    currentId.value = await enablePush()
    devices.value = (await listPushDevices()).items
    status.value = 'Notifikasi aktif di perangkat ini.'
  } catch (err) {
    permission.value = Notification.permission
    if (err instanceof PushDenied) {
      if (permission.value === 'default')
        actionError.value = 'Izin belum diberikan. Klik tombol lagi bila ingin mengaktifkan.'
    } else if (err instanceof ApiError) {
      actionError.value = err.message
    } else {
      actionError.value =
        'Notifikasi tidak bisa diaktifkan di browser ini. Coba lagi, atau pakai Chrome, Edge, atau Firefox versi terbaru.'
    }
  } finally {
    busy.value = false
  }
}

// Revisi 69: notifikasi wajib, jadi perangkat yang sedang dipakai tidak bisa dimatikan. Perangkat lain (mis. PC yang
// sudah tidak dipakai) tetap bisa dihapus; bila perangkat itu dibuka lagi, gerbang mendaftarkannya ulang.
async function remove(d: PushDevice) {
  if (busy.value || d.id === currentId.value) return
  busy.value = true
  actionError.value = null
  status.value = null
  try {
    await deletePushDevice(d.id).catch((err) => {
      // Sudah terhapus (mis. layanan push menjawab 410): hasil akhirnya sama.
      if (!(err instanceof ApiError && err.status === 404)) throw err
    })
    devices.value = devices.value.filter((x) => x.id !== d.id)
    status.value = `${d.label} dihapus dari daftar notifikasi.`
    // Tombol yang diklik hilang bersama barisnya; focus dipindah ke judul bagian supaya tidak jatuh ke body.
    heading.value?.focus()
  } catch (err) {
    actionError.value = err instanceof ApiError ? err.message : 'Perangkat tidak bisa dihapus. Coba lagi.'
  } finally {
    busy.value = false
  }
}

onMounted(load)
defineExpose({ reload: load })
</script>

<template>
  <section aria-labelledby="push-title" data-testid="push-devices">
    <h2 id="push-title" ref="heading" tabindex="-1" class="text-lg font-semibold outline-none">
      Notifikasi perangkat
    </h2>
    <p class="mt-1 text-sm text-ink-muted">
      Notifikasi task dan panggilan tim tampil di Notification Center walaupun tab aplikasi tertutup, selama
      browser masih berjalan. Notifikasi wajib aktif, jadi perangkat yang sedang dipakai tidak bisa dimatikan.
    </p>

    <p v-if="support === 'insecure'" class="mt-4 rounded-card border border-line bg-surface p-3 text-sm">
      Notifikasi perangkat hanya bisa dipakai lewat https://novoidminds.xyz.
    </p>
    <p
      v-else-if="support === 'unsupported'"
      class="mt-4 rounded-card border border-line bg-surface p-3 text-sm"
    >
      Browser ini tidak mendukung notifikasi perangkat. Lonceng di aplikasi tetap menampilkan semua
      notifikasi.
    </p>
    <p v-else-if="serverOff" class="mt-4 rounded-card border border-line bg-surface p-3 text-sm">
      Notifikasi perangkat belum diaktifkan di server.
    </p>
    <p
      v-else-if="permission === 'denied'"
      class="mt-4 rounded-card border border-line bg-surface p-3 text-sm"
      data-testid="push-denied"
    >
      Izin notifikasi untuk situs ini diblokir di browser. Buka ikon di kiri bilah alamat, izinkan Notifikasi,
      lalu muat ulang halaman ini.
    </p>
    <button
      v-else-if="!loading && currentId === null"
      type="button"
      :class="[buttonPrimary, 'mt-4']"
      :disabled="busy"
      @click="enable"
    >
      {{ busy ? 'Mengaktifkan...' : 'Aktifkan notifikasi di perangkat ini' }}
    </button>

    <p v-if="actionError" role="alert" class="mt-3 rounded-card bg-danger-bg p-3 text-sm text-danger">
      {{ actionError }}
    </p>
    <p
      v-if="status"
      role="status"
      class="mt-3 rounded-card border border-line bg-surface p-3 text-sm text-progress-fg"
    >
      {{ status }}
    </p>

    <h3 class="mt-6 text-sm font-semibold">Perangkat yang menerima notifikasi</h3>
    <LoadingSkeleton v-if="loading" label="Memuat perangkat" :rows="2" class="mt-2" />
    <div v-else-if="error" role="alert" class="mt-2 space-y-3">
      <p class="text-sm text-danger">{{ error }}</p>
      <button type="button" :class="buttonSecondary" @click="load">Coba lagi</button>
    </div>
    <p v-else-if="devices.length === 0" class="mt-2 text-sm text-ink-muted">
      Belum ada perangkat yang menerima notifikasi.
    </p>
    <ul v-else class="mt-2 divide-y divide-line rounded-card border border-line bg-surface">
      <li
        v-for="d in devices"
        :key="d.id"
        class="flex flex-wrap items-center justify-between gap-3 p-3"
        data-testid="push-device"
      >
        <div class="min-w-0">
          <p class="font-medium break-words">
            {{ d.label }}
            <span
              v-if="d.id === currentId"
              class="ml-1 inline-block rounded-full border border-line px-2 text-xs font-medium"
              >Perangkat ini</span
            >
          </p>
          <p class="text-sm text-ink-muted">Terakhir dibuka {{ formatDateTime(d.last_seen_at) }}</p>
        </div>
        <button
          v-if="d.id !== currentId"
          type="button"
          :class="buttonSecondary"
          :disabled="busy"
          :aria-label="`Hapus ${d.label} dari daftar notifikasi`"
          @click="remove(d)"
        >
          Hapus
        </button>
      </li>
    </ul>

    <p class="mt-3 text-sm text-ink-muted">
      Brave mematikan notifikasi push bawaannya, dan Focus assist atau Do not disturb di Windows menahan
      notifikasi sampai dimatikan.
    </p>
  </section>
</template>
