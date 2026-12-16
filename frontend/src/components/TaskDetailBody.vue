<script setup lang="ts">
import SubtaskRevisionFields from './SubtaskRevisionFields.vue'
import RecurrenceBadge from './RecurrenceBadge.vue'
import { RouterLink } from 'vue-router'
import { describeRule, formatPlain, previewSentence } from '../utils/recurrence'
import LoadingSkeleton from './LoadingSkeleton.vue'
import SubtaskFiles from './SubtaskFiles.vue'
import SubtaskFieldsForm from './SubtaskFieldsForm.vue'
import { uploadAttachment } from '../api/attachments'
import { emptyForm, subtaskDueProblem, type SubtaskForm } from '../utils/subtask'
import { computed, nextTick, ref, watch } from 'vue'
import BaseDialog from './BaseDialog.vue'
import { ApiError } from '../api/client'
import { changedText, useTaskLive } from '../utils/taskLive'
import {
  deleteTask,
  getTask,
  moveTask,
  addSubtask,
  deleteSubtask,
  updateSubtask,
  setSubtaskDone,
  addDeliverableLink,
  removeDeliverableLink,
  setTaskLabels,
  createTaskRequest,
  rejectTaskRequest,
  type TaskDetail,
  type TaskRequest,
  type TaskRequestKind,
  type TaskSubtask,
} from '../api/tasks'
import type { LabelItem } from '../api/labels'
import { useSessionStore } from '../stores/session'
import { formatDateTime } from '../utils/format'
import { describeTaskHistory, historyNote } from '../utils/taskHistory'
import { formatDay, isOverdue, statusClass, statusLabel, type TaskStatus } from '../utils/task'
import AttachmentSection from './AttachmentSection.vue'
import FileDropTarget from './FileDropTarget.vue'
import UrgencyLabel from './UrgencyLabel.vue'
import PersonChip from './PersonChip.vue'
import UserAvatar from './UserAvatar.vue'
import { listPeople, type Person } from '../api/board'
import { readyBlock } from '../utils/subtaskGate'

// wide dipakai halaman penuh /task/:id; tanpa wide isinya satu kolom untuk panel samping.
const props = withDefaults(defineProps<{ taskId: string; labels: LabelItem[]; wide?: boolean }>(), {
  wide: false,
})
const emit = defineEmits<{ close: []; changed: [message: string]; edit: [task: TaskDetail] }>()

// Di panel judul dialog adalah h2, di halaman penuh h1 adalah id task. Tingkat heading mengikuti
// supaya urutannya tidak melompat.
const titleTag = computed(() => (props.wide ? 'h2' : 'h3'))
const sectionTag = computed(() => (props.wide ? 'h3' : 'h4'))
const groupTag = computed(() => (props.wide ? 'h4' : 'h5'))

const session = useSessionStore()
const task = ref<TaskDetail | null>(null)
const loadState = ref<'loading' | 'ready' | 'error'>('loading')
const loadError = ref('')
const actionError = ref<string | null>(null)
const busy = ref(false)
// Riwayat task bisa puluhan baris dan mendorong isi lain jauh ke bawah; yang terbaru saja yang
// ditampilkan sampai pengguna meminta sisanya.
const historyLimit = 3
const historyAll = ref(false)
const historyShown = computed(() =>
  historyAll.value ? (task.value?.history ?? []) : (task.value?.history ?? []).slice(0, historyLimit),
)

// Menyusun sub task di luar form Manajer (revisi 7): PIC task membagi pekerjaan, termasuk ke PIC lain
// di task yang sama. Hak per barisnya datang dari server lewat can_edit.
// Isi form Tambah dan Ubah sub task memakai SubtaskFieldsForm yang sama dengan form Buat task (revisi 16).
const newForm = ref<SubtaskForm>(emptyForm())
// Pilihan PIC awal diisi sekali setelah task termuat, tanpa menimpa pilihan yang sudah diubah pengguna.
let newPicPrimed = false
const addingSub = ref(false)
const addOpen = ref(false)
const addTrigger = ref<HTMLButtonElement | null>(null)
// Revisi 74: tujuan fokus setelah ubah label dan pindah status, karena tombol yang ditekan bisa hilang dari DOM.
const labelsTrigger = ref<HTMLButtonElement | null>(null)
const actionBar = ref<HTMLElement | null>(null)
const editingSub = ref<number | null>(null)
const editForm = ref<SubtaskForm>(emptyForm())
// Tautan hasil diisi langsung di Detail, tanpa masuk mode Ubah, karena itu yang paling sering
// diperbarui: satu sub task bisa berganti tautan hasil beberapa kali sampai disetujui.
const resultLink = ref('')
const resultNote = ref('')
const savingLink = ref(false)
// Sama dengan backend (maxResultNote). Penghitung muncul saat isian mendekati batas.
const maxResultNote = 2000
const noteNearLimit = computed(() => resultNote.value.length >= maxResultNote - 200)
// Calon PIC sub task adalah semua akun aktif, bukan hanya PIC task (revisi 11), jadi daftarnya diambil
// dari /people. Sekali per panel: isinya jarang berubah dan dipakai semua baris sub task.
const people = ref<Person[]>([])
type PicOption = { id: number; name: string }
// Staf, SPV, dan Manajer aktif. Revisi 68 P4: dari semua divisi, yang dari divisi lain ditandai butuh persetujuan;
// akun AI bukan PIC. PIC task di atas, lalu divisi task, lalu divisi lain.
const picOptions = computed<PicOption[]>(() => {
  const picked = new Set((task.value?.assignees ?? []).map((p) => p.id))
  const division = task.value?.division.id
  const rank = (p: Person) => (picked.has(p.id) ? 0 : p.division_id === division ? 1 : 2)
  return people.value
    .filter((p) => !p.is_service)
    .sort((a, b) => rank(a) - rank(b))
    .map((p) => ({
      id: p.id,
      name: p.division_id === division ? p.name : `${p.name} (${p.division_name}, perlu persetujuan)`,
    }))
})
const taskBorrows = computed(() => (task.value?.borrows ?? []).filter((b) => b.subtask_id === null))
function subtaskBorrow(id: number) {
  return task.value?.borrows.find((b) => b.subtask_id === id)
}
// PIC pinjaman yang menunggu tetap terpilih di form, supaya menyimpan tanpa mengganti PIC tidak menariknya.
function currentPic(s: TaskSubtask): number {
  return s.assignees[0]?.id ?? subtaskBorrow(s.id)?.user.id ?? 0
}

// PIC lama yang akunnya sudah nonaktif atau dari divisi lain tidak ada di pilihan, jadi ditampilkan di barisnya sendiri supaya
// mengubah nama sub task tidak memaksa mengganti PIC-nya. Backend tidak memeriksa ulang PIC yang tidak berubah.
function picOptionsFor(s: TaskSubtask): PicOption[] {
  const cur = s.assignees[0]
  if (!cur || picOptions.value.some((p) => p.id === cur.id)) return picOptions.value
  return [{ id: cur.id, name: cur.name }, ...picOptions.value]
}
// Hanya satu sub task terbuka sekaligus: isinya (deskripsi dan berkas) panjang, dan dua kartu terbuka
// berdampingan membuat daftar sulit dibaca.
const openSub = ref<number | null>(null)

// Dideklarasikan di atas karena watch taskId di bawah langsung berjalan (immediate) dan mengisinya.
const editingLabels = ref(false)
const chosenLabels = ref<number[]>([])

// Revisi 47: orang lain mengubah task yang sedang dibuka. Detail tidak dimuat ulang sendiri supaya isian yang
// sedang diketik tidak hilang; penanda dengan tombol Muat ulang yang memberi tahu.
const liveChange = ref<string | null>(null)
useTaskLive((e) => {
  const t = task.value
  if (!t || e.task_id !== props.taskId) return
  if (e.aksi === 'hapus' || e.aksi === 'hilang' || e.version > t.version) liveChange.value = changedText(e)
})

// quiet dipakai setelah unggah atau hapus berkas, supaya panel tidak berkedip ke tampilan memuat.
async function load(quiet = false) {
  if (!props.taskId) return
  if (!quiet) loadState.value = 'loading'
  try {
    task.value = await getTask(props.taskId)
    loadState.value = 'ready'
    liveChange.value = null
    // Sub task paling sering dibuat untuk diri sendiri, jadi itu pilihan awalnya kalau pelaku PIC task.
    if (!newPicPrimed) {
      newPicPrimed = true
      const me = session.user?.id ?? 0
      newForm.value = { ...newForm.value, pic_id: task.value.assignees.some((p) => p.id === me) ? me : 0 }
    }
  } catch (err) {
    // Saat memuat ulang diam-diam, isi yang sudah tampil dipertahankan; galatnya cukup diberitahukan.
    if (quiet && task.value) {
      actionError.value = messageOf(err)
      return
    }
    loadError.value = messageOf(err)
    loadState.value = 'error'
  }
}

watch(
  () => props.taskId,
  (id) => {
    actionError.value = null
    liveChange.value = null
    editingLabels.value = false
    historyAll.value = false
    editingSub.value = null
    newForm.value = emptyForm()
    newPicPrimed = false
    addOpen.value = false
    openSub.value = null
    if (id) {
      void load()
      if (people.value.length === 0) {
        void listPeople()
          .then((rows) => {
            people.value = rows
          })
          // Gagal memuat daftar orang tidak boleh menghalangi detail: pilihan PIC jatuh ke PIC task saja.
          .catch(() => {})
      }
    }
  },
  { immediate: true },
)

function messageOf(err: unknown): string {
  return err instanceof ApiError ? err.message : 'Terjadi kesalahan yang tidak terduga. Coba lagi.'
}

// Semua aksi lewat sini: setelah berhasil detail dimuat ulang; kalau ditolak karena versi basi (409),
// detail juga dimuat ulang supaya pengguna langsung melihat keadaan terbaru. Revisi 74: muat ulang diam-diam (seperti
// tautan Deliverable revisi 72), jadi detail tidak berkedip ke skeleton dan fokus tidak jatuh ke awal halaman.
// reload false untuk hapus: task-nya sudah tidak ada, memuatnya hanya menghasilkan galat 404.
async function run(action: () => Promise<unknown>, success: string, reload = true): Promise<boolean> {
  if (busy.value) return false
  busy.value = true
  actionError.value = null
  try {
    await action()
    emit('changed', success)
    if (reload) await load(true)
    return true
  } catch (err) {
    actionError.value = messageOf(err)
    if (err instanceof ApiError && err.status === 409) await load(true)
    return false
  } finally {
    busy.value = false
  }
}

// Tempel dan seret berkas (revisi 36): setiap bagian lampiran menyerahkan berkasnya ke komponen lampiran di
// dalamnya, jadi antrean, batas ukuran, dan hak akses tetap milik komponen itu. Hanya satu sub task terbuka
// sekaligus, jadi cukup satu acuan untuk Arahan dan satu untuk Hasil.
type FilesHandle = { add: (files: File[]) => void }
const dropTargets: Record<'brief' | 'deliverable' | 'subBrief' | 'subResult', FilesHandle | null> = {
  brief: null,
  deliverable: null,
  subBrief: null,
  subResult: null,
}
function setDropTarget(key: keyof typeof dropTargets, el: unknown) {
  dropTargets[key] = (el as FilesHandle | null) ?? null
}

const briefs = computed(() => task.value?.attachments.filter((a) => a.kind === 'brief') ?? [])
const deliverables = computed(() => task.value?.attachments.filter((a) => a.kind === 'deliverable') ?? [])

function onFilesChanged(message: string) {
  emit('changed', message)
  void load(true)
}

// Tanpa hak mengubah task. PIC sub task mendapat teks sendiri (revisi 17), bukan "hanya bisa melihat".
const noTaskRights = computed(() => {
  const c = task.value?.can
  return !!c && !c.edit && !c.edit_labels && !c.edit_deliverable
})
const subtaskPicOnly = computed(() => noTaskRights.value && !!task.value?.can.subtask_pic)
const readOnly = computed(
  () => noTaskRights.value && !subtaskPicOnly.value && task.value?.can.move_to.length === 0,
)

const moveLabel: Record<string, string> = {
  'requested>on_progress': 'Mulai kerjakan',
  'on_progress>ready': 'Tandai Ready',
  'ready>on_progress': 'Kembalikan untuk revisi',
  'ready>completed': 'Tandai Completed',
  'completed>on_progress': 'Buka kembali',
}

// Perpindahan maju (menuju selesai) jadi tombol utama; mundur (revisi, buka kembali) jadi tombol biasa.
const forward = new Set(['requested>on_progress', 'on_progress>ready', 'ready>completed'])

const readyReason = computed(() => (task.value ? readyBlock(task.value) : null))

const moves = computed(() =>
  (task.value?.can.move_to ?? []).map((to) => {
    const key = `${task.value?.status}>${to}`
    return {
      to,
      label: moveLabel[key] ?? statusLabel[to],
      primary: forward.has(key),
      blocked: to === 'ready' && readyReason.value !== null,
    }
  }),
)

const checking = ref<number | null>(null)
const rowErrors = ref<Record<number, string>>({})
const announce = ref('')

// Revisi 65 M2: di ponsel form tambah sub task menjadi lembar layar penuh (dialog panel bertingkat), karena di tengah
// detail tombol simpannya jauh di bawah dan tertutup keyboard. Desktop tetap form terlipat di tempat.
const addSheet = ref(false)

function openAdd() {
  addSheet.value = window.matchMedia('(max-width: 767.98px)').matches
  addOpen.value = true
  void nextTick(() => document.getElementById('sub-new-title')?.focus())
}

// Batal, Escape, dan simpan berhasil melipat form dan mengembalikan fokus ke tombol pemicunya.
function closeAdd() {
  addOpen.value = false
  void nextTick(() => addTrigger.value?.focus())
}

async function submitNewSubtask() {
  const t = task.value
  const f = newForm.value
  const title = f.title.trim()
  if (!t || !title || addingSub.value) return
  const due = subtaskDueProblem(f.due_date, t.due_date)
  if (due) {
    actionError.value = due
    return
  }
  addingSub.value = true
  actionError.value = null
  try {
    const { id } = await addSubtask(t.id, {
      title,
      description: f.description.trim(),
      reference_url: f.reference_url.trim(),
      deliverable_url: '',
      pic_id: f.pic_id,
      due_date: f.due_date,
    })
    // Lampiran acuan diunggah setelah sub task punya id. Yang gagal tidak membatalkan sub task-nya.
    const failed: string[] = []
    for (const file of f.files) {
      try {
        await uploadAttachment(t.id, 'brief', file, () => {}, id).promise
      } catch (err) {
        failed.push(`${file.name} (${messageOf(err)})`)
      }
    }
    newForm.value = { ...emptyForm(), pic_id: f.pic_id }
    closeAdd()
    announce.value = `Sub task "${title}" ditambahkan.`
    if (failed.length) {
      actionError.value = `Sub task "${title}" ditambahkan, tetapi ${failed.length} berkas gagal diunggah: ${failed.join('; ')}.`
    }
    await load(true)
  } catch (err) {
    actionError.value = messageOf(err)
  } finally {
    addingSub.value = false
  }
}

function startEdit(s: TaskSubtask) {
  editingSub.value = s.id
  editForm.value = {
    ...emptyForm(),
    title: s.title,
    description: s.description,
    reference_url: s.reference_url,
    pic_id: currentPic(s),
    due_date: s.due_date ?? '',
  }
  rowErrors.value = { ...rowErrors.value, [s.id]: '' }
}

// Berkas sub task memakai endpoint lampiran, jadi detailnya dimuat ulang diam-diam seperti aksi lain.
async function onSubtaskFiles(message: string) {
  announce.value = message
  await load(true)
}

// Sub task yang jadi urusan pengguna ini: dikerjakan dia, atau dia yang menugaskannya ke orang lain.
function isMine(s: TaskSubtask): boolean {
  const me = session.user?.id ?? 0
  return s.assignees.some((p) => p.id === me)
}

async function submitEdit(s: TaskSubtask) {
  const t = task.value
  const f = editForm.value
  const title = f.title.trim()
  if (!t || !title) return
  const desc = f.description.trim()
  const acuan = f.reference_url.trim()
  const sameDue = f.due_date === (s.due_date ?? '')
  if (
    title === s.title &&
    desc === s.description &&
    acuan === s.reference_url &&
    sameDue &&
    f.pic_id === currentPic(s)
  ) {
    editingSub.value = null
    return
  }
  // Sama dengan backend: tenggat hanya dicek bila diubah, jadi sub task yang terlanjur melewati tenggat task
  // tetap bisa diganti namanya.
  const due = sameDue ? null : subtaskDueProblem(f.due_date, t.due_date)
  if (due) {
    rowErrors.value = { ...rowErrors.value, [s.id]: due }
    return
  }
  try {
    await updateSubtask(t.id, s.id, {
      title,
      description: desc,
      reference_url: acuan,
      // Tautan hasil punya kotak isian sendiri di Detail; dikirim apa adanya supaya tidak terhapus.
      deliverable_url: s.deliverable_url,
      pic_id: f.pic_id,
      due_date: f.due_date,
    })
    editingSub.value = null
    announce.value = `Sub task "${title}" disimpan.`
    await load(true)
  } catch (err) {
    rowErrors.value = { ...rowErrors.value, [s.id]: messageOf(err) }
  }
}

async function removeSubtask(s: TaskSubtask) {
  const t = task.value
  if (!t) return
  try {
    await deleteSubtask(t.id, s.id)
    announce.value = `Sub task "${s.title}" dihapus.`
    await load(true)
  } catch (err) {
    rowErrors.value = { ...rowErrors.value, [s.id]: messageOf(err) }
  }
}

// Hasil dari server yang dipercaya: kotak centang dikembalikan ke keadaan semula kalau gagal,
// karena DOM tidak ikut berubah sendiri bila nilai model tidak berubah.
async function toggleSubtask(s: TaskSubtask, e: Event) {
  const t = task.value
  const input = e.target as HTMLInputElement
  if (!t || checking.value !== null || busy.value) {
    input.checked = s.done
    return
  }
  const next = input.checked
  checking.value = s.id
  rowErrors.value = { ...rowErrors.value, [s.id]: '' }
  try {
    await setSubtaskDone(t.id, s.id, next)
    const verb = next ? 'dicentang' : 'dilepas centangnya'
    announce.value = `Sub task "${s.title}" ${verb}.`
    emit('changed', `${t.id}: sub task "${s.title}" ${verb}.`)
    await load(true)
  } catch (err) {
    input.checked = s.done
    rowErrors.value = { ...rowErrors.value, [s.id]: messageOf(err) }
    // Galat 4xx berarti keadaan di server berbeda (status berubah, hak dicabut), jadi muat ulang.
    // Galat jaringan tidak, karena memuat ulang juga akan gagal.
    if (err instanceof ApiError && err.status >= 400 && err.status < 500) await load(true)
  } finally {
    checking.value = null
  }
}

const revisionOpen = ref(false)
const revisionNote = ref('')
const revisionError = ref<string | null>(null)
// Revisi 22: PIC sub task memilih sub task miliknya yang dibuka lagi; daftar dan jalurnya dari server. Revisi 34:
// PIC task dan Manajer boleh memilih sub task tercentang mana pun, opsional, dan catatannya tetap wajib.
const revisionSelected = ref<number[]>([])
const revisionChoices = computed(() => (task.value?.revision_subtasks.length ?? 0) > 0)
const subtaskRevision = computed(() => revisionChoices.value && !task.value?.revision_note_required)

function startMove(to: TaskStatus) {
  const t = task.value
  if (!t) return
  if (to === 'ready' && readyReason.value) {
    actionError.value = readyReason.value
    return
  }
  if (t.status === 'ready' && to === 'on_progress') {
    revisionNote.value = ''
    // Jalur PIC sub task: semua miliknya terpilih. Jalur PIC task dan Manajer: tidak ada yang terpilih, supaya
    // pekerjaan orang lain tidak terbuka tanpa dipilih sendiri.
    revisionSelected.value = t.revision_note_required ? [] : t.revision_subtasks.map((s) => s.id)
    revisionError.value = null
    revisionOpen.value = true
    return
  }
  void run(() => moveTask(t.id, t.version, to), `${t.id} dipindahkan ke ${statusLabel[to]}.`).then((ok) => {
    if (ok) void focusActions()
  })
}

// Setelah pindah status daftar tombol berganti; fokus ke tombol pindah pertama, atau tombol lain di bar aksi.
async function focusActions() {
  await nextTick()
  const bar = actionBar.value
  const target =
    bar?.querySelector<HTMLElement>('[data-move]:not([disabled])') ??
    bar?.querySelector<HTMLElement>('button:not([disabled])')
  target?.focus()
}

async function submitRevision() {
  const t = task.value
  if (!t) return
  if (subtaskRevision.value && revisionSelected.value.length === 0) {
    revisionError.value = 'Pilih minimal satu sub task yang direvisi.'
    return
  }
  if (!subtaskRevision.value && !revisionNote.value.trim()) {
    revisionError.value = 'Tulis apa yang perlu direvisi.'
    return
  }
  const ok = await run(
    () =>
      moveTask(
        t.id,
        t.version,
        'on_progress',
        revisionNote.value.trim(),
        revisionChoices.value ? revisionSelected.value : [],
      ),
    `${t.id} dikembalikan untuk revisi.`,
  )
  if (ok) {
    revisionOpen.value = false
    await focusActions()
  } else revisionError.value = actionError.value
}

// Hanya label divisi task atau label semua divisi yang bisa dipasang, juga oleh Manajer (revisi 63 O2). Label
// divisi lain yang sudah menempel tetap tampil tercentang tetapi tidak bisa dilepas.
function inScope(l: LabelItem) {
  return l.division_id === null || l.division_id === task.value?.division.id
}
const labelChoices = computed(() => {
  const attached = new Set(task.value?.labels.map((l) => l.id))
  const known = new Set(props.labels.map((l) => l.id))
  // Label yang dihapus (revisi 66) tidak ada di GET /labels, tetapi tetap bisa dilepas dari task ini.
  const gone = (task.value?.labels ?? [])
    .filter((l) => !known.has(l.id))
    .map((l) => ({ ...l, division_id: null, task_count: 0, locked: false }))
  return props.labels
    .filter((l) => attached.has(l.id) || (l.is_active && inScope(l)))
    .map((l) => ({ ...l, locked: !inScope(l) }))
    .concat(gone)
})

function startLabels() {
  chosenLabels.value = task.value?.labels.map((l) => l.id) ?? []
  editingLabels.value = true
}

function toggleLabel(id: number) {
  chosenLabels.value = chosenLabels.value.includes(id)
    ? chosenLabels.value.filter((l) => l !== id)
    : [...chosenLabels.value, id]
}

async function saveLabels() {
  const t = task.value
  if (!t) return
  const ok = await run(() => setTaskLabels(t.id, t.version, chosenLabels.value), `Label ${t.id} disimpan.`)
  if (!ok) return
  editingLabels.value = false
  await nextTick()
  labelsTrigger.value?.focus()
}

// Revisi 72: Deliverable berisi daftar tautan. Galatnya tampil di dekat isian, bukan di galat aksi bagian atas.
const newLink = ref('')
const linkError = ref('')
const linkBusy = ref(false)
const linkInput = ref<HTMLInputElement | null>(null)
const removedLink = ref('')
let removedTimer: ReturnType<typeof setTimeout> | null = null

function clearRemoved() {
  if (removedTimer) clearTimeout(removedTimer)
  removedTimer = null
  removedLink.value = ''
}

async function linkAction(action: (id: string, version: number) => Promise<unknown>, success: string) {
  const t = task.value
  if (!t || linkBusy.value) return false
  linkBusy.value = true
  linkError.value = ''
  try {
    await action(t.id, t.version)
    emit('changed', success)
    // Muat ulang diam-diam: tanpa skeleton, isian tetap ada dan fokus tidak jatuh ke awal halaman.
    await load(true)
    return true
  } catch (err) {
    linkError.value = messageOf(err)
    if (err instanceof ApiError && (err.status === 409 || err.status === 404)) await load(true)
    return false
  } finally {
    linkBusy.value = false
  }
}

async function addLink(url = newLink.value.trim()) {
  if (!url) {
    linkError.value = 'Isi tautan deliverable dulu.'
    return
  }
  if (!/^https?:\/\//i.test(url)) {
    linkError.value = 'Tautan deliverable harus diawali http:// atau https://.'
    return
  }
  const fromInput = url === newLink.value.trim()
  const ok = await linkAction((id, v) => addDeliverableLink(id, v, url), 'Tautan deliverable ditambahkan.')
  if (ok && fromInput) newLink.value = ''
}

async function removeLink(linkId: number, url: string) {
  const ok = await linkAction((id, v) => removeDeliverableLink(id, v, linkId), 'Tautan deliverable dihapus.')
  if (!ok) return
  // Hapus tanpa konfirmasi, sama dengan To Do: bisa diurungkan selama enam detik.
  if (removedTimer) clearTimeout(removedTimer)
  removedLink.value = url
  removedTimer = setTimeout(clearRemoved, 6000)
  // Tombol yang ditekan sudah hilang dari daftar, jadi fokus pindah ke isian supaya tidak jatuh ke awal halaman.
  await nextTick()
  linkInput.value?.focus()
}

function undoRemove() {
  const url = removedLink.value
  clearRemoved()
  if (url) void addLink(url)
}

const deleteOpen = ref(false)
// Revisi 31: task dari seri aktif wajib memilih nasib serinya, tanpa pilihan bawaan, karena menghapus kemunculan
// saja tidak menghentikan pengulangan.
const deleteChoice = ref<'' | 'one' | 'stop'>('')
const activeSeries = computed(() => !!task.value?.series?.active)
function openDelete() {
  deleteChoice.value = ''
  deleteOpen.value = true
}
async function confirmDelete() {
  const t = task.value
  if (!t) return
  const stop = deleteChoice.value === 'stop'
  const ok = await run(
    () => deleteTask(t.id, t.version, stop),
    stop ? `${t.id} dihapus dan pengulangannya dihentikan.` : `${t.id} dihapus.`,
    false,
  )
  deleteOpen.value = false
  if (ok) emit('close')
}

// Revisi 64: permintaan dari PIC ke pembuat task. Hak kirim (can_request) dan hak tanggap (can_resolve) dari server.
const requestWord: Record<TaskRequestKind, string> = { check: 'dicek', delete: 'dihapus' }
const openRequests = computed(() => task.value?.requests.filter((r) => r.status === 'open') ?? [])
const requestKind = ref<TaskRequestKind | null>(null)
const requestReason = ref('')
const requestError = ref('')
function startRequest(kind: TaskRequestKind) {
  requestKind.value = kind
  requestReason.value = ''
  requestError.value = ''
}
// Galat ditampilkan di dialognya sendiri, bukan di bar atas yang tertutup dialog.
async function submitInDialog(action: () => Promise<unknown>, success: string, error: { value: string }) {
  const ok = await run(action, success)
  if (!ok) {
    error.value = actionError.value ?? 'Gagal menyimpan. Coba lagi.'
    actionError.value = null
  }
  return ok
}
async function submitRequest() {
  const t = task.value
  const kind = requestKind.value
  if (!t || !kind) return
  const reason = requestReason.value.trim()
  if (!reason) {
    requestError.value = 'Tulis alasan permintaanmu.'
    return
  }
  const sent = `Permintaan ${kind === 'check' ? 'cek' : 'hapus'} ${t.id} terkirim.`
  if (await submitInDialog(() => createTaskRequest(t.id, kind, reason), sent, requestError))
    requestKind.value = null
}

const rejectTarget = ref<TaskRequest | null>(null)
const rejectReason = ref('')
const rejectError = ref('')
function startReject(r: TaskRequest) {
  rejectTarget.value = r
  rejectReason.value = ''
  rejectError.value = ''
}
async function submitReject() {
  const t = task.value
  const r = rejectTarget.value
  if (!t || !r) return
  const reason = rejectReason.value.trim()
  if (!reason) {
    rejectError.value = 'Tulis alasan penolakan.'
    return
  }
  const ok = await submitInDialog(
    () => rejectTaskRequest(t.id, r.id, reason),
    `Permintaan ${r.requested_by.name} ditolak.`,
    rejectError,
  )
  if (ok) rejectTarget.value = null
}

const subtaskPercent = computed(() => {
  const t = task.value
  return t && t.subtask_total ? Math.round((t.subtask_done / t.subtask_total) * 100) : 0
})

function toggleDetail(s: TaskSubtask) {
  openSub.value = openSub.value === s.id ? null : s.id
  resultLink.value = s.deliverable_url
  resultNote.value = s.result_note
  rowErrors.value = { ...rowErrors.value, [s.id]: '' }
}

// Catatan hasil dan tautan hasil disimpan dalam satu permintaan (revisi 18). Isi lain dikirim ulang apa adanya
// supaya tidak tertimpa kosong.
async function saveResult(s: TaskSubtask) {
  const t = task.value
  const link = resultLink.value.trim()
  const note = resultNote.value.trim()
  if (!t || savingLink.value) return
  if (link === s.deliverable_url && note === s.result_note) {
    announce.value = 'Tidak ada perubahan hasil.'
    return
  }
  savingLink.value = true
  rowErrors.value = { ...rowErrors.value, [s.id]: '' }
  try {
    await updateSubtask(t.id, s.id, {
      title: s.title,
      description: s.description,
      reference_url: s.reference_url,
      deliverable_url: link,
      pic_id: s.assignees[0]?.id ?? 0,
      due_date: s.due_date ?? '',
      result_note: note,
    })
    announce.value = 'Hasil disimpan.'
    await load(true)
  } catch (err) {
    rowErrors.value = { ...rowErrors.value, [s.id]: messageOf(err) }
  } finally {
    savingLink.value = false
  }
}

function filesOf(s: TaskSubtask, kind: 'brief' | 'deliverable') {
  return s.attachments.filter((a) => a.kind === kind)
}

function hasArahan(s: TaskSubtask): boolean {
  return !!s.description || !!s.reference_url || filesOf(s, 'brief').length > 0
}

function hasHasil(s: TaskSubtask): boolean {
  return !!s.result_note || !!s.deliverable_url || filesOf(s, 'deliverable').length > 0
}

// Dua tautan sub task: acuan dari yang menugaskan, hasil dari yang mengerjakan (revisi 10).
function subtaskLinks(s: TaskSubtask): { label: string; url: string }[] {
  const out: { label: string; url: string }[] = []
  if (s.reference_url) out.push({ label: 'Acuan', url: s.reference_url })
  if (s.deliverable_url) out.push({ label: 'Hasil', url: s.deliverable_url })
  return out
}

function linkCount(s: TaskSubtask): number {
  return subtaskLinks(s).length
}

// Nama di pilihan PIC: akun sendiri ditandai supaya tidak perlu mengingat nama sendiri di daftar.
function picName(p: { id: number; name: string }): string {
  return p.id === session.user?.id ? `${p.name} (kamu)` : p.name
}

// Sub task yang sudah dicentang tidak dianggap terlambat, sama seperti task Completed.
function subOverdue(s: TaskSubtask): boolean {
  return isOverdue(s.due_date, s.done ? 'completed' : (task.value?.status ?? 'requested'))
}

// Tenggat task bisa dimajukan setelah sub task diberi tenggat (revisi 16); barisnya diberi tanda, bukan ditolak.
function pastTaskDue(s: TaskSubtask): boolean {
  const due = task.value?.due_date
  return !!s.due_date && !!due && s.due_date > due
}

function labeled(list: { id: number; name: string }[]) {
  return list.map((p) => ({ id: p.id, name: picName(p) }))
}

const linkButton =
  'inline-flex min-h-11 items-center rounded-card px-2 text-sm font-medium hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark'
const buttonPrimary =
  'inline-flex min-h-11 items-center rounded-card bg-accent px-4 font-medium text-on-accent hover:bg-accent-hover md:active:translate-y-px disabled:opacity-60'
const linkChip =
  'inline-flex min-h-11 max-w-full items-center gap-2 rounded-card border border-line bg-surface px-3 text-sm font-medium hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark'
const buttonSecondary =
  'inline-flex min-h-11 items-center rounded-card border border-line px-4 font-medium hover:bg-canvas md:active:translate-y-px disabled:opacity-60'
</script>

<template>
  <LoadingSkeleton v-if="loadState === 'loading'" label="Memuat task..." shape="detail" />

  <div v-else-if="loadState === 'error'" role="alert" class="rounded-card bg-danger-bg p-4 text-danger">
    <p class="font-medium">{{ loadError }}</p>
    <button
      type="button"
      class="mt-3 inline-flex min-h-11 items-center rounded-card border border-danger px-4 font-medium"
      @click="load()"
    >
      Muat ulang
    </button>
  </div>

  <!-- flex + min-h-full + mt-auto di bar aksi: itu yang mendorong bar ke dasar panel saat isinya pendek.
       sticky saja tidak cukup, karena sticky hanya menahan saat digulir, tidak memindahkan elemen.
       gap dipakai, bukan space-y, karena space-y menulis margin-top ke tiap anak dan menimpa mt-auto. -->
  <div v-else-if="task" class="flex min-h-full flex-col gap-6">
    <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <span class="rounded-chip px-2 py-0.5 font-medium" :class="statusClass[task.status]">{{
        statusLabel[task.status]
      }}</span>
      <UrgencyLabel :urgency="task.urgency" />
      <RecurrenceBadge v-if="task.series" :freq="task.series.freq" />
    </div>
    <!-- Revisi 65 M2: di ponsel judul menempel di atas saat riwayat dan lampiran di bawah dibaca. Judul anak langsung
         kolom ini, karena sticky hanya bekerja di dalam induknya; -mt-4 menjaga jarak 8 px dari gap-6 seperti sebelumnya. -->
    <component
      :is="titleTag"
      class="-mt-4 font-semibold break-words max-md:sticky max-md:z-10 max-md:bg-surface max-md:py-2"
      :class="
        wide
          ? 'text-2xl max-md:top-0 max-md:-mx-4 max-md:px-4'
          : 'text-xl max-md:-top-4 max-md:-mx-5 max-md:px-5'
      "
      >{{ task.title }}</component
    >
    <p v-if="subtaskPicOnly" class="-mt-4 text-sm text-ink-muted">
      Kamu PIC sub task di task ini. Kamu bisa memindahkannya ke On Progress, ke Ready setelah semua sub task
      tercentang, dan dari Ready kembali ke On Progress untuk merevisi sub task milikmu.
    </p>
    <p v-else-if="readOnly" class="-mt-4 text-sm text-ink-muted">Kamu hanya bisa melihat task ini.</p>

    <div aria-live="polite">
      <div
        v-if="liveChange"
        class="mb-3 flex flex-wrap items-center gap-3 rounded-card border border-line bg-canvas p-3 text-sm text-ink"
        data-testid="live-notice"
      >
        <p class="min-w-0 flex-1">
          {{ liveChange }} Isianmu yang belum disimpan tetap ada sampai kamu memuat ulang.
        </p>
        <button
          type="button"
          class="inline-flex min-h-11 items-center rounded-card border border-line bg-surface px-4 font-medium hover:bg-canvas"
          @click="load(true)"
        >
          Muat ulang
        </button>
      </div>
      <p v-if="actionError" role="alert" class="rounded-card bg-danger-bg p-3 text-sm text-danger">
        {{ actionError }}
      </p>
    </div>

    <section>
      <component :is="sectionTag" class="font-semibold">Detail</component>
      <!-- Di halaman lebar pasangan label dan nilai disusun empat kolom supaya tidak memanjang ke bawah. -->
      <dl
        class="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm"
        :class="wide ? 'lg:grid-cols-[auto_minmax(0,1fr)_auto_minmax(0,1fr)] lg:gap-x-6' : ''"
      >
        <dt class="text-ink-muted">Diminta oleh</dt>
        <dd>
          <PersonChip :user-id="task.requested_by.id" :name="task.requested_by.name">{{
            task.requested_by.name
          }}</PersonChip>
        </dd>
        <dt class="text-ink-muted">PIC</dt>
        <dd>
          <ul v-if="task.assignees.length || taskBorrows.length" class="flex flex-wrap gap-x-3 gap-y-1">
            <li v-for="a in task.assignees" :key="a.id">
              <PersonChip :user-id="a.id" :name="a.name"
                >{{ a.name
                }}<span v-if="a.other_division" class="text-ink-muted"> (beda divisi)</span></PersonChip
              >
            </li>
            <!-- Revisi 68 P4: PIC dari divisi lain belum aktif sampai Manajer divisinya menyetujui. -->
            <li v-for="b in taskBorrows" :key="`b${b.id}`" data-testid="borrow-pending">
              {{ b.user.name
              }}<span class="text-ink-muted"> (menunggu persetujuan {{ b.division.name }})</span>
            </li>
          </ul>
          <p
            v-if="!task.assignees.length"
            :class="taskBorrows.length ? 'mt-1 text-ink-muted' : 'font-medium'"
          >
            {{
              taskBorrows.length
                ? 'Task belum bisa dimulai sampai ada PIC yang disetujui.'
                : 'Belum ada PIC. Pilih PIC baru.'
            }}
          </p>
        </dd>
        <dt class="text-ink-muted">Divisi</dt>
        <dd>{{ task.division.name }}</dd>
        <dt class="text-ink-muted">Tanggal mulai</dt>
        <dd>{{ task.start_date ? formatDay(task.start_date) : 'Belum diisi' }}</dd>
        <dt class="text-ink-muted">Deadline</dt>
        <dd :class="isOverdue(task.due_date, task.status) ? 'font-medium text-urgent' : ''">
          <template v-if="task.due_date">
            {{ isOverdue(task.due_date, task.status) ? 'Terlambat, ' : '' }}{{ formatDay(task.due_date) }}
          </template>
          <template v-else>Belum diisi</template>
        </dd>
        <template v-if="task.solved_date">
          <dt class="text-ink-muted">Selesai</dt>
          <dd>{{ formatDateTime(task.solved_date) }}</dd>
        </template>
        <!-- Revisi 19: aturan seri, tanggal kemunculan ini, dan kemunculan berikutnya dari server. -->
        <template v-if="task.series">
          <dt class="text-ink-muted">Pengulangan</dt>
          <dd class="font-medium">{{ task.series.active ? 'Aktif' : 'Dihentikan' }}</dd>
          <dt class="text-ink-muted">Kemunculan</dt>
          <dd>{{ task.occurrence_date ? formatPlain(task.occurrence_date) : '-' }}</dd>
          <dt class="text-ink-muted">Jadwal</dt>
          <dd class="space-y-1">
            <p>{{ describeRule(task.series) }}</p>
            <p class="text-ink-muted">
              {{
                !task.series.active
                  ? 'Pengulangan sudah dihentikan.'
                  : previewSentence(task.series.next_date, task.series.due_offset_days)
              }}
            </p>
            <!-- Perbaikan revisi 19: sub task yang ikut diulang dibaca dari templat seri, bukan dari sub
                 task task ini, karena keduanya bisa berbeda. -->
            <p class="text-ink-muted">Sub task yang ikut diulang:</p>
            <ul v-if="task.series.template_subtasks.length" class="list-inside list-disc">
              <li v-for="(st, i) in task.series.template_subtasks" :key="i">
                {{ st.title }}<template v-if="st.pic"> ({{ st.pic }})</template>
              </li>
            </ul>
            <p v-else class="text-ink-muted">Tidak ada sub task di templat.</p>
            <!-- Revisi 29: templat hanya mengikuti kemunculan terbaru, jadi peringatan beda templat hanya
                 berarti di kemunculan lama. -->
            <p v-if="task.series.active && task.series.latest_occurrence" class="text-ink-muted">
              Perubahan sub task di kemunculan terbaru otomatis dipakai untuk kemunculan berikutnya.
            </p>
            <p
              v-else-if="!task.series.latest_occurrence && !task.series.template_matches"
              class="text-ink-muted"
            >
              Sub task di task ini berbeda dengan templat. Templat mengikuti sub task di kemunculan terbaru.
            </p>
            <RouterLink
              :to="{ name: 'archive', query: { series: String(task.series.id) } }"
              class="inline-flex min-h-11 items-center font-medium underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark"
            >
              Lihat kemunculan lain
            </RouterLink>
          </dd>
        </template>
      </dl>
    </section>

    <div
      :class="
        wide ? 'grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:items-start lg:gap-8' : 'space-y-6'
      "
    >
      <div class="min-w-0 space-y-6">
        <section>
          <component :is="sectionTag" class="font-semibold">
            Sub task
            <span v-if="task.subtasks.length" class="font-normal text-ink-muted">
              ({{ task.subtask_done }} dari {{ task.subtask_total }} tercentang)
            </span>
          </component>
          <p v-if="task.subtasks.length && task.status !== 'on_progress'" class="mt-1 text-sm text-ink-muted">
            Sub task bisa dicentang PIC sub task, PIC task, pembuat task, dan Manajer saat task On Progress.
          </p>
          <p v-else-if="readyReason" class="mt-1 text-sm text-ink-muted">
            Sub task bisa dicentang PIC sub task, PIC task, pembuat task, dan Manajer. Semua harus tercentang
            sebelum task bisa Ready.
          </p>
          <p class="sr-only" role="status">{{ announce }}</p>
          <!-- Bar progres centang sub task, terbaca pembaca layar lewat role dan aria-valuetext. -->
          <div
            v-if="task.subtask_total > 0"
            role="progressbar"
            aria-label="Sub task tercentang"
            :aria-valuemin="0"
            :aria-valuemax="task.subtask_total"
            :aria-valuenow="task.subtask_done"
            :aria-valuetext="`${task.subtask_done} dari ${task.subtask_total} tercentang`"
            class="mt-2 h-1.5 overflow-hidden rounded-[2px] border border-line bg-canvas"
          >
            <div
              class="h-full bg-mark transition-[width] duration-200"
              :style="{ width: `${subtaskPercent}%` }"
            />
          </div>

          <ol v-if="task.subtasks.length" class="mt-3 space-y-2">
            <!-- Garis tebal di tepi kiri menandai sub task yang dikerjakan pengguna ini, supaya pekerjaannya
                 sendiri langsung ketemu di task yang sub task-nya banyak. -->
            <li
              v-for="(s, i) in task.subtasks"
              :key="s.id"
              class="rounded-card border border-line p-3"
              :class="isMine(s) ? 'border-l-[3px] border-l-mark bg-canvas' : 'bg-surface'"
            >
              <form v-if="editingSub === s.id" class="space-y-2" @submit.prevent="submitEdit(s)">
                <SubtaskFieldsForm
                  v-model="editForm"
                  :id-prefix="`sub-edit-${s.id}`"
                  :label-suffix="`nomor ${i + 1}`"
                  :pic-options="labeled(picOptionsFor(s))"
                  :task-due="task.due_date"
                />
                <div class="flex flex-wrap gap-2">
                  <button type="submit" :class="buttonSecondary" :disabled="!editForm.title.trim()">
                    Simpan
                  </button>
                  <button type="button" :class="buttonSecondary" @click="editingSub = null">Batal</button>
                </div>
              </form>

              <template v-else>
                <div class="flex items-start gap-2">
                  <label
                    class="flex min-h-11 min-w-0 flex-1 items-start gap-3 rounded-card has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-mark"
                    :class="s.can_check ? 'cursor-pointer' : 'cursor-default'"
                  >
                    <input
                      type="checkbox"
                      class="mt-0.5 size-5 shrink-0 accent-mark"
                      :checked="s.done"
                      :disabled="!s.can_check"
                      :aria-busy="checking === s.id"
                      @change="toggleSubtask(s, $event)"
                    />
                    <span
                      class="min-w-0 text-sm font-medium break-words"
                      :class="s.done ? 'text-ink-muted' : ''"
                    >
                      <span class="text-ink-muted">{{ i + 1 }}.</span> {{ s.title }}
                    </span>
                  </label>
                  <button
                    type="button"
                    :class="linkButton"
                    class="shrink-0"
                    :aria-expanded="openSub === s.id"
                    :aria-controls="`sub-detail-${s.id}`"
                    @click="toggleDetail(s)"
                  >
                    {{ openSub === s.id ? 'Tutup' : 'Detail' }}
                  </button>
                </div>

                <div class="mt-1 ml-8 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                  <PersonChip
                    v-if="s.assignees.length"
                    :user-id="s.assignees[0].id"
                    :name="s.assignees[0].name"
                    class="gap-1.5 border border-line bg-surface py-0.5 pr-2 pl-0.5"
                  >
                    <UserAvatar
                      :user-id="s.assignees[0].id"
                      :name="s.assignees[0].name"
                      :avatar-id="s.assignees[0].avatar_id"
                      size="sm"
                      decorative
                    />
                    {{ picName(s.assignees[0])
                    }}<span v-if="s.assignees[0].other_division" class="text-ink-muted"> (beda divisi)</span>
                  </PersonChip>
                  <span
                    v-else-if="subtaskBorrow(s.id)"
                    class="rounded-chip border border-dashed border-line px-2 py-0.5 text-ink-muted"
                  >
                    {{ subtaskBorrow(s.id)!.user.name }}, menunggu persetujuan
                    {{ subtaskBorrow(s.id)!.division.name }}
                  </span>
                  <span
                    v-else
                    class="rounded-chip border border-dashed border-line px-2 py-0.5 text-ink-muted"
                  >
                    Belum ditugaskan
                  </span>
                  <span v-if="s.created_by" class="text-ink-muted"
                    >dari
                    <PersonChip v-if="s.created_by_id" :user-id="s.created_by_id" :name="s.created_by">{{
                      s.created_by
                    }}</PersonChip
                    ><template v-else>{{ s.created_by }}</template></span
                  >
                  <span
                    v-if="s.due_date"
                    class="inline-flex items-center gap-1"
                    :class="subOverdue(s) ? 'font-medium text-urgent' : 'text-ink-muted'"
                  >
                    <!-- Sama dengan kartu task: terlambat ditandai ikon jam dan kata, bukan hanya warna. -->
                    <svg
                      v-if="subOverdue(s)"
                      aria-hidden="true"
                      viewBox="0 0 24 24"
                      class="size-4 shrink-0"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    >
                      <circle cx="12" cy="12" r="9" />
                      <path d="M12 7v5l3 2" />
                    </svg>
                    {{ subOverdue(s) ? 'Terlambat, ' : 'Deadline ' }}{{ formatDay(s.due_date) }}
                  </span>
                  <span
                    v-if="pastTaskDue(s)"
                    class="rounded-chip border border-urgent px-2 py-0.5 text-urgent"
                  >
                    Melewati deadline task
                  </span>
                  <span v-if="s.attachments.length" class="text-ink-muted">
                    {{ s.attachments.length }} berkas
                  </span>
                  <span v-if="linkCount(s)" class="text-ink-muted">{{ linkCount(s) }} tautan</span>
                  <span v-if="s.done" class="text-ink-muted">
                    Dicentang {{ s.done_by }}{{ s.done_at ? `, ${formatDateTime(s.done_at)}` : '' }}
                  </span>
                </div>

                <div v-if="openSub === s.id" :id="`sub-detail-${s.id}`" class="mt-3 ml-8 space-y-3">
                  <!-- Revisi 18: arahan dari yang menugaskan dan hasil dari yang mengerjakan dipisah, supaya jelas
                       mana bahan kerja dan mana keluarannya. Kelompok kosong tetap tampil supaya tempatnya jelas. -->
                  <FileDropTarget
                    as="section"
                    :enabled="s.can_attach"
                    :aria-labelledby="`sub-arahan-${s.id}`"
                    class="space-y-2"
                    @files="(f) => dropTargets.subBrief?.add(f)"
                  >
                    <component :is="groupTag" :id="`sub-arahan-${s.id}`" class="text-sm font-semibold">
                      Arahan
                    </component>
                    <p v-if="s.description" class="text-sm whitespace-pre-line break-words">
                      {{ s.description }}
                    </p>
                    <a
                      v-if="s.reference_url"
                      :href="s.reference_url"
                      target="_blank"
                      rel="noopener noreferrer"
                      :class="linkChip"
                    >
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 24 24"
                        class="size-5 shrink-0"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.75"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      >
                        <path
                          d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"
                        />
                      </svg>
                      <span class="shrink-0 text-ink-muted">Acuan</span>
                      <span class="truncate">{{ s.reference_url }}</span>
                    </a>
                    <p v-if="!hasArahan(s)" class="text-sm text-ink-muted">Belum ada arahan tambahan.</p>
                    <SubtaskFiles
                      :ref="(el) => setDropTarget('subBrief', el)"
                      :task-id="task.id"
                      :subtask-id="s.id"
                      :items="filesOf(s, 'brief')"
                      :can-manage="s.can_attach"
                      kind="brief"
                      group="arahan"
                      @changed="onSubtaskFiles"
                    />
                  </FileDropTarget>

                  <FileDropTarget
                    as="section"
                    :enabled="s.can_attach"
                    :aria-labelledby="`sub-hasil-${s.id}`"
                    class="space-y-2"
                    @files="(f) => dropTargets.subResult?.add(f)"
                  >
                    <component :is="groupTag" :id="`sub-hasil-${s.id}`" class="text-sm font-semibold">
                      Hasil
                    </component>
                    <p v-if="!hasHasil(s)" class="text-sm text-ink-muted">Belum ada hasil.</p>
                    <!-- Teks biasa dengan baris baru dipertahankan; tidak pernah v-html. -->
                    <p v-if="s.result_note && !s.can_edit" class="text-sm whitespace-pre-line break-words">
                      {{ s.result_note }}
                    </p>
                    <a
                      v-if="s.deliverable_url"
                      :href="s.deliverable_url"
                      target="_blank"
                      rel="noopener noreferrer"
                      :class="linkChip"
                    >
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 24 24"
                        class="size-5 shrink-0"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.75"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      >
                        <path
                          d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"
                        />
                      </svg>
                      <span class="shrink-0 text-ink-muted">Hasil</span>
                      <span class="truncate">{{ s.deliverable_url }}</span>
                    </a>

                    <form v-if="s.can_edit" class="space-y-2" novalidate @submit.prevent="saveResult(s)">
                      <div>
                        <label :for="`sub-note-${s.id}`" class="block text-sm text-ink-muted"
                          >Catatan hasil</label
                        >
                        <textarea
                          :id="`sub-note-${s.id}`"
                          v-model="resultNote"
                          rows="3"
                          :maxlength="maxResultNote"
                          placeholder="Contoh: file final di folder Drive Konten/Desember, versi B dipakai."
                          :aria-describedby="noteNearLimit ? `sub-note-count-${s.id}` : undefined"
                          class="mt-1 block w-full rounded-card border border-line bg-surface p-3 text-sm"
                        ></textarea>
                        <p
                          v-if="noteNearLimit"
                          :id="`sub-note-count-${s.id}`"
                          class="mt-1 text-right text-sm"
                          :class="resultNote.length >= maxResultNote ? 'text-danger' : 'text-ink-muted'"
                          aria-live="polite"
                        >
                          {{ resultNote.length }} dari {{ maxResultNote }} karakter
                        </p>
                      </div>
                      <div>
                        <label :for="`sub-result-${s.id}`" class="block text-sm text-ink-muted"
                          >Tautan hasil</label
                        >
                        <input
                          :id="`sub-result-${s.id}`"
                          v-model="resultLink"
                          type="url"
                          maxlength="2000"
                          inputmode="url"
                          placeholder="https://"
                          class="mt-1 block min-h-11 w-full rounded-card border border-line bg-surface px-3 text-sm"
                        />
                      </div>
                      <button type="submit" :class="buttonSecondary" :disabled="savingLink">
                        {{ savingLink ? 'Menyimpan...' : 'Simpan hasil' }}
                      </button>
                    </form>

                    <SubtaskFiles
                      :ref="(el) => setDropTarget('subResult', el)"
                      :task-id="task.id"
                      :subtask-id="s.id"
                      :items="filesOf(s, 'deliverable')"
                      :can-manage="s.can_attach"
                      kind="deliverable"
                      group="hasil"
                      @changed="onSubtaskFiles"
                    />
                  </FileDropTarget>

                  <div v-if="s.can_edit" class="flex gap-1">
                    <button type="button" :class="linkButton" @click="startEdit(s)">Ubah</button>
                    <button type="button" :class="linkButton" class="text-urgent" @click="removeSubtask(s)">
                      Hapus
                    </button>
                  </div>
                </div>
              </template>

              <p
                v-if="rowErrors[s.id]"
                role="alert"
                class="mt-2 rounded-card bg-danger-bg p-2 text-sm text-danger"
              >
                {{ rowErrors[s.id] }}
              </p>
            </li>
          </ol>
          <p v-else class="mt-2 text-sm text-ink-muted">Belum ada sub task.</p>

          <!-- Revisi 17: form tambah dilipat supaya panel tidak langsung panjang saat orang hanya melihat task.
               Isian yang sudah diketik tetap tersimpan di newForm selama panel terbuka. -->
          <template v-if="task.can.add_subtask">
            <button
              ref="addTrigger"
              type="button"
              :aria-expanded="addOpen"
              aria-controls="sub-new-form"
              class="mt-3 inline-flex min-h-11 items-center gap-2 rounded-card border border-line px-4 text-sm font-medium hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark md:active:translate-y-px"
              @click="addOpen ? closeAdd() : openAdd()"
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
                <path d="M12 5v14M5 12h14" />
              </svg>
              Tambah sub task
            </button>
            <component
              :is="addSheet ? BaseDialog : 'div'"
              v-bind="addSheet ? { open: addOpen, title: 'Tambah sub task', variant: 'panel' } : {}"
              @close="closeAdd"
            >
              <Transition
                enter-from-class="opacity-0 -translate-y-1"
                enter-active-class="transition duration-150 ease-out motion-reduce:transition-none"
                leave-to-class="opacity-0"
                leave-active-class="transition duration-100 ease-in motion-reduce:transition-none"
              >
                <form
                  v-if="addOpen"
                  id="sub-new-form"
                  class="space-y-2"
                  :class="addSheet ? '' : 'mt-3 rounded-card border border-dashed border-line p-3'"
                  aria-label="Tambah sub task"
                  @submit.prevent="submitNewSubtask"
                  @keydown.esc.stop.prevent="closeAdd"
                >
                  <SubtaskFieldsForm
                    v-model="newForm"
                    id-prefix="sub-new"
                    label-suffix="baru"
                    :pic-options="labeled(picOptions)"
                    :task-due="task.due_date"
                    with-files
                  />
                  <!-- Di lembar, tombol menempel di dasar area gulir yang ikut memendek saat keyboard terbuka. -->
                  <div
                    class="flex flex-wrap gap-2"
                    :class="
                      addSheet ? 'sticky -bottom-4 -mx-5 border-t border-line bg-surface px-5 py-3' : ''
                    "
                  >
                    <button
                      type="submit"
                      :class="buttonPrimary"
                      :disabled="addingSub || !newForm.title.trim()"
                    >
                      {{ addingSub ? 'Menyimpan...' : 'Simpan sub task' }}
                    </button>
                    <button type="button" :class="buttonSecondary" @click="closeAdd">Batal</button>
                  </div>
                </form>
              </Transition>
            </component>
          </template>
        </section>

        <section v-if="task.description">
          <component :is="sectionTag" class="font-semibold">Deskripsi</component>
          <p class="mt-2 text-sm whitespace-pre-line break-words">{{ task.description }}</p>
        </section>

        <FileDropTarget as="section" :enabled="task.can.edit_brief" @files="(f) => dropTargets.brief?.add(f)">
          <component :is="sectionTag" class="font-semibold">Lampiran brief</component>
          <AttachmentSection
            :ref="(el) => setDropTarget('brief', el)"
            :task-id="task.id"
            kind="brief"
            :items="briefs"
            :can-upload="task.can.edit_brief"
            :can-delete="task.can.edit_brief"
            @changed="onFilesChanged"
          />
        </FileDropTarget>

        <FileDropTarget
          as="section"
          :enabled="task.can.edit_deliverable"
          @files="(f) => dropTargets.deliverable?.add(f)"
        >
          <component :is="sectionTag" class="font-semibold">Deliverable</component>
          <ul v-if="task.deliverable_links.length" class="mt-2 space-y-1" aria-label="Tautan deliverable">
            <li v-for="l in task.deliverable_links" :key="l.id" class="flex min-w-0 items-center gap-1">
              <a
                :href="l.url"
                target="_blank"
                rel="noopener noreferrer"
                :title="l.url"
                class="flex min-h-11 min-w-0 flex-1 items-center text-sm text-mark underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark"
              >
                <span class="truncate">{{ l.url }}</span>
              </a>
              <button
                v-if="task.can.edit_deliverable"
                type="button"
                class="inline-flex size-11 shrink-0 items-center justify-center rounded-card text-danger hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark md:active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60"
                :aria-label="`Hapus tautan ${l.url}`"
                :disabled="linkBusy"
                @click="removeLink(l.id, l.url)"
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
                  <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12h10l1-12M9 7V4h6v3" />
                </svg>
              </button>
            </li>
          </ul>
          <p v-else class="mt-2 text-sm text-ink-muted">Belum ada tautan.</p>
          <div
            v-if="removedLink"
            role="status"
            class="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-card border border-line px-1 text-sm"
          >
            <span class="px-2">Tautan dihapus.</span>
            <span class="flex gap-1">
              <button type="button" :class="buttonSecondary" :disabled="linkBusy" @click="undoRemove">
                Urungkan
              </button>
              <button type="button" :class="buttonSecondary" aria-label="Tutup pesan" @click="clearRemoved">
                Tutup
              </button>
            </span>
          </div>
          <form
            v-if="task.can.edit_deliverable"
            class="mt-2 flex flex-col gap-2 sm:flex-row"
            novalidate
            @submit.prevent="addLink()"
          >
            <label for="detail-deliverable" class="sr-only">Tautan deliverable baru</label>
            <input
              id="detail-deliverable"
              ref="linkInput"
              v-model="newLink"
              type="url"
              inputmode="url"
              placeholder="https://"
              :aria-invalid="linkError ? 'true' : undefined"
              :aria-describedby="linkError ? 'detail-deliverable-galat' : undefined"
              class="min-h-11 min-w-0 flex-1 rounded-card border border-line bg-surface px-3"
              @input="linkError = ''"
            />
            <button type="submit" :class="buttonSecondary" :disabled="linkBusy" :aria-busy="linkBusy">
              {{ linkBusy ? 'Menyimpan...' : 'Tambah tautan' }}
            </button>
          </form>
          <p v-if="linkError" id="detail-deliverable-galat" role="alert" class="mt-1 text-sm text-danger">
            {{ linkError }}
          </p>
          <AttachmentSection
            :ref="(el) => setDropTarget('deliverable', el)"
            :task-id="task.id"
            kind="deliverable"
            :items="deliverables"
            :can-upload="task.can.edit_deliverable"
            :can-delete="task.can.edit_deliverable"
            @changed="onFilesChanged"
          />
        </FileDropTarget>
      </div>

      <div class="min-w-0 space-y-6">
        <section v-if="task.can_request.length || openRequests.length" data-testid="task-requests">
          <component :is="sectionTag" class="font-semibold">Permintaan ke pembuat</component>
          <ul v-if="openRequests.length" class="mt-2 space-y-3">
            <li
              v-for="r in openRequests"
              :key="r.id"
              class="rounded-card border border-line p-3 text-sm"
              data-testid="task-request"
            >
              <p>
                <span class="font-medium">{{ r.requested_by.name }}</span> minta task ini
                {{ requestWord[r.kind] }}.
              </p>
              <p class="mt-1 border-l-2 border-line pl-2 break-words">Alasan: {{ r.reason }}</p>
              <p class="mt-1 text-ink-muted">{{ formatDateTime(r.created_at) }}</p>
              <p v-if="r.can_resolve && r.kind === 'check'" class="mt-1 text-ink-muted">
                Permintaan ini selesai saat kamu memindah status task.
              </p>
              <div v-if="r.can_resolve" class="mt-2 flex flex-wrap gap-2">
                <button
                  v-if="r.kind === 'delete' && task.can.delete"
                  type="button"
                  class="inline-flex min-h-11 items-center rounded-card border border-line px-4 font-medium text-urgent hover:bg-canvas"
                  @click="openDelete"
                >
                  Hapus task
                </button>
                <button type="button" :class="buttonSecondary" @click="startReject(r)">Tolak</button>
              </div>
            </li>
          </ul>
          <p v-else class="mt-2 text-sm text-ink-muted">Belum ada permintaan yang menunggu.</p>
          <div v-if="task.can_request.length" class="mt-3 flex flex-wrap gap-2">
            <button
              v-for="k in task.can_request"
              :key="k"
              type="button"
              :class="buttonSecondary"
              @click="startRequest(k)"
            >
              {{ k === 'check' ? 'Minta dicek' : 'Minta dihapus' }}
            </button>
          </div>
        </section>

        <section>
          <div class="flex items-center justify-between gap-3">
            <component :is="sectionTag" class="font-semibold">Label</component>
            <button
              v-if="task.can.edit_labels && !editingLabels"
              ref="labelsTrigger"
              type="button"
              :class="buttonSecondary"
              @click="startLabels"
            >
              Ubah label
            </button>
          </div>
          <div v-if="!editingLabels" class="mt-2 flex flex-wrap gap-1">
            <span
              v-for="l in task.labels"
              :key="l.id"
              class="rounded-chip px-2 py-0.5 text-sm"
              :style="{ backgroundColor: l.color, color: 'var(--color-tag-ink)' }"
            >
              {{ l.name }}{{ l.is_active || l.deleted ? '' : ' (nonaktif)' }}
            </span>
            <span v-if="task.labels.length === 0" class="text-sm text-ink-muted">Belum ada label.</span>
          </div>
          <fieldset v-else class="mt-2">
            <legend class="sr-only">Pilih label</legend>
            <div class="flex flex-wrap gap-2">
              <label
                v-for="l in labelChoices"
                :key="l.id"
                class="inline-flex min-h-11 items-center gap-2 rounded-chip border border-line px-3 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-mark"
                :class="l.locked ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'"
                :style="{ backgroundColor: l.color, color: 'var(--color-tag-ink)' }"
              >
                <input
                  type="checkbox"
                  class="size-4 accent-mark"
                  :checked="chosenLabels.includes(l.id)"
                  :disabled="l.locked"
                  @change="toggleLabel(l.id)"
                />
                {{ l.name }}
              </label>
            </div>
            <p v-if="labelChoices.some((l) => l.locked)" class="mt-1 text-sm text-ink-muted">
              Label divisi lain hanya bisa diubah Manajer.
            </p>
            <div class="mt-3 flex gap-2">
              <button type="button" :class="buttonPrimary" :disabled="busy" @click="saveLabels">
                Simpan label
              </button>
              <button type="button" :class="buttonSecondary" @click="editingLabels = false">Batal</button>
            </div>
          </fieldset>
        </section>

        <section>
          <component :is="sectionTag" class="font-semibold">Riwayat</component>
          <ol class="mt-2 space-y-3 border-l border-line pl-3 text-sm">
            <li v-for="h in historyShown" :key="h.id">
              <p>
                <PersonChip
                  v-if="h.actor_id"
                  :user-id="h.actor_id"
                  :name="h.actor_name"
                  class="font-medium"
                  >{{ h.actor_name }}</PersonChip
                >
                <span v-else class="font-medium">{{ h.actor_name || 'Sistem' }}</span>
                {{ describeTaskHistory(h) }}
              </p>
              <p v-if="historyNote(h)" class="mt-1 border-l-2 border-line pl-2">
                Catatan: {{ historyNote(h) }}
              </p>
              <p class="text-ink-muted">{{ formatDateTime(h.occurred_at) }}</p>
            </li>
          </ol>
          <button
            v-if="task.history.length > historyLimit"
            type="button"
            class="mt-2 inline-flex min-h-11 items-center rounded-card px-3 text-sm font-medium text-ink-muted hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark"
            :aria-expanded="historyAll"
            @click="historyAll = !historyAll"
          >
            {{
              historyAll
                ? 'Tampilkan lebih sedikit'
                : `Tampilkan ${task.history.length - historyLimit} riwayat lainnya`
            }}
          </button>
        </section>
      </div>
    </div>

    <!-- Bar aksi menempel di bawah area gulir. Di halaman penuh ia naik di atas bar bawah, yang tampil sampai
         1279 px, dan margin bawahnya menutup padding bawah <main> (pb-20 di bawah xl, pb-10 di xl) supaya saat
         gulir mentok bar tidak berhenti menggantung di atas tepi layar. -->
    <div
      v-if="moves.length || task.can.edit || task.can.delete"
      ref="actionBar"
      class="sticky z-10 mt-auto border-t border-line bg-surface py-3"
      :class="
        wide
          ? '-mb-6 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] xl:-mb-10 xl:bottom-0'
          : '-mx-5 -mb-4 bottom-[-1rem] px-5'
      "
    >
      <div class="flex w-full flex-wrap justify-end gap-2">
        <p
          v-if="readyReason && moves.some((m) => m.blocked)"
          id="ready-hint"
          class="w-full text-right text-sm text-ink-muted"
        >
          {{ readyReason }}
        </p>
        <button
          v-if="task.can.delete"
          type="button"
          class="mr-auto inline-flex min-h-11 items-center rounded-card px-3 font-medium text-urgent hover:bg-canvas"
          @click="openDelete"
        >
          Hapus
        </button>
        <button v-if="task.can.edit" type="button" :class="buttonSecondary" @click="emit('edit', task)">
          Ubah
        </button>
        <button
          v-for="m in moves"
          :key="m.to"
          type="button"
          :class="[m.primary ? buttonPrimary : buttonSecondary, m.blocked ? 'opacity-60' : '']"
          :disabled="busy"
          :aria-disabled="m.blocked"
          :aria-describedby="m.blocked ? 'ready-hint' : undefined"
          data-move
          @click="startMove(m.to)"
        >
          {{ m.label }}
        </button>
      </div>
    </div>
  </div>

  <!-- Dialog turunan dipindah ke body supaya tidak bersarang di dalam dialog panel. -->
  <Teleport to="body">
    <BaseDialog :open="revisionOpen" title="Kembalikan untuk revisi" @close="revisionOpen = false">
      <form id="revision-form" novalidate @submit.prevent="submitRevision">
        <p v-if="revisionError" role="alert" class="mb-3 rounded-card bg-danger-bg p-3 text-sm text-danger">
          {{ revisionError }}
        </p>
        <SubtaskRevisionFields
          v-if="revisionChoices && task"
          v-model:selected="revisionSelected"
          v-model:reason="revisionNote"
          :choices="task.revision_subtasks"
          :note-required="task.revision_note_required"
        />
        <template v-else>
          <label for="revision-note" class="block text-sm font-medium">Apa yang perlu direvisi?</label>
          <textarea
            id="revision-note"
            v-model="revisionNote"
            rows="4"
            maxlength="500"
            autofocus
            class="mt-1 block w-full rounded-card border border-line bg-surface px-3 py-2"
          />
          <p class="mt-1 text-sm text-ink-muted">
            Catatan ini tampil di riwayat task. Maksimal 500 karakter.
          </p>
        </template>
      </form>
      <template #footer>
        <button type="button" :class="buttonSecondary" @click="revisionOpen = false">Batal</button>
        <button type="submit" form="revision-form" :class="buttonPrimary" :disabled="busy">
          {{ subtaskRevision ? 'Kembalikan ke On Progress' : 'Kembalikan' }}
        </button>
      </template>
    </BaseDialog>

    <BaseDialog
      :open="requestKind !== null"
      :title="requestKind === 'delete' ? 'Minta task ini dihapus' : 'Minta task ini dicek'"
      @close="requestKind = null"
    >
      <form id="request-form" novalidate @submit.prevent="submitRequest">
        <p v-if="requestError" role="alert" class="mb-3 rounded-card bg-danger-bg p-3 text-sm text-danger">
          {{ requestError }}
        </p>
        <label for="request-reason" class="block text-sm font-medium">Alasan</label>
        <textarea
          id="request-reason"
          v-model="requestReason"
          rows="4"
          maxlength="500"
          autofocus
          class="mt-1 block w-full rounded-card border border-line bg-surface px-3 py-2"
        />
        <p class="mt-1 text-sm text-ink-muted">
          Dikirim ke pembuat task, atau ke pemimpin divisinya bila pembuat sudah tidak di divisi ini. Alasan
          tampil di riwayat task. Maksimal 500 karakter.
        </p>
      </form>
      <template #footer>
        <button type="button" :class="buttonSecondary" @click="requestKind = null">Batal</button>
        <button type="submit" form="request-form" :class="buttonPrimary" :disabled="busy">
          Kirim permintaan
        </button>
      </template>
    </BaseDialog>

    <BaseDialog
      :open="rejectTarget !== null"
      :title="`Tolak permintaan ${rejectTarget?.requested_by.name ?? ''}`"
      @close="rejectTarget = null"
    >
      <form id="reject-form" novalidate @submit.prevent="submitReject">
        <p v-if="rejectError" role="alert" class="mb-3 rounded-card bg-danger-bg p-3 text-sm text-danger">
          {{ rejectError }}
        </p>
        <label for="reject-reason" class="block text-sm font-medium">Alasan penolakan</label>
        <textarea
          id="reject-reason"
          v-model="rejectReason"
          rows="4"
          maxlength="500"
          autofocus
          class="mt-1 block w-full rounded-card border border-line bg-surface px-3 py-2"
        />
        <p class="mt-1 text-sm text-ink-muted">Alasan dikirim ke peminta dan tampil di riwayat task.</p>
      </form>
      <template #footer>
        <button type="button" :class="buttonSecondary" @click="rejectTarget = null">Batal</button>
        <button type="submit" form="reject-form" :class="buttonPrimary" :disabled="busy">
          Tolak permintaan
        </button>
      </template>
    </BaseDialog>

    <BaseDialog :open="deleteOpen" :title="`Hapus ${task?.id ?? ''}?`" @close="deleteOpen = false">
      <p>
        Task ini hilang dari semua daftar dan tidak bisa dipulihkan dari aplikasi. Jejaknya tetap ada di audit
        log.
      </p>
      <fieldset v-if="activeSeries && task?.series" class="mt-4">
        <legend class="font-medium">Task ini berulang. Bagaimana dengan pengulangannya?</legend>
        <div class="mt-2 space-y-2">
          <label
            class="flex min-h-11 cursor-pointer items-start gap-3 rounded-card border border-line p-3 has-[:checked]:border-mark has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-mark"
          >
            <input
              v-model="deleteChoice"
              type="radio"
              name="delete-choice"
              value="one"
              class="mt-1 size-4 accent-mark"
            />
            <span>
              <span class="block font-medium">Hapus kemunculan ini saja (pengulangan tetap berjalan)</span>
              <span class="block text-sm text-ink-muted">
                {{
                  task.series.next_date
                    ? `Kemunculan berikutnya tetap dibuat ${formatPlain(task.series.next_date)}.`
                    : 'Tidak ada kemunculan berikutnya yang terjadwal.'
                }}
              </span>
            </span>
          </label>
          <label
            v-if="task.can.stop_series"
            class="flex min-h-11 cursor-pointer items-start gap-3 rounded-card border border-line p-3 has-[:checked]:border-mark has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-mark"
          >
            <input
              v-model="deleteChoice"
              type="radio"
              name="delete-choice"
              value="stop"
              class="mt-1 size-4 accent-mark"
            />
            <span>
              <span class="block font-medium">Hapus dan hentikan pengulangan</span>
              <span class="block text-sm text-ink-muted">
                Tidak ada kemunculan baru. Kemunculan lain yang sudah ada tidak dihapus.
              </span>
            </span>
          </label>
          <p v-else class="text-sm text-ink-muted">Untuk menghentikan pengulangan, minta Manajer.</p>
        </div>
      </fieldset>
      <template #footer>
        <button type="button" :class="buttonSecondary" @click="deleteOpen = false">Batal</button>
        <button
          type="button"
          :disabled="busy || (activeSeries && !deleteChoice)"
          class="inline-flex min-h-11 items-center rounded-card bg-urgent px-4 font-medium text-on-urgent md:active:translate-y-px disabled:opacity-60"
          @click="confirmDelete"
        >
          Hapus task
        </button>
      </template>
    </BaseDialog>
  </Teleport>
</template>
