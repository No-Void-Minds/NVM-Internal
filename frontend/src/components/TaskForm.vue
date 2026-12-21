<script setup lang="ts">
import { pastedFiles } from '../utils/pasteFiles'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import FileDropzone from './FileDropzone.vue'
import SubtaskEditor from './SubtaskEditor.vue'
import ScheduleFields from './ScheduleFields.vue'
import type { ScheduleForm } from '../utils/recurrence'
import PicPicker from './PicPicker.vue'
import {
  draftsFromTask,
  subtaskDueProblem,
  toCreatePayload,
  toPayload,
  type SubtaskDraft,
} from '../utils/subtask'
import { ApiError } from '../api/client'
import { uploadAttachment } from '../api/attachments'
import {
  createTask,
  setTaskLabels,
  stopSeries,
  updateTask,
  type ScheduleBody,
  type TaskDetail,
} from '../api/tasks'
import type { PicCandidate } from '../api/people'
import type { LabelItem } from '../api/labels'
import { formatBytes, precheck } from '../utils/attachment'
import { urgencies, urgencyLabel, type Urgency } from '../utils/task'
import { useSessionStore } from '../stores/session'
import { listDireksiDivisions, listDivisions, type DivisionItem } from '../api/divisions'

const props = defineProps<{
  // Isian diisi ulang setiap kali open menjadi true. Halaman penuh memberi true sejak awal.
  open: boolean
  task: TaskDetail | null
  users: PicCandidate[]
  labels: LabelItem[]
}>()
// partial true berarti task tersimpan, tetapi ada lampiran yang gagal diunggah.
const emit = defineEmits<{ saved: [id: string, message: string, partial: boolean] }>()

const isEdit = computed(() => props.task !== null)
const session = useSessionStore()
// Brief hanya Manajer (FR-TASK-23), dari server: can.edit_brief per task, atau can_edit_brief akun saat membuat.
const canBrief = computed(() =>
  props.task ? props.task.can.edit_brief : session.user?.can_edit_brief === true,
)

const title = ref('')
const urgency = ref<Urgency>('medium')
// Urutan baris menentukan PIC pertama (tampilan dan urutan pemasangan). Divisi task tidak lagi mengikutinya (revisi 63 O2).
const subtasks = ref<SubtaskDraft[]>([])
const picIds = ref<number[]>([])
const labelIds = ref<number[]>([])
const description = ref('')
const startDate = ref('')
const dueDate = ref('')
const deliverableUrl = ref('')
const submitting = ref(false)
const error = ref<string | null>(null)
// Jadwal (revisi 19). applySeries hanya untuk Ubah task yang termasuk seri, bawaan menyala (keputusan 4).
const schedule = ref<ScheduleForm>(emptySchedule())
const applySeries = ref(true)
const stopping = ref(false)

function emptySchedule(): ScheduleForm {
  return { freq: 'none', skip_weekend: false, weekdays: [], month_day: 0, end_date: '' }
}
// Berkas brief ditahan di browser sampai task tersimpan, karena unggahan butuh ID task.
const pending = ref<File[]>([])
const pendingError = ref<string | null>(null)
// Detail tambahan terbuka otomatis saat berkas ditambahkan, supaya screenshot yang ditempel dengan
// Ctrl+V tidak masuk ke daftar yang tersembunyi.
const detailsOpen = ref(false)
function onDetailsToggle(e: Event) {
  detailsOpen.value = (e.target as HTMLDetailsElement).open
}

const progress = ref<{ index: number; total: number; fraction: number } | null>(null)
const existingBriefs = computed(() => props.task?.attachments.filter((a) => a.kind === 'brief').length ?? 0)

// Revisi 63 O2: divisi task tetap sejak dibuat. Akun berdivisi membuat task di divisinya; Admin memilih (revisi 73).
const ownDivision = computed(() => session.user?.division_id ?? null)
const chosenDivision = ref<number | null>(null)
const needsDivision = computed(() => !isEdit.value && ownDivision.value === null)
const taskDivision = computed(() => props.task?.division.id ?? ownDivision.value ?? chosenDivision.value)
const divisions = ref<DivisionItem[]>([])
const divisionsError = ref(false)
async function loadDivisions() {
  divisionsError.value = false
  try {
    divisions.value = (await listDivisions()).filter((d) => d.is_active)
  } catch {
    divisionsError.value = true
  }
}
// Revisi 73 dan 78: task divisi direksi hanya ke Manajer dari divisi di daftar lihat divisi direksi itu, langsung
// aktif tanpa pinjaman (server menolak PIC lain).
const isDireksiTask = computed(() =>
  props.task
    ? props.task.from_direksi
    : !!divisions.value.find((d) => d.id === taskDivision.value)?.is_direksi,
)
// null: daftar belum atau tidak terbaca, jadi calon tidak disaring dan server yang menolak.
const direksiViews = ref<number[] | null>(null)
watch(
  [isDireksiTask, taskDivision],
  async ([direksi, division]) => {
    direksiViews.value = null
    if (!direksi || !division) return
    if (division === session.user?.division_id && session.user.direksi_sees) {
      direksiViews.value = session.user.direksi_sees
      return
    }
    try {
      const res = await listDireksiDivisions()
      if (division === taskDivision.value) {
        direksiViews.value = res.divisions.find((d) => d.id === division)?.views ?? []
      }
    } catch {
      direksiViews.value = null
    }
  },
  { immediate: true },
)
const divisionName = computed(
  () =>
    props.task?.division.name ??
    (ownDivision.value ? session.user?.division_name : undefined) ??
    divisions.value.find((d) => d.id === taskDivision.value)?.name ??
    null,
)

// Hanya akun aktif dengan peran Staf, SPV, atau Manajer yang bisa jadi PIC; Direksi dan Admin tidak (revisi 63), akun AI
// juga tidak (revisi 68). Revisi 68 P4: calon dari semua divisi; dari divisi lain menunggu persetujuan Manajernya.
// PIC lama (termasuk akun AI dari data lama) tetap tampil supaya bisa dilepas.
const eligible = computed(() =>
  props.users.filter((u) => u.status !== 'nonaktif' && ['staff', 'spv', 'manager'].includes(u.role)),
)
const inDivision = (u: PicCandidate) => u.division_id === taskDivision.value
const picCandidates = computed(() =>
  eligible.value.filter(
    (u) =>
      picIds.value.includes(u.id) ||
      (!u.is_service &&
        (!isDireksiTask.value ||
          (u.role === 'manager' &&
            (direksiViews.value === null ||
              (u.division_id !== null && direksiViews.value.includes(u.division_id)))))),
  ),
)
// PIC aktif tersimpan dan PIC pinjaman yang menunggu, untuk tanda di chip.
const activePICs = computed(() => props.task?.assignees.map((a) => a.id) ?? [])
const pendingPICs = computed(
  () =>
    new Map(
      (props.task?.borrows ?? [])
        .filter((b) => b.subtask_id === null)
        .map((b) => [b.user.id, b.division.name]),
    ),
)
// Calon PIC sub task: divisi task dulu, lalu divisi lain dengan tanda persetujuan; PIC task terpilih paling atas.
const subtaskPicOptions = computed(() => {
  const chosen = new Set(picIds.value)
  const all = eligible.value
    .filter((u) => !u.is_service)
    .map((u) => ({
      id: u.id,
      name: inDivision(u) ? u.name : `${u.name} (${u.division_name}, perlu persetujuan)`,
      own: inDivision(u),
    }))
  const rank = (p: { id: number; own: boolean }) => (chosen.has(p.id) ? 0 : p.own ? 1 : 2)
  return all.sort((a, b) => rank(a) - rank(b)).map(({ id, name }) => ({ id, name }))
})
// Label divisi task atau label semua divisi; label lain yang sudah menempel tetap tampil (revisi 63 O2).
const labelOptions = computed(() =>
  props.labels.filter(
    (l) =>
      props.task?.labels.some((t) => t.id === l.id) ||
      (l.is_active && (l.division_id === null || l.division_id === taskDivision.value)),
  ),
)
// PIC lama yang kini nonaktif tidak ada di daftar akun, jadi namanya diambil juga dari detail task.
const nameById = computed(() => {
  const m = new Map<number, string>()
  props.users.forEach((u) => m.set(u.id, u.name))
  props.task?.assignees.forEach((a) => m.set(a.id, a.name))
  return m
})

watch(
  () => props.open,
  (open) => {
    if (!open) return
    const t = props.task
    error.value = null
    title.value = t?.title ?? ''
    urgency.value = t?.urgency ?? 'medium'
    subtasks.value = draftsFromTask(t)
    // PIC pinjaman yang menunggu ikut terpilih; server tidak menganggapnya PIC baru.
    picIds.value = [
      ...(t?.assignees.map((a) => a.id) ?? []),
      ...(t?.borrows.filter((b) => b.subtask_id === null).map((b) => b.user.id) ?? []),
    ]
    labelIds.value = t?.labels.map((l) => l.id) ?? []
    description.value = t?.description ?? ''
    startDate.value = t?.start_date ?? ''
    dueDate.value = t?.due_date ?? ''
    deliverableUrl.value = ''
    const sr = t?.series
    schedule.value = sr
      ? {
          freq: sr.freq,
          skip_weekend: sr.skip_weekend,
          weekdays: [...sr.weekdays],
          month_day: sr.month_day ?? 0,
          end_date: sr.end_date ?? '',
        }
      : emptySchedule()
    applySeries.value = true
    chosenDivision.value = null
    // Daftar divisi juga dipakai mengenali task Direksi saat membuat, jadi dimuat untuk semua pembuat.
    if (!isEdit.value && divisions.value.length === 0) void loadDivisions()
    pending.value = []
    pendingError.value = null
    detailsOpen.value = isEdit.value
  },
  { immediate: true },
)

function toggleLabel(id: number) {
  labelIds.value = labelIds.value.includes(id)
    ? labelIds.value.filter((l) => l !== id)
    : [...labelIds.value, id]
}

function addPending(files: File[]) {
  if (files.length) detailsOpen.value = true
  const problems: string[] = []
  for (const f of files) {
    const problem = precheck(f)
    if (problem) problems.push(problem)
    else pending.value.push(f)
  }
  pendingError.value = problems.length ? problems.join(' ') : null
}

function removePending(index: number) {
  pending.value.splice(index, 1)
}

// Penamaan tempelan sama dengan lampiran di detail task (revisi 36): tempel-<waktu>.<ext>.
function onPaste(e: ClipboardEvent) {
  const files = pastedFiles(e.clipboardData, new Date())
  // Tempelan teks biasa dibiarkan masuk ke kolom yang sedang difokus. Tanpa hak brief, berkas tempelan juga tidak
  // ditahan sebagai brief (unggahannya pasti ditolak).
  if (files.length === 0 || !canBrief.value) return
  e.preventDefault()
  addPending(files)
}

// Dipasang di document selama panel terbuka, supaya Ctrl+V bekerja dari kolom mana pun di form.
watch(
  () => props.open,
  (open) => {
    if (open) document.addEventListener('paste', onPaste)
    else document.removeEventListener('paste', onPaste)
  },
  { immediate: true },
)
onBeforeUnmount(() => document.removeEventListener('paste', onPaste))

// Lampiran brief task dan lampiran acuan tiap sub task diunggah setelah task jadi, karena butuh id.
// Lampiran sub task memakai endpoint lampiran sub task yang sudah ada, sebagai berkas acuan (kind brief, revisi 18).
async function uploadPending(id: string, subtaskIds: number[]): Promise<string[]> {
  const failed: string[] = []
  const jobs: { file: File; subtaskId?: number; where: string }[] = [
    ...pending.value.map((file) => ({ file, where: 'lampiran brief' })),
    ...subtasks.value.flatMap((s, i) =>
      subtaskIds[i]
        ? s.files.map((file) => ({ file, subtaskId: subtaskIds[i], where: `sub task ${i + 1}` }))
        : [],
    ),
  ]
  for (const [i, job] of jobs.entries()) {
    progress.value = { index: i + 1, total: jobs.length, fraction: 0 }
    try {
      await uploadAttachment(
        id,
        'brief',
        job.file,
        (f) => {
          if (progress.value) progress.value.fraction = f
        },
        job.subtaskId,
      ).promise
    } catch (err) {
      failed.push(
        `${job.file.name}, ${job.where} (${err instanceof ApiError ? err.message : 'gagal diunggah'})`,
      )
    }
  }
  progress.value = null
  return failed
}

const submitLabel = computed(() => {
  const p = progress.value
  if (p) return `Mengunggah lampiran ${p.index} dari ${p.total} (${Math.round(p.fraction * 100)}%)`
  if (submitting.value) return 'Menyimpan...'
  return isEdit.value ? 'Simpan perubahan' : 'Buat task'
})

function validate(): string | null {
  if (!title.value.trim()) return 'Judul wajib diisi.'
  if (needsDivision.value && !chosenDivision.value) return 'Pilih divisi task.'
  if (picIds.value.length === 0) return 'Pilih minimal satu PIC task.'
  const blank = subtasks.value.findIndex((s) => !s.title.trim())
  if (blank !== -1) return `Nama sub task nomor ${blank + 1} wajib diisi.`
  if (!isEdit.value) {
    for (const [i, s] of subtasks.value.entries()) {
      const problem = subtaskDueProblem(s.due_date, dueDate.value || null)
      if (problem) return `Sub task nomor ${i + 1}: ${problem}`
      const ref = s.reference_url.trim()
      if (ref && !/^https?:\/\//i.test(ref)) {
        return `Sub task nomor ${i + 1}: Tautan acuan harus diawali http:// atau https://.`
      }
    }
  }
  if (startDate.value && dueDate.value && dueDate.value < startDate.value) {
    return 'Deadline tidak boleh lebih awal dari tanggal mulai.'
  }
  const url = isEdit.value ? '' : deliverableUrl.value.trim()
  if (url && !/^https?:\/\//i.test(url)) return 'Tautan deliverable harus diawali http:// atau https://.'
  const sc = schedule.value
  if (sc.freq === 'weekly' && sc.weekdays.length === 0)
    return 'Pilih minimal satu hari untuk pengulangan mingguan.'
  return null
}

function scheduleBody(): ScheduleBody {
  return { ...schedule.value, apply_to_series: applySeries.value }
}

// Seri yang sudah dihentikan tidak dikirim lagi: bagiannya hanya baca, dan kirimannya akan ditolak server.
function scheduleForUpdate(t: TaskDetail): ScheduleBody | undefined {
  if (t.series && !t.series.active) return undefined
  return scheduleBody()
}

async function onStopSeries() {
  const t = props.task
  if (!t || stopping.value) return
  stopping.value = true
  error.value = null
  try {
    await stopSeries(t.id)
    emit('saved', t.id, `Pengulangan ${t.id} dihentikan. Kemunculan yang sudah ada tidak berubah.`, false)
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : 'Terjadi kesalahan yang tidak terduga. Coba lagi.'
  } finally {
    stopping.value = false
  }
}

function sameIds(a: number[], b: number[]) {
  return a.length === b.length && [...a].sort().every((v, i) => v === [...b].sort()[i])
}

async function submit() {
  if (submitting.value) return
  error.value = validate()
  if (error.value) return

  const fields = {
    title: title.value.trim(),
    description: description.value.trim(),
    urgency: urgency.value,
    pic_ids: picIds.value,
    start_date: startDate.value,
    due_date: dueDate.value,
  }
  submitting.value = true
  try {
    const t = props.task
    let id: string
    let message: string
    let subtaskIds: number[] = []
    if (t) {
      const { version } = await updateTask(t.id, t.version, {
        ...fields,
        subtasks: toPayload(subtasks.value),
        schedule: scheduleForUpdate(t),
      })
      // Label punya endpoint sendiri karena Staf PIC juga boleh mengubahnya; dikirim hanya bila berubah.
      if (
        !sameIds(
          labelIds.value,
          t.labels.map((l) => l.id),
        )
      )
        await setTaskLabels(t.id, version, labelIds.value)
      id = t.id
      message = `${t.id} disimpan.`
    } else {
      const created = await createTask({
        ...fields,
        deliverable_url: deliverableUrl.value.trim(),
        label_ids: labelIds.value,
        subtasks: toCreatePayload(subtasks.value),
        schedule: schedule.value.freq === 'none' ? undefined : scheduleBody(),
        division_id: chosenDivision.value ?? undefined,
      })
      id = created.id
      subtaskIds = created.subtask_ids
      message = `${id} dibuat dan masuk ke Requested.`
    }

    // Task sudah tersimpan di titik ini. Lampiran yang gagal tidak membatalkannya; pesannya menyebut berkas
    // mana yang gagal, dan panel detail terbuka sesudahnya supaya bisa diunggah ulang di sana.
    const failed = await uploadPending(id, subtaskIds)
    pending.value = []
    if (failed.length) {
      message += ` ${failed.length} lampiran gagal diunggah: ${failed.join('; ')}. Unggah ulang dari detail task.`
    }
    emit('saved', id, message, failed.length > 0)
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : 'Terjadi kesalahan yang tidak terduga. Coba lagi.'
  } finally {
    submitting.value = false
  }
}

// Tombol kirim ada di luar form (kaki panel atau bar aksi halaman) dan memakai atribut form="task-form".
defineExpose({ submitting, submitLabel })

const inputClass = 'mt-1 block min-h-11 w-full rounded-card border border-line bg-surface px-3'
const optionClass =
  'flex min-h-11 cursor-pointer items-center justify-center rounded-card border border-line px-3 text-sm font-medium hover:bg-canvas has-[:checked]:border-mark has-[:checked]:bg-progress-bg has-[:checked]:text-progress-fg has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-mark'
</script>

<template>
  <form id="task-form" class="space-y-5" novalidate @submit.prevent="submit">
    <p v-if="error" role="alert" class="rounded-card bg-danger-bg p-3 text-sm text-danger">{{ error }}</p>

    <div>
      <label for="task-title" class="block text-sm font-medium">Judul (wajib)</label>
      <input
        id="task-title"
        v-model="title"
        type="text"
        maxlength="200"
        autocomplete="off"
        autofocus
        :class="inputClass"
      />
    </div>

    <!-- Revisi 16: tenggat tepat di bawah judul, karena keduanya yang paling sering diisi. -->
    <div>
      <label for="task-due" class="block text-sm font-medium">Deadline</label>
      <input id="task-due" v-model="dueDate" type="date" :min="startDate || undefined" :class="inputClass" />
    </div>

    <fieldset>
      <legend class="text-sm font-medium">Urgency (wajib)</legend>
      <div class="mt-1 grid grid-cols-4 gap-2">
        <label v-for="u in urgencies" :key="u" :class="optionClass">
          <input v-model="urgency" type="radio" name="task-urgency" :value="u" class="sr-only" />
          {{ urgencyLabel[u] }}
        </label>
      </div>
    </fieldset>

    <div v-if="needsDivision">
      <label for="task-division" class="text-sm font-medium">Divisi task (wajib)</label>
      <select
        id="task-division"
        v-model="chosenDivision"
        class="mt-1 block min-h-11 w-full rounded-card border border-line bg-surface px-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark"
        aria-describedby="task-division-hint"
        @change="picIds = []"
      >
        <option :value="null" disabled>Pilih divisi</option>
        <option v-for="d in divisions" :key="d.id" :value="d.id">{{ d.name }}</option>
      </select>
      <p id="task-division-hint" class="mt-1 text-sm text-ink-muted">
        Divisi tidak bisa diubah setelah task dibuat. PIC dari divisi lain menunggu persetujuan Manajernya.
      </p>
      <p v-if="divisionsError" class="mt-1 text-sm text-danger" role="alert">
        Daftar divisi gagal dimuat.
        <button type="button" class="min-h-11 underline" @click="loadDivisions">Coba lagi</button>
      </p>
    </div>

    <div>
      <p class="text-sm font-medium">PIC task (wajib)</p>
      <PicPicker
        v-model="picIds"
        :candidates="picCandidates"
        :names="nameById"
        :division="taskDivision"
        :active="activePICs"
        :pending="pendingPICs"
        :no-approval="isDireksiTask"
        subject="task ini"
        class="mt-1"
      />
      <p v-if="isDireksiTask && picCandidates.length === 0" class="mt-2 text-sm text-danger" role="alert">
        Belum ada Manajer aktif dari divisi di daftar lihat divisi direksi ini. Daftarnya diatur di
        Pengaturan.
      </p>
      <p class="mt-2 text-sm text-ink-muted" aria-live="polite">
        {{
          isDireksiTask
            ? 'Task divisi direksi hanya untuk Manajer dari divisi di daftar lihatnya. PIC langsung aktif tanpa persetujuan.'
            : divisionName
              ? `Divisi task: ${divisionName}. PIC dari divisi lain baru aktif setelah Manajer divisinya menyetujui.`
              : 'Pilih divisi task dulu untuk melihat calon PIC.'
        }}
      </p>
    </div>

    <div>
      <SubtaskEditor
        v-model="subtasks"
        :full="!isEdit"
        :pic-options="subtaskPicOptions"
        :task-due="dueDate || null"
      />
      <p class="mt-2 text-sm text-ink-muted">
        {{
          isEdit
            ? 'Di sini hanya nama dan urutan. Isi lain sub task diubah dari detail task.'
            : 'Boleh dikosongkan. PIC task dan Manajer bisa menambah sub task dari detail task.'
        }}
      </p>
    </div>

    <div>
      <label for="task-description" class="block text-sm font-medium">Deskripsi</label>
      <textarea
        id="task-description"
        v-model="description"
        rows="4"
        maxlength="5000"
        class="mt-1 block w-full rounded-card border border-line bg-surface px-3 py-2"
      />
    </div>

    <ScheduleFields
      v-model="schedule"
      v-model:apply="applySeries"
      :start-date="startDate"
      :due-date="dueDate"
      :in-series="!!task?.series"
      :series-active="task?.series?.active ?? false"
      :occurrence-date="task?.occurrence_date ?? null"
      :stopping="stopping"
      @stop="onStopSeries"
    />

    <details class="rounded-card border border-line" :open="detailsOpen" @toggle="onDetailsToggle">
      <summary class="flex min-h-11 cursor-pointer items-center px-3 font-medium">Detail tambahan</summary>
      <div class="space-y-4 border-t border-line p-3">
        <!-- Brief hanya Manajer (FR-TASK-23): Staf tidak ditawari unggahan yang pasti ditolak, saat membuat maupun
             mengubah task. Nilainya dari server: can.edit_brief per task, atau can_edit_brief akun saat membuat. -->
        <div v-if="canBrief">
          <p class="text-sm font-medium">Lampiran brief</p>
          <p v-if="existingBriefs" class="mt-1 text-sm text-ink-muted">
            Sudah ada {{ existingBriefs }} berkas. Unduh atau hapus dari detail task.
          </p>
          <FileDropzone class="mt-1" @files="addPending" />
          <!-- Ctrl+V tidak ada di ponsel, jadi petunjuknya hanya untuk perangkat dengan mouse. -->
          <p class="mt-1 hidden text-sm text-ink-muted pointer-fine:block">
            Screenshot juga bisa ditempel dengan Ctrl+V dari kolom mana pun di form ini.
          </p>
          <p v-if="pendingError" role="alert" class="mt-1 text-sm text-danger">{{ pendingError }}</p>
          <ul v-if="pending.length" class="mt-2 divide-y divide-line rounded-card border border-line">
            <li
              v-for="(f, i) in pending"
              :key="`${f.name}-${f.size}-${f.lastModified}-${i}`"
              class="flex items-center gap-3 py-1 pr-1 pl-3 text-sm"
            >
              <span class="min-w-0 flex-1 truncate" :title="f.name">{{ f.name }}</span>
              <span class="shrink-0 text-ink-muted">{{ formatBytes(f.size) }}</span>
              <button
                type="button"
                class="inline-flex size-11 shrink-0 items-center justify-center rounded-card hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark"
                :aria-label="`Batalkan ${f.name}`"
                @click="removePending(i)"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  class="size-5"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.75"
                  stroke-linecap="round"
                >
                  <path d="M6 6l12 12M18 6 6 18" />
                </svg>
              </button>
            </li>
          </ul>
        </div>

        <fieldset v-if="labelOptions.length > 0">
          <legend class="text-sm font-medium">Label</legend>
          <div class="mt-1 flex flex-wrap gap-2">
            <label
              v-for="l in labelOptions"
              :key="l.id"
              class="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-chip border border-line px-3 text-sm has-[:checked]:border-mark has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-mark"
              :style="{ backgroundColor: l.color, color: 'var(--color-tag-ink)' }"
            >
              <input
                type="checkbox"
                class="size-4 accent-mark"
                :checked="labelIds.includes(l.id)"
                @change="toggleLabel(l.id)"
              />
              {{ l.name }}
            </label>
          </div>
        </fieldset>

        <div>
          <label for="task-start" class="block text-sm font-medium">Tanggal mulai</label>
          <input
            id="task-start"
            v-model="startDate"
            type="date"
            :max="dueDate || undefined"
            :class="inputClass"
          />
        </div>

        <!-- Saat mengubah task, tautan Deliverable diatur di detail task sebagai daftar (revisi 72). -->
        <div v-if="!isEdit">
          <label for="task-link" class="block text-sm font-medium">Tautan deliverable</label>
          <input
            id="task-link"
            v-model="deliverableUrl"
            type="url"
            inputmode="url"
            placeholder="https://"
            :class="inputClass"
          />
        </div>
      </div>
    </details>
  </form>
</template>
