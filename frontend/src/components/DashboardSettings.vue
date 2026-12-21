<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import LoadingSkeleton from './LoadingSkeleton.vue'
import { ApiError } from '../api/client'
import {
  getDivisionDashboard,
  listDivisions,
  setDivisionDashboard,
  type DivisionItem,
} from '../api/divisions'
import { useSessionStore } from '../stores/session'

// Revisi 77: tautan yang dibuka tombol Dashboard untuk anggota divisi. Hanya tampil untuk yang berhak
// (can_edit_dashboard); Admin memilih divisinya dulu, Manajer dan Direksi langsung divisinya sendiri.
const session = useSessionStore()
const isAdmin = computed(() => session.user?.role === 'admin')

const divisions = ref<DivisionItem[]>([])
const divisionsState = ref<'loading' | 'ready' | 'error'>('ready')
const divisionsError = ref('')
const divisionId = ref<number | ''>(isAdmin.value ? '' : (session.user?.division_id ?? ''))
const divisionName = computed(() =>
  isAdmin.value
    ? (divisions.value.find((d) => d.id === divisionId.value)?.name ?? '')
    : (session.user?.division_name ?? ''),
)

const loadState = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
const loadError = ref('')
const saved = ref('')
const url = ref('')
const fieldError = ref('')
const notice = ref('')
const saving = ref(false)

function messageOf(err: unknown): string {
  return err instanceof ApiError ? err.message : 'Terjadi kesalahan yang tidak terduga. Coba lagi.'
}

async function loadDivisions() {
  divisionsState.value = 'loading'
  try {
    divisions.value = (await listDivisions()).filter((d) => !d.deleted)
    divisionsState.value = 'ready'
  } catch (err) {
    divisionsError.value = messageOf(err)
    divisionsState.value = 'error'
  }
}

async function load() {
  const id = divisionId.value
  fieldError.value = ''
  notice.value = ''
  if (id === '') {
    loadState.value = 'idle'
    return
  }
  loadState.value = 'loading'
  try {
    const value = await getDivisionDashboard(id)
    if (id !== divisionId.value) return
    saved.value = value
    url.value = value
    loadState.value = 'ready'
  } catch (err) {
    if (id !== divisionId.value) return
    loadError.value = messageOf(err)
    loadState.value = 'error'
  }
}

onMounted(() => {
  if (isAdmin.value) void loadDivisions()
  void load()
})
watch(divisionId, () => void load())

// Pratinjau host supaya pengatur melihat situs tujuan sebelum menyimpan. Aturan sah tetap di server.
const host = computed(() => {
  try {
    const u = new URL(url.value.trim())
    return u.protocol === 'https:' ? u.hostname : ''
  } catch {
    return ''
  }
})

async function save(value: string) {
  const id = divisionId.value
  if (id === '' || saving.value) return
  saving.value = true
  fieldError.value = ''
  notice.value = ''
  try {
    const stored = await setDivisionDashboard(id, value)
    saved.value = stored
    url.value = stored
    // Tombol Dashboard di sesi ini langsung memakai tautan baru; anggota lain mendapatkannya saat memuat ulang.
    if (session.user && session.user.division_id === id) session.user.dashboard_url = stored
    notice.value = stored
      ? `Tautan Dashboard divisi ${divisionName.value} disimpan.`
      : `Tautan Dashboard divisi ${divisionName.value} dikosongkan.`
  } catch (err) {
    fieldError.value = messageOf(err)
  } finally {
    saving.value = false
  }
}

const buttonSecondary =
  'inline-flex min-h-11 items-center rounded-card border border-line px-4 font-medium hover:bg-canvas md:active:translate-y-px disabled:opacity-60'
</script>

<template>
  <section aria-labelledby="dashboard-divisi-judul" data-testid="dashboard-divisi">
    <h2 id="dashboard-divisi-judul" class="text-lg font-semibold">Dashboard divisi</h2>
    <p class="text-sm text-ink-muted">
      Tautan yang dibuka tombol Dashboard untuk semua anggota divisi, di tab baru. Hanya tautan https://.
    </p>

    <div v-if="isAdmin" class="mt-4">
      <label for="dashboard-divisi-pilih" class="block text-sm font-medium">Divisi</label>
      <LoadingSkeleton v-if="divisionsState === 'loading'" class="mt-1" label="Memuat daftar divisi..." />
      <div
        v-else-if="divisionsState === 'error'"
        role="alert"
        class="mt-1 rounded-card bg-danger-bg p-3 text-danger"
      >
        <p class="text-sm font-medium">{{ divisionsError }}</p>
        <button
          type="button"
          class="mt-2 inline-flex min-h-11 items-center rounded-card border border-danger px-4 font-medium"
          @click="loadDivisions"
        >
          Muat ulang
        </button>
      </div>
      <select
        v-else
        id="dashboard-divisi-pilih"
        v-model="divisionId"
        class="mt-1 block min-h-11 w-full rounded-card border border-line bg-surface px-3 sm:max-w-xs"
      >
        <option value="" disabled>Pilih divisi</option>
        <option v-for="d in divisions" :key="d.id" :value="d.id">
          {{ d.name }}{{ d.is_active ? '' : ' (nonaktif)' }}
        </option>
      </select>
    </div>
    <p v-else class="mt-4 text-sm">
      Divisi <span class="font-medium">{{ divisionName }}</span>
    </p>

    <LoadingSkeleton v-if="loadState === 'loading'" class="mt-4" label="Memuat tautan Dashboard..." />

    <div
      v-else-if="loadState === 'error'"
      role="alert"
      class="mt-4 rounded-card bg-danger-bg p-4 text-danger"
    >
      <p class="font-medium">{{ loadError }}</p>
      <button
        type="button"
        class="mt-3 inline-flex min-h-11 items-center rounded-card border border-danger px-4 font-medium"
        @click="load"
      >
        Muat ulang
      </button>
    </div>

    <form v-else-if="loadState === 'ready'" class="mt-4" novalidate @submit.prevent="save(url)">
      <label for="dashboard-divisi-url" class="block text-sm font-medium">Tautan Dashboard</label>
      <input
        id="dashboard-divisi-url"
        v-model="url"
        type="url"
        inputmode="url"
        maxlength="2000"
        autocomplete="off"
        spellcheck="false"
        placeholder="https://"
        :aria-invalid="fieldError ? 'true' : undefined"
        aria-describedby="dashboard-divisi-bantuan"
        class="mt-1 block min-h-11 w-full min-w-0 rounded-card border bg-surface px-3"
        :class="fieldError ? 'border-danger' : 'border-line'"
        @input="fieldError = ''"
      />
      <div id="dashboard-divisi-bantuan" class="mt-1 text-sm" aria-live="polite">
        <p v-if="fieldError" class="text-danger" data-testid="dashboard-divisi-galat">{{ fieldError }}</p>
        <p v-else-if="host" class="break-words text-ink-muted">
          Tujuan: <span class="font-medium text-ink" data-testid="dashboard-divisi-host">{{ host }}</span>
        </p>
        <p v-else-if="!url.trim()" class="text-ink-muted">
          Kosong: tombol Dashboard memberi tahu anggota bahwa tautannya belum diatur.
        </p>
      </div>
      <div class="mt-3 flex flex-wrap gap-3">
        <button
          type="submit"
          :disabled="saving || url.trim() === saved"
          class="inline-flex min-h-11 items-center rounded-card bg-accent px-4 font-medium text-on-accent hover:bg-accent-hover md:active:translate-y-px disabled:opacity-60"
        >
          {{ saving ? 'Menyimpan...' : 'Simpan' }}
        </button>
        <button type="button" :disabled="saving || saved === ''" :class="buttonSecondary" @click="save('')">
          Kosongkan
        </button>
      </div>
      <div role="status">
        <p v-if="notice" class="mt-3 rounded-card border border-line bg-surface p-3 text-sm text-progress-fg">
          {{ notice }}
        </p>
      </div>
    </form>

    <p v-else-if="isAdmin && divisionsState === 'ready'" class="mt-4 text-sm text-ink-muted">
      Pilih divisi untuk melihat dan mengubah tautan Dashboard-nya.
    </p>
  </section>
</template>
