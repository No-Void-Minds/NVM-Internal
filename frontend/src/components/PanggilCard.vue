<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import UserAvatar from './UserAvatar.vue'
import PanelHead from './PanelHead.vue'
import { ApiError } from '../api/client'
import { listDivisions, type DivisionItem } from '../api/divisions'
import { listCallTargets, MAX_CALL_MESSAGE, sendCall, type CallPerson } from '../api/panggil'
import { roleLabel } from '../utils/roles'

// Panggil tim (revisi 69, docs/notifikasi.md bagian 13). Sasaran, divisi, dan batas kirim diputus server; kartu ini
// hanya menampilkan daftar yang dikirim server. Dipakai panel di kolom kiri papan, panel di bar, dan lembar di ponsel,
// jadi perbaikan isinya (revisi 75) berlaku di ketiganya.
const uid = useId()
// collapsible: panel lipat di kolom kiri papan. Status bukanya dipegang BoardPage (v-model:open) karena hanya satu
// panel kolom kiri yang boleh terbuka (revisi 75). Daftar sasaran tetap dimuat saat dipasang untuk ringkasan kepala.
const props = defineProps<{ collapsible?: boolean }>()
const open = defineModel<boolean>('open', { default: true })
const panelOpen = computed(() => !props.collapsible || open.value)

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
const messageInput = ref<HTMLTextAreaElement | null>(null)

let ctrl: AbortController | null = null

async function load() {
  ctrl?.abort()
  const c = (ctrl = new AbortController())
  state.value = 'loading'
  try {
    const res = await listCallTargets(division.value || undefined, c.signal)
    pickDivision.value = res.pick_division
    if (res.pick_division && !divisions.value.length) {
      const allowed = res.divisions
      divisions.value = (await listDivisions()).filter(
        (d) => d.is_active && (!allowed || allowed.includes(d.id)),
      )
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
  sent.value = ''
  picked.value = picked.value.includes(id) ? picked.value.filter((x) => x !== id) : [...picked.value, id]
}

const pickedPeople = computed(() =>
  picked.value.map((id) => people.value.find((p) => p.id === id)).filter((p): p is CallPerson => !!p),
)
const count = computed(() => (everyone.value ? people.value.length : picked.value.length))
const ready = computed(() => count.value > 0)

// Chip pilihan hanya satu baris. Chip dikurangi dari belakang sampai sisanya dan penanda "+n" muat; diukur ulang
// saat pilihan atau lebar panel berubah (panel tertutup lebarnya 0, jadi diukur lagi saat dibuka).
const chipRow = ref<HTMLElement | null>(null)
const fit = ref(0)
const chips = computed(() => pickedPeople.value.slice(0, fit.value))
const rest = computed(() => pickedPeople.value.slice(fit.value))
let fitRun = 0

async function fitChips() {
  const run = ++fitRun
  fit.value = pickedPeople.value.length
  await nextTick()
  while (run === fitRun && fit.value > 0) {
    const el = chipRow.value
    if (!el || el.scrollWidth <= el.clientWidth) break
    fit.value--
    await nextTick()
  }
}

watch(pickedPeople, () => void fitChips())
const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => void fitChips())
watch(chipRow, (el, old) => {
  if (old) observer?.unobserve(old)
  if (el) observer?.observe(el)
})
onBeforeUnmount(() => observer?.disconnect())

// Setelah chip dihapus fokus pindah ke chip berikutnya (atau sebelumnya), lalu ke kolom pesan bila chip habis, supaya
// pemakai keyboard tidak kehilangan posisinya.
async function unpick(p: CallPerson, at: number) {
  toggle(p.id)
  await fitChips()
  const buttons = chipRow.value?.querySelectorAll<HTMLButtonElement>('button[data-chip]') ?? []
  const next = buttons[Math.min(at, buttons.length - 1)]
  if (next) next.focus()
  else messageInput.value?.focus()
}

const jam = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })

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
      ? `Terkirim ke ${res.sent} orang, ${jam.format(new Date())}`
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
  const base = `${people.value.length} orang di ${name || 'divisi'}`
  return count.value ? `${base}, ${count.value} dipilih` : base
})

onMounted(load)
defineExpose({ load })

const field = 'block min-h-11 w-full min-w-0 rounded-card border border-line bg-surface px-3'
const focusRing = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark'
</script>

<template>
  <!-- Revisi 75: satu-satunya area gulir di panel ini daftar nama. Cari di atasnya, lalu chip, pesan, dan tombol
       menempel di kaki panel sehingga tombol Panggil selalu terlihat. Revisi 76: tinggi minimum 336 px (dari 352)
       supaya kepala profil yang kembali besar dan Panggil terbuka muat tanpa gulir kolom di 1920x900. -->
  <section
    class="flex flex-col"
    :class="
      collapsible
        ? [
            'overflow-hidden rounded-card border border-line bg-surface',
            panelOpen ? 'min-h-84 flex-auto' : 'shrink-0',
          ]
        : ''
    "
    aria-label="Panggil"
    data-testid="panggil"
  >
    <PanelHead
      v-if="collapsible"
      title="Panggil"
      :summary="summary"
      :open="panelOpen"
      :controls="`${uid}-isi`"
      @toggle="open = !open"
    />
    <h2 v-else class="flex items-baseline gap-2 px-3">
      <span class="font-semibold">Panggil</span>
      <span class="min-w-0 truncate text-sm text-ink-muted">{{ summary }}</span>
    </h2>

    <div v-show="panelOpen" :id="`${uid}-isi`" class="flex min-h-0 flex-auto flex-col">
      <div v-if="pickDivision" class="px-3 pt-2">
        <label :for="`${uid}-divisi`" class="text-sm font-medium">Divisi</label>
        <select :id="`${uid}-divisi`" v-model="division" :class="[field, 'mt-1']" @change="changeDivision">
          <option value="">Pilih divisi</option>
          <option v-for="d in divisions" :key="d.id" :value="d.id">{{ d.name }}</option>
        </select>
      </div>

      <p v-if="state === 'loading'" role="status" class="px-3 py-3 text-sm text-ink-muted">
        Memuat anggota...
      </p>
      <div v-else-if="state === 'error'" role="alert" class="space-y-2 px-3 py-3 text-sm">
        <p class="text-danger">{{ loadError }}</p>
        <button
          type="button"
          class="inline-flex min-h-11 items-center rounded-card border border-line px-3 font-medium hover:bg-canvas"
          :class="focusRing"
          @click="load"
        >
          Coba lagi
        </button>
      </div>
      <p v-else-if="state === 'pick'" class="px-3 py-3 text-sm text-ink-muted">
        Pilih divisi untuk melihat anggotanya.
      </p>
      <p v-else-if="!people.length" class="px-3 py-3 text-sm text-ink-muted" data-testid="panggil-kosong">
        Belum ada anggota lain di divisi ini yang bisa dipanggil.
      </p>

      <form v-else class="flex min-h-0 flex-auto flex-col" novalidate @submit.prevent="submit">
        <div class="px-3 pt-2 pb-1">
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

        <ul
          aria-label="Anggota divisi"
          class="min-h-11 overflow-y-auto overscroll-contain px-1 [scrollbar-width:thin]"
          :class="collapsible ? 'flex-auto' : 'max-h-72'"
          data-testid="panggil-daftar"
        >
          <li>
            <label
              class="flex min-h-11 cursor-pointer items-center gap-3 rounded-card px-2 text-sm font-medium hover:bg-canvas"
            >
              <input
                v-model="everyone"
                type="checkbox"
                class="size-5 shrink-0 accent-mark"
                @change="sent = ''"
              />
              Semua anggota divisi
            </label>
          </li>
          <li v-for="p in shown" :key="p.id">
            <label
              class="flex min-h-11 items-center gap-3 rounded-card px-2"
              :class="everyone ? 'cursor-not-allowed text-ink-muted' : 'cursor-pointer hover:bg-canvas'"
            >
              <input
                type="checkbox"
                class="size-5 shrink-0 accent-mark disabled:cursor-not-allowed"
                :checked="everyone || picked.includes(p.id)"
                :disabled="everyone"
                @change="toggle(p.id)"
              />
              <UserAvatar :user-id="p.id" :name="p.name" :avatar-id="p.avatar_id" size="sm" decorative />
              <span class="min-w-0 flex-1 truncate">{{ p.name }}</span>
              <span class="shrink-0 text-sm text-ink-muted">{{ roleLabel(p.role) }}</span>
            </label>
          </li>
          <li v-if="!shown.length" class="px-2 py-3 text-sm text-ink-muted">Tidak ada nama yang cocok.</li>
        </ul>

        <div class="shrink-0 space-y-2 border-t border-line px-3 py-2">
          <ul
            v-if="!everyone && pickedPeople.length"
            ref="chipRow"
            aria-label="Orang dipilih"
            class="flex min-w-0 flex-nowrap gap-1 overflow-hidden"
          >
            <li
              v-for="(p, i) in chips"
              :key="p.id"
              class="inline-flex min-w-0 shrink-0 items-center rounded-card border border-line bg-canvas pl-2"
            >
              <span class="max-w-28 truncate text-sm">{{ p.name }}</span>
              <button
                type="button"
                data-chip
                class="inline-flex size-11 shrink-0 items-center justify-center rounded-card text-ink-muted hover:bg-surface hover:text-ink"
                :class="focusRing"
                :aria-label="`Batal pilih ${p.name}`"
                @click="unpick(p, i)"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  class="size-4"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.75"
                  stroke-linecap="round"
                >
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </li>
            <li
              v-if="rest.length"
              class="inline-flex min-h-11 shrink-0 items-center rounded-card border border-line px-2 text-sm font-medium"
              :title="rest.map((p) => p.name).join(', ')"
            >
              <span aria-hidden="true">+{{ rest.length }}</span>
              <span class="sr-only"
                >dan {{ rest.length }} lagi: {{ rest.map((p) => p.name).join(', ') }}</span
              >
            </li>
          </ul>

          <div>
            <div class="flex items-baseline justify-between gap-2">
              <label :for="`${uid}-pesan`" class="text-sm font-medium">Pesan (opsional)</label>
              <span :id="`${uid}-sisa`" class="text-xs text-ink-muted">
                {{ message.length }}/{{ MAX_CALL_MESSAGE }}
              </span>
            </div>
            <!-- field-sizing: tinggi mengikuti isi, mulai dua baris dan berhenti di max-h-32. 16 px di ponsel supaya
                 Safari iOS tidak memperbesar halaman saat kolom difokus. -->
            <textarea
              :id="`${uid}-pesan`"
              ref="messageInput"
              v-model="message"
              rows="2"
              :maxlength="MAX_CALL_MESSAGE"
              :aria-describedby="`${uid}-sisa`"
              class="mt-1 block max-h-32 min-h-[calc(2lh+1rem+2px)] w-full min-w-0 [field-sizing:content] rounded-card border border-line bg-surface px-3 py-2 text-base sm:text-sm"
            />
          </div>

          <!-- Konfirmasi dan galat (termasuk batas 429) tepat di atas tombol. Wadah status selalu ada supaya isinya
               dibacakan pembaca layar saat muncul. -->
          <div>
            <div role="status">
              <p v-if="sent" class="mb-2 text-sm text-progress-fg">{{ sent }}</p>
            </div>
            <p v-if="sendError" role="alert" class="mb-2 rounded-card bg-danger-bg p-2 text-sm text-danger">
              {{ sendError }}
            </p>

            <button
              type="submit"
              :disabled="!ready || busy"
              class="inline-flex min-h-11 w-full items-center justify-center rounded-card bg-accent px-4 font-medium text-on-accent hover:bg-accent-hover active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60"
              :class="focusRing"
            >
              {{ busy ? 'Mengirim...' : count ? `Panggil ${count} orang` : 'Panggil' }}
            </button>
          </div>
        </div>
      </form>
    </div>
  </section>
</template>
