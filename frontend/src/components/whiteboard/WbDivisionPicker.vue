<script setup lang="ts">
// Revisi 68 (docs/akses.md bagian 9): papan divisi lain hanya ada sebagai kartu di Hub, jadi yang tidak membuka Hub
// berpindah lewat daftar ini. Divisi tanpa izin membuka popup minta akses, bukan papannya.
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import BaseDialog from '../BaseDialog.vue'
import { ApiError } from '../../api/client'
import { listHomes, type HomeOption } from '../../api/whiteboard'
import { useSessionStore } from '../../stores/session'
import { askAccess } from '../../utils/akses'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: [] }>()

const router = useRouter()
const session = useSessionStore()
const homes = ref<HomeOption[]>([])
const state = ref<'loading' | 'error' | 'ok'>('loading')
const error = ref('')

const others = computed(() => homes.value.filter((h) => h.division_id !== session.user?.division_id))

async function load() {
  state.value = 'loading'
  try {
    homes.value = (await listHomes()).homes
    state.value = 'ok'
  } catch (e) {
    error.value =
      e instanceof ApiError ? e.message : 'Daftar divisi gagal dimuat. Periksa koneksi, lalu coba lagi.'
    state.value = 'error'
  }
}

// Dimuat ulang setiap kali dibuka, supaya izin yang baru disetujui langsung terlihat.
watch(
  () => props.open,
  (open) => {
    if (open) void load()
  },
)

function choose(h: HomeOption) {
  emit('close')
  if (h.board_id) void router.push({ name: 'whiteboard-board', params: { id: h.board_id } })
  else askAccess('whiteboard', { id: h.division_id, name: h.name })
}
</script>

<template>
  <BaseDialog :open="props.open" title="Papan divisi lain" sheet @close="emit('close')">
    <div class="px-5 py-4" data-testid="wb-division-picker">
      <p v-if="state === 'loading'" role="status" class="text-ink-muted">Memuat daftar divisi...</p>
      <div v-else-if="state === 'error'" role="alert" class="flex flex-col items-start gap-3">
        <p class="text-danger">{{ error }}</p>
        <button
          type="button"
          class="inline-flex min-h-11 items-center rounded-card border border-line bg-surface px-4 font-medium hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark"
          @click="load"
        >
          Coba lagi
        </button>
      </div>
      <p v-else-if="others.length === 0" class="text-ink-muted">Belum ada divisi lain.</p>
      <ul v-else class="-mx-2 flex flex-col">
        <li v-for="h in others" :key="h.division_id">
          <button
            type="button"
            class="flex min-h-11 w-full flex-col items-start justify-center rounded-card px-2 py-2 text-left hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-mark"
            @click="choose(h)"
          >
            <span class="font-medium break-words">{{ h.name }}</span>
            <span class="text-sm text-ink-muted">
              {{ h.board_id ? 'Hanya lihat' : 'Belum ada akses. Pilih untuk minta akses ke Manajernya.' }}
            </span>
          </button>
        </li>
      </ul>
    </div>
  </BaseDialog>
</template>
