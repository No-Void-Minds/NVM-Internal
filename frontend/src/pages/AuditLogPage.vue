<script setup lang="ts">
import PersonChip from '../components/PersonChip.vue'
import LoadingSkeleton from '../components/LoadingSkeleton.vue'
import { computed, onMounted, ref, watch } from 'vue'
import UserAvatar from '../components/UserAvatar.vue'
import IdText from '../components/IdText.vue'
import PageHeader from '../components/PageHeader.vue'
import FilterToolbar from '../components/FilterToolbar.vue'
import { filterControl } from '../utils/ui'
import { ApiError } from '../api/client'
import { listAuditLogs, type AuditCategory, type AuditEntry } from '../api/audit'
import { listDivisions, type DivisionItem } from '../api/divisions'
import { listUsers, type UserItem } from '../api/users'
import { describeAudit } from '../utils/auditText'
import { formatDateTime } from '../utils/format'

// Kelompok hari dan jam memakai zona kantor, sama dengan batas hari di backend (officeTZ).
const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' })
const dayLabel = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})
const clock = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta',
  hour: '2-digit',
  minute: '2-digit',
})

const monthLabel = new Intl.DateTimeFormat('id-ID', { month: 'short', year: 'numeric' })

// Enam bulan terakhir cukup untuk pemakaian harian; audit login sendiri hanya disimpan 1 tahun (NFR-RET-03).
const months = (() => {
  const now = new Date()
  return Array.from({ length: 6 }, (_, i) => {
    const start = new Date(now.getFullYear(), now.getMonth() - i, 1)
    const end = new Date(now.getFullYear(), now.getMonth() - i + 1, 1)
    return {
      key: `${start.getFullYear()}-${start.getMonth() + 1}`,
      label: monthLabel.format(start),
      start,
      end,
    }
  })
})()

const categories: { value: AuditCategory; label: string }[] = [
  { value: 'auth', label: 'Masuk dan keamanan' },
  { value: 'account', label: 'Perubahan akun' },
  { value: 'division', label: 'Perubahan divisi' },
  { value: 'label', label: 'Perubahan label' },
  { value: 'task', label: 'Task' },
  { value: 'activity', label: 'Aktivitas' },
  { value: 'timeline', label: 'Timeline' },
  { value: 'whiteboard', label: 'Whiteboard' },
  { value: 'panggilan', label: 'Panggilan' },
]

const monthFilter = ref('')
const userFilter = ref<number | ''>('')
const categoryFilter = ref<AuditCategory | ''>('')
const divisionFilter = ref<number | 'none' | ''>('')
const page = ref(1)

const entries = ref<AuditEntry[]>([])
const hasMore = ref(false)
const users = ref<UserItem[]>([])
const divisions = ref<DivisionItem[]>([])
const loadState = ref<'loading' | 'ready' | 'error'>('loading')
const loadError = ref('')
let requestSeq = 0

const filters = [monthFilter, userFilter, categoryFilter, divisionFilter]
const activeFilterCount = computed(() => filters.filter((f) => f.value !== '').length)
const hasFilter = computed(() => activeFilterCount.value > 0)

const days = computed(() => {
  const out: { key: string; label: string; entries: AuditEntry[] }[] = []
  for (const e of entries.value) {
    const at = new Date(e.occurred_at)
    const key = dayKey.format(at)
    if (out.at(-1)?.key !== key) out.push({ key, label: dayLabel.format(at), entries: [] })
    out.at(-1)!.entries.push(e)
  }
  return out
})

function divisionName(id: number): string {
  return divisions.value.find((d) => d.id === id)?.name ?? `divisi #${id}`
}

function actorName(e: AuditEntry): string {
  if (e.actor) return e.actor.name
  // Login gagal dengan username tak terdaftar tidak punya pelaku; selain itu baris tanpa pelaku dibuat sistem (seed).
  return e.action === 'login_failed' ? 'Tidak dikenal' : 'Sistem'
}

async function load() {
  // Nomor urut mencegah respons filter lama yang datang terlambat menimpa hasil filter terbaru.
  const seq = ++requestSeq
  loadState.value = 'loading'
  const month = months.find((m) => m.key === monthFilter.value)
  try {
    const res = await listAuditLogs({
      page: page.value,
      from: month?.start.toISOString(),
      to: month?.end.toISOString(),
      userId: userFilter.value === '' ? undefined : userFilter.value,
      category: categoryFilter.value || undefined,
      division: divisionFilter.value === '' ? undefined : divisionFilter.value,
    })
    if (seq !== requestSeq) return
    entries.value = res.entries
    hasMore.value = res.has_more
    loadState.value = 'ready'
  } catch (err) {
    if (seq !== requestSeq) return
    loadError.value =
      err instanceof ApiError ? err.message : 'Terjadi kesalahan yang tidak terduga. Coba lagi.'
    loadState.value = 'error'
  }
}

watch(filters, () => {
  page.value = 1
  void load()
})

function goTo(p: number) {
  page.value = p
  void load()
}

function clearFilters() {
  monthFilter.value = ''
  userFilter.value = ''
  categoryFilter.value = ''
  divisionFilter.value = ''
}

onMounted(async () => {
  void load()
  // Daftar pengguna dan divisi hanya pelengkap filter dan teks; kalau gagal, audit log tetap tampil.
  try {
    ;[users.value, divisions.value] = await Promise.all([listUsers(), listDivisions({ withDeleted: true })])
  } catch {
    users.value = []
  }
})

const pagerButton =
  'inline-flex min-h-11 items-center rounded-card border border-line px-4 font-medium hover:bg-canvas md:active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60'
</script>

<template>
  <section>
    <PageHeader
      title="Audit Log"
      description="Catatan siapa melakukan apa, kapan, dan dari alamat IP mana. Hanya bisa dibaca. Filter divisi memakai divisi pelaku saat ini."
    />

    <FilterToolbar
      label="Filter audit log"
      :active-count="activeFilterCount"
      :can-clear="hasFilter"
      @clear="clearFilters"
    >
      <div>
        <label for="audit-month" class="sr-only">Rentang tanggal</label>
        <select id="audit-month" v-model="monthFilter" :class="filterControl">
          <option value="">Semua tanggal</option>
          <option v-for="m in months" :key="m.key" :value="m.key">{{ m.label }}</option>
        </select>
      </div>
      <div>
        <label for="audit-user" class="sr-only">Pengguna</label>
        <select id="audit-user" v-model="userFilter" :class="filterControl">
          <option value="">Semua pengguna</option>
          <option v-for="u in users" :key="u.id" :value="u.id">{{ u.name }}</option>
        </select>
      </div>
      <div>
        <label for="audit-division" class="sr-only">Divisi pelaku</label>
        <select id="audit-division" v-model="divisionFilter" :class="filterControl">
          <option value="">Semua divisi</option>
          <option v-for="d in divisions.filter((x) => !x.deleted)" :key="d.id" :value="d.id">
            {{ d.name }}
          </option>
          <option value="none">Tanpa divisi</option>
        </select>
      </div>
      <div>
        <label for="audit-category" class="sr-only">Jenis aksi</label>
        <select id="audit-category" v-model="categoryFilter" :class="filterControl">
          <option value="">Semua jenis aksi</option>
          <option v-for="c in categories" :key="c.value" :value="c.value">{{ c.label }}</option>
        </select>
      </div>
    </FilterToolbar>

    <LoadingSkeleton v-if="loadState === 'loading'" class="mt-6" label="Memuat audit log..." />

    <div
      v-else-if="loadState === 'error'"
      role="alert"
      class="mt-6 rounded-card bg-danger-bg p-4 text-danger"
    >
      <p class="font-medium">{{ loadError }}</p>
      <button
        type="button"
        class="mt-3 inline-flex min-h-11 items-center rounded-card border border-danger px-4 font-medium"
        @click="load()"
      >
        Muat ulang
      </button>
    </div>

    <div
      v-else-if="entries.length === 0"
      class="mt-6 rounded-card border border-line bg-surface p-6 text-center"
    >
      <p>{{ hasFilter ? 'Tidak ada catatan yang cocok dengan filter ini.' : 'Belum ada catatan.' }}</p>
      <button v-if="hasFilter" type="button" :class="pagerButton" class="mt-3" @click="clearFilters">
        Hapus filter
      </button>
    </div>

    <template v-else>
      <!-- Kalimat aksi butuh ruang lebar; tabel baru dipakai mulai 1024px, di bawahnya tiap catatan jadi kartu. -->
      <table class="mt-4 hidden w-full border-collapse border border-line bg-surface text-left lg:table">
        <thead class="border-b border-line text-sm text-ink-muted">
          <tr>
            <th scope="col" class="px-4 py-3 font-medium whitespace-nowrap">Waktu</th>
            <th scope="col" class="px-4 py-3 font-medium">Pengguna</th>
            <th scope="col" class="px-4 py-3 font-medium">Aksi</th>
            <th scope="col" class="px-4 py-3 font-medium">Alamat IP</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="e in entries" :key="e.id" class="border-b border-line align-top last:border-b-0">
            <td class="px-4 py-3 whitespace-nowrap text-ink-muted">{{ formatDateTime(e.occurred_at) }}</td>
            <td class="px-4 py-3">
              <PersonChip v-if="e.actor" :user-id="Number(e.actor.id)" :name="e.actor.name">
                <UserAvatar
                  :user-id="Number(e.actor.id)"
                  :name="e.actor.name"
                  :avatar-id="e.actor.avatar_id"
                  size="sm"
                  decorative
                />
                {{ e.actor.name }}
              </PersonChip>
              <template v-else>{{ actorName(e) }}</template>
            </td>
            <td class="px-4 py-3"><IdText :text="describeAudit(e, divisionName)" /></td>
            <td class="px-4 py-3 text-ink-muted">{{ e.ip || '-' }}</td>
          </tr>
        </tbody>
      </table>

      <!-- Revisi 65 M5: di bawah 1024px catatan dikelompokkan per hari (zona kantor) dengan baris ringkas jam, pelaku,
           aksi; kartu lama 139 sampai 186 px per entri membuat satu halaman 10 layar. -->
      <div class="mt-4 lg:hidden">
        <section v-for="d in days" :key="d.key" :aria-labelledby="`audit-hari-${d.key}`">
          <h2
            :id="`audit-hari-${d.key}`"
            class="sticky top-0 z-10 bg-canvas py-2 text-sm font-semibold"
            data-testid="audit-day"
          >
            {{ d.label }}
          </h2>
          <ul class="mb-4 divide-y divide-line rounded-card border border-line bg-surface">
            <li v-for="e in d.entries" :key="e.id" class="flex gap-3 px-3 py-2" data-testid="audit-row">
              <time
                :datetime="e.occurred_at"
                class="w-11 shrink-0 pt-0.5 text-sm text-ink-muted tabular-nums"
              >
                {{ clock.format(new Date(e.occurred_at)) }}
              </time>
              <div class="min-w-0 flex-1 text-sm">
                <p class="font-medium">
                  <PersonChip v-if="e.actor" :user-id="Number(e.actor.id)" :name="e.actor.name">
                    {{ e.actor.name }}
                  </PersonChip>
                  <template v-else>{{ actorName(e) }}</template>
                  <span v-if="e.ip" class="font-normal text-ink-muted"> · IP {{ e.ip }}</span>
                </p>
                <p class="break-words"><IdText :text="describeAudit(e, divisionName)" /></p>
              </div>
            </li>
          </ul>
        </section>
      </div>

      <nav aria-label="Halaman audit log" class="mt-4 flex items-center justify-between gap-3">
        <button type="button" :class="pagerButton" :disabled="page === 1" @click="goTo(page - 1)">
          Lebih baru
        </button>
        <span class="text-sm text-ink-muted">Halaman {{ page }}</span>
        <button type="button" :class="pagerButton" :disabled="!hasMore" @click="goTo(page + 1)">
          Lebih lama
        </button>
      </nav>
    </template>
  </section>
</template>
