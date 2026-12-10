<script setup lang="ts">
defineProps<{ title?: string; description?: string }>()
</script>

<template>
  <!-- Kepala semua halaman: ukuran judul, jarak, dan posisi aksi sama di setiap rute (Sprint 11c). Di bawah 768 px
       judul 20 px dan deskripsi disembunyikan, supaya isi halaman tidak terdorong ke layar kedua (revisi 65 M1). -->
  <div class="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
    <div class="min-w-0">
      <h1 class="text-xl font-bold break-words md:text-2xl">
        <slot name="title">{{ title }}</slot>
      </h1>
      <p v-if="description" class="mt-1 text-ink-muted max-md:hidden">{{ description }}</p>
    </div>
    <div v-if="$slots.actions || $slots.primary" class="flex flex-wrap items-center gap-2">
      <slot name="actions" />
      <!-- Aksi utama halaman: di ponsel menempel di atas bar bawah, di zona jempol (.aksi-utama di style.css). -->
      <div v-if="$slots.primary" class="aksi-utama" data-testid="aksi-utama">
        <slot name="primary" />
      </div>
    </div>
  </div>
</template>
