<script setup lang="ts">
// Revisi 75: satu pola kepala panel lipat di kolom kiri papan (To Do dan Panggil). Panah ke bawah saat tertutup,
// berputar saat terbuka; panah ">" dulu terbaca seperti tautan pindah halaman.
defineProps<{ title: string; summary: string; open: boolean; controls: string }>()
defineEmits<{ toggle: [] }>()
</script>

<template>
  <header class="flex shrink-0 items-center gap-1 px-1 py-0.5">
    <h2 class="min-w-0 flex-1">
      <button
        type="button"
        class="flex min-h-11 w-full items-center gap-2 rounded-card px-2 text-left hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark"
        :aria-expanded="open"
        :aria-controls="controls"
        @click="$emit('toggle')"
      >
        <span class="font-semibold">{{ title }}</span>
        <span class="min-w-0 flex-1 truncate text-sm text-ink-muted">{{ summary }}</span>
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          class="size-4 shrink-0 transition-transform duration-150 motion-reduce:transition-none"
          :class="open ? 'rotate-180' : ''"
          fill="none"
          stroke="currentColor"
          stroke-width="1.75"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
    </h2>
    <slot />
  </header>
</template>
