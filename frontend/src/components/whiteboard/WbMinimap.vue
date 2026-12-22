<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch, watchEffect } from 'vue'
import { bounds, toWorld, type Card, type Viewport } from '../../utils/whiteboard'

// Revisi 80 O3: komponen sendiri dan tampilan dibaca lewat fungsi, supaya menggeser kanvas hanya me-render ulang
// minimap, bukan seluruh halaman papan beserta 500 kartunya.
const props = defineProps<{ cards: Card[]; size: { w: number; h: number }; viewOf: () => Viewport }>()
const emit = defineEmits<{ go: [x: number, y: number] }>()

const W = 160
const H = 100
type R = { x: number; y: number; w: number; h: number }
const screen = computed(() => {
  const v = props.viewOf()
  const tl = toWorld(v, 0, 0)
  return { x: tl.x, y: tl.y, w: props.size.w / v.zoom, h: props.size.h / v.zoom }
})
// Batas peta memakai posisi layar terakhir yang diam 150 ms. Saat papan terlihat utuh, batasnya sama dengan layar,
// jadi tanpa jeda ini setiap gerakan geser memindah dan memaint ulang 500 persegi (frame p95 26,6 lawan 13,4 ms).
// Selama geser bingkai layar tetap bergerak dan terpotong di tepi minimap, lalu minimap menyesuaikan diri.
const settled = ref(screen.value)
let still = 0
watch(screen, (r) => {
  window.clearTimeout(still)
  still = window.setTimeout(() => (settled.value = r), 150)
})
onBeforeUnmount(() => window.clearTimeout(still))
const m = computed(() => {
  if (props.cards.length === 0 || props.size.w === 0) return null
  const b = bounds([...props.cards, settled.value])!
  const scale = Math.min(W / b.w, H / b.h)
  return { b, scale, rects: props.cards.map((c) => ({ id: c.id, ...map(c, b, scale) })) }
})
// Bingkai layar ditulis langsung ke elemennya sebagai transform, supaya geser tidak me-render ulang daftar persegi
// kartu dan tidak memaint ulang apa pun (bingkainya layer sendiri).
const scr = ref<HTMLElement | null>(null)
watchEffect(
  () => {
    const el = scr.value
    if (!el || !m.value) return
    const r = map(screen.value, m.value.b, m.value.scale)
    el.style.transform = `translate(${r.x}px, ${r.y}px)`
    el.style.width = `${r.w}px`
    el.style.height = `${r.h}px`
  },
  { flush: 'post' },
)
function map(r: R, b: R, scale: number) {
  return {
    x: (r.x - b.x) * scale,
    y: (r.y - b.y) * scale,
    w: Math.max(1, r.w * scale),
    h: Math.max(1, r.h * scale),
  }
}

function onClick(e: MouseEvent) {
  const v = m.value
  if (!v) return
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
  emit('go', v.b.x + (e.clientX - r.left) / v.scale, v.b.y + (e.clientY - r.top) / v.scale)
}
</script>

<template>
  <!-- Dekoratif untuk pembaca layar; navigasi aksesibel lewat panah dan Pas ke layar. Ukuran luar 160 x 100 dengan
       border di dalamnya, sama seperti saat border ada di svg. Layer sendiri (will-change): 500 persegi di atas dunia
       yang bergerak tidak lagi diuji tumpang tindih satu per satu setiap frame (geser p95 26,6 ke 13,4 ms). -->
  <div
    v-if="m"
    aria-hidden="true"
    class="absolute right-2 bottom-16 z-20 cursor-pointer overflow-hidden rounded-card border will-change-transform border-line bg-surface"
    :style="{ width: `${W}px`, height: `${H}px` }"
    @click="onClick"
  >
    <svg :width="W" :height="H" class="block">
      <rect
        v-for="r in m.rects"
        :key="r.id"
        :x="r.x"
        :y="r.y"
        :width="r.w"
        :height="r.h"
        class="wb-mini-card"
      />
    </svg>
    <div ref="scr" class="wb-mini-screen pointer-events-none absolute top-0 left-0" />
  </div>
</template>
