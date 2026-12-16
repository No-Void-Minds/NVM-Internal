import { apiGet, apiPost, apiPut, request } from './client'
import type { AbsenceType, TimelineCategory, TimelineEvent, TimelineScope } from '../utils/timeline'

// Timeline (revisi 30). Hak tulis dari server per divisi (revisi 63 O3): can_write untuk isian baru di divisi yang
// dilihat, can_edit per entri. division kosong berarti semua divisi. Tipe entri ada di utils/timeline.ts supaya
// test unit kalender tidak ikut memuat klien API.
export type { AbsenceType, TimelineCategory, TimelineEvent }
export type TimelineEventInput = {
  category: TimelineCategory
  title: string
  description: string
  start_date: string
  end_date: string
  user_id: number
  absence_type: AbsenceType | ''
  // Divisi kartu baru; diabaikan server saat mengubah.
  division_id?: number
  // Revisi 73: hanya jadwal di divisi Direksi yang boleh semua; kehadiran selalu divisi.
  scope: TimelineScope
}

export type TimelineNote = {
  id: number
  title: string
  body: string
  division_id: number
  division_name: string
  can_edit: boolean
}

const divisionParam = (division?: number) => (division ? `division=${division}` : '')

export function listTimelineEvents(month: string, division?: number, signal?: AbortSignal) {
  const d = divisionParam(division)
  return apiGet<{ events: TimelineEvent[]; can_write: boolean }>(
    `/timeline/events?month=${month}${d ? `&${d}` : ''}`,
    signal,
  )
}

export function createTimelineEvent(input: TimelineEventInput) {
  return apiPost<{ id: number }>('/timeline/events', input)
}

export function updateTimelineEvent(id: number, input: TimelineEventInput) {
  return apiPut<void>(`/timeline/events/${id}`, input)
}

export function deleteTimelineEvent(id: number) {
  return request<void>('DELETE', `/timeline/events/${id}`)
}

export function listTimelineNotes(division?: number, signal?: AbortSignal) {
  const d = divisionParam(division)
  return apiGet<{ notes: TimelineNote[]; can_write: boolean; can_reorder: boolean }>(
    `/timeline/notes${d ? `?${d}` : ''}`,
    signal,
  )
}

export function createTimelineNote(title: string, body: string, division?: number) {
  return apiPost<{ note: TimelineNote }>('/timeline/notes', { title, body, division_id: division })
}

export function updateTimelineNote(id: number, title: string, body: string) {
  return apiPut<void>(`/timeline/notes/${id}`, { title, body })
}

export function deleteTimelineNote(id: number) {
  return request<void>('DELETE', `/timeline/notes/${id}`)
}

export function reorderTimelineNotes(ids: number[], division?: number) {
  return apiPut<void>('/timeline/notes/order', { ids, division_id: division })
}
