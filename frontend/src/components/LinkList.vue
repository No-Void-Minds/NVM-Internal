<script setup lang="ts">
// Daftar tautan dengan hapus, Urungkan, dan isian tambah. Dipakai Deliverable task (revisi 72) dan hasil sub task
// (revisi 76) supaya polanya sama persis. Aksi server dipegang induk: add dan remove mengembalikan '' bila berhasil,
// atau pesan galat.
import { nextTick, onBeforeUnmount, ref } from 'vue'
import type { DeliverableLink } from '../api/tasks'

const props = withDefaults(
  defineProps<{
    links: DeliverableLink[]
    canEdit: boolean
    inputId: string
    // Kata benda di pesan dan label: "deliverable" atau "hasil".
    noun: string
    emptyText?: string
    add: (url: string) => Promise<string>
    remove: (id: number) => Promise<string>
  }>(),
  { emptyText: 'Belum ada tautan.' },
)

const newLink = ref('')
const error = ref('')
const busy = ref(false)
const input = ref<HTMLInputElement | null>(null)
const removed = ref('')
let removedTimer: ReturnType<typeof setTimeout> | null = null

function clearRemoved() {
  if (removedTimer) clearTimeout(removedTimer)
  removedTimer = null
  removed.value = ''
}
onBeforeUnmount(clearRemoved)

async function act(action: () => Promise<string>) {
  if (busy.value) return false
  busy.value = true
  error.value = ''
  try {
    error.value = await action()
    return !error.value
  } finally {
    busy.value = false
  }
}

async function addLink(url = newLink.value.trim()) {
  if (!url) {
    error.value = `Isi tautan ${props.noun} dulu.`
    return
  }
  if (!/^https?:\/\//i.test(url)) {
    error.value = `Tautan ${props.noun} harus diawali http:// atau https://.`
    return
  }
  const fromInput = url === newLink.value.trim()
  if (!(await act(() => props.add(url))) || !fromInput) return
  newLink.value = ''
  // Lewat tombol Tambah tautan fokus ada di tombol; kembalikan ke isian supaya tautan berikutnya langsung diketik.
  await nextTick()
  input.value?.focus()
}

async function removeLink(l: DeliverableLink) {
  if (!(await act(() => props.remove(l.id)))) return
  // Hapus tanpa konfirmasi, sama dengan To Do: bisa diurungkan selama enam detik.
  if (removedTimer) clearTimeout(removedTimer)
  removed.value = l.url
  removedTimer = setTimeout(clearRemoved, 6000)
  // Tombol yang ditekan sudah hilang dari daftar, jadi fokus pindah ke isian supaya tidak jatuh ke awal halaman.
  await nextTick()
  input.value?.focus()
}

function undoRemove() {
  const url = removed.value
  clearRemoved()
  if (url) void addLink(url)
}

const buttonSecondary =
  'inline-flex min-h-11 items-center rounded-card border border-line px-4 font-medium hover:bg-canvas md:active:translate-y-px disabled:opacity-60'
</script>

<template>
  <ul v-if="links.length" class="mt-2 space-y-1" :aria-label="`Tautan ${noun}`">
    <li v-for="l in links" :key="l.id" class="flex min-w-0 items-center gap-1">
      <a
        :href="l.url"
        target="_blank"
        rel="noopener noreferrer"
        :title="l.url"
        class="flex min-h-11 min-w-0 flex-1 items-center text-sm text-mark underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark"
      >
        <span class="truncate">{{ l.url }}</span>
      </a>
      <button
        v-if="canEdit"
        type="button"
        class="inline-flex size-11 shrink-0 items-center justify-center rounded-card text-danger hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark md:active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60"
        :aria-label="`Hapus tautan ${l.url}`"
        :disabled="busy"
        @click="removeLink(l)"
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
          <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12h10l1-12M9 7V4h6v3" />
        </svg>
      </button>
    </li>
  </ul>
  <p v-else-if="emptyText" class="mt-2 text-sm text-ink-muted">{{ emptyText }}</p>
  <div
    v-if="removed"
    role="status"
    class="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-card border border-line px-1 text-sm"
  >
    <span class="px-2">Tautan dihapus.</span>
    <span class="flex gap-1">
      <button type="button" :class="buttonSecondary" :disabled="busy" @click="undoRemove">Urungkan</button>
      <button type="button" :class="buttonSecondary" aria-label="Tutup pesan" @click="clearRemoved">
        Tutup
      </button>
    </span>
  </div>
  <form v-if="canEdit" class="mt-2 flex flex-col gap-2 sm:flex-row" novalidate @submit.prevent="addLink()">
    <label :for="inputId" class="sr-only">Tautan {{ noun }} baru</label>
    <input
      :id="inputId"
      ref="input"
      v-model="newLink"
      type="url"
      inputmode="url"
      placeholder="https://"
      :aria-invalid="error ? 'true' : undefined"
      :aria-describedby="error ? `${inputId}-galat` : undefined"
      class="min-h-11 min-w-0 flex-1 rounded-card border border-line bg-surface px-3"
      @input="error = ''"
    />
    <button type="submit" :class="buttonSecondary" :disabled="busy" :aria-busy="busy">
      {{ busy ? 'Menyimpan...' : 'Tambah tautan' }}
    </button>
  </form>
  <p v-if="error" :id="`${inputId}-galat`" role="alert" class="mt-1 text-sm text-danger">
    {{ error }}
  </p>
</template>
