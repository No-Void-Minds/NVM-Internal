import { apiGet } from './client'
import type { RevisionSubtask, TaskSummary } from './tasks'
import type { TaskStatus, Urgency } from '../utils/task'
import type { Role } from '../utils/roles'
import type { DivisionFilter } from '../utils/boardQuery'

export type DueFilter = 'overdue' | 'today' | 'week' | 'none'

export type BoardQuery = {
  q?: string
  scope?: 'mine' | 'all'
  pic?: string
  division?: DivisionFilter
  label?: number
  urgency?: Urgency
  due?: DueFilter
  // Revisi 68 P4: sembunyikan kartu task divisi lain yang meminjam PIC dari tim ini. Hanya di klien.
  borrowed?: 'hide'
  // Revisi 73: sembunyikan kartu task Direksi. Hanya di klien.
  direksi?: 'hide'
}

export type BoardTask = TaskSummary & {
  move_to: TaskStatus[]
  revision_subtasks: RevisionSubtask[]
  revision_note_required: boolean
  // Revisi 45: pengguna peminta task ini tetapi bukan PIC task atau PIC sub task. Hanya penanda, bukan hak.
  requester_only?: boolean
  // Revisi 68 P4: task divisi lain yang meminjam PIC dari divisi pengguna ini (kartu "Dari tim ...").
  borrowed?: boolean
}
export type BoardColumn = { status: TaskStatus; count: number; tasks: BoardTask[] }
export type Board = { columns: BoardColumn[]; completed_days: number }

export type Person = {
  id: number
  name: string
  username: string
  role: Role
  division_name: string
  avatar_id: string | null
  // Revisi 63 O2: form task menyaring calon PIC menurut divisi task; akun layanan boleh di divisi mana pun.
  division_id: number | null
  is_service: boolean
}

export function getBoard(q: BoardQuery, signal?: AbortSignal): Promise<Board> {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(q)) {
    if (value !== undefined && value !== '') params.set(key, String(value))
  }
  const qs = params.toString()
  return apiGet<Board>(qs ? `/board?${qs}` : '/board', signal)
}

export async function listPeople(): Promise<Person[]> {
  return (await apiGet<{ people: Person[] }>('/people')).people
}
