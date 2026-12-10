<script setup lang="ts">
import { computed, ref, shallowRef, useId, watch } from 'vue'
import BaseDialog from '../BaseDialog.vue'
import { ApiError } from '../../api/client'
import { listBoards, type BoardOption } from '../../api/whiteboard'
import type { ShapeLink } from '../../utils/wbShapes'

// Revisi 57d5: tujuan konektor halaman lain, kartu di papan ini atau papan di aplikasi ini (bukan URL luar). Daftar
// papan dari server hanya memuat papan yang boleh dilihat pengguna.
const props = defineProps<{
  open: boolean
  current: string
  cards: { id: string; name: string }[]
  value: ShapeLink | null
}>()
const emit = defineEmits<{ close: []; pick: [link: ShapeLink] }>()

const uid = useId()
const boards = shallowRef<BoardOption[]>([])
const state = ref<'loading' | 'error' | 'ok'>('loading')
const loadError = ref('')
const choice = ref('')
const query = ref('')

watch(
  () => props.open,
  async (open) => {
    if (!open) return
    choice.value = props.value ? `${props.value.kind}:${props.value.id}` : ''
    query.value = ''
    state.value = 'loading'
    try {
      boards.value = (await listBoards()).boards
      state.value = 'ok'
    } catch (e) {
      loadError.value = e instanceof ApiError ? e.message : 'Daftar papan gagal dimuat.'
      state.value = 'error'
    }
  },
)

const match = (s: string) => s.toLowerCase().includes(query.value.trim().toLowerCase())
const cardList = computed(() => props.cards.filter((c) => match(c.name)).slice(0, 100))
const boardList = computed(() =>
  boards.value.filter((b) => b.id !== props.current && match(b.title)).slice(0, 100),
)

function submit() {
  const [kind, id] = choice.value.split(':')
  if ((kind === 'card' || kind === 'board') && id) emit('pick', { kind, id })
}

const btn =
  'inline-flex min-h-11 items-center justify-center rounded-card border border-line bg-surface px-3 font-medium hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark disabled:opacity-60'
const row = 'flex min-h-11 cursor-pointer items-center gap-2 rounded-card px-2 hover:bg-canvas'
</script>

<template>
  <BaseDialog :open="open" title="Tautkan ke kartu atau papan" @close="emit('close')">
    <form class="flex flex-col gap-3 px-5 py-4" novalidate @submit.prevent="submit">
      <label :for="`${uid}-q`" class="text-sm font-semibold">Cari tujuan</label>
      <input
        :id="`${uid}-q`"
        v-model="query"
        type="search"
        enterkeyhint="search"
        autocomplete="off"
        class="min-h-11 w-full rounded-card border border-line bg-surface px-3"
      />
      <div class="max-h-[50vh] overflow-y-auto">
        <fieldset>
          <legend class="py-1 text-sm font-semibold">Kartu di papan ini</legend>
          <p v-if="!cardList.length" class="px-2 py-1 text-sm text-ink-muted">Tidak ada kartu yang cocok.</p>
          <label v-for="c in cardList" :key="c.id" :class="row">
            <input
              v-model="choice"
              type="radio"
              :name="`${uid}-to`"
              :value="`card:${c.id}`"
              class="size-5 accent-[var(--color-mark)]"
            />
            <span class="min-w-0 break-words">{{ c.name }}</span>
          </label>
        </fieldset>
        <fieldset class="mt-3">
          <legend class="py-1 text-sm font-semibold">Papan</legend>
          <p v-if="state === 'loading'" role="status" class="px-2 py-1 text-ink-muted">
            Memuat daftar papan...
          </p>
          <p v-else-if="state === 'error'" role="alert" class="px-2 py-1 text-danger">{{ loadError }}</p>
          <p v-else-if="!boardList.length" class="px-2 py-1 text-sm text-ink-muted">
            Tidak ada papan yang cocok.
          </p>
          <label v-for="b in boardList" :key="b.id" :class="row">
            <input
              v-model="choice"
              type="radio"
              :name="`${uid}-to`"
              :value="`board:${b.id}`"
              class="size-5 accent-[var(--color-mark)]"
            />
            <span class="min-w-0 break-words">{{ b.title }}</span>
          </label>
        </fieldset>
      </div>
      <div class="flex flex-wrap justify-end gap-2">
        <button type="button" :class="btn" @click="emit('close')">Batal</button>
        <button type="submit" :class="btn" :disabled="!choice">Tautkan</button>
      </div>
    </form>
  </BaseDialog>
</template>
