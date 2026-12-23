<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import PageHeader from '../components/PageHeader.vue'
import TimelineCalendar from '../components/TimelineCalendar.vue'
import TimelineAgenda from '../components/TimelineAgenda.vue'
import TimelineDayPopover from '../components/TimelineDayPopover.vue'
import TimelineEventPanel from '../components/TimelineEventPanel.vue'
import TimelineNotes from '../components/TimelineNotes.vue'
import TimelineMarker from '../components/TimelineMarker.vue'
import BaseDialog from '../components/BaseDialog.vue'
import LoadingSkeleton from '../components/LoadingSkeleton.vue'
import { ApiError } from '../api/client'
import { listPeople, type Person } from '../api/board'
import { listTimelineEvents } from '../api/timeline'
import { listDivisions, type DivisionItem } from '../api/divisions'
import { canSeeDivision, useSessionStore, choosableDivisions } from '../stores/session'
import { accessVersion, guardDivision, lockedDivision } from '../utils/akses'
import AccessLocked from '../components/AccessLocked.vue'
import AccessBanner from '../components/AccessBanner.vue'
import { officeToday } from '../utils/recurrence'
import {
  categories,
  categoryLabel,
  isMonth,
  monthLabel,
  shiftMonth,
  type TimelineCategory,
  type TimelineEvent,
} from '../utils/timeline'

// Timeline (revisi 30): kalender bersama launching, produksi, dan kehadiran, plus Important Notes. Semua peran
// membaca semua divisi; tombol tulis mengikuti server: can_write untuk kartu baru di divisi yang dilihat, can_edit
// per entri (revisi 63 O3).
const route = useRoute()
const router = useRouter()
const session = useSessionStore()
const today = officeToday()
const thisMonth = today.slice(0, 7)

const month = computed(() => (isMonth(route.query.bulan) ? route.query.bulan : thisMonth))
function goMonth(m: string) {
  router.replace({ query: { ...route.query, bulan: m === thisMonth ? undefined : m } })
}

// ?divisi=<id> seperti halaman Aktivitas. Tanpa parameter berarti divisi sendiri; divisi=semua untuk semua divisi.
// Akun tanpa divisi (Admin) melihat semua divisi sebagai bawaan.
const ownDivision = computed(() => session.user?.division_id ?? null)
const divisionFilter = computed<number | undefined>(() => {
  const v = route.query.divisi
  if (v === 'semua') return undefined
  const n = Number(v)
  return Number.isInteger(n) && n > 0 ? n : (ownDivision.value ?? undefined)
})
const allDivisions = computed(() => (ownDivision.value ? 'semua' : ''))
function pickDivision(e: Event) {
  if (!guardDivision(e, 'timeline', divisions.value, String(divisionFilter.value ?? allDivisions.value)))
    return
  const v = (e.target as HTMLSelectElement).value
  router.replace({
    query: { ...route.query, divisi: v === String(ownDivision.value) || v === '' ? undefined : v },
  })
}
// Divisi kartu baru: divisi yang dilihat, atau divisi sendiri saat melihat semua divisi.
const targetDivision = computed(() => divisionFilter.value ?? ownDivision.value ?? undefined)
const divisions = ref<DivisionItem[]>([])
// Daftar divisi hanya pelengkap filter; kalau gagal, kalender tetap tampil.
listDivisions()
  .then((d) => (divisions.value = d))
  .catch(() => (divisions.value = []))

const events = shallowRef<TimelineEvent[]>([])
const canWrite = ref(false)
const state = ref<'loading' | 'error' | 'ok'>('loading')
const loadError = ref('')
// Revisi 68: divisi lain tanpa izin Timeline menampilkan keadaan terkunci, bukan galat.
const locked = ref<{ id: number; name: string } | null>(null)
const shownDivision = computed(() => divisions.value.find((d) => d.id === divisionFilter.value) ?? null)
let abort: AbortController | null = null

async function load() {
  abort?.abort()
  const ctrl = new AbortController()
  abort = ctrl
  state.value = 'loading'
  try {
    const res = await listTimelineEvents(month.value, divisionFilter.value, ctrl.signal)
    events.value = res.events
    canWrite.value = res.can_write
    state.value = 'ok'
    locked.value = null
  } catch (e) {
    if (ctrl.signal.aborted) return
    locked.value = lockedDivision(e)
    canWrite.value = false
    loadError.value =
      e instanceof ApiError ? e.message : 'Jadwal gagal dimuat. Periksa koneksi, lalu coba lagi.'
    state.value = 'error'
  }
}
watch([month, divisionFilter, accessVersion], load, { immediate: true })
onBeforeUnmount(() => abort?.abort())

// Filter kategori: tiga toggle, bawaan semua menyala. Hanya menyaring tampilan grid dan agenda; popover tanggal
// tetap menampilkan semua entri hari itu.
const shown = ref<Record<TimelineCategory, boolean>>({ launching: true, produksi: true, kehadiran: true })
const visible = computed(() => events.value.filter((e) => shown.value[e.category]))
const allHidden = computed(() => categories.every((c) => !shown.value[c]))

// Grid mulai 768 px, agenda di bawahnya. Dipilih lewat matchMedia, bukan CSS saja, supaya hanya satu yang ada di
// DOM: dua daftar tanggal yang sama-sama bisa difokus akan membingungkan pembaca layar.
const wide = ref(true)
let mq: MediaQueryList | null = null
function syncWide() {
  wide.value = !!mq?.matches
}
onMounted(() => {
  mq = window.matchMedia('(min-width: 768px)')
  syncWide()
  mq.addEventListener('change', syncWide)
})
onBeforeUnmount(() => mq?.removeEventListener('change', syncWide))

// Ponsel (revisi 65 M3): divisi dan kategori masuk lembar Filter supaya agenda mulai di layar pertama. Jumlah di
// tombolnya menghitung pilihan yang menyimpang dari bawaan: divisi lain dan kategori yang disembunyikan.
const filterOpen = ref(false)
const filterBtn = ref<HTMLButtonElement | null>(null)
const filterCount = computed(
  () => (route.query.divisi ? 1 : 0) + categories.filter((c) => !shown.value[c]).length,
)
function closeFilter() {
  filterOpen.value = false
  nextTick(() => filterBtn.value?.focus())
}

const calendar = ref<InstanceType<typeof TimelineCalendar> | null>(null)
const agenda = ref<HTMLElement | null>(null)

const popDate = ref<string | null>(null)
const popTrigger = ref<HTMLElement | null>(null)
function openDay(date: string, trigger: HTMLElement) {
  popDate.value = date
  popTrigger.value = trigger
}
function closeDay(returnFocus: boolean) {
  const date = popDate.value
  popDate.value = null
  if (returnFocus && date) focusDate(date)
}

function focusDate(date: string) {
  if (wide.value) return calendar.value?.focusDate(date)
  nextTick(() => agenda.value?.querySelector<HTMLElement>(`[data-date="${date}"]`)?.focus())
}

// Panel form. Sumber fokus diingat supaya Batal atau simpan mengembalikan fokus ke tanggal atau tombol asalnya.
const panelOpen = ref(false)
const panelEvent = ref<TimelineEvent | null>(null)
const panelDate = ref(today)
const panelReturn = ref<string | null>(null)
const createBtn = ref<HTMLButtonElement | null>(null)
const notice = ref('')

const people = ref<Person[] | null>(null)
// Kehadiran hanya untuk anggota divisi kartu itu (divisi kartu lama, atau divisi tujuan kartu baru).
const panelPeople = computed(() => {
  const d = panelEvent.value?.division_id ?? targetDivision.value
  return people.value?.filter((p) => p.division_id === d) ?? null
})
// Revisi 73: kartu di divisi Direksi mendapat pilihan "Tampil di".
const panelDireksi = computed(() => {
  const d = panelEvent.value?.division_id ?? targetDivision.value
  return !!divisions.value.find((x) => x.id === d)?.is_direksi
})
const peopleError = ref('')
async function loadPeople() {
  if (people.value) return
  peopleError.value = ''
  try {
    people.value = (await listPeople()).slice().sort((a, b) => a.name.localeCompare(b.name, 'id'))
  } catch {
    peopleError.value = 'Daftar akun gagal dimuat. Tutup form, lalu buka lagi.'
  }
}

function openPanel(ev: TimelineEvent | null, date: string, returnTo: string | null) {
  popDate.value = null
  panelEvent.value = ev
  panelDate.value = date
  panelReturn.value = returnTo
  notice.value = ''
  panelOpen.value = true
  loadPeople()
}

function closePanel() {
  panelOpen.value = false
  if (panelReturn.value) focusDate(panelReturn.value)
  else nextTick(() => createBtn.value?.focus())
}

async function onSaved(date: string, message: string) {
  notice.value = message
  panelOpen.value = false
  if (date.slice(0, 7) !== month.value) goMonth(date.slice(0, 7))
  else await load()
  focusDate(panelReturn.value ?? date)
}

async function onDeleted() {
  notice.value = 'Entri dihapus.'
  await load()
}

const navBtn =
  'inline-flex min-h-11 items-center justify-center rounded-card border border-line px-3 font-medium hover:bg-canvas md:active:translate-y-px'
</script>

<template>
  <div class="space-y-6">
    <PageHeader title="Timeline" description="Jadwal launching, produksi, dan kehadiran tim." />
    <AccessBanner kind="timeline" :division="shownDivision" />

    <p v-if="notice" role="status" class="rounded-card border border-line bg-surface px-3 py-2 text-sm">
      {{ notice }}
    </p>

    <div class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
      <section aria-labelledby="timeline-month" class="min-w-0 space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h2
            id="timeline-month"
            class="text-2xl font-bold first-letter:uppercase max-md:text-xl"
            aria-live="polite"
          >
            {{ monthLabel(month) }}
          </h2>
          <div class="flex flex-wrap gap-2">
            <button
              type="button"
              :class="[navBtn, 'w-11 px-0']"
              aria-label="Bulan sebelumnya"
              @click="goMonth(shiftMonth(month, -1))"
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
                <path d="M15 6l-6 6 6 6" />
              </svg>
            </button>
            <button type="button" :class="navBtn" :disabled="month === thisMonth" @click="goMonth(thisMonth)">
              Bulan ini
            </button>
            <button
              type="button"
              :class="[navBtn, 'w-11 px-0']"
              aria-label="Bulan berikutnya"
              @click="goMonth(shiftMonth(month, 1))"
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
                <path d="M9 6l6 6-6 6" />
              </svg>
            </button>
            <button
              v-if="!wide"
              ref="filterBtn"
              type="button"
              aria-haspopup="dialog"
              :class="navBtn"
              @click="filterOpen = true"
            >
              {{ filterCount ? `Filter (${filterCount})` : 'Filter' }}
            </button>
          </div>
        </div>

        <!-- Di ponsel divisi dan kategori ada di lembar Filter; di desktop pembungkusnya display: contents, jadi
             keduanya tetap di tempat seperti sebelumnya. -->
        <component
          :is="wide ? 'div' : BaseDialog"
          v-bind="wide ? { class: 'contents' } : { open: filterOpen, title: 'Filter', sheet: true }"
          @close="closeFilter"
        >
          <!-- mb-4 di desktop menggantikan space-y induk, yang tidak sampai ke anak pembungkus display: contents. -->
          <div :class="wide ? 'mb-4' : 'grid gap-2'">
            <label for="timeline-divisi" :class="wide ? 'sr-only' : 'font-medium'">Divisi</label>
            <select
              id="timeline-divisi"
              class="block min-h-11 w-full min-w-0 rounded-card border border-line bg-surface px-3 sm:w-auto"
              :value="divisionFilter ?? allDivisions"
              @change="pickDivision($event)"
            >
              <!-- Revisi 68: tanpa melihat semua divisi, server menjawab divisi sendiri, jadi pilihan ini disembunyikan. -->
              <option v-if="session.user?.sees_all" :value="allDivisions">Semua divisi</option>
              <option
                v-for="d in choosableDivisions(session.user, 'timeline', divisions)"
                :key="d.id"
                :value="d.id"
              >
                {{ d.name }}{{ canSeeDivision(session.user, 'timeline', d.id) ? '' : ' (perlu izin)' }}
              </option>
            </select>
          </div>

          <p v-if="!wide" class="mt-4 mb-2 font-medium">Kategori</p>
          <div
            role="group"
            aria-label="Tampilkan kategori"
            class="flex flex-wrap gap-2"
            :class="wide ? 'mb-4' : ''"
          >
            <button
              v-for="c in categories"
              :key="c"
              type="button"
              :aria-pressed="shown[c]"
              class="inline-flex min-h-11 items-center gap-2 rounded-card border border-line px-3 text-sm font-medium text-ink-muted hover:bg-canvas aria-pressed:border-mark aria-pressed:text-ink"
              @click="shown[c] = !shown[c]"
            >
              <!-- Tanda centang ikut menunjukkan status toggle, supaya tidak hanya bergantung pada warna garis. -->
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                class="size-4"
                :class="shown[c] ? '' : 'invisible'"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="M5 12l5 5 9-10" />
              </svg>
              <TimelineMarker :event="{ category: c, user: { id: 0, name: categoryLabel[c] } }" />
              {{ categoryLabel[c] }}
            </button>
          </div>
          <div v-if="!wide" class="sticky -bottom-4 -mx-5 mt-4 border-t border-line bg-surface px-5 py-3">
            <button type="button" :class="[navBtn, 'w-full']" @click="closeFilter">Selesai</button>
          </div>
        </component>

        <LoadingSkeleton
          v-if="state === 'loading'"
          label="Memuat jadwal..."
          :shape="wide ? 'calendar' : 'rows'"
        />
        <AccessLocked
          v-else-if="state === 'error' && locked"
          kind="timeline"
          :division="locked"
          @back="router.replace({ query: { ...route.query, divisi: undefined } })"
        />
        <div v-else-if="state === 'error'" class="rounded-card bg-danger-bg p-3 text-sm text-danger">
          <p role="alert">{{ loadError }}</p>
          <button
            type="button"
            class="mt-2 inline-flex min-h-11 items-center rounded-card border border-line bg-surface px-4 font-medium text-ink hover:bg-canvas"
            @click="load"
          >
            Muat ulang
          </button>
        </div>
        <p v-else-if="allHidden" class="text-sm text-ink-muted">
          Semua kategori disembunyikan. Nyalakan salah satu di atas.
        </p>
        <p v-else-if="!visible.length" class="text-sm text-ink-muted">Belum ada jadwal di bulan ini.</p>

        <TimelineCalendar
          v-if="wide"
          ref="calendar"
          :month="month"
          :today="today"
          :events="state === 'ok' ? visible : null"
          @open="openDay"
          @month="goMonth"
        />
        <div v-else-if="state === 'ok'" ref="agenda">
          <TimelineAgenda :month="month" :today="today" :events="visible" @open="openDay" />
        </div>
      </section>

      <aside class="min-w-0 space-y-4" aria-label="Kartu dan catatan">
        <!-- Aksi utama Timeline: di ponsel menempel di atas bar bawah seperti Buat task (revisi 65 M1). -->
        <div v-if="canWrite" class="aksi-utama" data-testid="aksi-utama">
          <button
            ref="createBtn"
            type="button"
            class="inline-flex min-h-11 w-full items-center justify-center rounded-card bg-accent px-4 font-medium text-on-accent hover:bg-accent-hover md:active:translate-y-px"
            @click="openPanel(null, today.startsWith(month) ? today : `${month}-01`, null)"
          >
            Buat kartu
          </button>
        </div>
        <p
          v-else-if="state === 'ok' && divisionFilter === undefined && session.user?.modify_all"
          class="text-sm text-ink-muted"
        >
          Pilih satu divisi di filter untuk membuat kartu.
        </p>
        <TimelineNotes v-if="!locked" :division="divisionFilter" />
      </aside>
    </div>

    <TimelineDayPopover
      :date="popDate"
      :trigger="popTrigger"
      :events="events"
      :can-write="canWrite"
      :show-division="divisionFilter === undefined"
      @close="closeDay"
      @add="(d) => openPanel(null, d, d)"
      @edit="(ev) => openPanel(ev, ev.start_date, popDate)"
      @deleted="onDeleted"
    />
    <TimelineEventPanel
      :open="panelOpen"
      :event="panelEvent"
      :date="panelDate"
      :people="panelPeople"
      :people-error="peopleError"
      :division="targetDivision"
      :direksi="panelDireksi"
      @close="closePanel"
      @saved="onSaved"
    />
  </div>
</template>
