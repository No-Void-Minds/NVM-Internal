<script setup lang="ts">
import PageHeader from '../components/PageHeader.vue'
import LoadingSkeleton from '../components/LoadingSkeleton.vue'
import { onMounted, ref } from 'vue'
import BaseDialog from '../components/BaseDialog.vue'
import DeleteDialog from '../components/DeleteDialog.vue'
import RowMenu, { type MenuItem } from '../components/RowMenu.vue'
import { ApiError } from '../api/client'
import {
  createDivision,
  deleteDivision,
  listDivisions,
  renameDivision,
  setDivisionActive,
  type DivisionItem,
} from '../api/divisions'
import LabelSettings from '../components/LabelSettings.vue'
import DashboardSettings from '../components/DashboardSettings.vue'
import DireksiSettings from '../components/DireksiSettings.vue'
import { isDireksiRole } from '../utils/roles'
import { useSessionStore } from '../stores/session'

const session = useSessionStore()

const divisions = ref<DivisionItem[]>([])
const loadState = ref<'loading' | 'ready' | 'error'>('loading')
const loadError = ref('')
const notice = ref<{ kind: 'success' | 'error'; text: string } | null>(null)

function messageOf(err: unknown): string {
  return err instanceof ApiError ? err.message : 'Terjadi kesalahan yang tidak terduga. Coba lagi.'
}

async function load(quiet = false) {
  if (!quiet) loadState.value = 'loading'
  try {
    divisions.value = await listDivisions()
    loadState.value = 'ready'
  } catch (err) {
    if (quiet) {
      notice.value = { kind: 'error', text: messageOf(err) }
      return
    }
    loadError.value = messageOf(err)
    loadState.value = 'error'
  }
}
onMounted(() => load())

async function afterChange(text: string) {
  notice.value = { kind: 'success', text }
  await load(true)
}

// Satu dialog dipakai untuk tambah dan ganti nama; editing null berarti tambah.
const formOpen = ref(false)
const editing = ref<DivisionItem | null>(null)
const name = ref('')
const formError = ref<string | null>(null)
const saving = ref(false)

function openForm(d: DivisionItem | null) {
  editing.value = d
  name.value = d?.name ?? ''
  formError.value = null
  notice.value = null
  formOpen.value = true
}

async function submitForm() {
  if (saving.value) return
  const value = name.value.trim()
  if (!value) {
    formError.value = 'Nama divisi wajib diisi.'
    return
  }
  saving.value = true
  try {
    if (editing.value) {
      await renameDivision(editing.value.id, value)
    } else {
      await createDivision(value)
    }
    formOpen.value = false
    await afterChange(
      editing.value ? `Nama divisi diganti menjadi ${value}.` : `Divisi ${value} ditambahkan.`,
    )
  } catch (err) {
    formError.value = messageOf(err)
  } finally {
    saving.value = false
  }
}

const deactivateTarget = ref<DivisionItem | null>(null)
const deactivating = ref(false)
const deactivateError = ref<string | null>(null)

async function submitDeactivate() {
  const target = deactivateTarget.value
  if (!target || deactivating.value) return
  deactivating.value = true
  try {
    await setDivisionActive(target.id, false)
    deactivateTarget.value = null
    await afterChange(`Divisi ${target.name} dinonaktifkan.`)
  } catch (err) {
    deactivateError.value = messageOf(err)
  } finally {
    deactivating.value = false
  }
}

async function activate(d: DivisionItem) {
  notice.value = null
  try {
    await setDivisionActive(d.id, true)
    await afterChange(`Divisi ${d.name} aktif kembali.`)
  } catch (err) {
    notice.value = { kind: 'error', text: messageOf(err) }
  }
}

function actionsFor(d: DivisionItem): MenuItem[] {
  // Revisi 78 e2: divisi direksi hanya diatur Admin dan Direksi (can_manage dari server).
  if (d.can_manage === false) return []
  const items: MenuItem[] = [{ label: 'Ganti nama', action: () => openForm(d) }]
  if (d.is_active) {
    items.push({
      label: 'Nonaktifkan',
      danger: true,
      action: () => {
        deactivateTarget.value = d
        deactivateError.value = null
        notice.value = null
      },
    })
  } else {
    items.push({ label: 'Aktifkan', action: () => activate(d) })
  }
  if (d.can_delete) {
    items.push({
      label: 'Hapus divisi',
      danger: true,
      action: () => {
        deleteTarget.value = d
        notice.value = null
      },
    })
  }
  return items
}

const deleteTarget = ref<DivisionItem | null>(null)

async function onDeleted() {
  const name = deleteTarget.value?.name ?? ''
  deleteTarget.value = null
  await afterChange(
    `Divisi ${name} dihapus beserta labelnya. Papan divisinya di Whiteboard disembunyikan, isinya tidak dibuang.`,
  )
}

const buttonSecondary =
  'inline-flex min-h-11 items-center rounded-card border border-line px-4 font-medium hover:bg-canvas md:active:translate-y-px'
</script>

<template>
  <section class="max-w-3xl">
    <PageHeader title="Pengaturan" />

    <!-- Revisi 77: paling atas untuk yang berhak mengatur tautan Dashboard divisi. -->
    <div v-if="session.user?.can_edit_dashboard" class="mt-6 border-b border-line pb-8">
      <DashboardSettings />
    </div>

    <!-- Revisi 78: tepat di bawah Dashboard divisi, untuk Admin, Direksi, dan Sekretaris. -->
    <div
      v-if="session.user?.role === 'admin' || isDireksiRole(session.user?.role)"
      class="mt-6 border-b border-line pb-8"
    >
      <DireksiSettings />
    </div>

    <div class="mt-8 flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 class="text-lg font-semibold">Divisi</h2>
        <p class="text-sm text-ink-muted">
          Pilihan divisi untuk setiap akun. Divisi nonaktif tanpa akun dan tanpa task berjalan bisa dihapus.
        </p>
      </div>
      <button
        type="button"
        class="inline-flex min-h-11 items-center rounded-card bg-accent px-4 font-medium text-on-accent hover:bg-accent-hover md:active:translate-y-px"
        @click="openForm(null)"
      >
        Tambah divisi
      </button>
    </div>

    <div aria-live="polite">
      <Transition name="notice">
        <p
          v-if="notice"
          :key="notice.text"
          :role="notice.kind === 'error' ? 'alert' : 'status'"
          class="mt-4 rounded-card p-3 text-sm"
          :class="
            notice.kind === 'error'
              ? 'bg-danger-bg text-danger'
              : 'border border-line bg-surface text-progress-fg'
          "
        >
          {{ notice.text }}
        </p>
      </Transition>
    </div>

    <LoadingSkeleton v-if="loadState === 'loading'" class="mt-6" label="Memuat daftar divisi..." />

    <div
      v-else-if="loadState === 'error'"
      role="alert"
      class="mt-6 rounded-card bg-danger-bg p-4 text-danger"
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

    <p
      v-else-if="divisions.length === 0"
      class="mt-4 rounded-card border border-line bg-surface p-6 text-center"
    >
      Belum ada divisi. Tambahkan divisi pertama sebelum membuat akun.
    </p>

    <ul v-else class="mt-4 divide-y divide-line rounded-card border border-line bg-surface">
      <li v-for="d in divisions" :key="d.id" class="flex items-center gap-3 px-4 py-2">
        <div class="min-w-0 flex-1">
          <p class="font-medium">{{ d.name }}</p>
          <p class="text-sm text-ink-muted">
            {{ d.active_users }} pengguna aktif<template v-if="d.is_direksi"
              >. Divisi direksi, untuk akun Direksi dan Sekretaris.</template
            >
          </p>
        </div>
        <span
          class="rounded-chip px-2 py-0.5 text-sm font-medium"
          :class="d.is_active ? 'bg-progress-bg text-progress-fg' : 'bg-requested-bg text-requested-fg'"
        >
          {{ d.is_active ? 'Aktif' : 'Nonaktif' }}
        </span>
        <RowMenu v-if="actionsFor(d).length" :items="actionsFor(d)" :label="`Aksi untuk divisi ${d.name}`" />
      </li>
    </ul>

    <DeleteDialog
      :open="deleteTarget !== null"
      noun="divisi"
      :name="deleteTarget?.name ?? ''"
      :expected="deleteTarget?.name ?? ''"
      expected-label="nama divisi"
      :run="(confirm) => deleteDivision(deleteTarget?.id ?? 0, confirm)"
      @close="deleteTarget = null"
      @done="onDeleted"
    />

    <BaseDialog
      sheet
      :open="formOpen"
      :title="editing ? 'Ganti nama divisi' : 'Tambah divisi'"
      @close="formOpen = false"
    >
      <form id="division-form" class="space-y-3" novalidate @submit.prevent="submitForm">
        <p v-if="formError" role="alert" class="rounded-card bg-danger-bg p-3 text-sm text-danger">
          {{ formError }}
        </p>
        <div>
          <label for="division-name" class="block text-sm font-medium">Nama divisi</label>
          <input
            id="division-name"
            v-model="name"
            type="text"
            maxlength="50"
            autocomplete="off"
            autofocus
            class="mt-1 block min-h-11 w-full rounded-card border border-line bg-surface px-3"
          />
        </div>
      </form>
      <template #footer>
        <button type="button" :class="buttonSecondary" @click="formOpen = false">Batal</button>
        <button
          type="submit"
          form="division-form"
          :disabled="saving"
          class="inline-flex min-h-11 items-center rounded-card bg-accent px-4 font-medium text-on-accent hover:bg-accent-hover md:active:translate-y-px disabled:opacity-60"
        >
          {{ saving ? 'Menyimpan...' : 'Simpan' }}
        </button>
      </template>
    </BaseDialog>

    <BaseDialog
      sheet
      :open="deactivateTarget !== null"
      :title="`Nonaktifkan divisi ${deactivateTarget?.name ?? ''}?`"
      @close="deactivateTarget = null"
    >
      <!-- O5: server menolak divisi yang masih berisi akun aktif, jadi alasannya ditampilkan sebelum mencoba. -->
      <p v-if="deactivateTarget?.active_users" data-testid="division-blocked">
        Divisi ini masih punya {{ deactivateTarget.active_users }} akun aktif. Pindahkan akun itu ke divisi
        lain atau nonaktifkan dulu di halaman Pengguna, lalu nonaktifkan divisinya.
      </p>
      <p v-else>
        Divisi ini tidak bisa dipilih lagi untuk akun baru, dan papan divisinya di Whiteboard tetap ada untuk
        dibaca.
      </p>
      <p v-if="deactivateError" role="alert" class="mt-3 rounded-card bg-danger-bg p-3 text-sm text-danger">
        {{ deactivateError }}
      </p>
      <template #footer>
        <button type="button" :class="buttonSecondary" @click="deactivateTarget = null">
          {{ deactivateTarget?.active_users ? 'Tutup' : 'Batal' }}
        </button>
        <RouterLink
          v-if="deactivateTarget?.active_users"
          to="/pengguna"
          class="inline-flex min-h-11 items-center rounded-card bg-accent px-4 font-medium text-on-accent hover:bg-accent-hover md:active:translate-y-px"
        >
          Buka halaman Pengguna
        </RouterLink>
        <button
          v-else
          type="button"
          :disabled="deactivating"
          class="inline-flex min-h-11 items-center rounded-card bg-urgent px-4 font-medium text-on-urgent md:active:translate-y-px disabled:opacity-60"
          @click="submitDeactivate"
        >
          {{ deactivating ? 'Memproses...' : 'Nonaktifkan' }}
        </button>
      </template>
    </BaseDialog>
    <div class="mt-10 border-t border-line pt-8">
      <LabelSettings />
    </div>
  </section>
</template>
