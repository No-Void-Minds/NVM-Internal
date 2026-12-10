import { apiGet, apiPost, apiPut } from './client'

export type LabelItem = {
  id: number
  name: string
  color: string
  division_id: number | null
  division_name?: string
  is_active: boolean
  task_count: number
  // Revisi 63 O2: pelaku boleh mengubah dan menonaktifkan label ini. Hanya diisi GET /labels.
  can_manage?: boolean
  // Revisi 66: label nonaktif yang boleh dihapus pelaku. Dihitung server.
  can_delete?: boolean
}

export type LabelInput = { name: string; color: string; division_id: number | null }

// can_manage_shared: boleh membuat label untuk semua divisi (Direksi, Admin, AI); Manajer hanya label divisinya.
type LabelList = { labels: LabelItem[]; palette: string[]; can_manage_shared: boolean }

export async function listLabels(): Promise<LabelList> {
  return apiGet<LabelList>('/labels')
}

export function createLabel(input: LabelInput) {
  return apiPost<{ id: number }>('/labels', input)
}

export function updateLabel(id: number, input: LabelInput) {
  return apiPut<void>(`/labels/${id}`, input)
}

export function setLabelActive(id: number, active: boolean) {
  return apiPost<void>(`/labels/${id}/${active ? 'activate' : 'deactivate'}`)
}

// Revisi 66: confirm adalah nama label yang diketik ulang, diperiksa juga di server.
export function deleteLabel(id: number, confirm: string) {
  return apiPost<void>(`/labels/${id}/delete`, { confirm })
}
