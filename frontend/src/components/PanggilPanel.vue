<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, useId } from 'vue'
import PanggilCard from './PanggilCard.vue'

// Tombol "Panggil" di bar papan dengan panelnya (revisi 69), pola yang sama dengan TodoPanel: panel melayang mulai
// 640 px, lembar dari bawah di bawahnya. Mode menu dipakai menu Lainnya di ponsel: tanpa tombol, selalu lembar,
// dibuka lewat openSheet(), dan fokus dikembalikan pemanggil lewat event closed.
const props = defineProps<{ menu?: boolean }>()
const emit = defineEmits<{ closed: [] }>()
const uid = useId()

const open = ref(false)
const sheet = ref(false)
const trigger = ref<HTMLButtonElement | null>(null)
const panel = ref<HTMLElement | null>(null)

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') close()
}

function onPointerDown(e: Event) {
  const t = e.target as Node
  if (panel.value?.contains(t) || trigger.value?.contains(t)) return
  close()
}

function listen(on: boolean) {
  const fn = on ? document.addEventListener : document.removeEventListener
  fn('keydown', onKeydown as EventListener)
  fn('pointerdown', onPointerDown)
}

async function toggle() {
  if (open.value) {
    close()
    return
  }
  sheet.value = props.menu || !window.matchMedia('(min-width: 640px)').matches
  open.value = true
  listen(true)
  await nextTick()
  // Revisi 75: panel melayang setinggi sisa layar di bawah pemicunya, supaya daftar nama yang menyusut dan tombol
  // Panggil di kaki panel tetap terlihat tanpa menggulir halaman.
  if (!sheet.value && panel.value) {
    panel.value.style.maxHeight = `${window.innerHeight - panel.value.getBoundingClientRect().top - 16}px`
  }
  panel.value?.querySelector<HTMLElement>('select, input, button')?.focus()
}

function close() {
  if (!open.value) return
  open.value = false
  listen(false)
  if (props.menu) emit('closed')
  else trigger.value?.focus()
}

defineExpose({ openSheet: () => (open.value ? undefined : toggle()) })

onBeforeUnmount(() => listen(false))
</script>

<template>
  <div class="relative">
    <button
      v-if="!menu"
      ref="trigger"
      type="button"
      class="inline-flex min-h-11 items-center gap-2 rounded-card border border-line bg-surface px-3 font-medium hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark"
      :aria-expanded="open"
      :aria-controls="`${uid}-panel`"
      @click="toggle"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        class="size-5"
        fill="none"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0M2 4l2 2M22 4l-2 2" />
      </svg>
      Panggil
    </button>

    <div v-if="open && sheet" class="fixed inset-0 z-40 bg-scrim" aria-hidden="true" @click="close" />
    <div
      v-if="open"
      :id="`${uid}-panel`"
      ref="panel"
      role="dialog"
      aria-label="Panggil"
      class="flex flex-col overflow-y-auto border-line bg-surface shadow-dialog"
      :class="
        sheet
          ? 'fixed inset-x-0 bottom-0 z-50 max-h-[85dvh] rounded-t-card border-t px-3 pt-2 pb-[calc(1rem+env(safe-area-inset-bottom))]'
          : 'absolute top-full left-0 z-40 mt-1 w-96 max-w-[calc(100vw-2rem)] rounded-card border p-2'
      "
    >
      <div class="mb-1 flex shrink-0 justify-end">
        <button
          type="button"
          aria-label="Tutup Panggil"
          class="inline-flex size-11 items-center justify-center rounded-card text-ink-muted hover:bg-canvas hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark"
          @click="close"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            class="size-5"
            fill="none"
            stroke="currentColor"
            stroke-width="1.75"
            stroke-linecap="round"
          >
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
      <PanggilCard class="min-h-0" />
    </div>
  </div>
</template>
