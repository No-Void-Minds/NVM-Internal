import { getPushKey, savePushSubscription } from '../api/push'

// Langganan Web Push di perangkat ini (revisi 64 N3, docs/notifikasi.md bagian 5).
// Revisi 69: notifikasi wajib. Tidak ada lagi Matikan untuk perangkat yang sedang dipakai, jadi penanda
// nvm-push-mati dari revisi 67 dihapus dari kode; nilai lama di localStorage dibiarkan dan tidak dibaca lagi.
// Logout tetap mencabut pendaftaran, lalu login berikutnya mendaftar ulang otomatis bila izin sudah granted.

export type PushSupport = 'ok' | 'unsupported' | 'insecure'

// Revisi 65 M1: Safari iOS 16.4 ke atas hanya memberi Web Push ke situs yang sudah dipasang ke Layar Utama. Di tab
// Safari biasa PushManager tidak ada, jadi ajakan menjelaskan cara memasang. iOS lebih lama tidak punya push sama
// sekali. iPadOS melapor sebagai Mac, jadi dikenali dari layar sentuhnya.
export function iosNeedsInstall(): boolean {
  const ua = navigator.userAgent
  if (!isIOS() || (window as { PushManager?: unknown }).PushManager) return false
  const standalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  if (standalone) return false
  const v = ua.match(/OS (\d+)_(\d+)/) ?? ua.match(/Version\/(\d+)\.(\d+)/)
  return !!v && (Number(v[1]) > 16 || (Number(v[1]) === 16 && Number(v[2]) >= 4))
}

function isIOS(): boolean {
  const ua = navigator.userAgent
  return /iP(hone|ad|od)/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
}

// iosTooOld: iPhone atau iPad di bawah iOS 16.4, yang sama sekali tidak punya Web Push (revisi 69).
export function iosTooOld(): boolean {
  if (!isIOS() || (window as { PushManager?: unknown }).PushManager) return false
  const v = navigator.userAgent.match(/OS (\d+)_(\d+)/) ?? navigator.userAgent.match(/Version\/(\d+)\.(\d+)/)
  return !!v && (Number(v[1]) < 16 || (Number(v[1]) === 16 && Number(v[2]) < 4))
}

export type BrowserName = 'brave' | 'edge' | 'firefox' | 'chrome' | 'lain'

// Panduan buka blokir izin berbeda per browser (revisi 69). Brave dikenali dari navigator.brave karena user agent-nya
// sama dengan Chrome.
export function browserName(): BrowserName {
  if ((navigator as Navigator & { brave?: unknown }).brave) return 'brave'
  const ua = navigator.userAgent
  if (/Edg\//.test(ua)) return 'edge'
  if (/Firefox\//.test(ua)) return 'firefox'
  if (/Chrome\//.test(ua)) return 'chrome'
  return 'lain'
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
  return id
}

// refreshPush dipanggil gerbang setiap aplikasi dibuka dan setelah login: memperbarui last_seen_at dan endpoint
// yang mungkin berganti, dan mendaftarkan ulang perangkat tanpa dialog bila izin browser sudah granted. Upsert
// server idempoten, jadi perangkat yang sudah terdaftar hanya diperbarui. Mengembalikan id perangkat ini.
export async function refreshPush(): Promise<number> {
  if (pushSupport() !== 'ok' || Notification.permission !== 'granted') throw new PushDenied('belum granted')
  await navigator.serviceWorker.register('/sw.js')
  const sub = await subscribe(await navigator.serviceWorker.ready)
  const { id } = await savePushSubscription(sub.toJSON())
  return id
}

// forgetPushHere dipanggil saat keluar akun. Baris server sudah dihapus oleh logout; ini mencabut langganan di
// browser.
export async function forgetPushHere(): Promise<void> {
  if (pushSupport() !== 'ok') return
  try {
    const reg = await navigator.serviceWorker.getRegistration('/')
    await (await reg?.pushManager.getSubscription())?.unsubscribe()
  } catch {
    // Langganan browser yang gagal dicabut tidak menerima push lagi, karena barisnya di server sudah tidak ada.
  }
}
