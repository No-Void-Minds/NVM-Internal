<script setup lang="ts">
// Popup minta akses lihat divisi lain (revisi 68, docs/akses.md bagian 5 dan 11). Semua aturan dari server: penyetuju,
// permintaan yang sudah ada, dan batas hari dari GET /akses/divisions/:id.
import { computed, ref, useId, watch } from 'vue'
import BaseDialog from './BaseDialog.vue'
import { ApiError } from '../api/client'
import { accessKindLabel, accessTarget, cancelAccess, requestAccess, type AccessTarget } from '../api/akses'
import type { AccessKind } from '../stores/session'
import { accessPrompt, accessVersion, longDate, officeDatePlus } from '../utils/akses'
import { formatDateTime } from '../utils/format'

const uid = useId()
const state = ref<'loading' | 'ready' | 'error' | 'sent'>('loading')
const loadError = ref('')
const target = ref<AccessTarget | null>(null)
const kinds = ref<AccessKind[]>([])
const span = ref('7')
const customDay = ref('')
const note = ref('')
const formError = ref('')
const busy = ref(false)

const spans = [
  { value: '1', label: '1 hari' },
  { value: '3', label: '3 hari' },
  { value: '7', label: '1 minggu' },
  { value: '14', label: '2 minggu' },
  { value: '30', label: '1 bulan' },
  { value: 'custom', label: 'Sampai tanggal' },
]

const name = computed(() => accessPrompt.division.name)
const approverLabel = computed(() => (target.value?.fallback ? 'Admin' : `Manajer ${name.value}`))
const title = computed(() => `Minta akses ke ${target.value ? approverLabel.value : `Manajer ${name.value}`}`)

// Permintaan yang masih menunggu atau berlaku per jenis; jenis itu tidak bisa diminta lagi.
const openByKind = computed(() => {
  const m = new Map<AccessKind, NonNullable<AccessTarget>['requests'][number]>()
  for (const r of target.value?.requests ?? [])
    if (r.state === 'pending' || r.state === 'active') m.set(r.kind, r)
  return m
})
const currentOpen = computed(() => openByKind.value.get(accessPrompt.kind))
const lastRejected = computed(() =>
  target.value?.requests.find((r) => r.kind === accessPrompt.kind && r.state === 'rejected'),
)

// Jenis yang boleh diminta ditentukan server (revisi 78: Direksi dan Sekretaris hanya Task, Arsip, Timeline).
const askable = computed(() => target.value?.kinds ?? [])
const until = computed(() => (span.value === 'custom' ? customDay.value : officeDatePlus(Number(span.value))))
const maxDay = computed(() => officeDatePlus(target.value?.max_days ?? 90))

async function load() {
  state.value = 'loading'
  formError.value = ''
  try {
    target.value = await accessTarget(accessPrompt.division.id)
    kinds.value =
      openByKind.value.has(accessPrompt.kind) || !askable.value.includes(accessPrompt.kind)
        ? []
        : [accessPrompt.kind]
    state.value = 'ready'
  } catch (e) {
    loadError.value = e instanceof ApiError ? e.message : 'Data permintaan tidak bisa dimuat. Coba lagi.'
    state.value = 'error'
  }
}

watch(
  () => accessPrompt.open,
  (open) => {
    if (!open) return
    span.value = '7'
    customDay.value = ''
    note.value = ''
    void load()
  },
)

function close() {
  accessPrompt.open = false
}

async function submit() {
  formError.value = ''
  if (kinds.value.length === 0) {
    formError.value = 'Pilih minimal satu yang ingin dilihat.'
    return
  }
  if (!until.value) {
    formError.value = 'Pilih sampai tanggal berapa akses ini berlaku.'
    return
  }
  busy.value = true
  try {
    await requestAccess({
      division_id: accessPrompt.division.id,
      kinds: kinds.value,
      until: until.value,
      note: note.value,
    })
    state.value = 'sent'
    accessVersion.value++
  } catch (e) {
    formError.value = e instanceof ApiError ? e.message : 'Permintaan gagal dikirim. Coba lagi.'
  } finally {
    busy.value = false
  }
}

async function cancelPending(id: number) {
  busy.value = true
  try {
    await cancelAccess(id)
    await load()
  } catch (e) {
    formError.value = e instanceof ApiError ? e.message : 'Permintaan gagal dibatalkan. Coba lagi.'
  } finally {
    busy.value = false
  }
}

const primary =
  'inline-flex min-h-11 items-center rounded-card bg-accent px-4 font-medium text-on-accent hover:bg-accent-hover md:active:translate-y-px disabled:opacity-60'
const secondary =
  'inline-flex min-h-11 items-center rounded-card border border-line bg-surface px-4 font-medium hover:bg-canvas md:active:translate-y-px disabled:opacity-60'
</script>

<template>
  <BaseDialog :open="accessPrompt.open" :title="title" sheet @close="close">
    <p v-if="state === 'loading'" role="status" class="text-ink-muted">Memuat permintaan...</p>

    <div v-else-if="state === 'error'" role="alert" class="rounded-card bg-danger-bg p-4 text-danger">
      <p class="font-medium">{{ loadError }}</p>
      <button type="button" :class="[secondary, 'mt-3 border-danger']" @click="load">Muat ulang</button>
    </div>

    <div v-else-if="state === 'sent'" role="status" class="space-y-2">
      <p class="font-medium">Permintaan terkirim ke {{ approverLabel }}.</p>
      <p class="text-ink-muted">Kamu mendapat notifikasi begitu permintaan ini disetujui atau ditolak.</p>
    </div>

    <form v-else :id="`${uid}-form`" class="space-y-4" novalidate @submit.prevent="submit">
      <p v-if="target?.fallback" class="text-ink-muted">
        {{ name }} belum punya Manajer aktif. Permintaan dikirim ke Admin.
      </p>
      <div v-if="currentOpen?.state === 'pending'" class="rounded-card border border-line bg-canvas p-3">
        <p>
          Permintaan {{ accessKindLabel[accessPrompt.kind] }} ke {{ approverLabel }} masih menunggu, dikirim
          {{ formatDateTime(currentOpen.created_at) }}.
        </p>
        <button
          type="button"
          :class="[secondary, 'mt-2']"
          :disabled="busy"
          @click="cancelPending(currentOpen.id)"
        >
          Batalkan permintaan
        </button>
      </div>
      <p v-else-if="lastRejected?.reject_note" class="rounded-card border border-line bg-canvas p-3">
        Permintaan terakhir ditolak: {{ lastRejected.reject_note }}
      </p>

      <fieldset>
        <legend class="font-medium">Yang ingin dilihat di {{ name }}</legend>
        <div class="mt-1 grid gap-1 sm:grid-cols-2">
          <label
            v-for="k in askable"
            :key="k"
            class="flex min-h-11 items-center gap-3 rounded-card px-1"
            :class="openByKind.has(k) ? 'text-ink-muted' : 'cursor-pointer'"
          >
            <input v-model="kinds" type="checkbox" :value="k" :disabled="openByKind.has(k)" class="size-5" />
            <span>
              {{ accessKindLabel[k] }}
              <template v-if="openByKind.get(k)?.state === 'active'"> (sudah ada akses)</template>
              <template v-else-if="openByKind.get(k)?.state === 'pending'"> (menunggu)</template>
            </span>
          </label>
        </div>
      </fieldset>

      <fieldset>
        <legend class="font-medium">Lama akses</legend>
        <div class="mt-1 flex flex-wrap gap-2">
          <label
            v-for="s in spans"
            :key="s.value"
            class="inline-flex min-h-11 cursor-pointer items-center rounded-card border px-3 has-[:checked]:border-accent has-[:checked]:bg-canvas has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent"
            :class="span === s.value ? 'border-accent font-medium' : 'border-line'"
          >
            <input v-model="span" type="radio" :value="s.value" class="sr-only" />
            {{ s.label }}
          </label>
        </div>
        <div v-if="span === 'custom'" class="mt-2">
          <label :for="`${uid}-day`" class="block text-sm text-ink-muted"
            >Tanggal terakhir akses berlaku</label
          >
          <input
            :id="`${uid}-day`"
            v-model="customDay"
            type="date"
            :min="officeDatePlus(0)"
            :max="maxDay"
            class="mt-1 block min-h-11 w-full rounded-card border border-line bg-surface px-3 sm:w-auto"
          />
        </div>
        <p v-if="until" class="mt-2 text-sm text-ink-muted">
          Berlaku sampai {{ longDate(until) }}, 23.59 WIB.
        </p>
      </fieldset>

      <div>
        <label :for="`${uid}-note`" class="font-medium">Catatan untuk {{ approverLabel }} (opsional)</label>
        <textarea
          :id="`${uid}-note`"
          v-model="note"
          maxlength="300"
          rows="3"
          :aria-describedby="`${uid}-count`"
          class="mt-1 block w-full rounded-card border border-line bg-surface px-3 py-2"
        />
        <p :id="`${uid}-count`" class="mt-1 text-right text-sm text-ink-muted">{{ note.length }}/300</p>
      </div>

      <p class="text-sm text-ink-muted">
        Akses ini hanya untuk melihat, dan bisa dicabut Manajer kapan saja.
      </p>
      <p v-if="formError" role="alert" class="text-danger">{{ formError }}</p>
    </form>

    <template #footer>
      <button type="button" :class="secondary" @click="close">
        {{ state === 'sent' ? 'Tutup' : 'Batal' }}
      </button>
      <button v-if="state === 'ready'" type="submit" :form="`${uid}-form`" :class="primary" :disabled="busy">
        {{ busy ? 'Mengirim...' : 'Kirim permintaan' }}
      </button>
    </template>
  </BaseDialog>
</template>
