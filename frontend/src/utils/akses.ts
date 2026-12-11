import { reactive, ref } from 'vue'
import { ApiError } from '../api/client'
import { canSeeDivision, useSessionStore, type AccessKind } from '../stores/session'

// Popup minta akses dipasang sekali di AppShell; halaman mana pun membukanya lewat askAccess.
export const accessPrompt = reactive<{
  open: boolean
  kind: AccessKind
  division: { id: number; name: string }
}>({
  open: false,
  kind: 'task',
  division: { id: 0, name: '' },
})

export function askAccess(kind: AccessKind, division: { id: number; name: string }) {
  accessPrompt.kind = kind
  accessPrompt.division = { ...division }
  accessPrompt.open = true
}

// Naik setiap kali izin berubah (access_changed dari server atau permintaan baru), supaya halaman memuat ulang.
export const accessVersion = ref(0)

const officeDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' })

// Tanggal kantor n hari dari hari ini, YYYY-MM-DD, nilai yang dikirim ke server.
export function officeDatePlus(n: number): string {
  const [y, m, d] = officeDay.format(new Date()).split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

const longDay = new Intl.DateTimeFormat('id-ID', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})
const shortDay = new Intl.DateTimeFormat('id-ID', {
  day: 'numeric',
  month: 'short',
  timeZone: 'Asia/Jakarta',
})

// "Jumat, 19 Desember 2026" dari YYYY-MM-DD.
export function longDate(day: string): string {
  return longDay.format(new Date(`${day}T00:00:00Z`))
}

// Server menyimpan until sebagai awal hari sesudah tanggal terakhir, jadi tanggal yang ditampilkan mundur satu detik.
export function untilShort(until: string): string {
  return shortDay.format(new Date(Date.parse(until) - 1000))
}

// Divisi dari jawaban 403 no_access, untuk keadaan terkunci halaman. Galat lain: null.
export function lockedDivision(err: unknown): { id: number; name: string } | null {
  return err instanceof ApiError && err.noAccess?.division ? err.noAccess.division : null
}

// Filter divisi menampilkan semua divisi (docs/akses.md bagian 11). Memilih divisi tanpa izin membuka popup dan
// mengembalikan select ke nilai sebelumnya; true berarti pilihan boleh dipakai.
export function guardDivision(
  e: Event,
  kind: AccessKind,
  divisions: { id: number; name: string }[],
  current: string,
): boolean {
  const sel = e.target as HTMLSelectElement
  const d = divisions.find((x) => String(x.id) === sel.value)
  if (!d || canSeeDivision(useSessionStore().user, kind, d.id)) return true
  sel.value = current
  askAccess(kind, { id: d.id, name: d.name })
  return false
}
