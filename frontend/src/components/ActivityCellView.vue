<script setup lang="ts">
import type { ActivityCell } from '../api/activities'
import { computed } from 'vue'
import ActivityThumb from './ActivityThumb.vue'
import OutputLinks from './OutputLinks.vue'
import { outputParts } from '../utils/outputLink'

// Satu sel tabel Aktivitas (revisi 21): ringkasan isi, dipotong tiga baris, dengan tombol selebar sel yang
// membuka dialog. Sel kosong dibiarkan kosong secara visual, hanya pembaca layar yang diberi tahu.
const props = defineProps<{ cell: ActivityCell; openLabel: string }>()
const emit = defineEmits<{ open: [Event] }>()

const hasLink = computed(() => outputParts(props.cell.output).some((p) => p.type === 'link'))
// Thumbnail hanya untuk gambar pertama: cukup sebagai petunjuk isi, tanpa mengunduh semua lampiran.
const firstImage = () => props.cell.files.find((f) => f.mime_type.startsWith('image/'))
</script>

<template>
  <!-- Revisi 74: chip tautan (z-10) bisa memenuhi tengah sel di 360 px sehingga ketukan membuka tautan, bukan dialog.
       Bila ada chip, jalur kanan selebar 3.5rem dibiarkan kosong: di situ tombol sel selalu bisa diketuk (min 44x44). -->
  <div class="min-h-11 py-2 pl-3" :class="hasLink ? 'pr-14' : 'pr-3'">
    <span v-if="!cell.activity && !cell.output && cell.files.length === 0" class="sr-only">kosong</span>
    <p v-if="cell.activity" class="line-clamp-3 break-words whitespace-pre-line">{{ cell.activity }}</p>
    <template v-if="cell.output">
      <!-- Setiap URL jadi chip berlabel jenisnya (revisi 35), URL lengkapnya di title. Chip berada di atas tombol
           sel (z-10), jadi tautannya tetap bisa diklik sendiri. -->
      <OutputLinks v-if="hasLink" :output="cell.output" class="mt-1 text-ink-muted" />
      <p v-else class="mt-1 line-clamp-3 break-words whitespace-pre-line text-ink-muted">
        {{ cell.output }}
      </p>
    </template>
    <!-- Lampiran (revisi 24): ikon klip, jumlahnya, dan thumbnail gambar pertama. Isi lengkapnya di dialog. -->
    <p v-if="cell.files.length" class="mt-1 flex items-center gap-1 text-xs text-ink-muted">
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        class="size-4 shrink-0"
        fill="none"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path
          d="M21 12.5 12.5 21a4.95 4.95 0 0 1-7-7l8.5-8.5a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3l7.5-7.5"
        />
      </svg>
      {{ cell.files.length }} berkas
      <ActivityThumb
        v-if="firstImage()"
        :id="firstImage()!.id"
        :name="firstImage()!.name"
        :size="40"
        class="ml-1"
      />
    </p>
    <p v-if="cell.updated_by" class="mt-1 text-xs text-ink-muted">diubah {{ cell.updated_by }}</p>
  </div>
  <svg
    v-if="hasLink"
    aria-hidden="true"
    viewBox="0 0 24 24"
    class="pointer-events-none absolute top-1/2 right-4 size-4 -translate-y-1/2 text-ink-muted"
    fill="none"
    stroke="currentColor"
    stroke-width="1.75"
    stroke-linecap="round"
    stroke-linejoin="round"
    data-testid="sel-ubah"
  >
    <path d="M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
  </svg>
  <!-- Tombol selebar sel, bukan sel yang diberi role: klik dan Enter sama-sama membuka dialog. -->
  <button
    type="button"
    class="absolute inset-0 focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-mark"
    :aria-label="openLabel"
    @click="emit('open', $event)"
  ></button>
</template>
