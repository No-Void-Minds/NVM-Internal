// Service worker Web Push (revisi 64 N3, docs/notifikasi.md bagian 5). Berkas statis di luar bundle Vite supaya
// scope-nya "/", dan disajikan nginx dengan Cache-Control no-cache supaya perbaikannya langsung terpakai.
// Isi push hanya kode, judul task, dan jenis kejadian; rinciannya dibaca di aplikasi.
// Revisi 65 M1: didaftarkan di setiap muat halaman (main.ts), supaya aplikasi yang dipasang ke Layar Utama punya
// halaman cadangan offline. Data API tidak pernah di-cache: task dan aktivitas harus selalu segar dari server, dan
// respons yang tersimpan di perangkat bersama bisa tertinggal setelah keluar akun.

const OFFLINE = 'nvm-offline-v1'
const OFFLINE_FILES = ['/offline.html', '/offline.css']

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(OFFLINE)
      .then((c) => c.addAll(OFFLINE_FILES))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== OFFLINE) await caches.delete(key)
      await self.clients.claim()
    })(),
  )
})

// Hanya navigasi halaman, selalu ke jaringan dulu. Cadangan dipakai hanya bila jaringan gagal, karena layar putih di
// mode standalone tidak punya bar browser untuk muat ulang. Permintaan lain (API, aset, WebSocket) tidak disentuh.
self.addEventListener('fetch', (event) => {
  if (event.request.mode === 'navigate') {
    event.respondWith(fetch(event.request).catch(() => caches.match('/offline.html')))
    return
  }
  // Gaya halaman cadangan ikut dari cache bila jaringan putus; selain itu tetap dari jaringan.
  if (new URL(event.request.url).pathname === '/offline.css') {
    event.respondWith(fetch(event.request).catch(() => caches.match('/offline.css')))
  }
})

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    // Isi yang tidak terbaca tetap ditampilkan sebagai notifikasi umum: userVisibleOnly mewajibkan ada notifikasi.
  }
  const call = data.kind === 'panggilan'
  event.waitUntil(
    (async () => {
      // Revisi 70: panggilan menetap sampai diklik atau ditutup. Tab yang sedang terlihat juga diberi tahu supaya
      // aplikasi menampilkan toast, karena sistem operasi bisa tidak memunculkan notifikasi saat browser di depan.
      if (call) {
        const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
        for (const tab of tabs) {
          if (tab.visibilityState === 'visible')
            tab.postMessage({ type: 'panggilan', title: data.title, body: data.body, id: data.id })
        }
      }
      await self.registration.showNotification(data.title || 'NVM Internal', {
        body: data.body || 'Ada notifikasi baru.',
        icon: '/apple-touch-icon.png',
        badge: '/favicon-32.png',
        tag: data.tag,
        requireInteraction: call,
        data: { url: data.url, id: data.id, call },
      })
    })(),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const { url, id, call } = event.notification.data || {}
  // Hanya path di origin sendiri yang dibuka, walaupun isi push sudah terenkripsi dan bertanda tangan VAPID.
  let target = new URL('/', self.location.origin)
  try {
    const u = new URL(url || '/', self.location.origin)
    if (u.origin === self.location.origin) target = u
  } catch {
    // URL rusak: buka beranda.
  }
  event.waitUntil(
    (async () => {
      if (Number.isInteger(id)) {
        // Cookie sesi ikut bila masih aktif; bila sesi sudah berakhir, notifikasinya tetap belum dibaca di lonceng.
        await fetch(`/api/notifications/${id}/read`, { method: 'POST', credentials: 'same-origin' }).catch(
          () => {},
        )
      }
      const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const tab = tabs.find((c) => new URL(c.url).origin === self.location.origin)
      // Panggilan tidak membawa halaman tujuan: tab yang sudah terbuka cukup difokuskan, pekerjaannya tidak dipindah.
      if (call && tab) return tab.focus()
      // navigate hanya bisa untuk tab yang dikendalikan service worker ini; tab lain diganti tab baru.
      const moved = tab ? await tab.navigate(target.href).catch(() => null) : null
      if (moved) return moved.focus()
      return self.clients.openWindow(target.href)
    })(),
  )
})

// Firefox mengganti langganan sendiri; langganan baru didaftarkan ulang ke server memakai kunci yang sama.
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      const key = event.oldSubscription && event.oldSubscription.options.applicationServerKey
      if (!key) return
      const sub =
        event.newSubscription ||
        (await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }))
      await fetch('/api/push/subscriptions', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sub.toJSON()),
      })
    })(),
  )
})
