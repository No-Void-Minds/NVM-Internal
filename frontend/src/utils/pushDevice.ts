import { getPushKey, savePushSubscription } from '../api/push'

// Langganan Web Push di perangkat ini (revisi 64 N3, docs/notifikasi.md bagian 5).
// OWNER_KEY mencatat akun yang mengaktifkannya. Langganan browser berlaku per profil browser, bukan per akun, jadi
// tanpa catatan ini orang lain yang login di PC bersama akan ikut terdaftar tanpa pernah memilihnya.
const OWNER_KEY = 'nvm-push-user'

export type PushSupport = 'ok' | 'unsupported' | 'insecure'

export function pushSupport(): PushSupport {
  if (!window.isSecureContext) return 'insecure'
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return 'unsupported'
  }
  return 'ok'
}

function keyBytes(key: string): Uint8Array<ArrayBuffer> {
  const b64 = key.replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

function sameKey(a: ArrayBuffer | null, b: Uint8Array): boolean {
  if (!a || a.byteLength !== b.length) return false
  const x = new Uint8Array(a)
  return x.every((v, i) => v === b[i])
}

// subscribe memakai langganan yang ada, kecuali kuncinya berbeda dari kunci server (kunci VAPID diganti): langganan
// lama itu tidak akan pernah menerima push lagi, jadi diganti tanpa meminta izin ulang.
async function subscribe(reg: ServiceWorkerRegistration): Promise<PushSubscription> {
  const server = await getPushKey()
  if (!server.enabled || !server.key) throw new Error('Notifikasi perangkat belum diaktifkan di server.')
  const key = keyBytes(server.key)
  const sub = await reg.pushManager.getSubscription()
  if (sub && sameKey(sub.options.applicationServerKey, key)) return sub
  await sub?.unsubscribe()
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
}

export class PushDenied extends Error {}

// enablePush dipanggil hanya dari klik tombol: izin browser tidak pernah diminta saat halaman dimuat.
export async function enablePush(userId: number): Promise<number> {
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') throw new PushDenied(permission)
  await navigator.serviceWorker.register('/sw.js')
  const sub = await subscribe(await navigator.serviceWorker.ready)
  const { id } = await savePushSubscription(sub.toJSON())
  localStorage.setItem(OWNER_KEY, String(userId))
  return id
}

// refreshPush dipanggil setiap aplikasi dibuka: memperbarui last_seen_at dan endpoint yang mungkin berganti, dan
// mendaftarkan ulang perangkat setelah sesi akun berakhir di server (logout, ganti password). Hanya untuk akun yang
// mengaktifkannya di perangkat ini. Mengembalikan id perangkat ini, atau null.
export async function refreshPush(userId: number): Promise<number | null> {
  if (pushSupport() !== 'ok' || Notification.permission !== 'granted') return null
  if (localStorage.getItem(OWNER_KEY) !== String(userId)) return null
  const reg = await navigator.serviceWorker.getRegistration('/')
  if (!reg) return null
  const sub = await subscribe(reg)
  return (await savePushSubscription(sub.toJSON())).id
}

// forgetPushHere dipanggil saat keluar akun dan saat "Matikan" perangkat ini. Baris server sudah dihapus
// pemanggilnya (atau oleh logout); ini mencabut langganan di browser.
export async function forgetPushHere(): Promise<void> {
  localStorage.removeItem(OWNER_KEY)
  if (pushSupport() !== 'ok') return
  try {
    const reg = await navigator.serviceWorker.getRegistration('/')
    await (await reg?.pushManager.getSubscription())?.unsubscribe()
  } catch {
    // Langganan browser yang gagal dicabut tidak menerima push lagi, karena barisnya di server sudah tidak ada.
  }
}
