<script setup lang="ts">
// Kepala bagian detail task (revisi 76): judul di kiri, aksi bagian di kanan. Tinggi minimal 44 px supaya kepala
// dengan dan tanpa tombol sama tingginya dan isi setiap bagian mulai di jarak yang sama.
defineProps<{ tag: string; title?: string }>()
</script>

<template>
  <div class="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1">
    <component :is="tag" class="text-base font-semibold"
      ><slot name="title">{{ title }}</slot></component
    >
    <div v-if="$slots.actions" class="flex flex-wrap gap-2"><slot name="actions" /></div>
  </div>
</template>
