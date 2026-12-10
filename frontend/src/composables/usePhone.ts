import { onBeforeUnmount, ref } from 'vue'

// Batas ponsel sama dengan varian max-md Tailwind (revisi 65), dipakai bila susunan ponsel berbeda isinya dari
// desktop, bukan hanya gayanya. Reaktif, jadi memutar layar atau mengubah lebar jendela ikut berganti susunan.
export function usePhone() {
  const mq = window.matchMedia('(max-width: 767.98px)')
  const phone = ref(mq.matches)
  const sync = () => (phone.value = mq.matches)
  mq.addEventListener('change', sync)
  onBeforeUnmount(() => mq.removeEventListener('change', sync))
  return phone
}
