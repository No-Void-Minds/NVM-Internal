<script setup lang="ts">
import { RouterLink } from 'vue-router'
import PageHeader from '../components/PageHeader.vue'
import { ref } from 'vue'
import { ApiError } from '../api/client'
import ProfileForm from '../components/ProfileForm.vue'
import PushDevices from '../components/PushDevices.vue'
import NotificationSettings from '../components/NotificationSettings.vue'
import { useSessionStore } from '../stores/session'
import { useLogout } from '../composables/useLogout'
import { MIN_PASSWORD_LENGTH, validateNewPassword } from '../utils/password'
import { usePhone } from '../composables/usePhone'

const session = useSessionStore()
const { logout, loggingOut, logoutError } = useLogout()

const current = ref('')
const next = ref('')
const confirm = ref('')
const submitting = ref(false)
const error = ref<string | null>(null)
const saved = ref(false)
const phone = usePhone()
const passwordOpen = ref(false)
const pushDevices = ref<InstanceType<typeof PushDevices> | null>(null)

async function submit() {
  if (submitting.value) return
  saved.value = false
  error.value = validateNewPassword(current.value, next.value, confirm.value)
  if (error.value) return

  submitting.value = true
  try {
    await session.changePassword(current.value, next.value)
    current.value = ''
    next.value = ''
    confirm.value = ''
    saved.value = true
    // Ganti password mengakhiri sesi di semua perangkat dan ikut menghapus langganan push akun ini (revisi 64), jadi
    // perangkat ini didaftarkan ulang.
    pushDevices.value?.reload()
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : 'Terjadi kesalahan yang tidak terduga. Coba lagi.'
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <section v-if="session.user" class="max-w-xl">
    <PageHeader title="Profil" />

    <div class="mt-6">
      <ProfileForm />
    </div>

    <!-- Revisi 68: menu atas desktop hanya memuat Akses untuk Manajer, jadi peran lain membukanya dari sini. -->
    <p v-if="session.user.can_ask_access || session.user.can_decide_access" class="mt-6">
      <RouterLink
        to="/akses"
        class="inline-flex min-h-11 items-center font-medium text-ink underline underline-offset-2"
      >
        Akses lihat divisi lain
      </RouterLink>
    </p>

    <!-- Revisi 65 M5: di ponsel bagian ini dilipat karena jarang dipakai dan tiga isiannya mendorong pengaturan
         notifikasi ke layar ketiga. Di layar lebar tetap terbuka seperti sebelumnya. -->
    <h2 class="mt-8 text-lg font-semibold">
      <button
        v-if="phone"
        type="button"
        class="flex min-h-11 w-full items-center gap-2 text-left"
        :aria-expanded="passwordOpen"
        aria-controls="profil-password"
        @click="passwordOpen = !passwordOpen"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          class="size-4 shrink-0 transition-transform motion-reduce:transition-none"
          :class="passwordOpen ? '' : '-rotate-90'"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
        Ganti password
      </button>
      <template v-else>Ganti password</template>
    </h2>
    <div v-show="!phone || passwordOpen" id="profil-password">
      <p class="mt-1 text-sm text-ink-muted">Setelah diganti, sesi di perangkat lain otomatis berakhir.</p>

      <form class="mt-4 space-y-4" novalidate @submit.prevent="submit">
        <p v-if="error" role="alert" class="rounded-card bg-danger-bg p-3 text-sm text-danger">{{ error }}</p>
        <p
          v-if="saved"
          role="status"
          class="rounded-card border border-line bg-surface p-3 text-sm text-progress-fg"
        >
          Password berhasil diganti.
        </p>

        <div>
          <label for="profile-current" class="block text-sm font-medium">Password lama</label>
          <input
            id="profile-current"
            v-model="current"
            type="password"
            autocomplete="current-password"
            class="mt-1 block min-h-11 w-full rounded-card border border-line bg-surface px-3"
          />
        </div>
        <div>
          <label for="profile-new" class="block text-sm font-medium">Password baru</label>
          <input
            id="profile-new"
            v-model="next"
            type="password"
            autocomplete="new-password"
            aria-describedby="profile-new-hint"
            class="mt-1 block min-h-11 w-full rounded-card border border-line bg-surface px-3"
          />
          <p id="profile-new-hint" class="mt-1 text-sm text-ink-muted">
            Minimal {{ MIN_PASSWORD_LENGTH }} karakter.
          </p>
        </div>
        <div>
          <label for="profile-confirm" class="block text-sm font-medium">Ulangi password baru</label>
          <input
            id="profile-confirm"
            v-model="confirm"
            type="password"
            autocomplete="new-password"
            class="mt-1 block min-h-11 w-full rounded-card border border-line bg-surface px-3"
          />
        </div>

        <button
          type="submit"
          :disabled="submitting"
          class="inline-flex min-h-11 items-center rounded-card bg-accent px-4 font-medium text-on-accent hover:bg-accent-hover md:active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60"
        >
          {{ submitting ? 'Menyimpan...' : 'Simpan password' }}
        </button>
      </form>
    </div>

    <div class="mt-10 border-t border-line pt-6">
      <PushDevices ref="pushDevices" />
    </div>

    <div class="mt-10 border-t border-line pt-6">
      <NotificationSettings />
    </div>

    <!-- Di layar lebar tombol Keluar ada di header; di ponsel header tidak memuatnya. -->
    <div class="mt-10 border-t border-line pt-6 md:hidden">
      <button
        type="button"
        :disabled="loggingOut"
        class="inline-flex min-h-11 items-center rounded-card border border-line bg-surface px-4 font-medium active:translate-y-px disabled:opacity-60"
        @click="logout"
      >
        Keluar
      </button>
      <p v-if="logoutError" role="alert" class="mt-2 text-sm text-danger">{{ logoutError }}</p>
    </div>
  </section>
</template>
