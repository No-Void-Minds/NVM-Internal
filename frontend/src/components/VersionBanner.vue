<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'

// Revisi 74: PWA yang tidak pernah ditutup tetap memakai bundle lama. Versi build (meta dari plugin nvm-version di
// vite.config.ts) dibandingkan dengan /version.json saat tab kembali terlihat, saat pindah halaman, dan tiap 10 menit.
// Tidak pernah memuat ulang sendiri supaya isian yang sedang diketik tidak hilang; galat (offline, 5xx) diabaikan.
const current = document.querySelector('meta[name="nvm-version"]')?.getAttribute('content') ?? ''
const show = ref(false)
const router = useRouter()
let busy = false

async function check() {
  if (!current || busy) return
  busy = true
  try {
    const res = await fetch('/version.json', { cache: 'no-store', credentials: 'same-origin' })
    if (!res.ok) return
    const body: unknown = await res.json()
    const latest = (body as { version?: unknown } | null)?.version
    // Ditutup lalu masih beda di pengecekan berikutnya: tampil lagi.
    if (typeof latest === 'string' && latest !== '' && latest !== current) show.value = true
  } catch {
    // Offline atau jawaban bukan JSON: diam, dicoba lagi di pengecekan berikutnya.
  } finally {
    busy = false
  }
}

function reloadPage() {
  window.location.reload()
}

function onVisible() {
  if (document.visibilityState === 'visible') void check()
}

let timer = 0
let stopAfterEach: (() => void) | null = null
onMounted(() => {
  if (!current) return
  document.addEventListener('visibilitychange', onVisible)
  timer = window.setInterval(() => {
    if (document.visibilityState === 'visible') void check()
  }, 10 * 60_000)
  stopAfterEach = router.afterEach(() => void check())
})
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', onVisible)
  window.clearInterval(timer)
  stopAfterEach?.()
})
</script>

<template>
  <!-- Wadah live region selalu ada supaya pembaca layar mengumumkan isinya saat muncul. -->
  <div role="status">
    <div
      v-if="show"
      class="flex items-center gap-3 rounded-card border border-line bg-surface p-3 text-ink shadow-menu"
      data-testid="versi-baru"
    >
      <svg
        viewBox="0 0 24 24"
        class="size-5 shrink-0 text-accent"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M21 12a9 9 0 1 1-2.64-6.36M21 3v6h-6" />
      </svg>
      <p class="min-w-0 flex-1 text-sm font-medium break-words">Versi baru NVM Internal tersedia.</p>
      <button
        type="button"
        class="inline-flex min-h-11 shrink-0 items-center rounded-card bg-accent px-4 text-sm font-medium text-on-accent hover:bg-accent-hover active:translate-y-px"
        @click="reloadPage"
      >
        Muat ulang
      </button>
      <button
        type="button"
        class="-m-1 inline-flex size-11 shrink-0 items-center justify-center rounded-card hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark"
        aria-label="Tutup pemberitahuan versi baru"
        @click="show = false"
      >
        <svg
          viewBox="0 0 24 24"
          class="size-5"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          aria-hidden="true"
        >
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      </button>
    </div>
  </div>
</template>
