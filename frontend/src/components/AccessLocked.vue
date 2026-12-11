<script setup lang="ts">
// Keadaan terkunci saat server menjawab no_access: divisi lain tanpa izin, atau izin yang habis atau dicabut saat
// halaman terbuka (docs/akses.md bagian 6).
import { askAccess } from '../utils/akses'
import { accessKindLabel } from '../api/akses'
import type { AccessKind } from '../stores/session'

const props = defineProps<{ kind: AccessKind; division: { id: number; name: string } }>()
const emit = defineEmits<{ back: [] }>()
</script>

<template>
  <section role="alert" class="mt-6 rounded-card border border-line bg-surface p-5">
    <div class="flex items-start gap-3">
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        class="mt-0.5 size-5 shrink-0 text-ink-muted"
        fill="none"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <rect x="5" y="11" width="14" height="10" rx="2" />
        <path d="M8 11V8a4 4 0 0 1 8 0v3" />
      </svg>
      <div class="min-w-0">
        <p class="font-medium">
          Kamu belum punya akses melihat {{ accessKindLabel[props.kind] }} {{ props.division.name }}.
        </p>
        <p class="mt-1 text-ink-muted">
          Minta akses ke Manajer {{ props.division.name }}. Akses hanya untuk melihat.
        </p>
        <div class="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            class="inline-flex min-h-11 items-center rounded-card bg-accent px-4 font-medium text-on-accent hover:bg-accent-hover md:active:translate-y-px"
            @click="askAccess(props.kind, props.division)"
          >
            Minta akses
          </button>
          <button
            type="button"
            class="inline-flex min-h-11 items-center rounded-card border border-line bg-surface px-4 font-medium hover:bg-canvas md:active:translate-y-px"
            @click="emit('back')"
          >
            Kembali ke divisiku
          </button>
        </div>
      </div>
    </div>
  </section>
</template>
