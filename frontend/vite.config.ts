import { createHash } from 'node:crypto'
import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'

// Revisi 74: penanda versi build untuk banner "Versi baru". Versinya hash dari nama berkas bundle (nama berkas sudah
// berisi hash isi), jadi berubah setiap kode berubah tanpa butuh git di dalam image. Ditanam di index.html sebagai
// <meta name="nvm-version"> dan ditulis ke /version.json, yang disajikan nginx dengan no-store. Hanya saat build:
// dev tanpa meta, jadi banner tidak pernah muncul di dev.
function buildVersion(): Plugin {
  return {
    name: 'nvm-version',
    apply: 'build',
    enforce: 'post',
    generateBundle(_, bundle) {
      const html = bundle['index.html']
      if (!html || html.type !== 'asset') return
      const names = Object.keys(bundle)
        .filter((f) => f !== 'index.html')
        .sort()
      const version = createHash('sha256').update(names.join('\n')).digest('hex').slice(0, 12)
      html.source = String(html.source).replace(
        '</head>',
        `  <meta name="nvm-version" content="${version}" />\n  </head>`,
      )
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version }) + '\n' })
    },
  }
}

export default defineConfig({
  plugins: [vue(), tailwindcss(), buildVersion()],
  build: {
    // Font tidak pernah disisipkan sebagai data: URI. CSP produksi font-src 'self' memblokir data:, dan subset kecil
    // JetBrains Mono (di bawah batas 4 KB bawaan Vite) dulu tersisip sehingga gagal dimuat (terlihat di uji wss W2).
    assetsInlineLimit: (file) => (/\.(woff2?|ttf|otf)$/.test(file) ? false : undefined),
  },
  server: {
    // Frontend dan API tampil satu origin, sama seperti nanti di belakang Nginx,
    // jadi cookie sesi tidak butuh pengaturan CORS (Sprint 1).
    proxy: {
      '/api': {
        // VITE_API_TARGET hanya untuk uji restart backend (scripts/e2e/uji-restart.mjs), yang menjalankan backend
        // dan Vite kedua di port lain supaya backend dev yang sedang dipakai tidak ikut dimatikan.
        target: process.env.VITE_API_TARGET ?? 'http://127.0.0.1:8080',
        // Host asli dari browser harus sampai ke backend; cek Origin (CSRF) membandingkan keduanya.
        changeOrigin: false,
        // WebSocket Whiteboard ikut diteruskan, sama seperti location /api/whiteboard/ws di nginx.conf.
        ws: true,
      },
    },
  },
})
