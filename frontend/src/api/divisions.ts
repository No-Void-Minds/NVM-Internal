import { apiGet, apiPost, apiPut } from './client'

export type DivisionItem = {
  id: number
  name: string
  is_active: boolean
  deleted: boolean
  active_users: number
  // Revisi 66: divisi nonaktif yang boleh dihapus pelaku. Syarat akun dan task diperiksa server saat menghapus.
  can_delete?: boolean
  // Revisi 73: divisi khusus Direksi, tidak bisa dinonaktifkan atau dihapus.
  is_direksi: boolean
}

// Divisi yang dihapus (revisi 66) hanya dipakai halaman Audit log untuk menerjemahkan riwayat; pemilih dan filter
// lain tidak pernah menampilkannya.
export async function listDivisions(opts: { withDeleted?: boolean } = {}): Promise<DivisionItem[]> {
  const res = await apiGet<{ divisions: DivisionItem[] }>('/divisions')
  return opts.withDeleted ? res.divisions : res.divisions.filter((d) => !d.deleted)
}

export function createDivision(name: string) {
  return apiPost<{ id: number }>('/divisions', { name })
}

export function renameDivision(id: number, name: string) {
  return apiPut<void>(`/divisions/${id}`, { name })
}

export function setDivisionActive(id: number, active: boolean) {
  return apiPost<void>(`/divisions/${id}/${active ? 'activate' : 'deactivate'}`)
}

// Revisi 66: confirm adalah nama divisi yang diketik ulang, diperiksa juga di server.
export function deleteDivision(id: number, confirm: string) {
  return apiPost<void>(`/divisions/${id}/delete`, { confirm })
}

// Revisi 77: tautan Dashboard divisi. Server menolak (403) akun yang tidak berhak mengubahnya, juga untuk membaca.
export async function getDivisionDashboard(id: number): Promise<string> {
  return (await apiGet<{ url: string }>(`/divisions/${id}/dashboard`)).url
}

// Kosong berarti dikosongkan. Server merapikan spasi di tepi dan mengembalikan nilai yang disimpan.
export async function setDivisionDashboard(id: number, url: string): Promise<string> {
  return (await apiPut<{ url: string }>(`/divisions/${id}/dashboard`, { url })).url
}
