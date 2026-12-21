// Urutan level (revisi 63 dan 78): Direksi > Sekretaris > Admin > Manajer > SPV > Staf. Pilihan di form mengikuti urutan
// ini.
export type Role = 'direksi' | 'sekretaris' | 'admin' | 'manager' | 'spv' | 'staff'

export const roles: Role[] = ['direksi', 'sekretaris', 'admin', 'manager', 'spv', 'staff']

const labels: Record<Role, string> = {
  direksi: 'Direksi',
  sekretaris: 'Sekretaris',
  admin: 'Admin',
  manager: 'Manajer',
  spv: 'SPV',
  staff: 'Staf',
}

export function roleLabel(role: Role): string {
  return labels[role] ?? role
}

// Peran yang divisinya dipilih di form. Admin tanpa divisi; akun layanan di Commerce, ditetapkan server (revisi 73).
// Direksi dan Sekretaris memilih divisi direksi (revisi 78).
export function roleHasDivision(role: Role): boolean {
  return role !== 'admin'
}

// Peran yang selalu di divisi direksi (revisi 78, trigger users_direksi_division).
export function isDireksiRole(role: Role | undefined | null): boolean {
  return role === 'direksi' || role === 'sekretaris'
}
