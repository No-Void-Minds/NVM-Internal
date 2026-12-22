<script setup lang="ts">
import { computed } from 'vue'
import type { Viewport } from '../../utils/whiteboard'
import AiBadge from '../AiBadge.vue'

export type RemoteCursor = { key: string; name: string; user: number; color: number; x: number; y: number }

// Revisi 80 O3: kursor rekan dalam komponen sendiri dan tampilan dibaca lewat fungsi, supaya menggeser kanvas hanya
// me-render ulang kursor, bukan seluruh halaman papan.
const props = defineProps<{
  cursors: RemoteCursor[]
  size: { w: number; h: number }
  viewOf: () => Viewport
}>()

const list = computed(() => {
  const v = props.viewOf()
  return props.cursors.map((c) => {
    const sx = c.x * v.zoom + v.x
    const sy = c.y * v.zoom + v.y
    // Perkiraan lebar label (teks xs sekitar 7 px per huruf plus padding); cukup untuk memilih sisi.
    const labelW = c.name.length * 7.5 + 32
    return {
      ...c,
      flipX: sx + 20 + labelW > props.size.w,
      flipY: sy + 30 > props.size.h,
      style: { transform: `translate(${sx}px, ${sy}px)` },
    }
  })
})
</script>

<template>
  <div
    v-for="cur in list"
    :key="cur.key"
    aria-hidden="true"
    class="pointer-events-none absolute top-0 left-0 z-10 flex items-start"
    :style="cur.style"
    :data-collab="cur.color"
    data-testid="wb-cursor"
  >
    <svg viewBox="0 0 16 16" class="wb-cursor-arrow size-4"><path d="M1 1l5 14 2-6 6-2z" /></svg>
    <!-- Di dekat tepi kanan label pindah ke kiri panah, di dekat tepi bawah naik ke atasnya, supaya tidak
         terpotong kanvas. -->
    <span
      class="wb-remote-label absolute rounded-chip px-1.5 py-0.5 text-xs font-medium whitespace-nowrap"
      :class="[cur.flipX ? 'right-5' : 'left-5', cur.flipY ? 'bottom-1' : 'top-0']"
    >
      {{ cur.name }}
      <!-- Revisi 60: kursor agen AI cocom. -->
      <AiBadge :user-id="cur.user" class="ml-1" />
    </span>
  </div>
</template>
