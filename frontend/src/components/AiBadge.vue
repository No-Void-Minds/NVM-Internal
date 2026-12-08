<script setup lang="ts">
import { computed } from 'vue'
import { useSessionStore } from '../stores/session'

// Revisi 60: label "AI" untuk akun layanan (agen AI cocom), supaya semua orang tahu tindakan itu dari agen AI. Teks,
// bukan ikon: on-accent di atas accent (13,31:1 terang dan gelap) dengan garis line. Hanya tampil bila userId akun
// layanan.
const props = defineProps<{ userId: number | null | undefined }>()
const session = useSessionStore()
const shown = computed(() => props.userId != null && session.isService(props.userId))
</script>

<template>
  <span
    v-if="shown"
    class="inline-flex shrink-0 items-center rounded-sm border border-line bg-accent px-1 text-[11px] leading-4 font-semibold text-on-accent"
    title="Akun layanan: agen AI"
    data-ai-badge
    >AI<span class="sr-only"> (akun layanan)</span></span
  >
</template>
