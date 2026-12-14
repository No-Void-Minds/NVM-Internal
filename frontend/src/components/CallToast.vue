<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

// Revisi 70: panggilan yang tiba saat tab ini terlihat juga tampil di dalam aplikasi, karena sistem operasi bisa
// tidak memunculkan notifikasi saat browser sedang di depan. sw.js mengirim pesannya hanya ke tab yang terlihat.
// Toast menetap sampai ditutup, sama dengan notifikasi panggilan (requireInteraction).
type Call = { id: number; title: string; body: string }

const calls = ref<Call[]>([])

function onMessage(e: MessageEvent) {
  const d = e.data
  if (d?.type !== 'panggilan' || typeof d.title !== 'string') return
  const id = Number.isInteger(d.id) ? d.id : Date.now()
  if (calls.value.some((c) => c.id === id)) return
  // Tiga terbaru saja, supaya tumpukan tidak menutupi layar ponsel.
  calls.value = [
    { id, title: d.title, body: typeof d.body === 'string' ? d.body : '' },
    ...calls.value,
  ].slice(0, 3)
}

function dismiss(id: number) {
  calls.value = calls.value.filter((c) => c.id !== id)
}

onMounted(() => {
  if (!('serviceWorker' in navigator)) return
  navigator.serviceWorker.addEventListener('message', onMessage)
  navigator.serviceWorker.startMessages()
})
onBeforeUnmount(() => navigator.serviceWorker?.removeEventListener('message', onMessage))
</script>

<template>
  <!-- Di atas bar bawah ponsel (5rem) dan di bawah menu serta sheet (z-40 ke atas). -->
  <div
    v-if="calls.length"
    class="fixed inset-x-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-30 flex flex-col gap-2 sm:left-auto sm:w-96 xl:bottom-4"
    data-testid="panggil-toast"
  >
    <div
      v-for="c in calls"
      :key="c.id"
      role="alert"
      class="flex items-start gap-3 rounded-card border border-line bg-surface p-3 text-ink shadow-menu"
    >
      <svg
        viewBox="0 0 24 24"
        class="mt-0.5 size-5 shrink-0 text-accent"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
        <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
      </svg>
      <div class="min-w-0 flex-1">
        <p class="font-semibold break-words">{{ c.title }}</p>
        <p class="text-sm break-words text-ink-muted">{{ c.body }}</p>
      </div>
      <button
        type="button"
        class="-m-1 inline-flex size-11 shrink-0 items-center justify-center rounded-card hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark"
        :aria-label="`Tutup ${c.title}`"
        @click="dismiss(c.id)"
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
