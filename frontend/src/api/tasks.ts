import type { Freq } from '../utils/recurrence'
import { apiGet, apiPost, apiPut, request } from './client'
import type { TaskStatus, Urgency } from '../utils/task'
import type { TaskAttachment } from './attachments'

export type TaskPerson = {
  id: number
  name: string
  username: string
  avatar_id: string | null
  // Revisi 63 O2: PIC lama dari divisi lain, ditampilkan dengan tanda "beda divisi". Dihitung server.
  other_division?: boolean
}
// deleted (revisi 66): label yang dihapus tetap menempel di task lama dengan nama bertanda (dihapus).
export type TaskLabel = { id: number; name: string; color: string; is_active: boolean; deleted?: boolean }
export type TaskSubtask = {
  id: number
  title: string
  description: string
  // reference_url diisi yang menugaskan sebagai acuan. deliverable_url hanya salinan tautan hasil pertama
  // (revisi 76); daftar lengkapnya result_links.
  reference_url: string
  deliverable_url: string
  result_links: DeliverableLink[]
  created_by: string
  created_by_id: number | null
  done: boolean
  done_at: string | null
  done_by: string
  // Tenggat sub task (revisi 16), YYYY-MM-DD atau null.
  due_date: string | null
  // Catatan hasil dari yang mengerjakan (revisi 18), kosong bila belum diisi.
  result_note: string
  // Boleh mengunggah dan menghapus berkas sub task ini, dihitung server (revisi 18).
  can_attach: boolean
  // Dihitung backend dengan aturan yang sama dengan penolakan 403, jadi UI tidak menebak siapa yang boleh.
  can_check: boolean
  // Boleh diubah atau dihapus: pembuatnya, PIC-nya, PIC task (revisi 32), dan Manajer, selama task masih Requested
  // atau On Progress.
  can_edit: boolean
  assignees: TaskPerson[]
  attachments: TaskAttachment[]
}
// id kosong berarti sub task baru; backend memakainya untuk membedakan sub task lama yang hanya diubah.
export type SubtaskInput = { id?: number; title: string }

export type TaskSummary = {
  id: string
  title: string
  status: TaskStatus
  urgency: Urgency
  division: { id: number; name: string }
  start_date: string | null
  due_date: string | null
  solved_date: string | null
  version: number
  assignees: TaskPerson[]
  labels: TaskLabel[]
  subtask_total: number
  subtask_done: number
  // Revisi 22: semua PIC sub task, unik, urut menurut sub task pertama yang dipegang.
  subtask_pics: TaskPerson[]
  // Revisi 19: null bila tidak berulang.
  series_freq: Freq | null
  occurrence_date: string | null
  // Revisi 73 dan 78: task divisi direksi, kartu kuning berlabel from_label ("Dari Budi (Direksi)"). Dihitung server.
  from_direksi: boolean
  from_label: string
}

// Sub task milik pelaku yang sedang tercentang, yang bisa dibuka lagi saat mengembalikan task ke On Progress.
export type RevisionSubtask = { id: number; title: string }

export type SeriesInfo = {
  id: number
  freq: Freq
  skip_weekend: boolean
  weekdays: number[]
  month_day: number | null
  start_date: string | null
  end_date: string | null
  active: boolean
  // Dihitung server dengan aturan pembuat kemunculan; null bila seri berhenti atau habis.
  next_date: string | null
  due_offset_days: number | null
  // Sub task yang ikut di kemunculan berikutnya, dari templat seri (perbaikan revisi 19).
  template_subtasks: { title: string; pic: string }[]
  // false berarti sub task task ini sudah berbeda dengan templat. Dihitung server.
  template_matches: boolean
  // true berarti perubahan sub task di task ini langsung masuk templat selama seri aktif (revisi 29).
  latest_occurrence: boolean
}

// Bagian Jadwal yang dikirim ke server. Tidak dikirim berarti seri tidak disentuh.
export type ScheduleBody = {
  freq: Freq | 'none'
  skip_weekend: boolean
  weekdays: number[]
  month_day: number
  end_date: string
  apply_to_series?: boolean
}

export type TaskCan = {
  edit: boolean
  delete: boolean
  edit_labels: boolean
  edit_deliverable: boolean
  add_subtask: boolean
  move_to: TaskStatus[]
  // Pengguna ini PIC salah satu sub task (revisi 17). Hanya untuk teks; haknya sudah ada di move_to.
  subtask_pic: boolean
  // Boleh menghentikan pengulangan, juga lewat pilihan di dialog hapus (revisi 31); juga pembuat task (revisi 58).
  stop_series: boolean
  // Brief task induk hanya Manajer (FR-TASK-23), terpisah dari edit sejak revisi 58.
  edit_brief: boolean
}

export type TaskHistoryItem = {
  id: number
  occurred_at: string
  action: string
  actor_name: string
  actor_id: number | null
  old_value: Record<string, unknown> | null
  new_value: Record<string, unknown> | null
}

export type TaskDetail = TaskSummary & {
  description: string
  requested_by: { id: number; name: string }
  request_date: string
  // Revisi 72: Deliverable berisi daftar tautan, urut sesuai waktu ditambah.
  deliverable_links: DeliverableLink[]
  is_migrated: boolean
  series: SeriesInfo | null
  can: TaskCan
  // Revisi 22: terisi hanya untuk jalur revisi PIC sub task, sama dengan di papan.
  revision_subtasks: RevisionSubtask[]
  // true: catatan revisi wajib dan pilihan sub task opsional (PIC task dan Manajer, revisi 34). false: jalur PIC
  // sub task, wajib memilih dan alasannya opsional (revisi 22).
  revision_note_required: boolean
  history: TaskHistoryItem[]
  attachments: TaskAttachment[]
  subtasks: TaskSubtask[]
  // Revisi 64: permintaan ke pembuat task (terbaru dulu) dan jenis yang masih bisa dikirim pengguna ini.
  requests: TaskRequest[]
  can_request: TaskRequestKind[]
  // Revisi 68 P4: PIC dari divisi lain yang masih menunggu persetujuan Manajer divisinya. subtask_id null untuk PIC task.
  borrows: TaskBorrow[]
}

export type TaskBorrow = {
  id: number
  subtask_id: number | null
  user: TaskPerson
  division: { id: number; name: string }
}

export type TaskRequestKind = 'check' | 'delete'
export type TaskRequest = {
  id: number
  kind: TaskRequestKind
  status: 'open' | 'done' | 'rejected' | 'closed'
  reason: string
  resolve_note: string | null
  requested_by: { id: number; name: string }
  resolved_by_name: string | null
  created_at: string
  resolved_at: string | null
  can_resolve: boolean
}

export function createTaskRequest(id: string, kind: TaskRequestKind, reason: string) {
  return apiPost<{ id: number }>(`/tasks/${id}/requests`, { kind, reason })
}

export function rejectTaskRequest(id: string, requestId: number, reason: string) {
  return apiPost<void>(`/tasks/${id}/requests/${requestId}/reject`, { reason })
}

export type TaskFields = {
  schedule?: ScheduleBody
  title: string
  description: string
  urgency: Urgency
  pic_ids: number[]
  subtasks: SubtaskInput[]
  start_date: string
  due_date: string
  // Hanya dipakai saat membuat task, sebagai tautan Deliverable pertama (revisi 72). Ubah task tidak membawanya.
  deliverable_url?: string
}

export async function listTasks(scope: 'mine' | 'all'): Promise<TaskSummary[]> {
  const res = await apiGet<{ tasks: TaskSummary[] }>(scope === 'mine' ? '/tasks?scope=mine' : '/tasks')
  return res.tasks
}

export async function getTask(id: string): Promise<TaskDetail> {
  const res = await apiGet<{ task: TaskDetail }>(`/tasks/${id}`)
  return res.task
}

// subtask_ids urut sesuai form, dipakai untuk mengunggah lampiran acuan tiap sub task setelah task jadi.
// division_id wajib untuk akun tanpa divisi (Direksi, AI); akun berdivisi selalu membuat task di divisinya.
export function createTask(
  input: Omit<TaskFields, 'subtasks'> & {
    label_ids: number[]
    subtasks: CreateSubtaskInput[]
    division_id?: number
  },
) {
  return apiPost<{ id: string; subtask_ids: number[] }>('/tasks', input)
}

export function updateTask(id: string, version: number, input: TaskFields) {
  return apiPut<{ version: number }>(`/tasks/${id}`, { version, ...input })
}

export function setTaskLabels(id: string, version: number, labelIds: number[]) {
  return apiPut<{ version: number }>(`/tasks/${id}/labels`, { version, label_ids: labelIds })
}

export type DeliverableLink = { id: number; url: string }

export function addDeliverableLink(id: string, version: number, url: string) {
  return apiPost<{ version: number; id: number }>(`/tasks/${id}/deliverable-links`, { version, url })
}

export function removeDeliverableLink(id: string, version: number, linkId: number) {
  return request<{ version: number }>('DELETE', `/tasks/${id}/deliverable-links/${linkId}?version=${version}`)
}

export function addSubtaskResultLink(id: string, subtaskId: number, url: string) {
  return apiPost<{ id: number }>(`/tasks/${id}/subtasks/${subtaskId}/result-links`, { url })
}

export function removeSubtaskResultLink(id: string, subtaskId: number, linkId: number) {
  return request<void>('DELETE', `/tasks/${id}/subtasks/${subtaskId}/result-links/${linkId}`)
}

// subtaskIds hanya untuk PIC sub task yang mengembalikan Ready ke On Progress (revisi 22).
export function moveTask(id: string, version: number, to: TaskStatus, note = '', subtaskIds: number[] = []) {
  return apiPost<{ version: number; status: TaskStatus; solved_date: string | null }>(`/tasks/${id}/move`, {
    version,
    to,
    note,
    subtask_ids: subtaskIds,
  })
}

// Hentikan pengulangan (revisi 19). Kemunculan yang sudah ada tidak berubah.
export function stopSeries(id: string) {
  return apiPost<void>(`/tasks/${id}/stop-series`)
}

// stopSeries ikut menghentikan seri dalam transaksi yang sama (revisi 31). Hanya Manajer; server memeriksa ulang.
export function deleteTask(id: string, version: number, stopSeries = false) {
  return request<void>('DELETE', `/tasks/${id}?version=${version}${stopSeries ? '&stop_series=true' : ''}`)
}

export function setSubtaskDone(taskId: string, subtaskId: number, done: boolean) {
  return apiPut<void>(`/tasks/${taskId}/subtasks/${subtaskId}/done`, { done })
}

// Sub task di luar form Manajer: PIC task menyusun pekerjaannya sendiri dan boleh menugaskannya
// ke PIC task yang lain (revisi 7). picId 0 berarti belum ditugaskan.
export type SubtaskBody = {
  title: string
  description: string
  reference_url: string
  deliverable_url: string
  pic_id: number
  due_date: string
  // Tidak dikirim berarti catatan hasil lama dipertahankan server (revisi 18).
  result_note?: string
}

// Sub task dari form Buat task (revisi 16): isinya sama dengan Tambah sub task di detail, tanpa tautan hasil.
export type CreateSubtaskInput = Omit<SubtaskBody, 'deliverable_url' | 'result_note'>

export function addSubtask(taskId: string, body: SubtaskBody) {
  return apiPost<{ id: number }>(`/tasks/${taskId}/subtasks`, body)
}

export function updateSubtask(taskId: string, subtaskId: number, body: SubtaskBody) {
  return apiPut<void>(`/tasks/${taskId}/subtasks/${subtaskId}`, body)
}

export function deleteSubtask(taskId: string, subtaskId: number) {
  return request<void>('DELETE', `/tasks/${taskId}/subtasks/${subtaskId}`)
}
