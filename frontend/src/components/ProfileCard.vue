<script setup lang="ts">
import { ref, useId } from 'vue'
import UserAvatar from './UserAvatar.vue'
import type { TaskCounts } from '../api/profile'
import { useSessionStore } from '../stores/session'
import { statusClass, statusLabel, type TaskStatus } from '../utils/task'

defineProps<{
  // card: kolom kiri di layar lebar. bar: ringkas di atas papan, isinya dibuka dengan tombol.
  variant: 'card' | 'bar'
  counts: TaskCounts | null
  countsState: 'loading' | 'ready' | 'error'
  // Admin tidak pernah menjadi PIC, jadi angkanya selalu nol dan tidak ditampilkan.
  showCounts: boolean
}>()
const emit = defineEmits<{ edit: []; pick: [status: TaskStatus]; retry: [] }>()

const session = useSessionStore()
const open = ref(false)
const uid = useId()
const order: TaskStatus[] = ['requested', 'on_progress', 'ready', 'completed']

const focusRing = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark'
const buttonSecondary =
  'inline-flex min-h-11 items-center justify-center rounded-card border border-line bg-surface px-4 font-medium hover:bg-canvas md:active:translate-y-px'
</script>

<template>
  <section
    v-if="session.user"
    :aria-label="`Profil ${session.user.name}`"
    class="rounded-card border border-line bg-surface"
    :class="variant === 'card' ? 'p-3' : ''"
  >
    <button
      v-if="variant === 'bar'"
      type="button"
      class="flex min-h-14 w-full min-w-0 items-center gap-3 rounded-card px-3 py-2 text-left hover:bg-canvas"
      :class="focusRing"
      :aria-expanded="open"
      :aria-controls="`${uid}-body`"
      @click="open = !open"
    >
      <UserAvatar
        :user-id="session.user.id"
        :name="session.user.name"
        :avatar-id="session.user.avatar_id"
        size="md"
        decorative
      />
      <span class="min-w-0 flex-1">
        <span class="block truncate font-medium">{{ session.user.name }}</span>
        <span class="block truncate text-sm text-ink-muted">
          {{ session.user.job_title || 'Jabatan belum diisi' }} ·
          {{ session.user.division_name || 'Tanpa divisi' }}
        </span>
      </span>
      <span class="shrink-0 text-sm text-ink-muted">{{ open ? 'Tutup' : 'Profil saya' }}</span>
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        class="size-5 shrink-0 text-ink-muted"
        :class="open ? 'rotate-180' : ''"
        fill="none"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="m6 9 6 6 6-6" />
      </svg>
    </button>

    <div
      v-if="variant === 'card' || open"
      :id="`${uid}-body`"
      :class="variant === 'bar' ? 'border-t border-line p-3' : ''"
    >
      <!-- Revisi 75: kartu di kolom kiri ringkas (foto kecil, nama, divisi, Ubah profil di kanan), supaya panel To Do
           dan Panggil di bawahnya dapat sisa tinggi tanpa kolom bergulir. Ajakan isi jabatan tetap ada di bar. -->
      <div v-if="variant === 'card'" class="flex min-w-0 items-center gap-3">
        <UserAvatar
          :user-id="session.user.id"
          :name="session.user.name"
          :avatar-id="session.user.avatar_id"
          size="md"
          decorative
        />
        <div class="min-w-0 flex-1">
          <p class="truncate font-semibold">{{ session.user.name }}</p>
          <p class="truncate text-sm text-ink-muted">{{ session.user.division_name || 'Tanpa divisi' }}</p>
        </div>
        <button
          type="button"
          :class="[buttonSecondary, focusRing]"
          class="shrink-0 px-3 text-sm"
          @click="emit('edit')"
        >
          Ubah profil
        </button>
      </div>

      <template v-else>
        <!-- Jabatan kosong tampil sebagai ajakan mengisi, bukan teks contoh yang terlihat seperti data. -->
        <button
          v-if="!session.user.job_title"
          type="button"
          class="inline-flex min-h-11 w-full items-center justify-center rounded-card border border-dashed border-line px-3 text-sm text-ink-muted hover:bg-canvas hover:text-ink"
          :class="focusRing"
          @click="emit('edit')"
        >
          Jabatanmu belum diisi. Tambahkan jabatan
        </button>

        <button type="button" :class="[buttonSecondary, focusRing]" class="mt-3 w-full" @click="emit('edit')">
          Ubah profil
        </button>
      </template>

      <div v-if="showCounts" class="mt-2 border-t border-line pt-2">
        <div class="flex flex-wrap items-baseline justify-between gap-x-2">
          <h2 :id="`${uid}-counts`" class="text-sm font-semibold">Task saya</h2>
          <p v-if="counts" class="text-xs text-ink-muted">
            Completed {{ counts.completed_days }} hari terakhir
          </p>
        </div>
        <p v-if="countsState === 'loading' && !counts" class="mt-2 text-sm text-ink-muted">
          Memuat jumlah task...
        </p>
        <div v-else-if="countsState === 'error' && !counts" role="alert" class="mt-2 text-sm text-danger">
          <p>Jumlah task gagal dimuat.</p>
          <button type="button" :class="[buttonSecondary, focusRing]" class="mt-2" @click="emit('retry')">
            Coba lagi
          </button>
        </div>
        <!-- Grid 2x2: label status tetap tertulis di chip, jadi maknanya tidak hanya dari warna. -->
        <ul v-else-if="counts" class="mt-1 grid grid-cols-2 gap-x-1" :aria-labelledby="`${uid}-counts`">
          <li v-for="s in order" :key="s" class="min-w-0">
            <button
              type="button"
              class="flex min-h-11 w-full min-w-0 items-center justify-between gap-1 rounded-card px-1.5 text-left hover:bg-canvas"
              :class="focusRing"
              @click="emit('pick', s)"
            >
              <span class="truncate rounded-chip px-1.5 py-0.5 text-xs font-medium" :class="statusClass[s]">
                {{ statusLabel[s] }}
              </span>
              <span class="font-medium font-mono">
                {{ counts.counts[s] ?? 0 }}<span class="sr-only"> task, tampilkan di papan</span>
              </span>
            </button>
          </li>
        </ul>
      </div>
    </div>
  </section>
</template>
