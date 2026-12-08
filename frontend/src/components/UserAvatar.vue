<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { avatarUrl } from '../api/profile'
import { initials } from '../utils/person'
import AiBadge from './AiBadge.vue'
import { useSessionStore } from '../stores/session'

const props = withDefaults(
  defineProps<{
    userId: number
    name: string
    avatarId?: string | null
    // URL foto yang sudah jadi (kartu profil menerimanya dari server); dipakai bila avatarId tidak ada.
    src?: string | null
    size?: 'sm' | 'md' | 'lg' | 'xl'
    // true bila nama sudah tertulis di sebelahnya, supaya pembaca layar tidak membacanya dua kali.
    decorative?: boolean
    // Revisi 60: pasang label "AI" di avatar walau dekoratif, bila namanya tidak tertulis di sebelahnya.
    ai?: boolean
  }>(),
  { avatarId: null, src: null, size: 'md', decorative: false, ai: false },
)

const session = useSessionStore()

// Foto yang gagal dimuat (berkas hilang, jaringan putus) kembali ke inisial, bukan ikon gambar rusak.
const failed = ref(false)
watch(
  () => [props.avatarId, props.src],
  () => (failed.value = false),
)

const src = computed(() => {
  if (failed.value) return null
  return props.avatarId ? avatarUrl(props.userId, props.avatarId) : props.src
})

const sizeClass = {
  sm: 'size-7 text-xs',
  md: 'size-8 text-xs',
  lg: 'size-12 text-base',
  xl: 'size-20 text-2xl',
}
</script>

<template>
  <!-- Revisi 60: label "AI" di avatar akun layanan bila namanya tidak tertulis di sebelahnya (decorative false);
       bila tertulis, labelnya di samping nama, supaya tidak muncul dua kali. -->
  <span v-if="(!decorative || ai) && session.isService(userId)" class="relative inline-flex shrink-0">
    <img
      v-if="src"
      :src="src"
      :alt="decorative ? '' : name"
      loading="lazy"
      decoding="async"
      class="shrink-0 rounded-full border border-line bg-canvas object-cover"
      :class="sizeClass[size]"
      @error="failed = true"
    />
    <span
      v-else
      class="flex shrink-0 items-center justify-center rounded-full border border-line bg-canvas font-medium text-ink"
      :class="sizeClass[size]"
      :role="decorative ? undefined : 'img'"
      :aria-label="decorative ? undefined : name"
      :aria-hidden="decorative ? 'true' : undefined"
      >{{ initials(name) }}</span
    >
    <AiBadge :user-id="userId" class="absolute -right-1.5 -bottom-1" />
  </span>
  <img
    v-else-if="src"
    :src="src"
    :alt="decorative ? '' : name"
    loading="lazy"
    decoding="async"
    class="shrink-0 rounded-full border border-line bg-canvas object-cover"
    :class="sizeClass[size]"
    @error="failed = true"
  />
  <span
    v-else
    class="flex shrink-0 items-center justify-center rounded-full border border-line bg-canvas font-medium text-ink"
    :class="sizeClass[size]"
    :role="decorative ? undefined : 'img'"
    :aria-label="decorative ? undefined : name"
    :aria-hidden="decorative ? 'true' : undefined"
    >{{ initials(name) }}</span
  >
</template>
