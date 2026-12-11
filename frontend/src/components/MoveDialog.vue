<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import BaseDialog from './BaseDialog.vue'
import SubtaskRevisionFields from './SubtaskRevisionFields.vue'
import { ApiError } from '../api/client'
import { moveTask } from '../api/tasks'
import type { BoardTask } from '../api/board'
import { staleMoveMessage, statusLabel, type TaskStatus } from '../utils/task'
import { readyBlock } from '../utils/subtaskGate'
import { changedText, useTaskLive } from '../utils/taskLive'
// initialTarget diisi saat kartu dilepas di kolom revisi, supaya tujuan sudah terpilih.
const props = defineProps<{ task: BoardTask | null; initialTarget?: TaskStatus | null }>()

// refresh: pengguna menekan Muat ulang setelah task ini diubah orang lain (revisi 47); papan mengirim kartu baru.
const emit = defineEmits<{
  close: []
  moved: [message: string]
  stale: [message: string]
  refresh: [id: string]
}>()

// Setiap tujuan diberi penjelasan, supaya pilihannya tidak hanya berupa nama status.
function describe(t: BoardTask, to: TaskStatus): string {
  const from = t.status
  if (from === 'requested') return 'Mulai dikerjakan.'
  if (from === 'ready' && to === 'on_progress' && t.revision_subtasks.length && !t.revision_note_required)
    return 'Buka lagi sub task milikmu yang perlu direvisi.'
  if (from === 'ready' && to === 'on_progress') return 'Kembalikan untuk revisi. Catatan revisi wajib diisi.'
  if (to === 'ready') return 'Kirim ke Manajer untuk ditinjau.'
  if (to === 'completed') return 'Tutup task. Solved Date terisi otomatis.'
  if (from === 'completed') return 'Buka kembali. Solved Date dikosongkan.'
  return ''
}

const target = ref<TaskStatus | null>(null)
const note = ref('')
const error = ref<string | null>(null)
const busy = ref(false)

const isRevision = computed(() => props.task?.status === 'ready' && target.value === 'on_progress')
// Revisi 22: jalur PIC sub task dipilih server lewat revision_subtasks; kosong berarti jalur revisi biasa. Papan
// tidak mengirim pilihan revisi 34 untuk PIC task dan Manajer, mereka memilihnya di panel detail.
const subtaskRevision = computed(
  () =>
    isRevision.value &&
    !props.task?.revision_note_required &&
    (props.task?.revision_subtasks.length ?? 0) > 0,
)
const selected = ref<number[]>([])
const liveChange = ref<string | null>(null)

useTaskLive((e) => {
  const t = props.task
  if (t && e.task_id === t.id && (e.aksi === 'hapus' || e.aksi === 'hilang' || e.version > t.version))
    liveChange.value = changedText(e)
})

watch(
  () => props.task,
  (t, old) => {
    liveChange.value = null
    // Muat ulang kartu yang sama: catatan, pilihan sub task, dan tujuan yang masih sah tetap dipakai.
    if (t && old && t.id === old.id) {
      if (target.value && !t.move_to.includes(target.value)) target.value = null
      const ids = new Set(t.revision_subtasks.map((s) => s.id))
      selected.value = selected.value.filter((id) => ids.has(id))
      return
    }
    // Kalau tujuannya hanya satu, langsung terpilih supaya cukup satu ketukan lagi.
    target.value = props.initialTarget ?? (t && t.move_to.length === 1 ? t.move_to[0] : null)
    note.value = ''
    // Semua sub task miliknya terpilih secara bawaan.
    selected.value = t ? t.revision_subtasks.map((s) => s.id) : []
    error.value = null
  },
)

async function submit() {
  const t = props.task
  if (!t || busy.value) return
  if (!target.value) {
    error.value = 'Pilih status tujuan.'
    return
  }
  const block = target.value === 'ready' ? readyBlock(t) : null
  if (block) {
    error.value = block
    return
  }
  if (subtaskRevision.value && selected.value.length === 0) {
    error.value = 'Pilih minimal satu sub task yang direvisi.'
    return
  }
  if (isRevision.value && !subtaskRevision.value && !note.value.trim()) {
    error.value = 'Tulis catatan revisi supaya PIC tahu apa yang perlu diperbaiki.'
    return
  }
  busy.value = true
  try {
    await moveTask(
      t.id,
      t.version,
      target.value,
      isRevision.value ? note.value.trim() : '',
      subtaskRevision.value ? selected.value : [],
    )
    emit('moved', `${t.id} dipindahkan ke ${statusLabel[target.value]}.`)
  } catch (err) {
    const stale = staleMoveMessage(err, t.id)
    if (stale) {
      emit('stale', stale)
      return
    }
    error.value = err instanceof ApiError ? err.message : 'Terjadi kesalahan yang tidak terduga. Coba lagi.'
  } finally {
    busy.value = false
  }
}

const buttonSecondary =
  'inline-flex min-h-11 items-center rounded-card border border-line px-4 font-medium hover:bg-canvas md:active:translate-y-px'
</script>

<template>
  <BaseDialog :open="task !== null" :title="task ? `Pindahkan ${task.id}` : ''" @close="emit('close')">
    <form v-if="task" id="move-form" class="space-y-4" novalidate @submit.prevent="submit">
      <p class="text-sm text-ink-muted">Status saat ini: {{ statusLabel[task.status] }}</p>
      <p v-if="error" role="alert" class="rounded-card bg-danger-bg p-3 text-sm text-danger">{{ error }}</p>
      <div
        v-if="liveChange"
        role="status"
        class="flex flex-wrap items-center gap-3 rounded-card border border-line bg-canvas p-3 text-sm text-ink"
        data-testid="live-notice"
      >
        <p class="min-w-0 flex-1">{{ liveChange }} Muat ulang dulu supaya tujuan dan versinya terbaru.</p>
        <button type="button" :class="buttonSecondary" class="bg-surface" @click="emit('refresh', task.id)">
          Muat ulang
        </button>
      </div>

      <fieldset>
        <legend class="text-sm font-medium">Pilih status tujuan</legend>
        <div class="mt-1 space-y-2">
          <label
            v-for="to in task.move_to"
            :key="to"
            class="flex min-h-11 cursor-pointer items-start gap-3 rounded-card border border-line p-3 has-[:checked]:border-mark has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-mark"
          >
            <input
              v-model="target"
              type="radio"
              name="move-target"
              :value="to"
              class="mt-1 size-4 accent-mark"
            />
            <span>
              <span class="block font-medium">{{ statusLabel[to] }}</span>
              <span class="block text-sm text-ink-muted">{{ describe(task, to) }}</span>
            </span>
          </label>
        </div>
      </fieldset>

      <SubtaskRevisionFields
        v-if="subtaskRevision"
        v-model:selected="selected"
        v-model:reason="note"
        :choices="task.revision_subtasks"
      />
      <div v-else-if="isRevision">
        <label for="move-note" class="block text-sm font-medium">Catatan revisi</label>
        <p id="move-note-hint" class="text-sm text-ink-muted">
          {{ task.id }} akan kembali ke On Progress. Catatan revisi tersimpan di riwayat task.
        </p>
        <textarea
          id="move-note"
          v-model="note"
          rows="3"
          maxlength="500"
          required
          aria-describedby="move-note-hint"
          class="mt-1 block w-full rounded-card border border-line bg-surface p-3"
        />
      </div>
    </form>
    <template #footer>
      <button type="button" :class="buttonSecondary" @click="emit('close')">Batal</button>
      <button
        type="submit"
        form="move-form"
        :disabled="busy"
        class="inline-flex min-h-11 items-center rounded-card bg-accent px-4 font-medium text-on-accent hover:bg-accent-hover md:active:translate-y-px disabled:opacity-60"
      >
        {{ busy ? 'Memindahkan...' : isRevision ? 'Kembalikan ke On Progress' : 'Pindahkan' }}
      </button>
    </template>
  </BaseDialog>
</template>
