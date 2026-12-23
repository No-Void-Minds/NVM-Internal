<script setup lang="ts">
// Lonceng notifikasi (revisi 64, docs/notifikasi.md bagian 8). Jumlah belum dibaca datang lewat /api/tasks/ws hanya
// ke penerimanya; isi daftar selalu diambil lewat REST, jadi server tetap satu-satunya sumber.
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import LoadingSkeleton from './LoadingSkeleton.vue'
import BaseDialog from './BaseDialog.vue'
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type NotificationItem,
} from '../api/notifications'
import { ApiError } from '../api/client'
import { rejectTaskRequest } from '../api/tasks'
import { accessKindLabel, approveAccess, approveBorrow, rejectAccess, rejectBorrow } from '../api/akses'
import { untilShort } from '../utils/akses'
import { unreadNotifications, useTaskLive } from '../utils/taskLive'
import { formatDateTime } from '../utils/format'
import { usePhone } from '../composables/usePhone'

const route = useRoute()
const router = useRouter()

const phone = usePhone()
const open = ref(false)
const items = ref<NotificationItem[]>([])
const next = ref<number | null>(null)
const loading = ref(false)
const loadingMore = ref(false)
const error = ref('')
const actionError = ref('')
const toggle = ref<HTMLButtonElement | null>(null)
const panel = ref<HTMLElement | null>(null)

const unread = computed(() => unreadNotifications.value ?? 0)
const badge = computed(() => (unread.value > 99 ? '99+' : String(unread.value)))
const label = computed(() =>
  unread.value > 0 ? `Notifikasi, ${unread.value} belum dibaca` : 'Notifikasi, tidak ada yang belum dibaca',
)

function message(e: unknown): string {
  return e instanceof ApiError ? e.message : 'Notifikasi tidak bisa dimuat. Coba lagi.'
}

// Jumlah awal dan setiap sambung ulang: pesan lonceng selama koneksi putus tidak dikirim ulang server.
async function refreshCount() {
  try {
    unreadNotifications.value = (await listNotifications(undefined, 1)).unread
  } catch {
    // Badge tetap menunjukkan nilai terakhir; galat ditampilkan saat panel dibuka.
  }
}

useTaskLive(() => {}, refreshCount)
refreshCount()

async function load() {
  loading.value = true
  error.value = ''
  try {
    const page = await listNotifications()
    items.value = page.items
    next.value = page.next_before
    unreadNotifications.value = page.unread
  } catch (e) {
    error.value = message(e)
  } finally {
    loading.value = false
  }
}

async function loadMore() {
  if (next.value === null) return
  loadingMore.value = true
  actionError.value = ''
  try {
    const page = await listNotifications(next.value)
    items.value.push(...page.items)
    next.value = page.next_before
  } catch (e) {
    actionError.value = message(e)
  } finally {
    loadingMore.value = false
  }
}

// Panel terbuka dan jumlah bertambah: ada notifikasi baru, jadi daftar dimuat ulang dari atas. Jumlah yang turun
// (dibaca di sini atau di tab lain) tidak memuat ulang, supaya halaman yang sudah dimuat bertahap tidak terpotong.
watch(unreadNotifications, (now, before) => {
  if (open.value && !loading.value && now !== null && before !== null && now > before) load()
})

async function toggleOpen() {
  open.value = !open.value
  if (open.value) {
    await load()
    await nextTick()
    panel.value?.querySelector<HTMLElement>('h2')?.focus()
  }
}

function close(returnFocus: boolean) {
  if (!open.value) return
  open.value = false
  if (returnFocus) toggle.value?.focus()
}

// Panel tertutup bila focus pindah ke elemen lain di luar (Tab) atau ada klik di luar. relatedTarget null berarti
// focus jatuh ke body karena tombol yang diklik hilang (Coba lagi, tandai dibaca), jadi panel tetap terbuka.
const root = ref<HTMLElement | null>(null)
function onFocusOut(e: FocusEvent) {
  const next = e.relatedTarget as Node | null
  if (next && !root.value?.contains(next)) close(false)
}
function onPointerDown(e: PointerEvent) {
  if (!root.value?.contains(e.target as Node)) close(false)
}
watch(open, (v) => {
  if (v) document.addEventListener('pointerdown', onPointerDown)
  else document.removeEventListener('pointerdown', onPointerDown)
})
onBeforeUnmount(() => document.removeEventListener('pointerdown', onPointerDown))

async function retry() {
  await load()
  keepFocus()
}

watch(
  () => route.fullPath,
  () => close(false),
)

// Tombol yang diklik hilang begitu item terbaca. Focus dipindah dulu ke tombol buka item itu (atau judul panel untuk task
// terhapus), karena focus yang jatuh ke body dianggap keluar dari panel dan menutupnya.
function keepFocus(from?: Event) {
  const li = (from?.currentTarget as HTMLElement | undefined)?.closest('li')
  const target =
    li?.querySelector<HTMLElement>('button:not([aria-label])') ?? panel.value?.querySelector('h2')
  target?.focus()
}

async function markRead(n: NotificationItem, from?: Event) {
  if (n.read) return
  actionError.value = ''
  try {
    await markNotificationRead(n.id)
    if (from) keepFocus(from)
    n.read = true
  } catch (e) {
    actionError.value = message(e)
  }
}

async function openTask(n: NotificationItem) {
  await markRead(n)
  close(false)
  // Revisi 68 P4: penyetuju PIC pinjaman belum bisa membuka task-nya, jadi permintaannya dibuka di halaman Akses.
  if (n.mention) {
    // Revisi 81: papan dibuka langsung di kartu dan komentar yang menyebut.
    const m = n.mention
    router.push({
      name: 'whiteboard-board',
      params: { id: m.board_id },
      query: { kartu: m.card_id, komentar: m.comment_id },
    })
  } else if (n.access || n.kind === 'borrow_request') router.push('/akses')
  else router.push({ name: 'task-detail', params: { id: n.task_id } })
}

// Item yang tidak bisa dibuka: task terhapus atau task divisi lain yang tidak lagi terlihat.
function inert(n: NotificationItem): boolean {
  if (n.kind === 'borrow_request') return false
  // Revisi 69: panggilan tidak membuka halaman apa pun; dibaca lewat tombol Tandai dibaca.
  if (n.kind === 'panggilan') return true
  if (n.mention) return n.mention.hidden || n.mention.gone
  return !n.access && (n.task_deleted || n.task_hidden)
}

function heading(n: NotificationItem): string {
  if (n.kind === 'panggilan') return `Kamu dipanggil ${n.actor_name ?? 'anggota tim'}`
  if (n.access) return `Akses ${accessKindLabel[n.access.kind]} ${n.access.division.name}`
  if (n.mention) return n.mention.hidden ? 'Papan divisi lain' : `Papan ${n.mention.board_title}`
  return n.task_hidden ? 'Task divisi lain' : `${n.task_id} ${n.task_title}`
}

// Revisi 68: Setujui izin lihat langsung dari lonceng, seperti Tolak permintaan task di revisi 64.
// Revisi 68 P4: PIC pinjaman juga. approving menyimpan id notifikasi, karena id izin dan id pinjaman bisa sama.
const approving = ref(0)
async function approve(n: NotificationItem) {
  const target = n.access ?? n.borrow
  if (!target) return
  actionError.value = ''
  approving.value = n.id
  try {
    await (n.access ? approveAccess(target.id) : approveBorrow(target.id))
    target.status = 'approved'
    target.can_decide = false
    await markRead(n)
    panel.value?.querySelector<HTMLElement>('h2')?.focus()
  } catch (e) {
    actionError.value = message(e)
  } finally {
    approving.value = 0
  }
}

async function markAll() {
  actionError.value = ''
  try {
    await markAllNotificationsRead()
    keepFocus()
    for (const n of items.value) n.read = true
  } catch (e) {
    actionError.value = message(e)
  }
}

// Revisi 64 N2: Tolak langsung dari lonceng. Dialognya bagian dari root lonceng di DOM (tampil di top layer lewat
// showModal), jadi focus dan klik di dalamnya tidak dianggap keluar dari panel.
const rejecting = ref<NotificationItem | null>(null)
const rejectReason = ref('')
const rejectError = ref('')
const rejectBusy = ref(false)
function startReject(n: NotificationItem) {
  rejecting.value = n
  rejectReason.value = ''
  rejectError.value = ''
}
async function submitReject() {
  const n = rejecting.value
  if (!n?.request && !n?.access && !n?.borrow) return
  const reason = rejectReason.value.trim()
  if (!reason) {
    rejectError.value = 'Tulis alasan penolakan.'
    return
  }
  rejectBusy.value = true
  try {
    if (n.access) {
      await rejectAccess(n.access.id, reason)
      n.access.status = 'rejected'
      n.access.can_decide = false
    } else if (n.borrow) {
      await rejectBorrow(n.borrow.id, reason)
      n.borrow.status = 'rejected'
      n.borrow.can_decide = false
    } else if (n.request) {
      await rejectTaskRequest(n.task_id, n.request.id, reason)
      n.request.status = 'rejected'
      n.request.can_resolve = false
    }
    rejecting.value = null
    await markRead(n)
    panel.value?.querySelector<HTMLElement>('h2')?.focus()
  } catch (e) {
    rejectError.value = message(e)
  } finally {
    rejectBusy.value = false
  }
}

// Escape di dalam dialog Tolak hanya menutup dialognya.
function onEscape(e: KeyboardEvent) {
  if ((e.target as HTMLElement | null)?.closest('dialog')) return
  close(true)
}

const requestState: Record<string, string> = {
  done: 'Sudah ditindaklanjuti.',
  rejected: 'Sudah ditolak.',
  closed: 'Ditutup karena task Completed.',
}

const accessDone: Record<string, string> = {
  approved: 'Sudah disetujui.',
  rejected: 'Sudah ditolak.',
  cancelled: 'Dibatalkan peminta.',
  revoked: 'Sudah dicabut.',
  void: 'Gugur karena peminta pindah divisi.',
}

const borrowDone: Record<string, string> = {
  approved: 'Sudah disetujui.',
  rejected: 'Sudah ditolak.',
  withdrawn: 'Ditarik pembuat task.',
}

function requestLine(n: NotificationItem): string {
  const m = n.mention
  if (m) {
    if (m.hidden) return ''
    return m.gone ? 'Komentar, kartu, atau papannya sudah dihapus.' : `"${m.excerpt}"`
  }
  const b = n.borrow
  if (b) {
    if (n.kind === 'borrow_rejected') return b.reject_note ? `Alasan penolakan: ${b.reject_note}` : ''
    if (n.kind === 'borrow_request' && b.status !== 'pending') return borrowDone[b.status] ?? ''
    return ''
  }
  const a = n.access
  if (a) {
    if (n.kind === 'access_rejected') return a.reject_note ? `Alasan penolakan: ${a.reject_note}` : ''
    if (n.kind === 'access_request' && a.status !== 'pending') return accessDone[a.status] ?? ''
    return ''
  }
  const r = n.request
  if (!r) return ''
  if (n.kind === 'request_rejected') return r.resolve_note ? `Alasan penolakan: ${r.resolve_note}` : ''
  if (n.kind === 'request_check' || n.kind === 'request_delete') {
    return `Alasan: ${r.reason}${r.status === 'open' ? '' : ` ${requestState[r.status] ?? ''}`}`
  }
  return ''
}

function describe(n: NotificationItem): string {
  if (n.kind === 'panggilan') return n.call_message || 'Tanpa pesan.'
  const who = n.actor_name ?? 'Sistem'
  if (n.mention) {
    return n.mention.hidden
      ? 'Papan ini tidak lagi bisa kamu lihat.'
      : `${n.actor_name ?? 'Anggota tim'} menyebutmu di komentar.`
  }
  if (n.task_hidden && !n.access) return 'Task ini di divisi lain dan tidak lagi bisa kamu lihat.'
  const a = n.access
  if (a) {
    const what = `${accessKindLabel[a.kind]} ${a.division.name}`
    const until = untilShort(a.until)
    switch (n.kind) {
      case 'access_request':
        return `${who} minta melihat ${accessKindLabel[a.kind]} timmu sampai ${until}.`
      case 'access_approved':
        return `Kamu bisa melihat ${what} sampai ${until}.`
      case 'access_rejected':
        return `${who} menolak permintaan lihat ${what}.`
      case 'access_revoked':
        return `${who} mencabut akses lihat ${what}.`
      case 'access_expiring':
        return `Akses lihat ${what} berakhir ${until}, 23.59 WIB.`
    }
  }
  const b = n.borrow
  if (b) {
    const where = n.subtask_title ? `sub task "${n.subtask_title}"` : 'task ini'
    switch (n.kind) {
      case 'borrow_request':
        return `${who} dari tim ${b.task_division} meminta ${b.user} menjadi PIC ${where}.`
      case 'borrow_approved':
        return `${who} menyetujui ${b.user} (${b.division.name}) menjadi PIC ${where}.`
      case 'borrow_rejected':
        return `${who} menolak ${b.user} (${b.division.name}) menjadi PIC ${where}.`
    }
  }
  switch (n.kind) {
    case 'pic_task':
      return `${who} menjadikanmu PIC task ini.`
    case 'pic_subtask':
      return n.subtask_title
        ? `${who} menugaskanmu sub task "${n.subtask_title}".`
        : `${who} menugaskanmu sebuah sub task.`
    case 'task_ready':
      return `${who} menandai Ready. Menunggu persetujuan.`
    case 'task_revision':
      return `${who} mengembalikan task untuk revisi.`
    case 'task_completed':
      return `${who} menandai Completed.`
    case 'request_check':
      return `${who} minta task ini dicek.`
    case 'request_delete':
      return `${who} minta task ini dihapus.`
    case 'request_rejected':
      return `${who} menolak permintaanmu.`
    case 'request_done':
      return n.request?.status === 'closed'
        ? 'Permintaanmu ditutup karena task sudah Completed.'
        : `Permintaanmu sudah ditindaklanjuti ${who}.`
    case 'reminder_stale':
      return 'Task ini belum berubah beberapa hari.'
  }
  return ''
}
</script>

<template>
  <div ref="root" class="relative" @focusout="onFocusOut" @keydown.esc="onEscape">
    <button
      ref="toggle"
      type="button"
      data-testid="notif-bell"
      class="relative inline-flex size-11 items-center justify-center rounded-card text-ink-muted hover:bg-canvas hover:text-ink active:bg-canvas aria-expanded:text-ink"
      :aria-label="label"
      :aria-expanded="open"
      aria-controls="panel-notifikasi"
      @click="toggleOpen"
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
        <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0" />
      </svg>
      <span
        v-if="unread > 0"
        aria-hidden="true"
        data-testid="notif-badge"
        class="absolute top-1 right-0.5 min-w-5 rounded-full bg-accent px-1 text-center text-[11px] leading-5 font-semibold text-on-accent"
      >
        {{ badge }}
      </span>
    </button>

    <Transition name="pop">
      <section
        v-if="open"
        id="panel-notifikasi"
        ref="panel"
        aria-labelledby="judul-notifikasi"
        data-testid="notif-panel"
        class="fixed inset-x-0 top-14 bottom-0 z-40 flex flex-col overflow-hidden border-line bg-surface md:absolute md:inset-x-auto md:top-full md:right-0 md:bottom-auto md:mt-2 md:max-h-[min(36rem,calc(100dvh-5rem))] md:w-96 md:rounded-card md:border md:shadow-menu"
      >
        <div class="flex items-center gap-2 border-b border-line px-4 py-1">
          <h2 id="judul-notifikasi" tabindex="-1" class="min-w-0 flex-1 font-semibold outline-none">
            Notifikasi
          </h2>
          <button
            v-if="!phone && items.some((n) => !n.read)"
            type="button"
            class="inline-flex min-h-11 items-center rounded-card px-2 text-sm font-medium text-ink-muted hover:bg-canvas hover:text-ink"
            @click="markAll"
          >
            Tandai semua dibaca
          </button>
          <button
            type="button"
            class="inline-flex size-11 items-center justify-center rounded-card text-ink-muted hover:bg-canvas hover:text-ink"
            aria-label="Tutup notifikasi"
            @click="close(true)"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              class="size-5"
              fill="none"
              stroke="currentColor"
              stroke-width="1.75"
            >
              <path d="M6 6l12 12M18 6L6 18" stroke-linecap="round" />
            </svg>
          </button>
        </div>

        <div class="min-h-0 flex-1 overflow-y-auto">
          <LoadingSkeleton
            v-if="loading && items.length === 0"
            label="Memuat notifikasi"
            :rows="4"
            class="p-3"
          />
          <div v-else-if="error" role="alert" class="space-y-3 p-4">
            <p class="text-sm text-danger">{{ error }}</p>
            <button
              type="button"
              class="inline-flex min-h-11 items-center rounded-card border border-line px-3 text-sm font-medium hover:bg-canvas"
              @click="retry"
            >
              Coba lagi
            </button>
          </div>
          <p v-else-if="items.length === 0" class="p-4 text-sm text-ink-muted">Belum ada notifikasi.</p>
          <ul v-else class="divide-y divide-line" data-testid="notif-list">
            <li
              v-for="n in items"
              :key="n.id"
              class="flex flex-wrap items-start gap-x-1 pr-1"
              :data-read="n.read"
              data-testid="notif-item"
            >
              <component
                :is="inert(n) ? 'div' : 'button'"
                :type="inert(n) ? undefined : 'button'"
                class="flex min-h-11 min-w-0 flex-1 items-start gap-3 px-4 py-3 text-left"
                :class="inert(n) ? '' : 'hover:bg-canvas'"
                @click="inert(n) ? undefined : openTask(n)"
              >
                <span
                  aria-hidden="true"
                  class="mt-1.5 size-2 shrink-0 rounded-full"
                  :class="n.read ? 'bg-transparent' : 'bg-accent'"
                />
                <span class="min-w-0 flex-1">
                  <span v-if="!n.read" class="sr-only">Belum dibaca. </span>
                  <span class="block text-sm break-words" :class="n.read ? '' : 'font-semibold'">
                    {{ heading(n) }}
                  </span>
                  <span class="block text-sm break-words text-ink-muted">
                    {{ n.task_deleted && !n.access ? 'Task sudah dihapus.' : describe(n) }}
                  </span>
                  <span
                    v-if="(n.access || !n.task_deleted) && requestLine(n)"
                    class="block text-sm break-words"
                  >
                    {{ requestLine(n) }}
                  </span>
                  <span class="block text-xs text-ink-muted">{{ formatDateTime(n.created_at) }}</span>
                </span>
              </component>
              <button
                v-if="!n.read"
                type="button"
                class="inline-flex size-11 shrink-0 items-center justify-center rounded-card text-ink-muted hover:bg-canvas hover:text-ink"
                :aria-label="`Tandai dibaca: ${heading(n)}`"
                @click="markRead(n, $event)"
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
                  <path d="M5 12l5 5L20 7" />
                </svg>
              </button>
              <div
                v-if="n.access?.can_decide || n.borrow?.can_decide"
                class="flex w-full flex-wrap gap-2 pb-3 pl-9"
              >
                <button
                  type="button"
                  class="inline-flex min-h-11 items-center rounded-card bg-accent px-3 text-sm font-medium text-on-accent hover:bg-accent-hover disabled:opacity-60"
                  :disabled="approving === n.id"
                  @click="approve(n)"
                >
                  Setujui
                </button>
                <button
                  type="button"
                  class="inline-flex min-h-11 items-center rounded-card border border-line px-3 text-sm font-medium hover:bg-canvas"
                  @click="startReject(n)"
                >
                  Tolak
                </button>
              </div>
              <div v-if="n.request?.can_resolve" class="w-full pb-3 pl-9">
                <button
                  type="button"
                  class="inline-flex min-h-11 items-center rounded-card border border-line px-3 text-sm font-medium hover:bg-canvas"
                  @click="startReject(n)"
                >
                  Tolak permintaan
                </button>
              </div>
            </li>
          </ul>
          <p v-if="actionError" role="alert" class="px-4 py-2 text-sm text-danger">{{ actionError }}</p>
          <div v-if="next !== null && !error" class="p-3">
            <button
              type="button"
              class="inline-flex min-h-11 w-full items-center justify-center rounded-card border border-line text-sm font-medium hover:bg-canvas disabled:opacity-60"
              :disabled="loadingMore"
              @click="loadMore"
            >
              {{ loadingMore ? 'Memuat...' : 'Muat lebih banyak' }}
            </button>
          </div>
        </div>
        <!-- Revisi 65 M5: di ponsel aksi ini di bawah panel, di zona jempol; di pojok atas sulit dijangkau. -->
        <div
          v-if="phone && items.some((n) => !n.read)"
          class="border-t border-line px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
        >
          <button
            type="button"
            class="inline-flex min-h-11 w-full items-center justify-center rounded-card border border-line font-medium hover:bg-canvas"
            @click="markAll"
          >
            Tandai semua dibaca
          </button>
        </div>
      </section>
    </Transition>

    <BaseDialog :open="rejecting !== null" title="Tolak permintaan" sheet @close="rejecting = null">
      <form id="notif-reject-form" novalidate @submit.prevent="submitReject">
        <p v-if="rejectError" role="alert" class="mb-3 rounded-card bg-danger-bg p-3 text-sm text-danger">
          {{ rejectError }}
        </p>
        <p class="mb-3 text-sm break-words">
          <template v-if="rejecting?.access || rejecting?.borrow">{{ describe(rejecting) }}</template>
          <template v-else>
            {{ rejecting?.task_id }} {{ rejecting?.task_title }}.
            {{ rejecting ? requestLine(rejecting) : '' }}
          </template>
        </p>
        <label for="notif-reject-reason" class="block text-sm font-medium">Alasan penolakan</label>
        <textarea
          id="notif-reject-reason"
          v-model="rejectReason"
          rows="4"
          maxlength="500"
          autofocus
          class="mt-1 block w-full rounded-card border border-line bg-surface px-3 py-2"
        />
        <p class="mt-1 text-sm text-ink-muted">
          {{
            rejecting?.access
              ? 'Alasan dikirim ke peminta.'
              : 'Alasan dikirim ke peminta dan tampil di riwayat task.'
          }}
        </p>
      </form>
      <template #footer>
        <button
          type="button"
          class="inline-flex min-h-11 items-center rounded-card border border-line px-4 font-medium hover:bg-canvas"
          @click="rejecting = null"
        >
          Batal
        </button>
        <button
          type="submit"
          form="notif-reject-form"
          class="inline-flex min-h-11 items-center rounded-card bg-accent px-4 font-medium text-on-accent hover:bg-accent-hover disabled:opacity-60"
          :disabled="rejectBusy"
        >
          Tolak permintaan
        </button>
      </template>
    </BaseDialog>
  </div>
</template>
