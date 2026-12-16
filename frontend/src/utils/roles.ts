// Urutan level (revisi 63): Direksi > Admin > Manajer > SPV > Staf. Pilihan di form mengikuti urutan ini.
export type Role = 'direksi' | 'admin' | 'manager' | 'spv' | 'staff'

export const roles: Role[] = ['direksi', 'admin', 'manager', 'spv', 'staff']

const labels: Record<Role, string> = {
  direksi: 'Direksi',
  admin: 'Admin',
  manager: 'Manajer',
  spv: 'SPV',
  staff: 'Staf',
}

export function roleLabel(role: Role): string {
  return labels[role] ?? role
}

// Peran yang divisinya dipilih di form. Admin tanpa divisi; Direksi otomatis di divisi Direksi dan akun layanan di
// Commerce, ditetapkan server (revisi 73).
export function roleHasDivision(role: Role): boolean {
  return role !== 'direksi' && role !== 'admin'
}
