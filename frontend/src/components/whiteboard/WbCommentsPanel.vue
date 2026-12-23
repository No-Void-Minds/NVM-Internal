<script setup lang="ts">
import { nextTick, ref, shallowRef, useId, watch } from 'vue'
import BaseDialog from '../BaseDialog.vue'
import AiBadge from '../AiBadge.vue'
import WbMentionInput from './WbMentionInput.vue'
import { ApiError } from '../../api/client'
import {
  addComment,
  deleteComment,
  editComment,
  listComments,
  mentionCandidates,
  type Comment,
  type MentionPerson,
} from '../../api/whiteboard'
import { formatDateTime } from '../../utils/format'
import { cardLabel, type Card } from '../../utils/whiteboard'

// Komentar per kartu. Semua yang login membaca; Staf dan Manajer menulis. Mengubah hanya penulisnya, menghapus
// penulisnya atau Manajer (aturan di server, can_moderate dari server). reload naik setiap kartu ini disiarkan
// berubah, supaya komentar orang lain langsung terlihat.
const props = defineProps<{
  open: boolean
  board: string
  card: Card | null
  canWrite: boolean
  reload: number
  // Revisi 81: komentar yang dibuka dari notifikasi sebutan; digulir ke tengah dan diberi fokus.
  focusComment?: string
}>()
const emit = defineEmits<{ close: []; card: [card: Card] }>()

const uid = useId()
const list = shallowRef<Comment[]>([])
const me = ref(0)
const canModerate = ref(false)
const state = ref<'loading' | 'error' | 'ok'>('loading')
const error = ref('')
const draft = ref('')
const formError = ref('')
const busy = ref(false)
const editing = ref<string | null>(null)
const editDraft = ref('')
let abort: AbortController | null = null
const newInput = ref<InstanceType<typeof WbMentionInput> | null>(null)
const editInput = ref<InstanceType<typeof WbMentionInput>[]>([])

// Calon sebutan dimuat saat @ pertama diketik, sekali per panel dibuka.
const people = ref<MentionPerson[] | null>(null)
const peopleError = ref('')
let peopleBoard = ''
async function needPeople() {
  if (peopleBoard === props.board && (people.value || !peopleError.value)) return
  peopleBoard = props.board
  people.value = null
  peopleError.value = ''
  try {
    people.value = (await mentionCandidates(props.board)).people
  } catch (e) {
    peopleBoard = ''
    peopleError.value =
      e instanceof ApiError ? e.message : 'Daftar nama gagal dimuat. Ketik @ lagi untuk mencoba.'
  }
}

// Body dipecah jadi teks biasa dan sebutan, supaya nama bisa ditebalkan tanpa v-html.
function parts(m: Comment): { text: string; mention: boolean }[] {
  return m.body.split(/(<@\d+>)/).flatMap((t): { text: string; mention: boolean }[] => {
    const id = /^<@(\d+)>$/.exec(t)?.[1]
    if (id) return [{ text: `@${m.mentions[id] ?? 'pengguna'}`, mention: true }]
    return t ? [{ text: t, mention: false }] : []
  })
}

const highlighted = ref('')
async function revealFocus() {
  const id = props.focusComment
  if (!id || !list.value.some((m) => m.id === id)) return
  highlighted.value = id
  await nextTick()
  const el = document.getElementById(`${uid}-c-${id}`)
  el?.scrollIntoView({ block: 'center' })
  el?.focus({ preventScroll: true })
}

async function load(quiet = false) {
  const c = props.card
  if (!c) return
  abort?.abort()
  const ctrl = new AbortController()
  abort = ctrl
  if (!quiet) state.value = 'loading'
  try {
    const res = await listComments(props.board, c.id, ctrl.signal)
    list.value = res.comments
    me.value = res.me
    canModerate.value = res.can_moderate
    state.value = 'ok'
    if (!quiet) void revealFocus()
  } catch (e) {
    if (ctrl.signal.aborted) return
    error.value = e instanceof ApiError ? e.message : 'Komentar gagal dimuat. Coba lagi.'
    state.value = 'error'
  }
}

watch(
  () => [props.open, props.card?.id] as const,
  ([open]) => {
    if (!open) return
    draft.value = ''
    formError.value = ''
    editing.value = null
    highlighted.value = ''
    newInput.value?.reset()
    load()
  },
)
watch(
  () => props.reload,
  () => props.open && load(true),
)

async function run(work: () => Promise<{ card: Card }>) {
  busy.value = true
  formError.value = ''
  try {
    const res = await work()
    emit('card', res.card)
    await load(true)
    return true
  } catch (e) {
    formError.value = e instanceof ApiError ? e.message : 'Komentar gagal disimpan. Periksa koneksi.'
    return false
  } finally {
    busy.value = false
  }
}

async function submit() {
  const c = props.card
  const body = draft.value.trim()
  if (!c || busy.value) return
  if (!body) {
    formError.value = 'Tulis komentarnya dulu.'
    return
  }
  const text = newInput.value?.toBody(body) ?? body
  if (await run(() => addComment(props.board, c.id, text))) {
    draft.value = ''
    newInput.value?.reset()
  }
}

async function startEdit(m: Comment) {
  editing.value = m.id
  await nextTick()
  const input = editInput.value[0]
  input?.reset()
  editDraft.value = input?.fromBody(m.body, m.mentions) ?? m.body
}

async function saveEdit(id: string) {
  const body = editDraft.value.trim()
  const text = editInput.value[0]?.toBody(body) ?? body
  if (await run(() => editComment(id, text))) editing.value = null
}

const btn =
  'inline-flex min-h-11 items-center justify-center rounded-card border border-line bg-surface px-3 font-medium hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark disabled:opacity-60'
</script>

<template>
  <BaseDialog :open="open" title="Komentar" variant="panel" @close="emit('close')">
    <div class="flex min-h-0 flex-1 flex-col">
      <p v-if="card" class="border-b border-line px-5 py-2 text-sm break-words text-ink-muted">
        {{ cardLabel(card) }}
      </p>
      <div class="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        <p v-if="state === 'loading'" role="status" class="text-ink-muted">Memuat komentar...</p>
        <div v-else-if="state === 'error'" role="alert" class="flex flex-col items-start gap-2">
          <p class="text-danger">{{ error }}</p>
          <button type="button" :class="btn" @click="load()">Coba lagi</button>
        </div>
        <p v-else-if="list.length === 0" class="text-ink-muted">Belum ada komentar.</p>
        <ol v-else class="flex flex-col gap-3">
          <li
            v-for="m in list"
            :id="`${uid}-c-${m.id}`"
            :key="m.id"
            :tabindex="highlighted === m.id ? -1 : undefined"
            class="border-b border-line pb-3 last:border-b-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark"
            :class="highlighted === m.id ? 'rounded-card bg-canvas px-2 pt-2' : ''"
            :aria-label="highlighted === m.id ? `Komentar yang menyebutmu, dari ${m.user_name}` : undefined"
          >
            <p class="text-sm">
              <span class="font-semibold">{{ m.user_name }}</span>
              <AiBadge :user-id="m.user_id" class="ml-1 align-middle" />
              <span class="text-ink-muted">
                , <time :datetime="m.created_at">{{ formatDateTime(m.created_at) }}</time>
                <template v-if="m.edited_at">, diubah</template>
              </span>
            </p>
            <template v-if="editing === m.id">
              <WbMentionInput
                :id="`${uid}-e-${m.id}`"
                ref="editInput"
                v-model="editDraft"
                label="Ubah komentar"
                :people="people"
                :people-error="peopleError"
                class="mt-1"
                @need="needPeople"
                @submit="saveEdit(m.id)"
              />
              <div class="mt-1 flex flex-wrap gap-2">
                <button type="button" :class="btn" :disabled="busy" @click="saveEdit(m.id)">Simpan</button>
                <button type="button" :class="btn" @click="editing = null">Batal</button>
              </div>
            </template>
            <p v-else class="mt-1 break-words whitespace-pre-line">
              <template v-for="(p, i) in parts(m)" :key="i">
                <strong v-if="p.mention" class="font-semibold">{{ p.text }}</strong>
                <template v-else>{{ p.text }}</template>
              </template>
            </p>
            <div v-if="canWrite && editing !== m.id" class="mt-1 flex flex-wrap gap-2">
              <button v-if="m.user_id === me" type="button" :class="btn" @click="startEdit(m)">
                Ubah<span class="sr-only"> komentar {{ m.user_name }}</span>
              </button>
              <button
                v-if="m.user_id === me || canModerate"
                type="button"
                :class="btn"
                class="text-urgent"
                :disabled="busy"
                @click="run(() => deleteComment(m.id))"
              >
                Hapus<span class="sr-only"> komentar {{ m.user_name }}</span>
              </button>
            </div>
          </li>
        </ol>
      </div>
      <form
        v-if="canWrite && card"
        class="border-t border-line px-5 py-3"
        novalidate
        @submit.prevent="submit"
      >
        <WbMentionInput
          :id="`${uid}-new`"
          ref="newInput"
          v-model="draft"
          label="Komentar baru"
          :people="people"
          :people-error="peopleError"
          :invalid="!!formError"
          :describedby="formError ? `${uid}-err` : undefined"
          @need="needPeople"
          @submit="submit"
        />
        <p v-if="formError" :id="`${uid}-err`" role="alert" class="text-sm text-danger">{{ formError }}</p>
        <button type="submit" :class="btn" class="mt-2" :disabled="busy">Kirim komentar</button>
      </form>
    </div>
  </BaseDialog>
</template>
