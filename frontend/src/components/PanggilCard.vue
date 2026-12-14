<script setup lang="ts">
import { computed, onMounted, ref, useId } from 'vue'
import UserAvatar from './UserAvatar.vue'
import { ApiError } from '../api/client'
import { listDivisions, type DivisionItem } from '../api/divisions'
import { listCallTargets, MAX_CALL_MESSAGE, sendCall, type CallPerson } from '../api/panggil'
import { roleLabel } from '../utils/roles'
import { usePanelOpen } from '../composables/usePanelOpen'

// Panggil tim (revisi 69, docs/notifikasi.md bagian 13). Sasaran, divisi, dan batas kirim diputus server; kartu ini
// hanya menampilkan daftar yang dikirim server. Dipakai kartu di kolom kiri papan, panel di bar, dan lembar di ponsel.
const uid = useId()
// collapsible (revisi 71): di kolom kiri papan kartu ini panel lipat, bawaannya tertutup. Daftar sasaran tetap dimuat
// saat dipasang, karena ringkasan di kepala panel menyebut jumlahnya.
const props = defineProps<{ collapsible?: boolean }>()
const panelOpen = props.collapsible ? usePanelOpen('nvm-panel-panggil', false) : ref(true)

const pickDivision = ref(false)
const divisions = ref<DivisionItem[]>([])
const division = ref<number | ''>('')
const people = ref<CallPerson[]>([])
const state = ref<'loading' | 'error' | 'ok' | 'pick'>('loading')
const loadError = ref('')
const query = ref('')
const picked = ref<number[]>([])
const everyone = ref(false)
const message = ref('')
const busy = ref(false)
const sendError = ref('')
const sent = ref('')

let ctrl: AbortController | null = null

async function load() {
  ctrl?.abort()
  const c = (ctrl = new AbortController())
  state.value = 'loading'
  try {
    const res = await listCallTargets(division.value || undefined, c.signal)
    pickDivision.value = res.pick_division
    if (res.pick_division && !divisions.value.length) {
      divisions.value = (await listDivisions()).filter((d) => d.is_active)
    }
    people.value = res.people
    picked.value = picked.value.filter((id) => res.people.some((p) => p.id === id))
    state.value = res.pick_division && !division.value ? 'pick' : 'ok'
  } catch (e) {
    if (c.signal.aborted) return
    loadError.value = e instanceof ApiError ? e.message : 'Daftar anggota gagal dimuat.'
    state.value = 'error'
  }
}

function changeDivision() {
  picked.value = []
  everyone.value = false
  void load()
}

const shown = computed(() => {
  const q = query.value.trim().toLowerCase()
  return q ? people.value.filter((p) => p.name.toLowerCase().includes(q)) : people.value
})

function toggle(id: number) {
  picked.value = picked.value.includes(id) ? picked.value.filter((x) => x !== id) : [...picked.value, id]
}

const ready = computed(() => (everyone.value ? people.value.length > 0 : picked.value.length > 0))
const cta = computed(() => {
  if (everyone.value) return `Panggil semua (${people.value.length})`
  return picked.value.length ? `Panggil ${picked.value.length} orang` : 'Panggil'
})

async function submit() {
  if (!ready.value || busy.value) return
  busy.value = true
  sendError.value = ''
  sent.value = ''
  try {
    const res = await sendCall({
      division_id: pickDivision.value && division.value ? division.value : undefined,
      user_ids: everyone.value ? [] : picked.value,
      everyone: everyone.value,
      message: message.value,
    })
    sent.value = res.sent
      ? `Panggilan terkirim ke ${res.names.join(', ')}.`
      : 'Tidak ada yang bisa dipanggil.'
    picked.value = []
    everyone.value = false
    message.value = ''
  } catch (e) {
    sendError.value = e instanceof ApiError ? e.message : 'Panggilan gagal dikirim. Coba lagi.'
  } finally {
    busy.value = false
  }
}

const summary = computed(() => {
  if (state.value === 'loading') return 'Memuat...'
  if (state.value === 'error') return 'Gagal dimuat'
  if (state.value === 'pick') return 'Pilih divisi dulu'
  const name = pickDivision.value ? divisions.value.find((d) => d.id === division.value)?.name : ''
  return `${people.value.length} orang di ${name || 'divisi'}`
})

onMounted(load)
defineExpose({ load })

const field = 'block min-h-11 w-full min-w-0 rounded-card border border-line bg-surface px-3'
</script>

<template>
  <section
    class="rounded-card border border-line bg-surface p-3"
    :aria-labelledby="`${uid}-judul`"
    data-testid="panggil"
  >
    <h2 v-if="collapsible" :id="`${uid}-judul`" class="-m-2">
      <button
        type="button"
        class="flex min-h-11 w-full items-center gap-2 rounded-card px-2 text-left hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark"
        :aria-expanded="panelOpen"
        :aria-controls="`${uid}-isi`"
        @click="panelOpen = !panelOpen"
      >
        <span class="font-semibold">Panggil</span>
        <span class="min-w-0 flex-1 truncate text-sm text-ink-muted">{{ summary }}</span>
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          class="size-4 shrink-0 transition-transform duration-150 motion-reduce:transition-none"
          :class="panelOpen ? 'rotate-90' : ''"
          fill="none"
          stroke="currentColor"
          stroke-width="1.75"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M9 6l6 6-6 6" />
        </svg>
      </button>
    </h2>
    <h2 v-else :id="`${uid}-judul`" class="font-semibold">Panggil</h2>
    <div v-show="panelOpen" :id="`${uid}-isi`" :class="collapsible ? 'mt-3' : ''">
      <p class="text-sm text-ink-muted">
        Kirim notifikasi ke anggota divisi supaya mereka segera membuka NVM.
      </p>

      <div v-if="pickDivision" class="mt-3">
        <label :for="`${uid}-divisi`" class="text-sm font-medium">Divisi</label>
        <select :id="`${uid}-divisi`" v-model="division" :class="[field, 'mt-1']" @change="changeDivision">
          <option value="">Pilih divisi</option>
          <option v-for="d in divisions" :key="d.id" :value="d.id">{{ d.name }}</option>
        </select>
      </div>

      <p v-if="state === 'loading'" role="status" class="mt-3 text-sm text-ink-muted">Memuat anggota...</p>
      <div v-else-if="state === 'error'" role="alert" class="mt-3 space-y-2 text-sm">
        <p class="text-danger">{{ loadError }}</p>
        <button
          type="button"
          class="inline-flex min-h-11 items-center rounded-card border border-line px-3 font-medium hover:bg-canvas"
          @click="load"
        >
          Coba lagi
        </button>
      </div>
      <p v-else-if="state === 'pick'" class="mt-3 text-sm text-ink-muted">
        Pilih divisi untuk melihat anggotanya.
      </p>
      <p v-else-if="!people.length" class="mt-3 text-sm text-ink-muted" data-testid="panggil-kosong">
        Belum ada anggota lain di divisi ini yang bisa dipanggil.
      </p>

      <form v-else class="mt-3 space-y-3" novalidate @submit.prevent="submit">
        <label class="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium">
          <input v-model="everyone" type="checkbox" class="size-5 shrink-0 accent-mark" />
          Semua anggota divisi ({{ people.length }} orang)
        </label>

        <fieldset :disabled="everyone" class="rounded-card border border-line disabled:opacity-60">
          <legend class="sr-only">Pilih orang</legend>
          <div class="border-b border-line p-2">
            <label :for="`${uid}-cari`" class="sr-only">Cari nama</label>
            <input
              :id="`${uid}-cari`"
              v-model="query"
              type="search"
              enterkeyhint="search"
              autocomplete="off"
              placeholder="Cari nama"
              :class="field"
              @keydown.enter.prevent
            />
          </div>
          <ul v-if="shown.length" class="max-h-60 divide-y divide-line overflow-y-auto">
            <li v-for="p in shown" :key="p.id">
              <label class="flex min-h-11 cursor-pointer items-center gap-3 px-3 hover:bg-canvas">
                <input
                  type="checkbox"
                  class="size-5 shrink-0 accent-mark"
                  :checked="picked.includes(p.id)"
                  @change="toggle(p.id)"
                />
                <UserAvatar :user-id="p.id" :name="p.name" :avatar-id="p.avatar_id" size="sm" decorative />
                <span class="min-w-0 flex-1 break-words">{{ p.name }}</span>
                <span class="text-sm text-ink-muted">{{ roleLabel(p.role) }}</span>
              </label>
            </li>
          </ul>
          <p v-else class="p-3 text-sm text-ink-muted">Tidak ada nama yang cocok.</p>
        </fieldset>

        <div>
          <label :for="`${uid}-pesan`" class="text-sm font-medium">Pesan (opsional)</label>
          <textarea
            :id="`${uid}-pesan`"
            v-model="message"
            rows="2"
            :maxlength="MAX_CALL_MESSAGE"
            :aria-describedby="`${uid}-sisa`"
            class="mt-1 block w-full min-w-0 rounded-card border border-line bg-surface px-3 py-2"
          />
          <p :id="`${uid}-sisa`" class="mt-1 text-right text-xs text-ink-muted">
            {{ message.length }}/{{ MAX_CALL_MESSAGE }}
          </p>
        </div>

        <p v-if="sendError" role="alert" class="rounded-card bg-danger-bg p-2 text-sm text-danger">
          {{ sendError }}
        </p>
        <p v-if="sent" role="status" class="text-sm text-progress-fg">{{ sent }}</p>

        <button
          type="submit"
          :disabled="!ready || busy"
          class="inline-flex min-h-11 w-full items-center justify-center rounded-card bg-accent px-4 font-medium text-on-accent hover:bg-accent-hover active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60"
        >
          {{ busy ? 'Mengirim...' : cta }}
        </button>
      </form>
    </div>
  </section>
</template>
