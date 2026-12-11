<script setup lang="ts">
// Satu baris di bawah judul saat melihat divisi lain lewat izin (docs/akses.md bagian 11).
import { computed } from 'vue'
import { accessKindLabel } from '../api/akses'
import { grantFor, useSessionStore, type AccessKind } from '../stores/session'
import { untilShort } from '../utils/akses'

const props = defineProps<{ kind: AccessKind; division: { id: number; name: string } | null }>()
const session = useSessionStore()
const grant = computed(() =>
  props.division && !session.user?.sees_all && props.division.id !== session.user?.division_id
    ? grantFor(session.user, props.kind, props.division.id)
    : undefined,
)
</script>

<template>
  <p v-if="grant && division" class="mt-2 rounded-card border border-line bg-canvas px-3 py-2 text-sm">
    Kamu melihat {{ accessKindLabel[kind] }} {{ division.name }} sampai {{ untilShort(grant.until) }}. Hanya
    anggota {{ division.name }} yang bisa mengubahnya.
  </p>
</template>
