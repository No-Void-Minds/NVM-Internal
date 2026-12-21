<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import BaseDialog from './BaseDialog.vue'
import LoadingSkeleton from './LoadingSkeleton.vue'
import { ApiError } from '../api/client'
import {
  createDireksiDivision,
  listDireksiDivisions,
  listDivisions,
  setDireksiViews,
  type DireksiDivision,
  type DivisionItem,
} from '../api/divisions'
import { useSessionStore } from '../stores/session'

// Revisi 78: divisi direksi dan daftar divisi biasa yang boleh dilihat masing-masing. Hak ubah dari server (can_create,
// can_edit); Sekretaris hanya membaca daftarnya.
const session = useSessionStore()

const rows = ref<DireksiDivision[]>([])
const normal = ref<DivisionItem[]>([])
const canCreate = ref(false)
const loadState = ref<'loading' | 'ready' | 'error'>('loading')
const loadError = ref('')
// Centang yang belum disimpan, per divisi direksi.
const draft = ref<Record<number, number[]>>({})
const open = ref<Record<number, boolean>>({})
const saving = ref<number | null>(null)
const rowError = ref<Record<number, string>>({})
const rowNotice = ref<Record<number, string>>({})

function messageOf(err: unknown): string {
  return err instanceof ApiError ? err.message : 'Terjadi kesalahan yang tidak terduga. Coba lagi.'
}

async function load(quiet = false) {
  if (!quiet) loadState.value = 'loading'
  try {
    const [res, all] = await Promise.all([listDireksiDivisions(), listDivisions()])
    rows.value = res.divisions
    canCreate.value = res.can_create
    normal.value = all.filter((d) => !d.is_direksi)
    for (const r of res.divisions) {
      draft.value[r.id] = [...r.views]
      if (open.value[r.id] === undefined) open.value[r.id] = r.id === session.user?.division_id
    }
    loadState.value = 'ready'
  } catch (err) {
    loadError.value = messageOf(err)
    loadState.value = 'error'
  }
}
onMounted(() => load())

// Pilihan: divisi biasa aktif, ditambah divisi yang sudah ada di daftar walau kini nonaktif (server membiarkannya).
function options(r: DireksiDivision): DivisionItem[] {
  return normal.value.filter((d) => d.is_active || r.views.includes(d.id))
}
const nameOf = computed(() => new Map(normal.value.map((d) => [d.id, d.name])))
function changed(r: DireksiDivision): boolean {
  const a = [...(draft.value[r.id] ?? [])].sort((x, y) => x - y)
  const b = [...r.views].sort((x, y) => x - y)
  return a.length !== b.length || a.some((v, i) => v !== b[i])
}

async function save(r: DireksiDivision) {
  if (saving.value !== null) return
  saving.value = r.id
  rowError.value[r.id] = ''
  rowNotice.value[r.id] = ''
  try {
    const views = await setDireksiViews(r.id, draft.value[r.id] ?? [])
    r.views = views
    draft.value[r.id] = [...views]
    rowNotice.value[r.id] = `Daftar lihat ${r.name} disimpan: ${views.length} divisi.`
    // Aturan lihat akun ini ikut berubah bila ini divisi direksinya sendiri.
    if (r.id === session.user?.division_id) await session.fetchMe()
  } catch (err) {
    rowError.value[r.id] = messageOf(err)
  } finally {
    saving.value = null
  }
}

const formOpen = ref(false)
const name = ref('')
const formError = ref<string | null>(null)
const creating = ref(false)
const notice = ref('')

function openForm() {
  name.value = ''
  formError.value = null
  notice.value = ''
  formOpen.value = true
}

async function submitForm() {
  if (creating.value) return
  const value = name.value.trim()
  if (!value) {
    formError.value = 'Nama divisi direksi wajib diisi.'
    return
  }
  creating.value = true
  try {
    const { id } = await createDireksiDivision(value)
    formOpen.value = false
    open.value[id] = true
    notice.value = `Divisi direksi ${value} ditambahkan. Daftar lihatnya masih kosong sampai diatur.`
    await load(true)
  } catch (err) {
    formError.value = messageOf(err)
  } finally {
    creating.value = false
  }
}

const buttonSecondary =
  'inline-flex min-h-11 items-center rounded-card border border-line px-4 font-medium hover:bg-canvas md:active:translate-y-px'
const buttonPrimary =
  'inline-flex min-h-11 items-center rounded-card bg-accent px-4 font-medium text-on-accent hover:bg-accent-hover md:active:translate-y-px disabled:opacity-60'
</script>

<template>
  <section aria-labelledby="divisi-direksi-judul" data-testid="divisi-direksi">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="min-w-0">
        <h2 id="divisi-direksi-judul" class="text-lg font-semibold">Divisi direksi</h2>
        <p class="text-sm text-ink-muted">
          Divisi untuk akun Direksi dan Sekretaris. Setiap divisi direksi hanya melihat Task, Arsip, dan
          Timeline divisi yang dicentang di daftar lihatnya.
        </p>
      </div>
      <button v-if="canCreate" type="button" :class="buttonPrimary" @click="openForm">
        Tambah divisi direksi
      </button>
    </div>

    <div role="status">
      <p v-if="notice" class="mt-3 rounded-card border border-line bg-surface p-3 text-sm text-progress-fg">
        {{ notice }}
      </p>
    </div>

    <LoadingSkeleton v-if="loadState === 'loading'" class="mt-4" label="Memuat divisi direksi..." />

    <div
      v-else-if="loadState === 'error'"
      role="alert"
      class="mt-4 rounded-card bg-danger-bg p-4 text-danger"
    >
      <p class="font-medium">{{ loadError }}</p>
      <button
        type="button"
        class="mt-3 inline-flex min-h-11 items-center rounded-card border border-danger px-4 font-medium"
        @click="load()"
      >
        Muat ulang
      </button>
    </div>

    <p v-else-if="rows.length === 0" class="mt-4 rounded-card border border-line bg-surface p-6 text-center">
      Belum ada divisi direksi.
    </p>

    <ul v-else class="mt-4 divide-y divide-line rounded-card border border-line bg-surface">
      <li v-for="r in rows" :key="r.id" class="px-4 py-3" :data-testid="`direksi-${r.id}`">
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p class="min-w-0 flex-1 font-medium">
            {{ r.name }}<span v-if="!r.is_active" class="font-normal text-ink-muted"> (nonaktif)</span>
          </p>
          <p class="text-sm text-ink-muted">
            {{ r.direksi_count }} Direksi, {{ r.sekretaris_count }} Sekretaris
          </p>
        </div>
        <button
          type="button"
          class="mt-1 inline-flex min-h-11 items-center gap-2 text-sm font-medium underline-offset-4 hover:underline"
          :aria-expanded="open[r.id] ? 'true' : 'false'"
          :aria-controls="`direksi-views-${r.id}`"
          @click="open[r.id] = !open[r.id]"
        >
          <svg
            viewBox="0 0 24 24"
            class="size-4 transition-transform duration-150 motion-reduce:transition-none"
            :class="open[r.id] ? 'rotate-90' : ''"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            aria-hidden="true"
          >
            <path d="M9 6l6 6-6 6" />
          </svg>
          Daftar lihat ({{ r.views.length }} divisi)
        </button>

        <div v-show="open[r.id]" :id="`direksi-views-${r.id}`" class="mt-2">
          <template v-if="r.can_edit">
            <fieldset>
              <legend class="sr-only">Divisi yang boleh dilihat {{ r.name }}</legend>
              <p v-if="options(r).length === 0" class="text-sm text-ink-muted">
                Belum ada divisi biasa yang aktif.
              </p>
              <div v-else class="grid grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] gap-x-3">
                <label
                  v-for="d in options(r)"
                  :key="d.id"
                  class="flex min-h-11 min-w-0 cursor-pointer items-center gap-2 text-sm"
                >
                  <input
                    v-model="draft[r.id]"
                    type="checkbox"
                    :value="d.id"
                    class="size-5 shrink-0 accent-mark"
                  />
                  <span class="min-w-0 break-words">{{ d.name }}{{ d.is_active ? '' : ' (nonaktif)' }}</span>
                </label>
              </div>
            </fieldset>
            <div class="mt-2 flex flex-wrap items-center gap-3">
              <button
                type="button"
                :class="buttonPrimary"
                :disabled="saving !== null || !changed(r)"
                @click="save(r)"
              >
                {{ saving === r.id ? 'Menyimpan...' : 'Simpan daftar' }}
              </button>
              <button
                type="button"
                :class="buttonSecondary"
                :disabled="saving !== null || !changed(r)"
                @click="draft[r.id] = [...r.views]"
              >
                Batalkan perubahan
              </button>
            </div>
            <div aria-live="polite">
              <p v-if="rowError[r.id]" role="alert" class="mt-2 text-sm text-danger">{{ rowError[r.id] }}</p>
              <p v-else-if="rowNotice[r.id]" class="mt-2 text-sm text-progress-fg">{{ rowNotice[r.id] }}</p>
            </div>
          </template>
          <template v-else>
            <p v-if="r.views.length === 0" class="text-sm">Belum ada divisi yang boleh dilihat.</p>
            <ul v-else class="flex flex-wrap gap-2">
              <li v-for="id in r.views" :key="id" class="rounded-chip border border-line px-2 py-0.5 text-sm">
                {{ nameOf.get(id) ?? `Divisi #${id}` }}
              </li>
            </ul>
            <p class="mt-2 text-sm text-ink-muted">
              Daftar ini diubah Admin atau Direksi divisi {{ r.name }}.
            </p>
          </template>
        </div>
      </li>
    </ul>

    <BaseDialog sheet :open="formOpen" title="Tambah divisi direksi" @close="formOpen = false">
      <form id="direksi-form" class="space-y-3" novalidate @submit.prevent="submitForm">
        <p v-if="formError" role="alert" class="rounded-card bg-danger-bg p-3 text-sm text-danger">
          {{ formError }}
        </p>
        <div>
          <label for="direksi-name" class="block text-sm font-medium">Nama divisi direksi</label>
          <input
            id="direksi-name"
            v-model="name"
            type="text"
            maxlength="50"
            autocomplete="off"
            autofocus
            class="mt-1 block min-h-11 w-full rounded-card border border-line bg-surface px-3"
          />
        </div>
        <p class="text-sm text-ink-muted">
          Divisi baru belum melihat divisi apa pun. Centang daftar lihatnya sesudah dibuat, lalu pindahkan
          akun Direksi atau Sekretaris ke sana lewat halaman Pengguna.
        </p>
      </form>
      <template #footer>
        <button type="button" :class="buttonSecondary" @click="formOpen = false">Batal</button>
        <button type="submit" form="direksi-form" :disabled="creating" :class="buttonPrimary">
          {{ creating ? 'Menyimpan...' : 'Simpan' }}
        </button>
      </template>
    </BaseDialog>
  </section>
</template>
