<script setup lang="ts">
// Halaman Akses (revisi 68, docs/akses.md bagian 11): permintaan izin lihat milik sendiri dan yang masuk ke tim.
// Semua hak tombol (can_cancel, can_decide, can_revoke) dari server.
import { computed, onMounted, ref, useId, watch } from 'vue'
import PageHeader from '../components/PageHeader.vue'
import BaseDialog from '../components/BaseDialog.vue'
import LoadingSkeleton from '../components/LoadingSkeleton.vue'
import { ApiError } from '../api/client'
import {
  accessKindLabel,
  approveAccess,
  approveBorrow,
  cancelAccess,
  listAccess,
  rejectAccess,
  rejectBorrow,
  revokeAccess,
  type AccessLists,
  type AccessRequest,
  type AccessState,
  type BorrowState,
  type PicBorrow,
} from '../api/akses'
import { accessVersion, untilShort } from '../utils/akses'
import { formatDateTime } from '../utils/format'

const lists = ref<AccessLists | null>(null)
const state = ref<'loading' | 'ready' | 'error'>('loading')
const loadError = ref('')
const notice = ref<{ kind: 'success' | 'error'; text: string } | null>(null)
const tab = ref<'mine' | 'incoming'>('mine')

async function load() {
  const first = !lists.value
  if (first) state.value = 'loading'
  try {
    lists.value = await listAccess()
    state.value = 'ready'
    // Penyetuju yang tidak pernah meminta, atau yang punya permintaan menunggu keputusannya, langsung melihat Ke timku.
    if (first && lists.value.can_decide && (!lists.value.can_ask || pendingIncoming.value > 0))
      tab.value = 'incoming'
  } catch (err) {
    loadError.value = err instanceof ApiError ? err.message : 'Daftar akses gagal dimuat. Coba lagi.'
    state.value = 'error'
  }
}
onMounted(load)
watch(accessVersion, load)

const rows = computed(() => (tab.value === 'mine' ? lists.value?.mine : lists.value?.incoming) ?? [])
const groups = computed(() => [
  { title: 'Menunggu', items: rows.value.filter((r) => r.state === 'pending') },
  { title: 'Berlaku', items: rows.value.filter((r) => r.state === 'active') },
  { title: 'Riwayat', items: rows.value.filter((r) => r.state !== 'pending' && r.state !== 'active') },
])
// Revisi 68 P4: PIC dari divisi lain. Permintaanku: yang dibuat pengguna ini; Ke timku: yang ia setujui.
const borrows = computed(() =>
  (lists.value?.borrows ?? []).filter((b) => (tab.value === 'mine' ? b.mine : !b.mine || b.can_decide)),
)
const pendingIncoming = computed(
  () =>
    (lists.value?.incoming.filter((r) => r.state === 'pending').length ?? 0) +
    (lists.value?.borrows.filter((b) => b.can_decide).length ?? 0),
)
const borrowLabel: Record<BorrowState, string> = {
  pending: 'Menunggu',
  approved: 'Disetujui',
  rejected: 'Ditolak',
  withdrawn: 'Ditarik',
}
function borrowClass(s: BorrowState): string {
  if (s === 'pending') return 'bg-ready-bg text-ready-fg'
  if (s === 'approved') return 'bg-progress-bg text-progress-fg'
  return 'bg-requested-bg text-requested-fg'
}
function borrowWhere(b: PicBorrow): string {
  return b.subtask_title ? `sub task "${b.subtask_title}" di ${b.task_id}` : b.task_id
}

const stateLabel: Record<AccessState, string> = {
  pending: 'Menunggu',
  active: 'Berlaku',
  expired: 'Habis',
  rejected: 'Ditolak',
  cancelled: 'Dibatalkan',
  revoked: 'Dicabut',
  void: 'Gugur',
}
// Token status yang sama dengan halaman Pengguna, sudah lolos kontras AA di kedua tema.
function stateClass(s: AccessState): string {
  if (s === 'pending') return 'bg-ready-bg text-ready-fg'
  if (s === 'active') return 'bg-progress-bg text-progress-fg'
  return 'bg-requested-bg text-requested-fg'
}

function title(r: AccessRequest): string {
  return tab.value === 'mine' ? r.division.name : `${r.requester.name}, ${r.from_division.name}`
}

const detail = ref<AccessRequest | null>(null)
const busy = ref(false)

async function act(run: () => Promise<void>, done: string) {
  busy.value = true
  notice.value = null
  try {
    await run()
    notice.value = { kind: 'success', text: done }
    detail.value = null
  } catch (err) {
    notice.value = {
      kind: 'error',
      text: err instanceof ApiError ? err.message : 'Aksi gagal. Periksa koneksi, lalu coba lagi.',
    }
  } finally {
    busy.value = false
    await load()
  }
}

const cancel = (r: AccessRequest) =>
  act(() => cancelAccess(r.id), `Permintaan ${accessKindLabel[r.kind]} ${r.division.name} dibatalkan.`)
const approve = (r: AccessRequest) =>
  act(() => approveAccess(r.id), `${r.requester.name} sekarang bisa melihat ${accessKindLabel[r.kind]}.`)

const approveBorrowOf = (b: PicBorrow) =>
  act(() => approveBorrow(b.id), `${b.user.name} sekarang PIC ${borrowWhere(b)}.`)

// Dialog Tolak dipakai bersama izin lihat dan PIC pinjaman.
const rejecting = ref<{ name: string; send: (note: string) => Promise<void>; done: string } | null>(null)
const rejectNote = ref('')
const rejectError = ref('')
const rejectId = useId()
function openReject(r: AccessRequest) {
  startReject({
    name: r.requester.name,
    send: (n) => rejectAccess(r.id, n),
    done: `Permintaan ${r.requester.name} ditolak.`,
  })
}
function openRejectBorrow(b: PicBorrow) {
  startReject({
    name: b.requested_by.name,
    send: (n) => rejectBorrow(b.id, n),
    done: `${b.user.name} tidak jadi PIC ${borrowWhere(b)}.`,
  })
}
function startReject(t: NonNullable<typeof rejecting.value>) {
  rejecting.value = t
  rejectNote.value = ''
  rejectError.value = ''
}
async function submitReject() {
  const r = rejecting.value
  if (!r) return
  if (!rejectNote.value.trim()) {
    rejectError.value = 'Tulis alasan singkat supaya peminta tahu kenapa ditolak.'
    return
  }
  rejecting.value = null
  const note = rejectNote.value.trim()
  await act(() => r.send(note), r.done)
}

const revoking = ref<AccessRequest | null>(null)
async function confirmRevoke() {
  const r = revoking.value
  if (!r) return
  revoking.value = null
  await act(() => revokeAccess(r.id), `Akses ${r.requester.name} ke ${accessKindLabel[r.kind]} dicabut.`)
}

const primary =
  'inline-flex min-h-11 items-center rounded-card bg-accent px-4 font-medium text-on-accent hover:bg-accent-hover md:active:translate-y-px disabled:opacity-60'
const secondary =
  'inline-flex min-h-11 items-center rounded-card border border-line bg-surface px-4 font-medium hover:bg-canvas md:active:translate-y-px disabled:opacity-60'
const danger =
  'inline-flex min-h-11 items-center rounded-card border border-danger bg-surface px-4 font-medium text-danger hover:bg-danger-bg md:active:translate-y-px disabled:opacity-60'
const tabButton =
  'inline-flex min-h-11 items-center gap-2 px-4 font-medium text-ink-muted aria-pressed:bg-canvas aria-pressed:text-ink'
</script>

<template>
  <section>
    <PageHeader
      title="Akses lihat"
      description="Izin melihat Task, Arsip, Aktivitas, Timeline, atau Whiteboard divisi lain. Izin hanya untuk melihat."
    />

    <p
      v-if="notice"
      :role="notice.kind === 'error' ? 'alert' : 'status'"
      class="mt-4 rounded-card px-3 py-2"
      :class="notice.kind === 'error' ? 'bg-danger-bg text-danger' : 'border border-line bg-surface'"
    >
      {{ notice.text }}
    </p>

    <LoadingSkeleton v-if="state === 'loading'" class="mt-6" label="Memuat daftar akses..." />

    <div v-else-if="state === 'error'" role="alert" class="mt-6 rounded-card bg-danger-bg p-4 text-danger">
      <p class="font-medium">{{ loadError }}</p>
      <button
        type="button"
        class="mt-3 inline-flex min-h-11 items-center rounded-card border border-danger px-4 font-medium"
        @click="load"
      >
        Muat ulang
      </button>
    </div>

    <template v-else-if="lists">
      <div
        v-if="lists.can_ask && lists.can_decide"
        class="mt-4 inline-flex overflow-hidden rounded-card border border-line bg-surface"
        role="group"
        aria-label="Daftar akses"
      >
        <button type="button" :class="tabButton" :aria-pressed="tab === 'mine'" @click="tab = 'mine'">
          Permintaanku
        </button>
        <button type="button" :class="tabButton" :aria-pressed="tab === 'incoming'" @click="tab = 'incoming'">
          Ke timku
          <span v-if="pendingIncoming" class="rounded-chip bg-ready-bg px-2 text-sm text-ready-fg">
            {{ pendingIncoming }}<span class="sr-only"> menunggu</span>
          </span>
        </button>
      </div>

      <p
        v-if="rows.length === 0 && borrows.length === 0"
        class="mt-6 rounded-card border border-line bg-surface p-6 text-center"
      >
        <template v-if="tab === 'mine'">
          Belum ada permintaan. Pilih divisi lain di filter Task, Arsip, Aktivitas, atau Timeline untuk
          meminta akses.
        </template>
        <template v-else>Belum ada permintaan akses ke timmu.</template>
      </p>

      <template v-for="g in groups" :key="g.title">
        <section v-if="g.items.length" class="mt-6" :aria-label="g.title">
          <h2 class="font-medium">{{ g.title }}</h2>
          <ul class="mt-2 divide-y divide-line rounded-card border border-line bg-surface">
            <li
              v-for="r in g.items"
              :key="r.id"
              class="flex flex-wrap items-center gap-2 p-2"
              data-testid="akses-row"
            >
              <button
                type="button"
                class="min-h-11 min-w-0 flex-1 rounded-card px-2 py-1 text-left hover:bg-canvas"
                @click="detail = r"
              >
                <span class="block truncate font-medium">{{ title(r) }}</span>
                <span class="block text-sm text-ink-muted">
                  {{ accessKindLabel[r.kind] }}, sampai {{ untilShort(r.until) }}
                </span>
              </button>
              <span class="rounded-chip px-2 py-0.5 text-sm font-medium" :class="stateClass(r.state)">
                {{ stateLabel[r.state] }}
              </span>
              <!-- Ponsel: aksi ada di lembar detail supaya baris tetap ringkas. -->
              <div v-if="r.can_cancel || r.can_decide || r.can_revoke" class="hidden gap-2 md:flex">
                <button
                  v-if="r.can_cancel"
                  type="button"
                  :class="secondary"
                  :disabled="busy"
                  @click="cancel(r)"
                >
                  Batalkan
                </button>
                <button
                  v-if="r.can_decide"
                  type="button"
                  :class="primary"
                  :disabled="busy"
                  @click="approve(r)"
                >
                  Setujui
                </button>
                <button
                  v-if="r.can_decide"
                  type="button"
                  :class="secondary"
                  :disabled="busy"
                  @click="openReject(r)"
                >
                  Tolak
                </button>
                <button
                  v-if="r.can_revoke"
                  type="button"
                  :class="danger"
                  :disabled="busy"
                  @click="revoking = r"
                >
                  Cabut
                </button>
              </div>
            </li>
          </ul>
        </section>
      </template>

      <section v-if="borrows.length" class="mt-6" aria-labelledby="pinjam-judul">
        <h2 id="pinjam-judul" class="font-medium">
          {{ tab === 'mine' ? 'PIC dari divisi lain yang kamu minta' : 'PIC dipinjam tim lain' }}
        </h2>
        <ul class="mt-2 divide-y divide-line rounded-card border border-line bg-surface">
          <li
            v-for="b in borrows"
            :key="b.id"
            class="flex flex-wrap items-center gap-2 p-3"
            data-testid="borrow-row"
          >
            <div class="min-w-0 flex-1">
              <p class="font-medium break-words">
                {{ b.user.name }} ({{ b.division.name }}) untuk {{ borrowWhere(b) }} {{ b.task_title }}
              </p>
              <p class="text-sm text-ink-muted">
                Diminta {{ b.requested_by.name }}, tim {{ b.task_division.name }},
                {{ formatDateTime(b.created_at) }}
                <template v-if="b.reject_note"><br />Alasan ditolak: {{ b.reject_note }}</template>
              </p>
            </div>
            <span class="rounded-chip px-2 py-0.5 text-sm font-medium" :class="borrowClass(b.status)">
              {{ borrowLabel[b.status] }}
            </span>
            <div v-if="b.can_decide" class="flex w-full gap-2 md:w-auto">
              <button type="button" :class="secondary" :disabled="busy" @click="openRejectBorrow(b)">
                Tolak
              </button>
              <button type="button" :class="primary" :disabled="busy" @click="approveBorrowOf(b)">
                Setujui
              </button>
            </div>
          </li>
        </ul>
      </section>
    </template>

    <BaseDialog :open="detail !== null" :title="detail ? title(detail) : ''" sheet @close="detail = null">
      <dl v-if="detail" class="space-y-3" data-testid="akses-detail">
        <div>
          <dt class="text-sm text-ink-muted">Peminta</dt>
          <dd>{{ detail.requester.name }}, {{ detail.from_division.name }}</dd>
        </div>
        <div>
          <dt class="text-sm text-ink-muted">Melihat</dt>
          <dd>{{ accessKindLabel[detail.kind] }} {{ detail.division.name }}</dd>
        </div>
        <div>
          <dt class="text-sm text-ink-muted">Berlaku sampai</dt>
          <dd>{{ untilShort(detail.until) }}, 23.59 WIB</dd>
        </div>
        <div>
          <dt class="text-sm text-ink-muted">Status</dt>
          <dd>
            <span class="rounded-chip px-2 py-0.5 text-sm font-medium" :class="stateClass(detail.state)">
              {{ stateLabel[detail.state] }}
            </span>
          </dd>
        </div>
        <div v-if="detail.note">
          <dt class="text-sm text-ink-muted">Catatan peminta</dt>
          <dd class="break-words whitespace-pre-line">{{ detail.note }}</dd>
        </div>
        <div v-if="detail.decided_by && detail.decided_at">
          <dt class="text-sm text-ink-muted">Diputus</dt>
          <dd>{{ detail.decided_by }}, {{ formatDateTime(detail.decided_at) }}</dd>
        </div>
        <div v-if="detail.reject_note">
          <dt class="text-sm text-ink-muted">Alasan ditolak</dt>
          <dd class="break-words whitespace-pre-line">{{ detail.reject_note }}</dd>
        </div>
        <div v-if="detail.ended_by && detail.ended_at">
          <dt class="text-sm text-ink-muted">Diakhiri</dt>
          <dd>{{ detail.ended_by }}, {{ formatDateTime(detail.ended_at) }}</dd>
        </div>
        <div>
          <dt class="text-sm text-ink-muted">Dikirim</dt>
          <dd>{{ formatDateTime(detail.created_at) }}</dd>
        </div>
      </dl>
      <template #footer>
        <template v-if="detail">
          <button type="button" :class="secondary" @click="detail = null">Tutup</button>
          <button
            v-if="detail.can_cancel"
            type="button"
            :class="secondary"
            :disabled="busy"
            @click="cancel(detail)"
          >
            Batalkan permintaan
          </button>
          <button
            v-if="detail.can_decide"
            type="button"
            :class="secondary"
            :disabled="busy"
            @click="openReject(detail)"
          >
            Tolak
          </button>
          <button
            v-if="detail.can_decide"
            type="button"
            :class="primary"
            :disabled="busy"
            @click="approve(detail)"
          >
            Setujui
          </button>
          <button
            v-if="detail.can_revoke"
            type="button"
            :class="danger"
            :disabled="busy"
            @click="revoking = detail"
          >
            Cabut akses
          </button>
        </template>
      </template>
    </BaseDialog>

    <BaseDialog
      :open="rejecting !== null"
      :title="rejecting ? `Tolak permintaan ${rejecting.name}` : ''"
      sheet
      @close="rejecting = null"
    >
      <form :id="`${rejectId}-form`" class="grid gap-2" novalidate @submit.prevent="submitReject">
        <label :for="`${rejectId}-note`" class="font-medium">Alasan</label>
        <textarea
          :id="`${rejectId}-note`"
          v-model="rejectNote"
          rows="3"
          maxlength="300"
          class="block w-full rounded-card border border-line bg-surface px-3 py-2 text-base"
          :aria-invalid="rejectError ? 'true' : undefined"
          :aria-describedby="rejectError ? `${rejectId}-err` : undefined"
        />
        <p v-if="rejectError" :id="`${rejectId}-err`" role="alert" class="text-sm text-danger">
          {{ rejectError }}
        </p>
      </form>
      <template #footer>
        <button type="button" :class="secondary" @click="rejecting = null">Batal</button>
        <button type="submit" :form="`${rejectId}-form`" :class="primary" :disabled="busy">
          Tolak permintaan
        </button>
      </template>
    </BaseDialog>

    <!-- Konfirmasi pendek tetap di tengah di ponsel, seperti dialog konfirmasi lain (revisi 65). -->
    <BaseDialog :open="revoking !== null" title="Cabut akses?" @close="revoking = null">
      <p v-if="revoking">
        {{ revoking.requester.name }} tidak bisa lagi melihat {{ accessKindLabel[revoking.kind] }}
        {{ revoking.division.name }} mulai sekarang.
      </p>
      <template #footer>
        <button type="button" :class="secondary" @click="revoking = null">Batal</button>
        <button type="button" :class="danger" :disabled="busy" @click="confirmRevoke">Cabut akses</button>
      </template>
    </BaseDialog>
  </section>
</template>
