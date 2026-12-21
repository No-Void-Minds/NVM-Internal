import { apiGet, apiPost } from './client'
import type { AccessKind } from '../stores/session'

// Izin lihat divisi lain (revisi 68, docs/akses.md bagian 5). Semua keputusan dihitung server.
export type AccessState = 'pending' | 'active' | 'expired' | 'rejected' | 'cancelled' | 'revoked' | 'void'
type IdName = { id: number; name: string }

export type AccessRequest = {
  id: number
  requester: IdName
  requester_role: string
  from_division: IdName
  division: IdName
  kind: AccessKind
  until: string
  note: string | null
  state: AccessState
  decided_by: string | null
  decided_at: string | null
  reject_note: string | null
  ended_by: string | null
  ended_at: string | null
  created_at: string
  can_cancel: boolean
  can_decide: boolean
  can_revoke: boolean
}

// Revisi 68 P4: PIC dari divisi lain. mine: dibuat pengguna ini; can_decide: ia penyetuju divisi PIC.
export type BorrowState = 'pending' | 'approved' | 'rejected' | 'withdrawn'
export type PicBorrow = {
  id: number
  task_id: string
  task_title: string
  subtask_title: string | null
  user: IdName
  division: IdName
  task_division: IdName
  requested_by: IdName
  status: BorrowState
  decided_by: IdName | null
  decided_at: string | null
  reject_note: string | null
  created_at: string
  mine: boolean
  can_decide: boolean
}

export type AccessLists = {
  mine: AccessRequest[]
  incoming: AccessRequest[]
  borrows: PicBorrow[]
  can_ask: boolean
  can_decide: boolean
}

export type AccessTarget = {
  division: IdName
  approvers: string[]
  fallback: boolean
  max_days: number
  // Revisi 78: jenis yang boleh diminta pelaku ke divisi ini (Direksi dan Sekretaris tanpa Aktivitas dan Whiteboard).
  kinds: AccessKind[]
  requests: {
    id: number
    kind: AccessKind
    state: AccessState
    until: string
    reject_note: string | null
    created_at: string
  }[]
}

export const listAccess = () => apiGet<AccessLists>('/akses')
export const accessTarget = (division: number) => apiGet<AccessTarget>(`/akses/divisions/${division}`)
export const requestAccess = (body: {
  division_id: number
  kinds: AccessKind[]
  until: string
  note: string
}) => apiPost<{ ids: number[] }>('/akses/requests', body)
export const cancelAccess = (id: number) => apiPost<void>(`/akses/requests/${id}/cancel`)
export const approveAccess = (id: number) => apiPost<void>(`/akses/requests/${id}/approve`)
export const rejectAccess = (id: number, note: string) =>
  apiPost<void>(`/akses/requests/${id}/reject`, { note })
export const revokeAccess = (id: number) => apiPost<void>(`/akses/requests/${id}/revoke`)
export const approveBorrow = (id: number) => apiPost<void>(`/akses/borrows/${id}/approve`)
export const rejectBorrow = (id: number, note: string) =>
  apiPost<void>(`/akses/borrows/${id}/reject`, { note })

export const accessKindLabel: Record<AccessKind, string> = {
  task: 'Task',
  arsip: 'Arsip',
  aktivitas: 'Aktivitas',
  timeline: 'Timeline',
  whiteboard: 'Whiteboard',
}
