<script setup lang="ts">
import LoadingSkeleton from '../components/LoadingSkeleton.vue'
import { computed, onMounted, ref, watch } from 'vue'
import BaseDialog from '../components/BaseDialog.vue'
import RowMenu, { type MenuItem } from '../components/RowMenu.vue'
import AiBadge from '../components/AiBadge.vue'
import UserAvatar from '../components/UserAvatar.vue'
import UserFormPanel from '../components/UserFormPanel.vue'
import DeleteDialog from '../components/DeleteDialog.vue'
import PageHeader from '../components/PageHeader.vue'
import FilterToolbar from '../components/FilterToolbar.vue'
import { filterControl } from '../utils/ui'
import { ApiError } from '../api/client'
import { listDivisions, type DivisionItem } from '../api/divisions'
import {
  deleteUser,
  listUsers,
  resetUserPassword,
  setUserActive,
  unlockUser,
  revokeSessions,
  setUserService,
  type ServiceOffInput,
  type UserItem,
  type UserStatus,
} from '../api/users'
import { useSessionStore } from '../stores/session'
import { formatDateTime } from '../utils/format'
import { MIN_PASSWORD_LENGTH } from '../utils/password'
import { isDireksiRole, roleHasDivision, roleLabel, roles, type Role } from '../utils/roles'

const session = useSessionStore()

const users = ref<UserItem[]>([])
const divisions = ref<DivisionItem[]>([])
const loadState = ref<'loading' | 'ready' | 'error'>('loading')
const loadError = ref('')
const notice = ref<{ kind: 'success' | 'error'; text: string } | null>(null)

const search = ref('')
const roleFilter = ref<Role | ''>('')
const divisionFilter = ref<number | 'none' | ''>('')
const statusFilter = ref<UserStatus | ''>('')

const statusLabel: Record<UserStatus, string> = { aktif: 'Aktif', terkunci: 'Terkunci', nonaktif: 'Nonaktif' }
const statusClass: Record<UserStatus, string> = {
  aktif: 'bg-progress-bg text-progress-fg',
  terkunci: 'bg-ready-bg text-ready-fg',
  nonaktif: 'bg-requested-bg text-requested-fg',
}

const filtered = computed(() => {
  const q = search.value.trim().toLowerCase()
  return users.value.filter(
    (u) =>
      (!q || u.name.toLowerCase().includes(q) || u.username.toLowerCase().includes(q)) &&
      (!roleFilter.value || u.role === roleFilter.value) &&
      (divisionFilter.value === '' ||
        u.division_id === divisionFilter.value ||
        (divisionFilter.value === 'none' && u.division_id === null)) &&
      (!statusFilter.value || u.status === statusFilter.value),
  )
})
// O5: kelompok per divisi (urutan dari /divisions: aktif dulu, lalu nama), "Tanpa divisi" untuk Admin di akhir
// (revisi 73: Direksi dan akun layanan punya divisi). Jumlah anggota dihitung dari semua akun, supaya filter terlihat memotong kelompoknya.
type Group = { key: string; name: string; inactive: boolean; users: UserItem[]; total: number }
const groups = computed<Group[]>(() => {
  const byKey = new Map<string, Group>()
  const add = (key: string, name: string, inactive: boolean) => {
    if (!byKey.has(key)) byKey.set(key, { key, name, inactive, users: [], total: 0 })
  }
  for (const d of divisions.value) add(String(d.id), d.name, !d.is_active)
  add('none', 'Tanpa divisi', false)
  for (const u of users.value) {
    const key = u.division_id === null ? 'none' : String(u.division_id)
    add(key, u.division_name || `Divisi #${u.division_id}`, false)
    byKey.get(key)!.total++
  }
  for (const u of filtered.value)
    byKey.get(u.division_id === null ? 'none' : String(u.division_id))!.users.push(u)
  return [...byKey.values()].filter((g) => g.users.length > 0)
})
// Kelompok yang dilipat di ponsel; tidak disimpan, setiap kunjungan mulai terbuka semua.
const folded = ref(new Set<string>())
function toggleGroup(key: string) {
  const next = new Set(folded.value)
  if (!next.delete(key)) next.add(key)
  folded.value = next
}

// Lembar detail akun di bawah 1024px. Aksinya sama dengan menu baris; lembar ditutup dulu supaya dialog aksi
// (atur ulang password, nonaktifkan, hapus) tidak bertumpuk di atasnya.
const detail = ref<UserItem | null>(null)
function runDetail(action: () => void) {
  detail.value = null
  action()
}

function memberCount(g: Group): string {
  return g.users.length === g.total ? `${g.total} anggota` : `${g.users.length} dari ${g.total} anggota`
}

// Kolom cari tidak dihitung: jumlah ini untuk tombol Filter yang dilipat di ponsel.
const activeFilterCount = computed(
  () => [roleFilter.value, divisionFilter.value, statusFilter.value].filter((v) => v !== '').length,
)
const hasFilter = computed(
  () => !!search.value || !!roleFilter.value || divisionFilter.value !== '' || !!statusFilter.value,
)

function clearFilters() {
  search.value = ''
  roleFilter.value = ''
  divisionFilter.value = ''
  statusFilter.value = ''
}

function messageOf(err: unknown): string {
  return err instanceof ApiError ? err.message : 'Terjadi kesalahan yang tidak terduga. Coba lagi.'
}

// quiet dipakai setelah aksi, supaya tabel tidak berkedip ke tampilan memuat.
async function load(quiet = false) {
  if (!quiet) loadState.value = 'loading'
  try {
    const [u, d] = await Promise.all([listUsers(), listDivisions()])
    users.value = u
    divisions.value = d
    loadState.value = 'ready'
  } catch (err) {
    if (quiet) {
      notice.value = { kind: 'error', text: messageOf(err) }
      return
    }
    loadError.value = messageOf(err)
    loadState.value = 'error'
  }
}
onMounted(() => load())

async function afterChange(text: string, changedId: number | null) {
  notice.value = { kind: 'success', text }
  await load(true)
  // Mengubah akun sendiri (nama atau peran) harus langsung terlihat di header dan menu.
  if (changedId === session.user?.id) await session.fetchMe()
}

const panelOpen = ref(false)
const editing = ref<UserItem | null>(null)

function openCreate() {
  editing.value = null
  notice.value = null
  panelOpen.value = true
}
function openEdit(u: UserItem) {
  editing.value = u
  notice.value = null
  panelOpen.value = true
}
async function onSaved(text: string) {
  const changedId = editing.value?.id ?? null
  panelOpen.value = false
  await afterChange(text, changedId)
}

const resetTarget = ref<UserItem | null>(null)
const resetPassword = ref('')
const resetError = ref<string | null>(null)
const resetting = ref(false)

function openReset(u: UserItem) {
  resetTarget.value = u
  resetPassword.value = ''
  resetError.value = null
  notice.value = null
}
async function submitReset() {
  const target = resetTarget.value
  if (!target || resetting.value) return
  if ([...resetPassword.value].length < MIN_PASSWORD_LENGTH) {
    resetError.value = `Password minimal ${MIN_PASSWORD_LENGTH} karakter.`
    return
  }
  resetting.value = true
  try {
    await resetUserPassword(target.id, resetPassword.value)
    resetTarget.value = null
    await afterChange(
      `Password ${target.name} diatur ulang. Berikan password barunya secara langsung.`,
      target.id,
    )
  } catch (err) {
    resetError.value = messageOf(err)
  } finally {
    resetting.value = false
  }
}

const deactivateTarget = ref<UserItem | null>(null)
const deactivating = ref(false)
const deactivateError = ref<string | null>(null)

function openDeactivate(u: UserItem) {
  deactivateTarget.value = u
  deactivateError.value = null
  notice.value = null
}
async function submitDeactivate() {
  const target = deactivateTarget.value
  if (!target || deactivating.value) return
  deactivating.value = true
  try {
    await setUserActive(target.id, false)
    deactivateTarget.value = null
    await afterChange(`${target.name} dinonaktifkan dan sudah keluar dari semua perangkat.`, target.id)
  } catch (err) {
    deactivateError.value = messageOf(err)
  } finally {
    deactivating.value = false
  }
}

const deleteTarget = ref<UserItem | null>(null)

function openDelete(u: UserItem) {
  deleteTarget.value = u
  notice.value = null
}
async function onDeleted() {
  const name = deleteTarget.value?.name ?? ''
  deleteTarget.value = null
  await afterChange(`Akun ${name} dihapus. Riwayatnya tetap ada dengan tanda (dihapus).`, null)
}

async function quickAction(run: () => Promise<void>, text: string, id: number) {
  notice.value = null
  try {
    await run()
    await afterChange(text, id)
  } catch (err) {
    notice.value = { kind: 'error', text: messageOf(err) }
  }
}

// Menu mengikuti can_manage dan can_set_service dari server (aturan level revisi 63). Akun sendiri tidak punya
// menu: nama dan foto lewat Profil, password lewat Ganti password.
function actionsFor(u: UserItem): MenuItem[] {
  const items: MenuItem[] = []
  if (u.can_manage) items.push(...manageItems(u))
  if (u.can_set_service) {
    items.push(
      u.is_service
        ? { label: 'Matikan akun layanan', action: () => openServiceOff(u) }
        : {
            label: 'Jadikan akun layanan (AI)',
            action: () =>
              quickAction(
                () => setServiceAndRefresh(u.id, true),
                `${u.name} sekarang akun layanan: berperan Manajer dan sesinya tidak berakhir sendiri.`,
                u.id,
              ),
          },
    )
  }
  return items
}

function manageItems(u: UserItem): MenuItem[] {
  const items: MenuItem[] = [{ label: 'Ubah', action: () => openEdit(u) }]
  if (u.status !== 'nonaktif') items.push({ label: 'Atur ulang password', action: () => openReset(u) })
  if (u.status === 'terkunci') {
    items.push({
      label: 'Buka kunci',
      action: () => quickAction(() => unlockUser(u.id), `Kunci akun ${u.name} dibuka.`, u.id),
    })
  }
  if (u.status === 'nonaktif') {
    items.push({
      label: 'Aktifkan',
      action: () => quickAction(() => setUserActive(u.id, true), `${u.name} aktif kembali.`, u.id),
    })
  } else {
    items.push({ label: 'Nonaktifkan', danger: true, action: () => openDeactivate(u) })
  }
  if (u.can_delete) items.push({ label: 'Hapus akun', danger: true, action: () => openDelete(u) })
  // Revisi 60: cabut semua sesi, juga untuk akun layanan yang sesinya tidak berakhir sendiri.
  if (u.status !== 'nonaktif') {
    items.push({
      label: 'Cabut semua sesi',
      danger: true,
      action: () =>
        quickAction(() => revokeSessions(u.id), `Semua sesi ${u.name} dicabut. Ia harus masuk lagi.`, u.id),
    })
  }
  return items
}

// Label "AI" di seluruh aplikasi memakai daftar akun layanan dari /auth/me, jadi dimuat ulang sesudah penanda berubah.
async function setServiceAndRefresh(id: number, on: boolean, off?: ServiceOffInput) {
  await setUserService(id, on, off)
  await session.fetchMe()
}

// Mematikan penanda (revisi 63): akun layanan berperan Manajer tanpa divisi, jadi peran dan divisi barunya dipilih
// di sini. Pilihan peran dari assignable_roles server.
const serviceOffTarget = ref<UserItem | null>(null)
const serviceOffRole = ref<Role | ''>('')
const serviceOffDivision = ref<number | null>(null)
const serviceOffError = ref<string | null>(null)
const serviceOffSaving = ref(false)
const offRoles = computed(() => roles.filter((r) => session.user?.assignable_roles.includes(r)))
// Divisi direksi hanya untuk Direksi dan Sekretaris, yang hanya memilih divisi direksi (revisi 73 dan 78).
const activeDivisions = computed(() =>
  divisions.value.filter(
    (d) => d.is_active && d.is_direksi === isDireksiRole(serviceOffRole.value || undefined),
  ),
)

// Jenis divisi mengikuti peran baru, jadi pilihan divisi lama dibuang saat peran berganti.
watch(serviceOffRole, () => {
  serviceOffDivision.value = null
})

function openServiceOff(u: UserItem) {
  serviceOffTarget.value = u
  serviceOffRole.value = ''
  serviceOffDivision.value = null
  serviceOffError.value = null
  notice.value = null
}
async function submitServiceOff() {
  const target = serviceOffTarget.value
  const role = serviceOffRole.value
  if (!target || serviceOffSaving.value) return
  if (!role) {
    serviceOffError.value = 'Pilih peran barunya.'
    return
  }
  const needsDivision = roleHasDivision(role)
  if (needsDivision && serviceOffDivision.value === null) {
    serviceOffError.value = isDireksiRole(role)
      ? 'Pilih divisi direksi untuk Direksi dan Sekretaris.'
      : 'Pilih divisi untuk Manajer, SPV, dan Staf.'
    return
  }
  serviceOffSaving.value = true
  try {
    await setServiceAndRefresh(target.id, false, {
      role,
      division_id: needsDivision ? serviceOffDivision.value : null,
    })
    serviceOffTarget.value = null
    await afterChange(
      `${target.name} bukan akun layanan lagi, sekarang ${roleLabel(role)}. Sesinya kembali dibatasi 9 jam.`,
      target.id,
    )
  } catch (err) {
    serviceOffError.value = messageOf(err)
  } finally {
    serviceOffSaving.value = false
  }
}

const selectClass = 'min-h-11 w-full rounded-card border border-line bg-surface px-3'
const buttonSecondary =
  'inline-flex min-h-11 items-center rounded-card border border-line px-4 font-medium hover:bg-canvas md:active:translate-y-px'
</script>

<template>
  <section>
    <PageHeader title="Pengguna">
      <template v-if="session.user?.assignable_roles.length" #primary>
        <button
          type="button"
          class="inline-flex min-h-11 items-center rounded-card bg-accent px-4 font-medium text-on-accent hover:bg-accent-hover md:active:translate-y-px"
          @click="openCreate"
        >
          Tambah pengguna
        </button>
      </template>
    </PageHeader>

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

    <FilterToolbar
      label="Filter pengguna"
      :active-count="activeFilterCount"
      :can-clear="hasFilter"
      @clear="clearFilters"
    >
      <template #search>
        <label for="user-search" class="sr-only">Cari nama atau username</label>
        <input
          id="user-search"
          v-model="search"
          type="search"
          enterkeyhint="search"
          placeholder="Cari nama atau username"
          :class="selectClass"
        />
      </template>
      <div>
        <label for="filter-role" class="sr-only">Filter peran</label>
        <select id="filter-role" v-model="roleFilter" :class="filterControl">
          <option value="">Semua peran</option>
          <option v-for="r in roles" :key="r" :value="r">{{ roleLabel(r) }}</option>
        </select>
      </div>
      <div>
        <label for="filter-division" class="sr-only">Filter divisi</label>
        <select id="filter-division" v-model="divisionFilter" :class="filterControl">
          <option value="">Semua divisi</option>
          <option v-for="d in divisions" :key="d.id" :value="d.id">{{ d.name }}</option>
          <option value="none">Tanpa divisi</option>
        </select>
      </div>
      <div>
        <label for="filter-status" class="sr-only">Filter status</label>
        <select id="filter-status" v-model="statusFilter" :class="filterControl">
          <option value="">Semua status</option>
          <option value="aktif">Aktif</option>
          <option value="terkunci">Terkunci</option>
          <option value="nonaktif">Nonaktif</option>
        </select>
      </div>
    </FilterToolbar>

    <LoadingSkeleton v-if="loadState === 'loading'" class="mt-6" label="Memuat daftar pengguna..." />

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

    <template v-else>
      <p class="mt-4 text-sm text-ink-muted">
        Menampilkan {{ filtered.length }} dari {{ users.length }} pengguna
      </p>

      <div
        v-if="filtered.length === 0"
        class="mt-3 rounded-card border border-line bg-surface p-6 text-center"
      >
        <p>Tidak ada pengguna yang cocok dengan filter ini.</p>
        <button v-if="hasFilter" type="button" :class="buttonSecondary" class="mt-3" @click="clearFilters">
          Hapus filter
        </button>
      </div>

      <template v-else>
        <!-- Enam kolom baru muat tanpa terpotong mulai sekitar 1024px; di bawah itu tiap akun jadi kartu. -->
        <table class="mt-3 hidden w-full border-collapse border border-line bg-surface text-left lg:table">
          <thead class="border-b border-line text-sm text-ink-muted">
            <tr>
              <th scope="col" class="px-4 py-3 font-medium">Nama</th>
              <th scope="col" class="px-4 py-3 font-medium">Username</th>
              <th scope="col" class="px-4 py-3 font-medium">Peran</th>
              <th scope="col" class="px-4 py-3 font-medium">Status</th>
              <th scope="col" class="px-4 py-3 font-medium">Login terakhir</th>
              <th scope="col" class="px-4 py-3"><span class="sr-only">Aksi</span></th>
            </tr>
          </thead>
          <!-- Kepala kelompok menempel di atas layar saat digulir; halaman digulir di window, jadi top-0. -->
          <tbody v-for="g in groups" :key="g.key" :data-group="g.key">
            <tr>
              <th
                scope="colgroup"
                colspan="6"
                class="sticky top-0 z-10 border-y border-line bg-canvas px-4 py-2 text-left"
                data-testid="user-group-head"
              >
                <span class="font-semibold">{{ g.name }}</span>
                <span v-if="g.inactive" class="text-ink-muted">{{ ' ' }}(nonaktif)</span>
                {{ ' ' }}<span class="ml-1 text-sm font-normal text-ink-muted">{{ memberCount(g) }}</span>
              </th>
            </tr>
            <tr v-for="u in g.users" :key="u.id" class="border-b border-line last:border-b-0">
              <td class="px-4 py-2">
                <span class="flex items-center gap-2">
                  <UserAvatar :user-id="u.id" :name="u.name" :avatar-id="u.avatar_id" size="sm" decorative />
                  {{ u.name }}
                  <AiBadge :user-id="u.id" />
                </span>
              </td>
              <td class="px-4 py-2 text-ink-muted">{{ u.username }}</td>
              <td class="px-4 py-2">{{ roleLabel(u.role) }}</td>
              <td class="px-4 py-2">
                <span class="rounded-chip px-2 py-0.5 text-sm font-medium" :class="statusClass[u.status]">
                  {{ statusLabel[u.status] }}
                </span>
              </td>
              <td class="px-4 py-2 text-ink-muted">
                {{ u.last_login_at ? formatDateTime(u.last_login_at) : 'Belum pernah' }}
              </td>
              <td class="px-2 py-1 text-right">
                <RowMenu v-if="actionsFor(u).length" :items="actionsFor(u)" :label="`Aksi untuk ${u.name}`" />
              </td>
            </tr>
          </tbody>
        </table>

        <!-- Revisi 65 M5: di bawah 1024px satu akun satu baris ringkas (dulu kartu sekitar 137 px, 12 layar untuk 59
             akun); login terakhir dan aksi ada di lembar detail. Kelompok divisi bisa dilipat. -->
        <div class="mt-3 lg:hidden">
          <section v-for="g in groups" :key="g.key" :data-group="g.key" :aria-labelledby="`grup-${g.key}`">
            <h2 :id="`grup-${g.key}`" class="sticky top-0 z-10 bg-canvas" data-testid="user-group-head">
              <button
                type="button"
                class="flex min-h-11 w-full flex-wrap items-baseline gap-x-2 py-2 text-left"
                :aria-expanded="!folded.has(g.key)"
                :aria-controls="`anggota-${g.key}`"
                @click="toggleGroup(g.key)"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  class="size-4 shrink-0 self-center transition-transform motion-reduce:transition-none"
                  :class="folded.has(g.key) ? '-rotate-90' : ''"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <path d="M6 9l6 6 6-6" />
                </svg>
                <span class="font-semibold">{{ g.name }}</span>
                <span v-if="g.inactive" class="text-ink-muted">{{ ' ' }}(nonaktif)</span>
                {{ ' ' }}<span class="text-sm font-normal text-ink-muted">{{ memberCount(g) }}</span>
              </button>
            </h2>
            <ul
              v-show="!folded.has(g.key)"
              :id="`anggota-${g.key}`"
              class="mb-4 divide-y divide-line rounded-card border border-line bg-surface"
            >
              <li
                v-for="u in g.users"
                :key="u.id"
                class="flex items-center gap-1 pr-1"
                data-testid="user-row"
              >
                <button
                  type="button"
                  class="flex min-h-14 min-w-0 flex-1 items-center gap-3 px-3 py-2 text-left hover:bg-canvas"
                  aria-haspopup="dialog"
                  @click="detail = u"
                >
                  <UserAvatar :user-id="u.id" :name="u.name" :avatar-id="u.avatar_id" size="sm" decorative />
                  <span class="min-w-0 flex-1">
                    <span class="block truncate font-medium">{{ u.name }}</span>
                    <span class="block truncate text-sm text-ink-muted">
                      {{ roleLabel(u.role) }} · {{ statusLabel[u.status] }} · {{ u.username }}
                    </span>
                  </span>
                  <AiBadge :user-id="u.id" />
                </button>
                <RowMenu v-if="actionsFor(u).length" :items="actionsFor(u)" :label="`Aksi untuk ${u.name}`" />
              </li>
            </ul>
          </section>
        </div>
      </template>
    </template>

    <BaseDialog :open="detail !== null" :title="detail?.name ?? ''" sheet @close="detail = null">
      <dl v-if="detail" class="space-y-3" data-testid="user-detail">
        <div>
          <dt class="text-sm text-ink-muted">Username</dt>
          <dd class="break-words">{{ detail.username }}</dd>
        </div>
        <div>
          <dt class="text-sm text-ink-muted">Peran dan divisi</dt>
          <dd>{{ roleLabel(detail.role) }}{{ detail.division_name ? `, ${detail.division_name}` : '' }}</dd>
        </div>
        <div>
          <dt class="text-sm text-ink-muted">Status</dt>
          <dd>
            <span class="rounded-chip px-2 py-0.5 text-sm font-medium" :class="statusClass[detail.status]">
              {{ statusLabel[detail.status] }}
            </span>
          </dd>
        </div>
        <div>
          <dt class="text-sm text-ink-muted">Login terakhir</dt>
          <dd>{{ detail.last_login_at ? formatDateTime(detail.last_login_at) : 'Belum pernah' }}</dd>
        </div>
      </dl>
      <div
        v-if="detail && actionsFor(detail).length"
        class="-mx-5 mt-4 flex flex-col gap-2 border-t border-line px-5 pt-4"
      >
        <button
          v-for="a in actionsFor(detail)"
          :key="a.label"
          type="button"
          class="inline-flex min-h-11 items-center rounded-card border px-4 text-left font-medium hover:bg-canvas"
          :class="a.danger ? 'border-danger text-danger' : 'border-line'"
          @click="runDetail(a.action)"
        >
          {{ a.label }}
        </button>
      </div>
    </BaseDialog>

    <UserFormPanel
      :open="panelOpen"
      :user="editing"
      :divisions="divisions"
      @close="panelOpen = false"
      @saved="onSaved"
    />

    <BaseDialog
      sheet
      :open="resetTarget !== null"
      :title="`Atur ulang password ${resetTarget?.name ?? ''}`"
      @close="resetTarget = null"
    >
      <form id="reset-form" class="space-y-3" novalidate @submit.prevent="submitReset">
        <p class="text-sm text-ink-muted">
          Semua sesi akun ini akan berakhir, kuncinya dibuka, dan password ini wajib diganti saat login
          berikutnya.
        </p>
        <p v-if="resetError" role="alert" class="rounded-card bg-danger-bg p-3 text-sm text-danger">
          {{ resetError }}
        </p>
        <div>
          <label for="reset-password" class="block text-sm font-medium">Password sementara</label>
          <input
            id="reset-password"
            v-model="resetPassword"
            type="text"
            autocomplete="off"
            autofocus
            class="mt-1 block min-h-11 w-full rounded-card border border-line bg-surface px-3"
          />
        </div>
      </form>
      <template #footer>
        <button type="button" :class="buttonSecondary" @click="resetTarget = null">Batal</button>
        <button
          type="submit"
          form="reset-form"
          :disabled="resetting"
          class="inline-flex min-h-11 items-center rounded-card bg-accent px-4 font-medium text-on-accent hover:bg-accent-hover md:active:translate-y-px disabled:opacity-60"
        >
          {{ resetting ? 'Menyimpan...' : 'Atur ulang' }}
        </button>
      </template>
    </BaseDialog>

    <BaseDialog
      sheet
      :open="deactivateTarget !== null"
      :title="`Nonaktifkan ${deactivateTarget?.name ?? ''}?`"
      @close="deactivateTarget = null"
    >
      <p>
        {{ deactivateTarget?.name }} akan langsung keluar dari semua perangkat. Task lamanya tetap tercatat.
      </p>
      <p v-if="deactivateError" role="alert" class="mt-3 rounded-card bg-danger-bg p-3 text-sm text-danger">
        {{ deactivateError }}
      </p>
      <template #footer>
        <button type="button" :class="buttonSecondary" @click="deactivateTarget = null">Batal</button>
        <button
          type="button"
          :disabled="deactivating"
          class="inline-flex min-h-11 items-center rounded-card bg-urgent px-4 font-medium text-on-urgent md:active:translate-y-px disabled:opacity-60"
          @click="submitDeactivate"
        >
          {{ deactivating ? 'Memproses...' : 'Nonaktifkan' }}
        </button>
      </template>
    </BaseDialog>

    <DeleteDialog
      :open="deleteTarget !== null"
      noun="akun"
      :name="deleteTarget?.name ?? ''"
      :expected="deleteTarget?.username ?? ''"
      expected-label="username"
      ignore-case
      :run="(confirm) => deleteUser(deleteTarget?.id ?? 0, confirm)"
      @close="deleteTarget = null"
      @done="onDeleted"
    />

    <BaseDialog
      sheet
      :open="serviceOffTarget !== null"
      :title="`Matikan akun layanan ${serviceOffTarget?.name ?? ''}`"
      @close="serviceOffTarget = null"
    >
      <form id="service-off-form" class="space-y-4" novalidate @submit.prevent="submitServiceOff">
        <p class="text-sm text-ink-muted">
          Akun ini kembali menjadi akun biasa dengan sesi 9 jam. Pilih peran dan divisi barunya.
        </p>
        <p v-if="serviceOffError" role="alert" class="rounded-card bg-danger-bg p-3 text-sm text-danger">
          {{ serviceOffError }}
        </p>
        <div>
          <label for="service-off-role" class="block text-sm font-medium">Peran baru</label>
          <select id="service-off-role" v-model="serviceOffRole" :class="[selectClass, 'mt-1']">
            <option value="" disabled>Pilih peran</option>
            <option v-for="r in offRoles" :key="r" :value="r">{{ roleLabel(r) }}</option>
          </select>
        </div>
        <div v-if="serviceOffRole && roleHasDivision(serviceOffRole)">
          <label for="service-off-division" class="block text-sm font-medium">Divisi</label>
          <select id="service-off-division" v-model="serviceOffDivision" :class="[selectClass, 'mt-1']">
            <option :value="null" disabled>Pilih divisi</option>
            <option v-for="d in activeDivisions" :key="d.id" :value="d.id">{{ d.name }}</option>
          </select>
        </div>
      </form>
      <template #footer>
        <button type="button" :class="buttonSecondary" @click="serviceOffTarget = null">Batal</button>
        <button
          type="submit"
          form="service-off-form"
          :disabled="serviceOffSaving"
          class="inline-flex min-h-11 items-center rounded-card bg-accent px-4 font-medium text-on-accent hover:bg-accent-hover md:active:translate-y-px disabled:opacity-60"
        >
          {{ serviceOffSaving ? 'Menyimpan...' : 'Matikan akun layanan' }}
        </button>
      </template>
    </BaseDialog>
  </section>
</template>
