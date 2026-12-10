<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import BaseDialog from './BaseDialog.vue'
import { ApiError } from '../api/client'

// Revisi 66: hapus data nonaktif dengan mengetik ulang username atau nama. Server memeriksa ketikan yang sama, jadi
// tombol yang aktif di sini hanya kenyamanan, bukan pagar.
const props = defineProps<{
  open: boolean
  // noun: "akun", "divisi", atau "label"; dipakai di judul, teks akibat, dan tombol.
  noun: string
  name: string
  // expected: teks yang harus diketik. Username tidak membedakan huruf besar dan kecil, seperti login.
  expected: string
  expectedLabel: string
  ignoreCase?: boolean
  run: (confirm: string) => Promise<void>
}>()
const emit = defineEmits<{ close: []; done: [] }>()

const inputId = useId()
const text = ref('')
const busy = ref(false)
const error = ref<string | null>(null)

watch(
  () => props.open,
  (open) => {
    if (open) {
      text.value = ''
      error.value = null
    }
  },
)

const matches = computed(() => {
  const typed = text.value.trim()
  return props.ignoreCase ? typed.toLowerCase() === props.expected.toLowerCase() : typed === props.expected
})

async function submit() {
  if (!matches.value || busy.value) return
  busy.value = true
  error.value = null
  try {
    await props.run(text.value)
    emit('done')
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : 'Terjadi kesalahan yang tidak terduga. Coba lagi.'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <BaseDialog :open="open" :title="`Hapus ${noun} ${name}?`" sheet @close="emit('close')">
    <form :id="`${inputId}-form`" class="space-y-3" novalidate @submit.prevent="submit">
      <p>
        {{ noun[0].toUpperCase() + noun.slice(1) }} ini hilang dari semua daftar, pilihan, dan pencarian, dan
        tidak bisa dipulihkan dari aplikasi. Riwayat lamanya tetap ada dengan nama bertanda (dihapus).
      </p>
      <p v-if="error" role="alert" class="rounded-card bg-danger-bg p-3 text-sm text-danger">{{ error }}</p>
      <div>
        <label :for="inputId" class="block text-sm font-medium">
          Ketik {{ expectedLabel }} <span class="font-semibold break-all">{{ expected }}</span> untuk
          menghapus
        </label>
        <input
          :id="inputId"
          v-model="text"
          type="text"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          enterkeyhint="done"
          autofocus
          class="mt-1 block min-h-11 w-full rounded-card border border-line bg-surface px-3"
        />
      </div>
    </form>
    <template #footer>
      <button
        type="button"
        class="inline-flex min-h-11 items-center rounded-card border border-line px-4 font-medium hover:bg-canvas active:translate-y-px"
        @click="emit('close')"
      >
        Batal
      </button>
      <button
        type="submit"
        :form="`${inputId}-form`"
        :disabled="!matches || busy"
        class="inline-flex min-h-11 items-center rounded-card bg-urgent px-4 font-medium text-on-urgent active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60"
      >
        {{ busy ? 'Menghapus...' : `Hapus ${noun}` }}
      </button>
    </template>
  </BaseDialog>
</template>
