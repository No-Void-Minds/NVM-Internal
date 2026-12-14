import { ref, watch } from 'vue'

// Revisi 71: status buka-tutup panel lipat di kolom kiri papan, diingat per browser. localStorage bisa dilarang
// (mode privat, kebijakan perusahaan); bila gagal, panel memakai bawaannya tanpa galat.
export function usePanelOpen(key: string, fallback: boolean) {
  let saved: string | null = null
  try {
    saved = localStorage.getItem(key)
  } catch {
    saved = null
  }
  const open = ref(saved === '1' ? true : saved === '0' ? false : fallback)
  watch(open, (v) => {
    try {
      localStorage.setItem(key, v ? '1' : '0')
    } catch {
      // Tidak tersimpan: panel tetap berfungsi, hanya tidak diingat.
    }
  })
  return open
}
