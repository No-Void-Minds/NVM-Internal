<script setup lang="ts">
// Satu baris di bawah judul saat melihat divisi lain lewat izin (docs/akses.md bagian 11), atau sebagai Direksi dan
// Sekretaris yang melihat divisi di daftar lihat dan divisi direksi lain tanpa mengubahnya (revisi 73 dan 78).
import { computed } from 'vue'
import { accessKindLabel } from '../api/akses'
import { grantFor, seesAllOf, useSessionStore, viewsDivision, type AccessKind } from '../stores/session'
import { untilShort } from '../utils/akses'

const props = defineProps<{ kind: AccessKind; division: { id: number; name: string } | null }>()
const session = useSessionStore()
const otherDivision = computed(
  () => !!props.division && !session.user?.sees_all && props.division.id !== session.user?.division_id,
)
// Izin dicek lebih dulu karena view_divisions dari server ikut memuat divisi lewat izin, dan banner izin butuh "sampai".
const grant = computed(() =>
  otherDivision.value ? grantFor(session.user, props.kind, props.division!.id) : undefined,
)
const readOnlyAll = computed(
  () =>
    otherDivision.value &&
    !grant.value &&
    (seesAllOf(session.user, props.kind) || viewsDivision(session.user, props.kind, props.division!.id)),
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
