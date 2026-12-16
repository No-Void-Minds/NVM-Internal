<script setup lang="ts">
// Satu baris di bawah judul saat melihat divisi lain lewat izin (docs/akses.md bagian 11), atau sebagai Direksi yang
// melihat Task, Arsip, dan Timeline semua divisi tanpa mengubahnya (revisi 73).
import { computed } from 'vue'
import { accessKindLabel } from '../api/akses'
import { grantFor, seesAllOf, useSessionStore, type AccessKind } from '../stores/session'
import { untilShort } from '../utils/akses'

const props = defineProps<{ kind: AccessKind; division: { id: number; name: string } | null }>()
const session = useSessionStore()
const otherDivision = computed(
  () => !!props.division && !session.user?.sees_all && props.division.id !== session.user?.division_id,
)
const readOnlyAll = computed(() => otherDivision.value && seesAllOf(session.user, props.kind))
const grant = computed(() =>
  otherDivision.value && !readOnlyAll.value
    ? grantFor(session.user, props.kind, props.division!.id)
    : undefined,
)
</script>

<template>
  <p
    v-if="division && (grant || readOnlyAll)"
    class="mt-2 rounded-card border border-line bg-canvas px-3 py-2 text-sm"
  >
    Kamu melihat {{ accessKindLabel[kind] }} {{ division.name
    }}<template v-if="grant"> sampai {{ untilShort(grant.until) }}</template
    >. Hanya anggota {{ division.name }} yang bisa mengubahnya.
  </p>
</template>
