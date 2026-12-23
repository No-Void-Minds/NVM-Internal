<script setup lang="ts">
// Pengaturan notifikasi per orang di Profil (revisi 64 N4, docs/notifikasi.md bagian 6 dan 7).
import { onMounted, ref } from 'vue'
import LoadingSkeleton from './LoadingSkeleton.vue'
import { ApiError } from '../api/client'
import {
  getNotificationSettings,
  saveNotificationSettings,
  type NotificationKind,
} from '../api/notifications'

const groups: { label: string; kinds: NotificationKind[] }[] = [
  { label: 'Jadi PIC task atau sub task', kinds: ['pic_task', 'pic_subtask'] },
  { label: 'Task masuk Ready dan menunggu persetujuan', kinds: ['task_ready'] },
  { label: 'Dikembalikan untuk revisi, dan task Completed', kinds: ['task_revision', 'task_completed'] },
  {
    label: 'Permintaan "Minta dicek" dan "Minta dihapus" beserta tanggapannya',
    kinds: ['request_check', 'request_delete', 'request_rejected', 'request_done'],
  },
  { label: 'Pengingat task terbengkalai', kinds: ['reminder_stale'] },
  {
    label: 'Permintaan akses lihat divisi lain beserta jawabannya',
    kinds: ['access_request', 'access_approved', 'access_rejected', 'access_revoked'],
  },
  {
    label: 'PIC dari divisi lain: permintaan persetujuan dan jawabannya',
    kinds: ['borrow_request', 'borrow_approved', 'borrow_rejected'],
  },
  { label: 'Disebut di komentar Whiteboard', kinds: ['wb_mention'] },
]

// pushOn[i]: kelompok i dikirim ke perangkat. Disimpan ke server sebagai daftar jenis yang dimatikan.
const pushOn = ref<boolean[]>(groups.map(() => true))
const reminder = ref(true)
const loading = ref(true)
const error = ref<string | null>(null)
const saving = ref(false)
const saveError = ref<string | null>(null)
const saved = ref(false)

const buttonPrimary =
  'inline-flex min-h-11 items-center rounded-card bg-accent px-4 font-medium text-on-accent hover:bg-accent-hover active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60'
const buttonSecondary =
  'inline-flex min-h-11 items-center rounded-card border border-line bg-surface px-4 font-medium hover:bg-canvas active:translate-y-px'

async function load() {
  loading.value = true
  error.value = null
  try {
    const s = await getNotificationSettings()
    pushOn.value = groups.map((g) => !g.kinds.some((k) => s.push_muted_kinds.includes(k)))
    reminder.value = s.reminder_enabled
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : 'Pengaturan notifikasi tidak bisa dimuat.'
  } finally {
    loading.value = false
  }
}

async function save() {
  if (saving.value) return
  saving.value = true
  saveError.value = null
  saved.value = false
  try {
    await saveNotificationSettings({
      push_muted_kinds: groups.flatMap((g, i) => (pushOn.value[i] ? [] : g.kinds)),
      reminder_enabled: reminder.value,
    })
    saved.value = true
  } catch (err) {
    saveError.value = err instanceof ApiError ? err.message : 'Pengaturan tidak tersimpan. Coba lagi.'
  } finally {
    saving.value = false
  }
}

onMounted(load)
</script>

<template>
  <section aria-labelledby="notif-settings-title" data-testid="notif-settings">
    <h2 id="notif-settings-title" class="text-lg font-semibold">Pengaturan notifikasi</h2>

    <LoadingSkeleton v-if="loading" label="Memuat pengaturan notifikasi" :rows="3" class="mt-3" />
    <div v-else-if="error" role="alert" class="mt-3 space-y-3">
      <p class="text-sm text-danger">{{ error }}</p>
      <button type="button" :class="buttonSecondary" @click="load">Coba lagi</button>
    </div>
    <form v-else class="mt-3 space-y-6" novalidate @submit.prevent="save">
      <fieldset>
        <legend class="text-sm font-semibold">Kirim ke perangkat</legend>
        <p class="mt-1 text-sm text-ink-muted">
          Berlaku untuk perangkat yang diaktifkan di atas. Lonceng di aplikasi tetap menampilkan semua jenis.
        </p>
        <label
          v-for="(g, i) in groups"
          :key="g.label"
          class="mt-1 flex min-h-11 cursor-pointer items-center gap-3 text-sm"
        >
          <input v-model="pushOn[i]" type="checkbox" class="size-5 shrink-0 accent-mark" />
          <span class="min-w-0 break-words">{{ g.label }}</span>
        </label>
      </fieldset>

      <fieldset>
        <legend class="text-sm font-semibold">Pengingat</legend>
        <label class="mt-1 flex min-h-11 cursor-pointer items-center gap-3 text-sm">
          <input
            v-model="reminder"
            type="checkbox"
            class="size-5 shrink-0 accent-mark"
            aria-describedby="reminder-hint"
          />
          <span>Ingatkan saya tentang task terbengkalai</span>
        </label>
        <p id="reminder-hint" class="mt-1 text-sm text-ink-muted">
          Task On Progress yang tidak berubah 3 hari kerja mengingatkan PIC-nya. Task Ready yang tidak berubah
          2 hari kerja mengingatkan pembuat dan pemimpin divisinya. Dikirim Senin sampai Jumat mulai pukul
          08.00 WIB, diulang setiap 3 hari kerja, paling banyak 3 kali. Bila dimatikan, pengingat juga tidak
          muncul di lonceng.
        </p>
      </fieldset>

      <p v-if="saveError" role="alert" class="rounded-card bg-danger-bg p-3 text-sm text-danger">
        {{ saveError }}
      </p>
      <p
        v-if="saved"
        role="status"
        class="rounded-card border border-line bg-surface p-3 text-sm text-progress-fg"
      >
        Pengaturan notifikasi disimpan.
      </p>
      <button type="submit" :class="buttonPrimary" :disabled="saving">
        {{ saving ? 'Menyimpan...' : 'Simpan pengaturan notifikasi' }}
      </button>
    </form>
  </section>
</template>
