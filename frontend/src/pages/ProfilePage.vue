<script setup lang="ts">
import PageHeader from '../components/PageHeader.vue'
import { ref } from 'vue'
import { ApiError } from '../api/client'
import ProfileForm from '../components/ProfileForm.vue'
import PushDevices from '../components/PushDevices.vue'
import NotificationSettings from '../components/NotificationSettings.vue'
import { useSessionStore } from '../stores/session'
import { useLogout } from '../composables/useLogout'
import { MIN_PASSWORD_LENGTH, validateNewPassword } from '../utils/password'

const session = useSessionStore()
const { logout, loggingOut, logoutError } = useLogout()

const current = ref('')
const next = ref('')
const confirm = ref('')
const submitting = ref(false)
const error = ref<string | null>(null)
const saved = ref(false)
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

    <h2 class="mt-8 text-lg font-semibold">Ganti password</h2>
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
        class="inline-flex min-h-11 items-center rounded-card bg-accent px-4 font-medium text-on-accent hover:bg-accent-hover active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60"
      >
        {{ submitting ? 'Menyimpan...' : 'Simpan password' }}
      </button>
    </form>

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
