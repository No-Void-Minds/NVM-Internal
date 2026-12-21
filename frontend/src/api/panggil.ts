import { apiGet, apiPost } from './client'
import type { Role } from '../utils/roles'

// Panggil tim (revisi 69). Sasaran dan batas kirim ditentukan server; pick_division true untuk Direksi dan Admin.
export type CallPerson = {
  id: number
  name: string
  username: string
  role: Role
  avatar_id: string | null
}

// divisions (revisi 78): pilihan divisi Direksi dan Sekretaris; tidak ada untuk Admin, yang memilih semua divisi aktif.
export type CallTargets = {
  pick_division: boolean
  division_id: number | null
  people: CallPerson[]
  divisions?: number[]
}

export function listCallTargets(division?: number, signal?: AbortSignal): Promise<CallTargets> {
  return apiGet<CallTargets>(`/panggil/targets${division ? `?division=${division}` : ''}`, signal)
}

export type CallInput = { division_id?: number; user_ids: number[]; everyone: boolean; message: string }

export function sendCall(input: CallInput): Promise<{ sent: number; names: string[] }> {
  return apiPost<{ sent: number; names: string[] }>('/panggil', input)
}

export const MAX_CALL_MESSAGE = 200
