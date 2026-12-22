<script setup lang="ts">
// Revisi 80 O3: isi slot dirender oleh komponen ini, jadi state reaktif yang dibacanya (garis, panduan, pegangan
// selama seret) hanya me-render ulang isi slot, bukan halaman papan beserta 500 kartunya. Tanpa elemen pembungkus,
// jadi DOM tetap sama.
</script>

<template>
  <slot />
</template>
