import { ref } from 'vue'
import { getPushKey, savePushSubscription } from '../api/push'

// Langganan Web Push di perangkat ini (revisi 64 N3, docs/notifikasi.md bagian 5).
// Revisi 67: logout tetap menghapus pendaftaran, lalu login berikutnya di browser dengan izin granted mendaftar ulang
// otomatis. OFF_KEY dipasang tombol Matikan per browser (bukan per akun) dan tidak ikut terhapus saat logout, supaya
// perangkat yang sengaja dimatikan tidak menyala lagi. Aktifkan manual menghapusnya.
const OFF_KEY = 'nvm-push-mati'

// Pendaftaran ulang otomatis gagal: ajakan menampilkan "Aktifkan lagi" walaupun izin browser sudah granted.
export const autoPushFailed = ref(false)

// localStorage bisa dilarang (mode privat ketat); tanpa penanda, perangkat diperlakukan belum pernah dimatikan.
function turnedOff(): boolean {
  try {
    return localStorage.getItem(OFF_KEY) === '1'
  } catch {
    return false
  }
}

function setTurnedOff(off: boolean) {
  try {
    if (off) localStorage.setItem(OFF_KEY, '1')
    else localStorage.removeItem(OFF_KEY)
  } catch {
    // Lihat turnedOff().
  }
}

export type PushSupport = 'ok' | 'unsupported' | 'insecure'

// Revisi 65 M1: Safari iOS 16.4 ke atas hanya memberi Web Push ke situs yang sudah dipasang ke Layar Utama. Di tab
// Safari biasa PushManager tidak ada, jadi ajakan menjelaskan cara memasang. iOS lebih lama tidak punya push sama
// sekali. iPadOS melapor sebagai Mac, jadi dikenali dari layar sentuhnya.
export function iosNeedsInstall(): boolean {
  const ua = navigator.userAgent
  const ios = /iP(hone|ad|od)/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
  if (!ios || (window as { PushManager?: unknown }).PushManager) return false
  const standalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  if (standalone) return false
  const v = ua.match(/OS (\d+)_(\d+)/) ?? ua.match(/Version\/(\d+)\.(\d+)/)
  return !!v && (Number(v[1]) > 16 || (Number(v[1]) === 16 && Number(v[2]) >= 4))
}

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
export async function enablePush(): Promise<number> {
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') throw new PushDenied(permission)
  await navigator.serviceWorker.register('/sw.js')
  const sub = await subscribe(await navigator.serviceWorker.ready)
  const { id } = await savePushSubscription(sub.toJSON())
  setTurnedOff(false)
  autoPushFailed.value = false
  return id
}

// refreshPush dipanggil setiap aplikasi dibuka dan setelah login: memperbarui last_seen_at dan endpoint yang mungkin
// berganti, dan mendaftarkan ulang perangkat tanpa dialog bila izin browser sudah granted dan perangkat ini tidak
// pernah dimatikan (revisi 67). Upsert server idempoten, jadi perangkat yang sudah terdaftar hanya diperbarui.
// Mengembalikan id perangkat ini, atau null bila tidak berlaku.
export async function refreshPush(): Promise<number | null> {
  if (pushSupport() !== 'ok' || Notification.permission !== 'granted' || turnedOff()) return null
  try {
    if (!(await getPushKey()).enabled) return null
    await navigator.serviceWorker.register('/sw.js')
    const sub = await subscribe(await navigator.serviceWorker.ready)
    const { id } = await savePushSubscription(sub.toJSON())
    autoPushFailed.value = false
    return id
  } catch (err) {
    autoPushFailed.value = true
    throw err
  }
}

// turnOffPushHere dipanggil dari "Matikan" perangkat ini: pendaftaran otomatis tidak menyalakannya lagi.
export async function turnOffPushHere(): Promise<void> {
  setTurnedOff(true)
  await forgetPushHere()
}

// forgetPushHere dipanggil saat keluar akun (dan dari turnOffPushHere). Baris server sudah dihapus pemanggilnya
// atau oleh logout; ini mencabut langganan di browser. Penanda Matikan sengaja tidak disentuh.
export async function forgetPushHere(): Promise<void> {
  autoPushFailed.value = false
  if (pushSupport() !== 'ok') return
  try {
    const reg = await navigator.serviceWorker.getRegistration('/')
    await (await reg?.pushManager.getSubscription())?.unsubscribe()
  } catch {
    // Langganan browser yang gagal dicabut tidak menerima push lagi, karena barisnya di server sudah tidak ada.
  }
}
