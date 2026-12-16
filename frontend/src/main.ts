import { createApp } from 'vue'
import { createPinia } from 'pinia'
// D-DIN dimuat lewat @font-face di style.css dari /fonts. JetBrains Mono khusus ID task, kode, dan angka tabular.
import '@fontsource/jetbrains-mono/400.css'
import '@fontsource/jetbrains-mono/500.css'
import './style.css'
import App from './App.vue'
import { router } from './router'
import { installKeyboard } from './composables/useKeyboard'

const app = createApp(App)
app.use(createPinia())
app.use(router)
installKeyboard()

// Chunk halaman awal diunduh bersamaan dengan cek sesi, bukan sesudahnya: router baru memuat komponen lazy setelah
// guard selesai, dan itu menambah satu round trip saat task atau whiteboard dibuka langsung dari tautan.
for (const record of router.resolve(location.pathname + location.search).matched) {
  const page = record.components?.default
  if (typeof page === 'function') void (page as () => Promise<unknown>)().catch(() => {})
}

// Tunggu pengecekan sesi pertama selesai, supaya layout aplikasi tidak sempat berkedip sebelum halaman Masuk.
// Ditolak hanya bila navigasi pertama dibatalkan karena browser sedang pindah ke ?kembali= di luar aplikasi (dashboard,
// studio); halaman ini segera ditinggalkan, jadi tidak perlu dipasang.
router
  .isReady()
  .then(() => app.mount('#app'))
  .catch(() => {})

// Revisi 65 M1: service worker di setiap muat (halaman cadangan offline untuk aplikasi yang dipasang). Izin push tetap
// hanya diminta dari klik tombol (pushDevice.ts). Galat diabaikan: aplikasi tetap jalan tanpa service worker.
if ('serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {})
  })
}
