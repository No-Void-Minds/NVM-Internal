<script setup lang="ts">
import RecurrenceBadge from '../components/RecurrenceBadge.vue'
import SubtaskPicLine from '../components/SubtaskPicLine.vue'
import PersonChip from '../components/PersonChip.vue'
import LoadingSkeleton from '../components/LoadingSkeleton.vue'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import KeywordSearch from '../components/KeywordSearch.vue'
import MoveDialog from '../components/MoveDialog.vue'
import TaskDetailPanel from '../components/TaskDetailPanel.vue'
import TaskFormPanel from '../components/TaskFormPanel.vue'
import { ApiError } from '../api/client'
import { getArchive, type ArchiveQuery, type ArchiveResult } from '../api/archive'
import { listPeople, type BoardTask, type Person } from '../api/board'
import type { TaskDetail } from '../api/tasks'
import { listLabels, type LabelItem } from '../api/labels'
import { listDivisions, type DivisionItem } from '../api/divisions'
import { listUsers, type UserItem } from '../api/users'
import { canSeeDivision, useSessionStore, choosableDivisions } from '../stores/session'
import { accessVersion, guardDivision, lockedDivision } from '../utils/akses'
import AccessLocked from '../components/AccessLocked.vue'
import AccessBanner from '../components/AccessBanner.vue'
import { hasArchiveFilters, parseArchiveQuery, sortOptions, toArchiveRouteQuery } from '../utils/archiveQuery'
import {
  allDivisionsValue,
  apiDivision,
  normalizeBoardQuery,
  pickDivision,
  sameRouteQuery,
} from '../utils/boardQuery'
import { formatMoment, urgencies, urgencyLabel, type Urgency } from '../utils/task'
import UrgencyLabel from '../components/UrgencyLabel.vue'
import PageHeader from '../components/PageHeader.vue'
import FilterToolbar from '../components/FilterToolbar.vue'
import { filterControl, inlineControl, inlineLabel } from '../utils/ui'
import type { ArchiveSort } from '../api/archive'
import { debounce, useTaskLive } from '../utils/taskLive'
import LiveIndicator from '../components/LiveIndicator.vue'

const route = useRoute()
const router = useRouter()
const session = useSessionStore()
const isManager = computed(() => session.user?.task_role === 'manager')
const isStaff = computed(() => session.user?.task_role === 'staff')
const ownDivision = computed(() => session.user?.division_id ?? null)
const staffUsername = computed(() => (isStaff.value ? (session.user?.username ?? null) : null))

// URL adalah sumber filter, sama seperti papan: bisa di-refresh, dibagikan, dan tombol Back tetap bekerja.
// Revisi 47: Manajer juga punya saklar Task saya; bawaannya Semua task.
const managerScope = computed(() => isManager.value)
const query = computed(() => parseArchiveQuery(route.query, staffUsername.value, managerScope.value))
const filtered = computed(() => hasArchiveFilters(query.value))
// Kata kunci dan urutan tidak dihitung: jumlah ini untuk tombol Filter yang dilipat di ponsel.
const activeFilterCount = computed(
  () =>
    [
      query.value.pic,
      query.value.division,
      query.value.label,
      query.value.urgency,
      query.value.from,
      query.value.to,
    ].filter(Boolean).length,
)
// Di Task saya isinya sudah pasti milik sendiri, jadi filter PIC hanya di Semua task.
const showPicFilter = computed(() => query.value.scope !== 'mine')
const queryKey = computed(() =>
  new URLSearchParams(toArchiveRouteQuery(query.value, managerScope.value)).toString(),
)

// Filter apa pun yang berubah kembali ke halaman 1; hanya tombol halaman yang mengirim nomor halaman.
function setQuery(patch: Partial<ArchiveQuery>) {
  void router.push({
    query: toArchiveRouteQuery(
      normalizeBoardQuery(
        { ...query.value, page: undefined, ...patch },
        staffUsername.value,
        managerScope.value,
      ),
      managerScope.value,
    ),
  })
}

watch(
  () => route.query,
  (q) => {
    const canonical = toArchiveRouteQuery(query.value, managerScope.value)
    if (!sameRouteQuery(canonical, q)) void router.replace({ query: canonical })
  },
  { immediate: true },
)

function selected(e: Event): string {
  return (e.target as HTMLSelectElement | HTMLInputElement).value
}

function clearFilters() {
  setQuery({
    q: undefined,
    pic: undefined,
    division: undefined,
    label: undefined,
    urgency: undefined,
    from: undefined,
    to: undefined,
    series: undefined,
  })
}

const result = ref<ArchiveResult | null>(null)
const loadState = ref<'loading' | 'ready' | 'error'>('loading')
const loadError = ref('')
// Revisi 68: divisi lain tanpa izin Arsip menampilkan keadaan terkunci, bukan galat.
const locked = ref<{ id: number; name: string } | null>(null)
const notice = ref<{ kind: 'success' | 'error'; text: string } | null>(null)

function messageOf(err: unknown): string {
  return err instanceof ApiError ? err.message : 'Terjadi kesalahan yang tidak terduga. Coba lagi.'
}

let controller: AbortController | null = null

async function load(quiet = false) {
  // Permintaan lama dibatalkan saat filter berganti, supaya jawaban yang terlambat tidak menimpa yang baru.
  controller?.abort()
  const c = new AbortController()
  controller = c
  if (!quiet) loadState.value = 'loading'
  try {
    const res = await getArchive(
      { ...query.value, division: apiDivision(query.value.division, ownDivision.value) },
      c.signal,
    )
    result.value = res
    loadState.value = 'ready'
    locked.value = null
    // Halaman yang diminta sudah lewat akhir daftar dan server mengembalikan halaman 1, jadi URL diluruskan.
    if ((query.value.page ?? 1) !== res.page) {
      void router.replace({
        query: toArchiveRouteQuery(
          { ...query.value, page: res.page > 1 ? res.page : undefined },
          managerScope.value,
        ),
      })
    }
  } catch (err) {
    if (c.signal.aborted) return
    if (quiet && result.value && !lockedDivision(err)) {
      notice.value = { kind: 'error', text: messageOf(err) }
      return
    }
    locked.value = lockedDivision(err)
    loadError.value = messageOf(err)
    loadState.value = 'error'
  }
}
watch(queryKey, () => load())
watch(accessVersion, () => load(!!result.value && !locked.value))

// Revisi 47: task yang berubah di tab atau perangkat lain membuat daftar dimuat ulang (digabung 300 ms). Server
// tetap yang menentukan isi halaman ini.
const refetch = debounce(() => void load(true))
useTaskLive(
  (e) => {
    // Revisi 63 O2: perubahan task divisi lain tidak mengubah daftar yang tersaring ke satu divisi.
    const shown = apiDivision(query.value.division, ownDivision.value)
    if (!shown || !e.division_id || e.division_id === shown) refetch.run()
  },
  () => void load(true),
)
onBeforeUnmount(refetch.cancel)

const labels = ref<LabelItem[]>([])
const divisions = ref<DivisionItem[]>([])
const shownDivision = computed(() => {
  const id = apiDivision(query.value.division, ownDivision.value)
  return divisions.value.find((d) => d.id === id) ?? null
})

function pickDivisionFilter(e: Event) {
  const current = String(
    apiDivision(query.value.division, ownDivision.value) ?? allDivisionsValue(ownDivision.value),
  )
  if (guardDivision(e, 'arsip', divisions.value, current))
    setQuery({ division: pickDivision(selected(e), ownDivision.value) })
}
const people = ref<Person[]>([])
const users = ref<UserItem[]>([])

onMounted(async () => {
  void load()
  try {
    const [l, d, p] = await Promise.all([listLabels(), listDivisions(), listPeople()])
    labels.value = l.labels
    divisions.value = d
    people.value = p
    // Daftar akun hanya bisa dibaca pengelola, dan hanya Manajer yang butuh untuk memilih PIC di form.
    if (isManager.value) users.value = await listUsers()
  } catch {
    notice.value = {
      kind: 'error',
      text: 'Pilihan filter gagal dimuat. Muat ulang halaman untuk memakai filter.',
    }
  }
})

const pageCount = computed(() =>
  result.value ? Math.max(1, Math.ceil(result.value.total / result.value.page_size)) : 1,
)
const rangeText = computed(() => {
  const r = result.value
  if (!r || r.total === 0) return ''
  const start = (r.page - 1) * r.page_size + 1
  return `${start} sampai ${start + r.tasks.length - 1} dari ${r.total} task`
})

const resultsHeading = ref<HTMLElement | null>(null)
function goPage(p: number) {
  void router.push({
    query: toArchiveRouteQuery({ ...query.value, page: p > 1 ? p : undefined }, managerScope.value),
  })
  // Fokus ke judul daftar supaya pengguna keyboard dan pembaca layar mulai dari awal halaman baru.
  resultsHeading.value?.focus()
}

function canReopen(t: BoardTask): boolean {
  return t.move_to.includes('on_progress')
}

// Buka kembali lewat MoveDialog yang sama dengan papan: tujuannya satu, jadi sudah terpilih, dan
// dialog menjelaskan bahwa tanggal selesai akan dikosongkan sebelum pengguna menekan tombol.
const moving = ref<BoardTask | null>(null)

async function onMoved(message: string) {
  moving.value = null
  notice.value = { kind: 'success', text: message }
  await load(true)
}

async function onStale(message: string) {
  moving.value = null
  notice.value = { kind: 'error', text: message }
  await load(true)
}

// Muat ulang dari dialog Pindahkan (revisi 47): kartu di dialog diganti versi terbaru, isian dialog tetap.
async function onMoveRefresh(id: string) {
  await load(true)
  const fresh = result.value?.tasks.find((t) => t.id === id)
  if (fresh) moving.value = fresh
  else {
    moving.value = null
    notice.value = { kind: 'error', text: `${id} sudah tidak ada di Arsip dengan filter ini.` }
  }
}

const detailId = ref<string | null>(null)
const formOpen = ref(false)
const editing = ref<TaskDetail | null>(null)

async function onChanged(message: string) {
  notice.value = { kind: 'success', text: message }
  await load(true)
}

function onEdit(t: TaskDetail) {
  editing.value = t
  detailId.value = null
  formOpen.value = true
}

async function onSaved(id: string, message: string, partial: boolean) {
  formOpen.value = false
  notice.value = { kind: partial ? 'error' : 'success', text: message }
  await load(true)
  detailId.value = id
}

const scopeButton =
  'inline-flex min-h-11 items-center px-4 font-medium first:rounded-l-card last:rounded-r-card aria-pressed:bg-accent aria-pressed:text-on-accent aria-pressed:outline aria-pressed:outline-1 aria-pressed:-outline-offset-1 aria-pressed:outline-mark'
const buttonSecondary =
  'inline-flex min-h-11 items-center rounded-card border border-line bg-surface px-4 font-medium hover:bg-canvas md:active:translate-y-px disabled:opacity-60'
</script>

<template>
  <section>
    <PageHeader
      title="Arsip"
      description="Semua task yang sudah Completed, termasuk yang tidak lagi tampil di papan."
    />
    <AccessBanner kind="arsip" :division="shownDivision" />

    <div
      v-if="isStaff || isManager"
      class="mt-4 inline-flex rounded-card border border-line bg-surface"
      role="group"
      aria-label="Lingkup task"
    >
      <button
        type="button"
        :class="scopeButton"
        :aria-pressed="query.scope === 'mine'"
        @click="setQuery({ scope: 'mine', pic: undefined })"
      >
        Task saya
      </button>
      <button
        type="button"
        :class="scopeButton"
        :aria-pressed="query.scope !== 'mine'"
        @click="setQuery({ scope: 'all' })"
      >
        Semua task
      </button>
    </div>

    <FilterToolbar
      label="Filter arsip"
      :active-count="activeFilterCount"
      :can-clear="filtered"
      @clear="clearFilters"
    >
      <template #search>
        <KeywordSearch id="archive-search" :value="query.q" @search="setQuery({ q: $event })" />
      </template>
      <div v-if="showPicFilter" class="min-w-0">
        <label for="archive-pic" class="sr-only">PIC</label>
        <select
          id="archive-pic"
          aria-describedby="archive-pic-hint"
          :class="filterControl"
          :value="query.pic ?? ''"
          @change="setQuery({ pic: selected($event) || undefined })"
        >
          <option value="">Semua orang</option>
          <option v-for="p in people" :key="p.id" :value="p.username">
            {{ p.name }} ({{ p.username === staffUsername ? 'kamu' : p.division_name || 'tanpa divisi' }})
          </option>
        </select>
        <!-- Revisi 15: selalu dibaca pembaca layar; terlihat saat filter PIC dipakai. -->
        <p id="archive-pic-hint" :class="query.pic ? 'mt-1 text-sm text-ink-muted' : 'sr-only'">
          Termasuk task yang sub task-nya dipegang orang ini.
        </p>
      </div>
      <div class="min-w-0">
        <label for="archive-division" class="sr-only">Divisi</label>
        <select
          id="archive-division"
          :class="filterControl"
          :value="apiDivision(query.division, ownDivision) ?? allDivisionsValue(ownDivision)"
          @change="pickDivisionFilter($event)"
        >
          <option :value="allDivisionsValue(ownDivision)">Semua divisi</option>
          <option v-for="d in choosableDivisions(session.user, 'arsip', divisions)" :key="d.id" :value="d.id">
            {{ d.name }}{{ d.is_active ? '' : ' (nonaktif)'
            }}{{ canSeeDivision(session.user, 'arsip', d.id) ? '' : ' (perlu izin)' }}
          </option>
        </select>
      </div>
      <div class="min-w-0">
        <label for="archive-label" class="sr-only">Label</label>
        <select
          id="archive-label"
          :class="filterControl"
          :value="query.label ?? ''"
          @change="setQuery({ label: Number(selected($event)) || undefined })"
        >
          <option value="">Semua label</option>
          <option v-for="l in labels" :key="l.id" :value="l.id">
            {{ l.name }}{{ l.is_active ? '' : ' (nonaktif)' }}
          </option>
        </select>
      </div>
      <div class="min-w-0">
        <label for="archive-urgency" class="sr-only">Urgency</label>
        <select
          id="archive-urgency"
          :class="filterControl"
          :value="query.urgency ?? ''"
          @change="setQuery({ urgency: (selected($event) || undefined) as Urgency | undefined })"
        >
          <option value="">Semua urgency</option>
          <option v-for="u in [...urgencies].reverse()" :key="u" :value="u">{{ urgencyLabel[u] }}</option>
        </select>
      </div>
      <div :class="inlineLabel">
        <label for="archive-from">Selesai dari</label>
        <input
          id="archive-from"
          type="date"
          :class="inlineControl"
          :value="query.from ?? ''"
          :max="query.to"
          @change="setQuery({ from: selected($event) || undefined })"
        />
      </div>
      <div :class="inlineLabel">
        <label for="archive-to">Selesai sampai</label>
        <input
          id="archive-to"
          type="date"
          :class="inlineControl"
          :value="query.to ?? ''"
          :min="query.from"
          @change="setQuery({ to: selected($event) || undefined })"
        />
      </div>
      <div :class="inlineLabel">
        <label for="archive-sort">Urutkan</label>
        <select
          id="archive-sort"
          :class="inlineControl"
          :value="query.sort ?? 'newest'"
          @change="setQuery({ sort: selected($event) as ArchiveSort })"
        >
          <option v-for="s in sortOptions" :key="s.value" :value="s.value">{{ s.label }}</option>
        </select>
      </div>
    </FilterToolbar>

    <div aria-live="polite">
      <Transition name="notice">
        <p
          v-if="notice"
          :key="notice.text"
          :role="notice.kind === 'error' ? 'alert' : 'status'"
          class="mt-4 rounded-card p-3 text-sm"
          :class="
            notice.kind === 'error'
              ? 'bg-danger-bg text-danger'
              : 'border border-line bg-surface text-progress-fg'
          "
        >
          {{ notice.text }}
        </p>
      </Transition>
    </div>

    <h2 ref="resultsHeading" tabindex="-1" class="sr-only">Daftar task selesai</h2>
    <!-- Revisi 19: datang dari "Lihat kemunculan lain" di detail task berulang. -->
    <p v-if="query.series" class="mt-4 flex flex-wrap items-center gap-x-3 text-sm">
      Menampilkan kemunculan yang sudah selesai dari satu task berulang.
      <button
        type="button"
        class="inline-flex min-h-11 items-center font-medium underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark"
        @click="setQuery({ series: undefined })"
      >
        Tampilkan semua task
      </button>
    </p>

    <LoadingSkeleton v-if="loadState === 'loading'" class="mt-6" label="Memuat arsip..." />

    <AccessLocked
      v-else-if="loadState === 'error' && locked"
      kind="arsip"
      :division="locked"
      @back="setQuery({ division: undefined })"
    />

    <div
      v-else-if="loadState === 'error'"
      role="alert"
      class="mt-6 rounded-card bg-danger-bg p-4 text-danger"
    >
      <p class="font-medium">{{ loadError }}</p>
      <div class="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          class="inline-flex min-h-11 items-center rounded-card border border-danger px-4 font-medium"
          @click="load()"
        >
          Muat ulang
        </button>
        <button v-if="filtered" type="button" :class="buttonSecondary" @click="clearFilters">
          Hapus filter
        </button>
      </div>
    </div>

    <template v-else-if="result">
      <div v-if="result.total === 0" class="mt-6 rounded-card border border-line bg-surface p-6 text-center">
        <template v-if="filtered">
          <p>Tidak ada task selesai yang cocok dengan pencarian atau filter ini.</p>
          <button type="button" :class="buttonSecondary" class="mt-3" @click="clearFilters">
            Hapus filter
          </button>
        </template>
        <template v-else-if="query.scope === 'mine'">
          <p>Belum ada task selesai yang kamu pegang atau kamu minta.</p>
          <button type="button" :class="buttonSecondary" class="mt-3" @click="setQuery({ scope: 'all' })">
            Lihat semua task
          </button>
        </template>
        <p v-else>Belum ada task yang selesai.</p>
      </div>

      <div v-else class="@container mt-6">
        <p class="text-sm text-ink-muted">{{ rangeText }}</p>

        <!-- Tabel hanya bila kontainer cukup lebar; di bawah itu kartu, supaya tidak ada gulir horizontal. -->
        <table class="mt-2 hidden w-full border-collapse border border-line bg-surface text-sm @3xl:table">
          <caption class="sr-only">
            Task selesai,
            {{
              rangeText
            }}
          </caption>
          <thead class="border-b border-line text-left text-ink-muted">
            <tr>
              <th scope="col" class="py-2 px-4 font-medium">ID</th>
              <th scope="col" class="py-2 px-4 font-medium">Judul</th>
              <th scope="col" class="py-2 px-4 font-medium">PIC</th>
              <th scope="col" class="py-2 px-4 font-medium">Divisi</th>
              <th scope="col" class="py-2 px-4 font-medium">Urgency</th>
              <th scope="col" class="py-2 px-4 font-medium">Selesai</th>
              <th scope="col" class="py-2"><span class="sr-only">Aksi</span></th>
            </tr>
          </thead>
          <tbody class="divide-y divide-line border-t border-line">
            <tr v-for="t in result.tasks" :key="t.id" class="align-top">
              <td class="py-3 px-4">
                <span class="specimen-tag">{{ t.id }}</span>
              </td>
              <td class="min-w-0 py-1 px-4">
                <button
                  type="button"
                  class="min-h-11 rounded-card text-left font-medium break-words hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark"
                  @click="detailId = t.id"
                >
                  {{ t.title }}
                </button>
                <RecurrenceBadge v-if="t.series_freq" :freq="t.series_freq" class="block pb-2" />
                <div v-if="t.labels.length" class="flex flex-wrap gap-1 pb-2">
                  <span
                    v-for="l in t.labels"
                    :key="l.id"
                    class="rounded-chip px-2 py-0.5"
                    :style="{ backgroundColor: l.color, color: 'var(--color-tag-ink)' }"
                    >{{ l.name }}</span
                  >
                </div>
              </td>
              <td class="py-3 px-4">
                <ul v-if="t.assignees.length" class="flex flex-wrap gap-x-3 gap-y-1">
                  <li v-for="a in t.assignees" :key="a.id">
                    <PersonChip :user-id="a.id" :name="a.name">{{ a.name }}</PersonChip>
                  </li>
                </ul>
                <template v-else>Tanpa PIC</template>
                <SubtaskPicLine :people="t.subtask_pics" class="mt-1" />
              </td>
              <td class="py-3 px-4">{{ t.division.name }}</td>
              <td class="py-3 px-4"><UrgencyLabel :urgency="t.urgency" /></td>
              <td class="py-3 px-4 whitespace-nowrap">
                {{ t.solved_date ? formatMoment(t.solved_date) : '' }}
              </td>
              <td class="py-1 text-right">
                <button v-if="canReopen(t)" type="button" :class="buttonSecondary" @click="moving = t">
                  Buka kembali<span class="sr-only"> {{ t.id }}</span>
                </button>
              </td>
            </tr>
          </tbody>
        </table>

        <ul class="mt-2 space-y-2 @3xl:hidden">
          <li v-for="t in result.tasks" :key="t.id" class="rounded-card border border-line bg-surface p-3">
            <div class="flex flex-wrap items-center gap-2 text-sm">
              <span class="specimen-tag">{{ t.id }}</span>
              <UrgencyLabel :urgency="t.urgency" />
              <RecurrenceBadge v-if="t.series_freq" :freq="t.series_freq" />
            </div>
            <h3 class="font-medium">
              <button
                type="button"
                class="min-h-11 rounded-card text-left break-words focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark"
                @click="detailId = t.id"
              >
                {{ t.title }}
              </button>
            </h3>
            <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
              <dt class="text-ink-muted">PIC</dt>
              <dd>
                <ul v-if="t.assignees.length" class="flex flex-wrap gap-x-3 gap-y-1">
                  <li v-for="a in t.assignees" :key="a.id">
                    <PersonChip :user-id="a.id" :name="a.name">{{ a.name }}</PersonChip>
                  </li>
                </ul>
                <template v-else>Tanpa PIC</template>
                <SubtaskPicLine :people="t.subtask_pics" class="mt-1" />
              </dd>
              <dt class="text-ink-muted">Divisi</dt>
              <dd>{{ t.division.name }}</dd>
              <dt class="text-ink-muted">Selesai</dt>
              <dd>{{ t.solved_date ? formatMoment(t.solved_date) : '' }}</dd>
            </dl>
            <button
              v-if="canReopen(t)"
              type="button"
              :class="buttonSecondary"
              class="mt-2 w-full justify-center"
              @click="moving = t"
            >
              Buka kembali<span class="sr-only"> {{ t.id }}</span>
            </button>
          </li>
        </ul>

        <nav
          v-if="pageCount > 1"
          aria-label="Halaman arsip"
          class="mt-4 flex flex-wrap items-center justify-between gap-3"
        >
          <button
            type="button"
            :class="buttonSecondary"
            :disabled="result.page <= 1"
            @click="goPage(result.page - 1)"
          >
            Sebelumnya
          </button>
          <p class="text-sm text-ink-muted">Halaman {{ result.page }} dari {{ pageCount }}</p>
          <button
            type="button"
            :class="buttonSecondary"
            :disabled="result.page >= pageCount"
            @click="goPage(result.page + 1)"
          >
            Berikutnya
          </button>
        </nav>
      </div>
    </template>

    <LiveIndicator what="Daftar" />
    <MoveDialog
      :task="moving"
      @close="moving = null"
      @moved="onMoved"
      @stale="onStale"
      @refresh="onMoveRefresh"
    />
    <TaskDetailPanel
      :task-id="detailId"
      :labels="labels"
      @close="detailId = null"
      @changed="onChanged"
      @edit="onEdit"
    />
    <TaskFormPanel
      v-if="isManager"
      :open="formOpen"
      :task="editing"
      :users="users"
      :labels="labels"
      @close="formOpen = false"
      @saved="onSaved"
    />
  </section>
</template>
