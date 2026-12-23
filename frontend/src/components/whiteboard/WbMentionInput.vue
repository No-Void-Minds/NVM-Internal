<script setup lang="ts">
import { computed, nextTick, ref, useId } from 'vue'
import type { MentionPerson } from '../../api/whiteboard'

// Revisi 81: kolom komentar dengan daftar @. Teks yang terlihat memakai @Nama; toBody mengubahnya jadi <@id> sebelum
// dikirim, supaya sebutan tetap terstruktur. Daftar calon datang dari server (yang boleh melihat papan) dan server
// tetap memeriksa ulang saat disimpan.
const props = defineProps<{
  id: string
  label: string
  people: MentionPerson[] | null
  peopleError: string
  invalid?: boolean
  describedby?: string
}>()
const model = defineModel<string>({ required: true })
const emit = defineEmits<{ submit: []; need: [] }>()

const uid = useId()
const area = ref<HTMLTextAreaElement | null>(null)
// Nama yang dipilih dari daftar; hanya nama ini yang diubah jadi token.
const picked = new Map<string, number>()
const query = ref<string | null>(null)
let start = 0
const active = ref(0)

const matches = computed(() => {
  const q = query.value?.toLocaleLowerCase('id') ?? ''
  if (!props.people || query.value === null) return []
  return props.people
    .filter((p) => p.name.toLocaleLowerCase('id').includes(q) || p.username.toLowerCase().includes(q))
    .slice(0, 8)
})
const open = computed(() => query.value !== null)

// Mencari @ sebelum kursor: di awal teks atau sesudah spasi, tanpa baris baru, paling jauh 40 karakter.
function scan() {
  const el = area.value
  if (!el) return
  const before = el.value.slice(0, el.selectionStart)
  const m = /(^|\s)@([^\n@]{0,40})$/.exec(before)
  if (!m) {
    query.value = null
    return
  }
  const q = m[2] ?? ''
  // Spasi diizinkan untuk nama dua kata, tetapi daftar ditutup bila tidak ada lagi yang cocok.
  if (
    q.includes(' ') &&
    props.people &&
    !props.people.some((p) => p.name.toLocaleLowerCase('id').includes(q.toLocaleLowerCase('id')))
  ) {
    query.value = null
    return
  }
  if (query.value === null) emit('need')
  start = before.length - q.length - 1
  query.value = q
  active.value = 0
}

async function choose(p: MentionPerson) {
  const el = area.value
  if (!el) return
  const end = el.selectionStart
  const text = `@${p.name} `
  model.value = model.value.slice(0, start) + text + model.value.slice(end)
  picked.set(p.name, p.id)
  query.value = null
  await nextTick()
  el.focus()
  const caret = start + text.length
  el.setSelectionRange(caret, caret)
}

function onKey(e: KeyboardEvent) {
  if (open.value) {
    if (e.key === 'Escape') {
      // Hanya menutup daftar, bukan panel komentar.
      e.preventDefault()
      e.stopPropagation()
      query.value = null
      return
    }
    const n = matches.value.length
    if (n > 0 && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault()
      active.value = (active.value + (e.key === 'ArrowDown' ? 1 : n - 1)) % n
      return
    }
    if (n > 0 && e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
      e.preventDefault()
      const p = matches.value[active.value]
      if (p) void choose(p)
      return
    }
  }
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
    e.preventDefault()
    emit('submit')
  }
}

const escape = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// toBody: @Nama yang dipilih dari daftar (dan sebutan lama saat mengubah) jadi <@id>. Nama terpanjang lebih dulu,
// supaya "@Nala Putri" tidak terpotong jadi sebutan "@Nala".
function toBody(text: string): string {
  const names = [...picked.keys()].sort((a, b) => b.length - a.length)
  let out = text
  for (const name of names) {
    out = out.replace(new RegExp(`@${escape(name)}(?![\\p{L}\\p{N}])`, 'gu'), `<@${picked.get(name)}>`)
  }
  return out
}

// fromBody: isi untuk diubah, token jadi @Nama terkini.
function fromBody(body: string, mentions: Record<string, string>): string {
  return body.replace(/<@(\d+)>/g, (_, id: string) => {
    const name = mentions[id]
    if (!name) return '@pengguna'
    picked.set(name, Number(id))
    return `@${name}`
  })
}

function reset() {
  picked.clear()
  query.value = null
}

defineExpose({ toBody, fromBody, reset, focus: () => area.value?.focus() })
</script>

<template>
  <div class="relative">
    <label :for="id" class="text-sm font-medium">{{ label }}</label>
    <textarea
      :id="id"
      ref="area"
      v-model="model"
      maxlength="2000"
      rows="3"
      role="combobox"
      aria-autocomplete="list"
      :aria-expanded="open"
      :aria-controls="`${uid}-list`"
      :aria-activedescendant="open && matches[active] ? `${uid}-o-${matches[active].id}` : undefined"
      :aria-invalid="invalid ? 'true' : undefined"
      :aria-describedby="[describedby, `${uid}-hint`].filter(Boolean).join(' ')"
      class="mt-1 w-full rounded-card border border-line bg-surface p-2"
      @input="scan"
      @click="scan"
      @keydown="onKey"
      @blur="query = null"
    />
    <p :id="`${uid}-hint`" class="text-xs text-ink-muted">Ketik @ untuk menyebut orang di papan ini.</p>
    <div
      v-show="open"
      class="absolute inset-x-0 bottom-full z-10 mb-1 max-h-60 overflow-y-auto rounded-card border border-line bg-surface shadow-lg"
    >
      <p v-if="peopleError" role="alert" class="px-3 py-2 text-sm text-danger">{{ peopleError }}</p>
      <p v-else-if="people === null" role="status" class="px-3 py-2 text-sm text-ink-muted">Memuat nama...</p>
      <p v-else-if="matches.length === 0" role="status" class="px-3 py-2 text-sm text-ink-muted">
        Tidak ada nama yang cocok.
      </p>
      <ul :id="`${uid}-list`" role="listbox" :aria-label="`Orang yang bisa disebut`">
        <li
          v-for="(p, i) in matches"
          :id="`${uid}-o-${p.id}`"
          :key="p.id"
          role="option"
          :aria-selected="i === active"
          class="flex min-h-11 cursor-pointer flex-col justify-center px-3 py-1"
          :class="i === active ? 'bg-canvas' : 'hover:bg-canvas'"
          @mousedown.prevent="choose(p)"
          @mousemove="active = i"
        >
          <span class="font-medium" :class="i === active ? 'underline' : ''">{{ p.name }}</span>
          <span class="text-xs text-ink-muted">{{ p.username }}</span>
        </li>
      </ul>
    </div>
  </div>
</template>
