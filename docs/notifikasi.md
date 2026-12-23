# Rancangan notifikasi (revisi 64, N0)

Status: N0 disetujui Rifky 2026-12-09, pertanyaan bagian 12 dijawab dengan pilihan bawaan. Ditulis 2026-12-09. Revisi 64 dikerjakan sebelum O6 revisi 63, supaya keduanya ikut gerbang akhir dan rilis yang sama. Keputusan di sini boleh diubah, tetapi perubahannya dicatat di "Riwayat keputusan" di akhir dokumen.

## Ringkasan

- Lonceng di navbar: jumlah belum dibaca, daftar terbaru di atas dengan muat bertahap, tandai dibaca per item dan semua, klik membuka task. Realtime lewat koneksi `/api/tasks/ws` yang sudah ada, dikirim hanya ke penerimanya.
- Web Push ke Notification Center Windows: service worker, VAPID, langganan per perangkat yang dikelola di Profil.
- Permintaan "Minta dicek" dan "Minta dihapus" dari PIC ke pembuat task, dengan alasan wajib. Bila pembuat tidak bisa menindaklanjuti, permintaan dialihkan ke pemimpin divisi task.
- Notifikasi otomatis untuk kejadian task: jadi PIC, masuk Ready, dikembalikan untuk revisi, Completed.
- Pengingat task terbengkalai, bisa dimatikan.

## 1. Fakta dari kode sekarang

- Realtime: `backend/internal/httpapi/task_live.go`. Koneksi `/api/tasks/ws` menyiarkan event task (id, versi, divisi, aksi, pelaku) ke semua klien. Batas 32 koneksi per pengguna. Klien `frontend/src/utils/taskLive.ts` baru membuka koneksi ketika ada halaman yang mendengarkan (papan, Arsip, detail).
- Riwayat task tidak punya tabel sendiri. Isinya `ListTaskHistory`: baris `audit_logs` dengan `entity = 'task'`. Jadi apa pun yang dicatat ke audit dengan entity task otomatis tampil di riwayat task.
- Hapus task memakai `is_deleted` (`task.Service.Delete`). Pembuat boleh menghapus selama task belum Completed (revisi 58), Manajer kapan saja. Sejak O2, pembuat yang pindah divisi kehilangan hak pembuatnya (`Actor.Creator`).
- Job berkala di dalam server: `RunOccurrences` (ticker 5 menit, task berulang). Job harian di luar server: `server maintenance` lewat cron VM pukul 20.30.
- CSP di `frontend/nginx-security-headers.conf`: `default-src 'self'; script-src 'self'; connect-src 'self'`, tanpa `worker-src`.
- `deploy/sql/10-grants.sql` memberi DELETE ke 13 tabel.
- Migrasi terakhir: 000035.

## 2. Model data (migrasi 000036_notifications)

### `notifications`

| Kolom | Tipe | Catatan |
|---|---|---|
| `id` | bigint identity | Kursor muat bertahap |
| `user_id` | bigint FK users ON DELETE CASCADE | Penerima |
| `kind` | text CHECK | `pic_task`, `pic_subtask`, `task_ready`, `task_revision`, `task_completed`, `request_check`, `request_delete`, `request_rejected`, `request_done`, `reminder_stale` |
| `task_id` | text FK tasks | Tidak cascade, karena task tidak pernah dihapus permanen |
| `subtask_id` | bigint null | Untuk `pic_subtask` |
| `request_id` | bigint null FK task_requests | Untuk jenis permintaan |
| `actor_id` | bigint null FK users | Pelaku. Null untuk pengingat |
| `created_at` | timestamptz | |
| `read_at` | timestamptz null | |

- Indeks `(user_id, id DESC)` untuk daftar, dan indeks parsial `(user_id) WHERE read_at IS NULL` untuk jumlah belum dibaca.
- Judul task tidak disalin ke tabel. Daftar membacanya lewat join, jadi judul yang diganti ikut berubah. Task yang sudah dihapus tampil "Task sudah dihapus" dan tidak bisa diklik.
- Pengingat mendapat indeks unik `(user_id, task_id, kind, (created_at AT TIME ZONE 'Asia/Jakarta')::date) WHERE kind = 'reminder_stale'`. Dengan begitu job yang berjalan dua kali di hari yang sama tidak menggandakan pengingat.

### `task_requests`

| Kolom | Tipe | Catatan |
|---|---|---|
| `id` | bigint identity | |
| `task_id` | text FK tasks | |
| `kind` | text CHECK | `check`, `delete` |
| `requested_by` | bigint FK users | |
| `reason` | text CHECK panjang 1 sampai 500 | Wajib |
| `status` | text CHECK | `open`, `done`, `rejected`, `closed` |
| `resolved_by` | bigint null | |
| `resolve_note` | text null | Wajib bila `rejected` (CHECK) |
| `created_at`, `resolved_at` | timestamptz | |

- Indeks unik parsial `(task_id, kind, requested_by) WHERE status = 'open'` menegakkan aturan "satu permintaan terbuka per jenis per task per peminta" di database. Pelanggarannya dijawab 409 "Permintaan ini sudah terkirim dan masih menunggu."
- Penerima permintaan tidak disimpan di tabel ini. Penerimanya tercatat sebagai baris `notifications` dan dihitung ulang saat permintaan diselesaikan (bagian 3).

### `push_subscriptions`

| Kolom | Tipe | Catatan |
|---|---|---|
| `id` | bigint identity | |
| `user_id` | bigint FK users ON DELETE CASCADE | |
| `endpoint` | text UNIQUE | URL rahasia milik layanan push. Tidak pernah dicetak ke log atau audit |
| `p256dh`, `auth` | text | Kunci enkripsi dari browser |
| `device_label` | text | Dari User-Agent saat mendaftar, mis. "Edge di Windows". Ditampilkan di Profil |
| `created_at`, `last_seen_at` | timestamptz | `last_seen_at` diperbarui setiap aplikasi dibuka di perangkat itu |

- Bila endpoint yang sama didaftarkan oleh akun lain (PC bersama), barisnya dipindah ke akun yang terakhir mendaftar. Notifikasi akun sebelumnya tidak boleh muncul di perangkat yang sekarang dipakai orang lain.

### `notification_settings`

Satu baris per pengguna. Bila barisnya belum ada, semua pengaturan dianggap aktif.

- `push_muted_kinds text[] NOT NULL DEFAULT '{}'`: jenis notifikasi yang tidak dikirim sebagai push. Lonceng tetap menerima semuanya.
- `reminder_enabled boolean NOT NULL DEFAULT true`.

### Grants dan migrasi turun

- `10-grants.sql` menambah DELETE untuk `notifications` (job maintenance) dan `push_subscriptions` (matikan per perangkat, 404 atau 410 dari layanan push, job maintenance). Daftar DELETE menjadi 15 tabel. Komentar di file itu ikut diperbarui.
- `task_requests` dan `notification_settings` tidak mendapat DELETE. Permintaan adalah riwayat. Pengaturan hanya diubah lewat UPDATE.
- SELECT, INSERT, dan UPDATE datang dari `ALTER DEFAULT PRIVILEGES`, sama seperti tabel lain.
- Migrasi turun membuang keempat tabel, jadi notifikasi, permintaan, dan langganan ikut hilang. Riwayat permintaan tetap ada di `audit_logs`. Hal ini ditulis di runbook.
- Migrasi ini hanya menambah tabel, tidak menyentuh data lama, jadi tidak perlu `org_migration_backup`.

### Masa simpan dan pembersihan (job maintenance)

- Notifikasi dihapus setelah 90 hari, baik yang sudah maupun belum dibaca. Notifikasi hanya penunjuk ke task, dan riwayat lengkapnya tetap ada di riwayat task dan audit log.
- Langganan push dihapus bila `last_seen_at` lebih dari 90 hari: perangkatnya tidak pernah membuka aplikasi lagi.
- Permintaan tidak dihapus.
- Laporan job (`Report`) menambah dua hitungan, dan keduanya ikut `--dry-run`.

## 3. Siapa menerima apa

Aturan umum:

- Pelaku tidak pernah menerima notifikasi atas tindakannya sendiri.
- Penerima harus akun aktif. Akun layanan (AI) menerima di lonceng saja, karena tidak punya browser yang berlangganan.
- "Pemimpin divisi task" berarti Manajer dan SPV aktif yang divisinya sama dengan `tasks.division_id`, mengikuti aturan persetujuan O2. Direksi tidak ikut sebagai bawaan (pertanyaan 2).
- Penerima yang terhitung dua kali (mis. pembuat yang juga SPV divisi) hanya mendapat satu notifikasi.
- Semua baris notifikasi ditulis di transaksi yang sama dengan perubahannya. Push dikirim sesudah commit.

| Kejadian | Penerima | Jenis |
|---|---|---|
| Ditambahkan sebagai PIC task (buat atau ubah PIC) | PIC baru | `pic_task` |
| Ditambahkan sebagai PIC sub task | PIC sub task baru | `pic_subtask` |
| Task masuk Ready | Pembuat (bila hak pembuatnya masih berlaku) dan pemimpin divisi task | `task_ready` |
| Ready dikembalikan ke On Progress (revisi, termasuk revisi sub task) | PIC task, dan PIC sub task yang sub task-nya dibuka lagi | `task_revision` |
| Task Completed | PIC task dan PIC sub task | `task_completed` |
| Permintaan dibuat | Penanggap (lihat di bawah) | `request_check` atau `request_delete` |
| Permintaan ditolak | Peminta | `request_rejected` |
| Permintaan selesai (task dihapus, atau status task diubah penanggap) | Peminta | `request_done` |
| Pengingat (bagian 5) | Lihat bagian 5 | `reminder_stale` |

- Notifikasi PIC hanya dikirim untuk PIC yang baru ditambahkan, bukan untuk PIC yang sudah ada sebelum perubahan.
- Task yang dibuat oleh kemunculan seri berulang tidak mengirim `pic_task` (pertanyaan 5).

### Permintaan "Minta dicek" dan "Minta dihapus"

- **Siapa boleh meminta:** PIC task atau PIC sub task, dari divisi mana pun (PIC lama beda divisi masih tersimpan sejak O2). Pembuat task sendiri tidak bisa meminta.
- **Status task yang boleh:**
  - Requested, On Progress, Ready untuk kedua jenis.
  - Task Completed ditolak 409 "Task ini sudah Completed, jadi tidak menerima permintaan lagi." Task terhapus menjawab 404 seperti rute task lain.
  - Permintaan jenis yang sama dari orang yang sama yang masih terbuka ditolak 409 "Permintaan ini sudah terkirim dan masih menunggu."
- **Alasan:** wajib, 1 sampai 500 karakter setelah dipangkas. Bila kosong, 400 "Tulis alasan permintaanmu."
- **Penanggap:**
  - Pembuat task, bila ia akun aktif, divisinya sama dengan divisi task, dan masih punya hak pembuat (`Actor.Creator`).
  - Bila pembuat tidak memenuhi syarat itu, permintaan dikirim ke pemimpin divisi task.
  - Bila divisi task tidak punya Manajer maupun SPV aktif, permintaan dikirim ke Direksi aktif (pertanyaan 3).
- **Siapa boleh menindaklanjuti:** penanggap yang dihitung saat itu, ditambah pemimpin divisi task. Server mengirim `can_resolve` per permintaan, dan frontend hanya mengikuti nilai itu.
- **Tindak lanjut:**
  - **Buka:** membuka detail task. Status permintaan tidak berubah.
  - **Hapus** (hanya untuk "Minta dihapus"): memakai `DELETE /api/tasks/:id` yang sudah ada, dengan hak hapus yang sudah ada. Saat task terhapus, semua permintaan terbuka di task itu ditutup di transaksi yang sama dengan status `done`, lalu pemintanya diberi kabar.
  - **Tolak:** alasan wajib, 1 sampai 500 karakter. Status menjadi `rejected`, lalu peminta diberi kabar.
  - **Minta dicek** juga selesai otomatis (`done`) ketika penanggap memindah status task (menyetujui, mengembalikan untuk revisi, atau memindah ke Ready). Jalur `move` yang sudah ada tidak berubah. Ia hanya menutup permintaan cek yang terbuka di task itu.
- Ketika task dipindah ke Completed oleh siapa pun, permintaan yang masih terbuka ditutup dengan status `closed` dan pemintanya diberi kabar.
- **Riwayat dan audit:** setiap langkah dicatat ke `audit_logs` dengan entity `task` dan id task, jadi langsung tampil di riwayat task. Aksi yang dicatat:
  - `task_request_created`
  - `task_request_rejected`
  - `task_request_done`
  - `task_request_closed`

  Isi catatannya: jenis, alasan, dan penanggap. Kategori audit `task` ditambah keempat aksi ini. `describeTaskHistory` di frontend mendapat teksnya.
- **Realtime:** perubahan permintaan menyiarkan event task `ubah` yang sudah ada, supaya detail yang sedang terbuka memuat ulang.

## 4. Rute API

Semua rute ada di grup `app` (sesi aktif, password sudah diganti). POST, PUT, dan DELETE melewati `sameOrigin`.

| Rute | Isi |
|---|---|
| `GET /api/notifications?before=<id>&limit=20` | `{items, unread, next_before}`. Batas maksimal 50. Setiap item berisi jenis, task (id, kode, judul, terhapus), nama pelaku, waktu, dibaca, dan permintaan (jenis, status, `can_resolve`) |
| `POST /api/notifications/:id/read` | Hanya notifikasi milik sendiri. Milik orang lain dijawab 404, bukan 403, supaya id tidak bisa ditebak |
| `POST /api/notifications/read-all` | Menandai semua milik sendiri sebagai dibaca |
| `GET /api/notifications/settings`, `PUT /api/notifications/settings` | `push_muted_kinds` dan `reminder_enabled`. Jenis yang tidak dikenal 400 |
| `POST /api/tasks/:id/requests` | `{kind, reason}`. 201 dengan permintaannya |
| `POST /api/tasks/:id/requests/:rid/reject` | `{reason}` |
| `GET /api/tasks/:id` | Ditambah `requests` (yang terbuka dan riwayat singkat), `can.request_check`, `can.request_delete` |
| `GET /api/push/key` | `{"enabled": true, "key": ...}` dengan kunci publik VAPID, atau `{"enabled": false}` (200) bila VAPID belum dipasang; Profil lalu menampilkan "Notifikasi perangkat belum diaktifkan di server." dan ajakan tidak muncul. |
| `GET /api/push/subscriptions` | Perangkat milik sendiri: id, label, dibuat, terakhir dilihat. Endpoint tidak pernah dikirim balik; klien mengenali perangkatnya dari id yang dijawab `PUT` (N3) |
| `PUT /api/push/subscriptions` | `{endpoint, keys: {p256dh, auth}}`. Membuat atau memperbarui langganan, juga `last_seen_at`. Endpoint dan kunci divalidasi (bagian 5). Jawaban `{id}` |
| `DELETE /api/push/subscriptions/:id` | Hanya milik sendiri |

Realtime: koneksi `/api/tasks/ws` yang sudah ada mendapat pesan kedua, `{t: "notif", unread: <n>}`. Pesan ini dikirim hanya ke koneksi yang `userID`-nya sama dengan penerima (fungsi baru `publishTo(userID)` di `taskLive`). Pesan itu tidak membawa isi notifikasi. Klien mengambil daftar lewat REST bila panel lonceng sedang terbuka. Karena lonceng ada di navbar, `taskLive.ts` sekarang membuka koneksi untuk setiap pengguna yang login, bukan hanya di papan. Batas 32 koneksi per pengguna tetap berlaku.

## 5. Alur Web Push

### Kunci VAPID

- Dibuat sekali di VM dengan subperintah baru `server vapid`. Hasilnya ditulis langsung ke berkas env:
  `docker compose ... run --rm -T backend vapid >> deploy/.env`
  Kunci privat tidak pernah tampil di layar.
- Variabelnya `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, dan `VAPID_SUBJECT`. Subjeknya `mailto:` alamat admin, diisi Rifky.
- Ketiganya tidak ada di repo, tidak dicetak `config.Load`, dan tidak masuk log. Bila kosong, fitur push mati dan lonceng tetap jalan.
- Mengganti kunci memutus semua langganan. Browser yang membuka aplikasi lagi mendaftar ulang sendiri dengan kunci baru (N3); hal ini ditulis di runbook bagian 12.

### Mendaftar dari Profil

1. Tombol "Aktifkan notifikasi di perangkat ini". Izin browser hanya diminta dari klik ini, tidak pernah saat halaman dimuat.
2. Mendaftarkan `/sw.js`, lalu `pushManager.subscribe({userVisibleOnly: true, applicationServerKey})`, lalu `PUT /api/push/subscriptions`.
3. Bila izin ditolak, Profil menampilkan cara membukanya lagi di pengaturan situs browser, dan tidak bertanya ulang.
4. Daftar perangkat di Profil: label, terakhir dilihat, tombol "Matikan" per perangkat. Perangkat yang sedang dipakai ditandai "Perangkat ini".
5. Setiap kali aplikasi dibuka dan izin sudah diberikan, klien memanggil `PUT` lagi untuk memperbarui `last_seen_at` dan endpoint yang mungkin berganti.

### Mengirim

1. Sesudah commit, baris notifikasi masuk antrean pengirim di dalam proses server: channel berkapasitas tetap dengan beberapa worker.
2. Antrean yang penuh membuang push dan mencatatnya ke log. Lonceng tetap menjadi sumber kebenaran, jadi tidak ada notifikasi yang hilang dari aplikasi.
3. Untuk setiap langganan penerima, isi dienkripsi sesuai RFC 8291 (`aes128gcm`) dan ditandatangani VAPID. Header yang dipakai: `TTL: 86400`, `Urgency: high` untuk permintaan, `normal` untuk lainnya.
4. Jawaban layanan push:
   - 201 atau 202: berhasil.
   - 404 atau 410: langganan dihapus otomatis.
   - 413 atau 400: dicatat.
   - 429 atau 5xx: tidak diulang. Push itu hilang, notifikasinya tetap ada di lonceng.
5. Log hanya mencatat host endpoint dan kode status, tidak pernah URL lengkap atau kunci.
6. Push yang masih di antrean saat server di-restart hilang. Pilihan ini sengaja: lonceng tetap memuatnya.

### Isi push

- Judul berisi kode dan judul task, judul task dipotong 80 karakter. Contoh: "T-0123 Video launching Q1".
- Badannya hanya jenis kejadian, mis. "Minta dicek", "Masuk Ready, menunggu persetujuan", "Dikembalikan untuk revisi".
- Tidak ada deskripsi, alasan permintaan, atau nama pelaku (pertanyaan 4).
- Data push juga membawa `url` ke `/task/<id>` (rute detail task), `tag` = `notif-<id notifikasi>`, dan id notifikasi untuk ditandai dibaca.

### Service worker `frontend/public/sw.js`

Berkas statis, bukan bundle Vite, supaya scope-nya `/`.

- **`push`:** selalu menampilkan `showNotification`, apa pun keadaan tab aplikasi; kode NVM tidak pernah menahan notifikasi. Ikonnya dari origin sendiri. Revisi 70: isi dengan `kind: "panggilan"` ditampilkan dengan `requireInteraction` dan diteruskan ke tab yang terlihat untuk toast.
- **`notificationclick`:** memfokuskan tab aplikasi yang sudah terbuka atau membuka tab baru. Hanya URL dengan origin sendiri yang diterima. Notifikasinya ditandai dibaca lewat `POST /read`, memakai cookie sesi bila masih aktif.
- **`pushsubscriptionchange`** (Firefox): berlangganan ulang lalu `PUT`.

nginx menyajikan `sw.js` dengan `Cache-Control: no-cache`, supaya perbaikan service worker langsung terpakai.

### Validasi endpoint (keamanan)

Endpoint datang dari klien, dan server akan melakukan POST ke sana. Tanpa batas, ini celah SSRF. Server hanya menerima `https://` dengan host dari daftar tetap:

- `fcm.googleapis.com` (Chrome dan peramban berbasis Chromium lain)
- `*.notify.windows.com` (Edge)
- `updates.push.services.mozilla.com` (Firefox)
- `*.push.apple.com` (Safari)

Host lain ditolak 400 "Layanan notifikasi browser ini tidak dikenal." Tiruan untuk uji hanya bisa ditambahkan lewat `PUSH_TEST_HOSTS`, yang ditolak saat start bila `APP_ENV=production`.

### Keluar akun dan pencabutan

- Keluar akun dari aplikasi menghapus langganan perangkat itu lebih dulu. Klien memanggil `DELETE` lalu `unsubscribe`, supaya PC bersama tidak terus menerima notifikasi orang yang sudah keluar (pertanyaan 6).
- Menonaktifkan akun, reset password, dan "Cabut semua sesi" menghapus semua langganan akun itu di server.

### Dampak ke CSP

Tidak ada direktif yang perlu dibuka.

- Service worker `/sw.js` berasal dari origin sendiri. `worker-src` tidak disetel, jadi jatuh ke `script-src 'self'`, dan itu cukup.
- Pesan push sampai ke browser lewat kanal milik browser, bukan lewat `fetch` halaman, jadi `connect-src 'self'` tidak berubah.
- `fetch` dari service worker hanya ke origin sendiri.
- Ikon notifikasi dari origin sendiri.

Uji E2E `scripts/e2e/uji-r64-csp.mjs` memeriksa bahwa tidak ada pelanggaran CSP saat berlangganan, di build produksi dengan header nginx (N5).

### Dampak ke jaringan keluar VM

- Kontainer backend harus bisa membuka HTTPS (443) keluar ke `fcm.googleapis.com`, `*.notify.windows.com`, `updates.push.services.mozilla.com`, dan bila Safari dipakai `*.push.apple.com`.
- Backend sekarang sudah keluar ke internet untuk pratinjau tautan Whiteboard dan salinan Google Drive, jadi tidak perlu aturan baru kecuali VM atau router memasang daftar izin keluar. Runbook mendapat satu perintah cek dari dalam kontainer (`curl -sI https://fcm.googleapis.com`).
- Lalu lintas push tidak lewat Cloudflare Tunnel, karena koneksinya keluar langsung dari VM.
- Isi push terenkripsi ujung ke ujung, jadi Google, Microsoft, dan Mozilla tidak bisa membacanya. Mereka tetap melihat waktu kirim dan ukurannya.

### Library

Usul memakai `github.com/SherClockHolmes/webpush-go` (MIT, kecil, bergantung pada `golang-jwt`). Enkripsi RFC 8291 dan tanda tangan VAPID tidak ditulis sendiri. Ini satu-satunya dependensi baru (pertanyaan 1).

## 6. Pengaturan per pengguna (Profil)

- Bagian "Notifikasi" berisi:
  - Tombol aktifkan untuk perangkat ini.
  - Daftar perangkat.
  - Kotak centang per kelompok jenis untuk push: Jadi PIC, Persetujuan (Ready), Revisi dan Completed, Permintaan, Pengingat.
  - Satu sakelar "Pengingat task terbengkalai", yang juga mematikan pengingat di lonceng.
- Lonceng selalu menerima semua jenis kecuali pengingat yang dimatikan. Permintaan tidak bisa dimatikan di lonceng, karena menunggu tindakan.

## 7. Pengingat task terbengkalai (usulan)

| Status | Ambang | Ke siapa |
|---|---|---|
| On Progress | 3 hari kerja tanpa perubahan | PIC task |
| Ready | 2 hari kerja tanpa perubahan | Pembuat (bila hak pembuat berlaku) dan pemimpin divisi task |

- **Tanpa perubahan:** tidak ada baris `audit_logs` untuk task itu sejak ambang. Jadi centang sub task, ubah, unggah lampiran, dan permintaan semuanya dihitung sebagai aktivitas.
- **Waktu:** sekali sehari pukul 08.00 WIB, Senin sampai Jumat (pertanyaan 7). Dijalankan di dalam server dengan ticker seperti `RunOccurrences`, karena push memerlukan antrean pengirim server. Indeks unik per hari mencegah ganda bila server di-restart di sekitar jam itu.
- **Frekuensi:** pengingat diulang setiap 3 hari kerja selama task masih diam, paling banyak 3 kali per orang per task.
- **Bisa dimatikan:**
  - Seluruhnya lewat env `NOTIF_REMINDER=off`.
  - Per pengguna lewat Profil.

## 8. Lonceng (UI)

- Tombol ikon lonceng SVG di navbar, ukuran `size-11`, dengan `aria-label` "Notifikasi, N belum dibaca". Badge angka maksimal "99+".
- Panel di bawah lonceng untuk 768 px ke atas. Di bawah 768 px panel tampil sebagai lembar penuh.
- Isi panel:
  - Daftar 20 terbaru, lalu "Muat lebih banyak".
  - Item belum dibaca ditandai titik dan teks tebal. Warna tidak dipakai sebagai satu-satunya penanda.
  - "Tandai semua dibaca".
- Item permintaan menampilkan tombol "Tolak" (membuka dialog alasan) dan "Buka task". Tombol "Hapus task" tidak ada di panel, karena hapus tetap di detail task dengan konfirmasi yang sudah ada.
- State:
  - Memuat: kerangka.
  - Kosong: "Belum ada notifikasi."
  - Galat: pesan dan tombol "Coba lagi".
- Keyboard: Enter atau Space membuka, Escape menutup, focus kembali ke lonceng. Panel memakai pola dialog non-modal.
- Detail task mendapat:
  - Tombol "Minta dicek" dan "Minta dihapus" untuk PIC, mengikuti `can`.
  - Kotak permintaan terbuka untuk penanggap: alasan, peminta, Tolak, dan Hapus task bila jenisnya hapus.
- Warna hanya dari token yang sudah ada (accent, danger, ink-muted, line).

## 9. Dukungan browser

| Browser | Status | Catatan |
|---|---|---|
| Chrome di Windows | Didukung | Lewat FCM, muncul di Notification Center. Push sampai hanya bila Chrome berjalan (termasuk di latar). Bila tertutup, push dikirim saat dibuka, selama TTL 24 jam |
| Edge di Windows | Didukung | Lewat WNS (`*.notify.windows.com`), muncul di Notification Center. Sama: Edge harus berjalan, dibantu "Startup boost" |
| Firefox | Didukung | Lewat Mozilla autopush. Versi baru memakai Notification Center Windows. Harus berjalan |
| Safari macOS | Didukung | Lewat `*.push.apple.com` dengan VAPID standar. Tidak diuji rutin karena tim memakai Windows |
| Safari iOS dan iPadOS | Tidak di revisi ini | Web Push hanya untuk situs yang dipasang ke Layar Utama (16.4+), dan itu butuh manifest aplikasi web. Lonceng tetap jalan |
| Brave, dan Windows dengan Focus assist atau Do not disturb | Perlu tindakan pengguna | Brave mematikan push bawaan. Focus assist menahan notifikasi Windows. Profil menyebut keduanya dalam satu kalimat bantuan |
| Akses lewat HTTP di LAN | Tidak didukung | Service worker butuh HTTPS atau localhost. Produksi lewat `https://novoidminds.xyz` aman |

## 10. Uji yang direncanakan

Tidak ada uji yang memanggil layanan push sungguhan.

**Go (unit dan DB, lewat `pra-deploy.sh`):**

- Tabel aturan penerima: setiap kejadian di bagian 3. Termasuk pelaku tidak menerima, penerima ganda hanya sekali, akun nonaktif tidak menerima, dan PIC lama tidak dikirimi lagi.
- Permintaan:
  - Hanya PIC yang boleh meminta.
  - Alasan wajib (400).
  - Satu terbuka per jenis per peminta (409).
  - Task Completed ditolak.
  - Pengalihan ke pemimpin divisi bila pembuat nonaktif atau pindah divisi, lalu ke Direksi.
  - Tolak butuh alasan.
  - Hapus menutup permintaan terbuka di transaksi yang sama.
  - `move` oleh penanggap menutup "Minta dicek".
  - Completed menutup semua.
  - Audit tercatat dan muncul di `ListTaskHistory`.
- Notifikasi:
  - Kursor `before` dan batas 50.
  - `read` milik orang lain 404.
  - `read-all` hanya milik sendiri.
- Push, dengan `httptest.Server` sebagai layanan push tiruan:
  - Isi bisa didekripsi dengan kunci langganan uji (pembuktian enkripsi bolak-balik).
  - Header TTL, Urgency, dan VAPID ada.
  - Isi tidak memuat deskripsi atau alasan.
  - 410 dan 404 menghapus langganan.
  - 500 tidak menghapus.
  - Log tidak memuat URL lengkap.
- Validasi endpoint: host di luar daftar ditolak, `http://` ditolak, dan `PUSH_TEST_HOSTS` ditolak di produksi.
- Endpoint yang sama didaftarkan akun lain berpindah pemilik.
- Maintenance: notifikasi 90 hari dan langganan 90 hari terhapus, `--dry-run` tidak menghapus.
- Pengingat: ambang hari kerja, maksimal 3 kali, tidak ganda di hari yang sama, sakelar per pengguna dan env.
- `config.Load` tidak mencetak kunci privat.

**E2E Playwright (`scripts/e2e/uji-r64.mjs`, 1280 dan 360 px):**

- Dua sesi (Manajer dan Staf): Staf diberi PIC, lalu badge lonceng Staf bertambah tanpa muat ulang. Klik membuka task dan menandai dibaca. "Tandai semua dibaca" membuat badge 0.
- Permintaan:
  - PIC mengirim "Minta dihapus" dengan alasan.
  - Pembuat menerima di lonceng lalu menolak dengan alasan.
  - Peminta menerima kabar.
  - Riwayat task memuat ketiga langkah.
- State memuat, kosong, dan galat (rute dicegat), kontras, layout (gulir horizontal dan tap target), dan keyboard (Escape mengembalikan focus).
- Push:
  - `grantPermissions(['notifications'])`.
  - `PushManager.subscribe` diganti lewat `addInitScript` dengan endpoint ke server tiruan lokal (diizinkan lewat `PUSH_TEST_HOSTS`).
  - Server tiruan menerima POST terenkripsi untuk kejadian berikutnya.
  - "Matikan" menghapus perangkat dari daftar.
  - Tidak ada pelanggaran CSP di konsol.

**Regresi:** `uji-lebar` (lonceng di navbar pada 360, 768, 1024, 1280), `uji-r62`, `uji-r63-o1`, `uji-kunci`, `uji-r60`.

**Uji manual oleh Rifky di perangkat nyata (seperti uji-wss):** Chrome, Edge, dan Firefox di Windows dengan aplikasi di produksi atau staging HTTPS:

- Notifikasi muncul di Notification Center saat tab tertutup tetapi browser berjalan.
- Klik membuka task.
- Matikan perangkat menghentikan notifikasi.

## 11. Tahapan

| Tahap | Isi |
|---|---|
| N1 | Migrasi 000036, grants, notifikasi otomatis (bagian 3 tanpa permintaan), API lonceng, `publishTo`, lonceng di navbar, maintenance |
| N2 | Permintaan: API, detail task, panel, audit dan riwayat |
| N3 | Web Push: `server vapid`, validasi endpoint, pengirim, `sw.js`, Profil, runbook (env, cek jaringan keluar, nginx `sw.js`) |
| N4 | Pengingat dan pengaturan per pengguna |
| N5 | Uji lengkap, Delivery Gate, lalu kembali ke O6 |

## 12. Pertanyaan (dijawab 2026-12-09)

Pilihan bawaan ada di kurung. Rifky memilih semua pilihan bawaan (lihat Riwayat keputusan).

1. **Library push:** boleh menambah `webpush-go` sebagai dependensi? (Ya. Menulis enkripsi RFC 8291 sendiri lebih berisiko daripada satu dependensi kecil.)
2. **Direksi dan task Ready:** apakah Direksi ikut menerima `task_ready` semua divisi? (Tidak, terlalu ramai. Direksi tetap bisa menyetujui dari papan.)
3. **Divisi tanpa pemimpin:** bila divisi task tidak punya Manajer maupun SPV aktif, permintaan dikirim ke Direksi? (Ya.)
4. **Nama pelaku di isi push:** perlu, mis. "Minta dicek oleh Rina"? (Tidak, sesuai kebutuhan "kode, judul, jenis". Nama tetap tampil di lonceng.)
5. **PIC task berulang:** apakah kemunculan seri berulang mengirim `pic_task`? (Tidak, supaya tidak berulang setiap periode. PIC sudah tahu dari seri.)
6. **Keluar akun:** apakah keluar akun menghapus langganan perangkat itu? (Ya, demi PC bersama. Akibatnya push berhenti di perangkat itu sampai diaktifkan lagi setelah login.)
7. **Hari kerja pengingat:** Senin sampai Jumat, tanpa kalender libur? (Ya. Libur nasional tidak dikecualikan.)
8. **Peminta membatalkan permintaannya sendiri:** perlu? (Tidak di revisi ini. Permintaan tertutup sendiri lewat tindakan penanggap atau Completed.)
9. **Masa simpan 90 hari** untuk notifikasi dan langganan yang tidak dilihat: cocok? (Ya.)

## 13. Revisi 69: notifikasi wajib dan Panggil tim

### Gerbang notifikasi

Ajakan revisi 64 (bisa ditunda 7 hari) dan tombol Matikan untuk perangkat yang sedang dipakai (revisi 67) diganti gerbang. Setelah login, untuk akun manusia di server yang punya VAPID:

| Keadaan perangkat | Yang tampil |
|---|---|
| Sudah terdaftar, atau izin granted (didaftarkan otomatis) | Tidak ada |
| Izin default | Gerbang layar penuh dengan tombol Aktifkan notifikasi. Izin browser hanya diminta dari klik itu |
| Izin denied | Gerbang dengan panduan buka blokir browser yang terdeteksi (Chrome, Edge, Brave termasuk layanan push Google, Firefox), panduan browser lain dilipat, tombol Cek lagi |
| Browser menolak mendaftar walau izin granted (mis. Brave dengan layanan push Google mati) | Gerbang dengan panduan yang sama dan tombol Coba lagi |
| iPhone atau iPad iOS 16.4 ke atas yang belum dipasang ke Layar Utama | Gerbang berisi langkah Tambah ke Layar Utama, lalu boleh masuk |
| iOS di bawah 16.4, browser tanpa PushManager, atau layanan push browser yang ditolak server (400) | Gerbang berisi panduan, lalu boleh masuk |
| Server push galat (5xx atau jaringan) | Tidak ada gerbang; banner peringatan dan pendaftaran dicoba lagi tiap menit |

- Gerbang memakai `<dialog>` modal native: isi aplikasi di belakangnya inert, jadi fokus terkunci; Escape dicegat; tanpa animasi.
- Perangkat tanpa dukungan yang sudah membaca panduan masuk dengan banner yang tidak bisa ditutup. Panduannya dibaca sekali per tab (`sessionStorage` `nvm-push-panduan`).
- Gerbang tidak tampil untuk akun layanan dan selama akun masih wajib mengganti password.
- Banner tidak tampil di kanvas Whiteboard, karena tinggi kanvas dihitung dari layar (alasan yang sama dengan ajakan revisi 64). Gerbang layar penuh tetap berlaku di sana.
- Profil: perangkat yang sedang dipakai tidak punya tombol. Perangkat lain bisa dihapus dari daftar (tombol Hapus); bila perangkat itu dibuka lagi, gerbang mendaftarkannya ulang. Logout tetap mencabut pendaftaran seperti revisi 64.
- Penanda `nvm-push-mati` (revisi 67) tidak dibaca lagi. Nilai lama di browser dibiarkan; perangkat yang dulu dimatikan didaftarkan ulang otomatis bila izinnya granted.

### Panggil tim

- Panel Panggil di bawah To Do: kartu di kolom kiri papan Task (layar lebar), tombol di bar papan (768 px ke atas), dan item Panggil di menu Lainnya yang membuka lembar (ponsel).
- Pilih orang (centang dengan pencarian) atau Semua anggota divisi, plus pesan opsional paling banyak 200 karakter.
- Sasaran: anggota aktif divisi pemanggil (Staf, SPV, Manajer), tanpa akun layanan, akun nonaktif atau terhapus, dan pemanggil sendiri. Direksi dan Admin memilih divisi dulu, lalu memanggil anggotanya. Direksi dan Admin tidak berdivisi, jadi tidak muncul sebagai sasaran.
- Akun layanan (cocom) tidak bisa memanggil (403) dan tidak melihat panelnya.
- Batas per pemanggil, dihitung di database sehingga tetap berlaku setelah restart: orang yang sama sekali per menit, termasuk yang dipanggil lewat Semua; Semua sekali per 5 menit. Kena batas: 429 dengan `Retry-After` dan pesan yang menyebut nama dan sisa waktunya. Dua permintaan bersamaan dari orang yang sama antre lewat advisory lock.
- Penerima mendapat lonceng "Kamu dipanggil <nama>" dengan pesannya (atau "Tanpa pesan."), dan push dengan judul yang sama, badan berisi pesan, `Urgency: high`, membuka `/`.
- Jenis `panggilan` selalu aktif: tidak ada di pengaturan Profil, server menolak jenis itu di `push_muted_kinds`, dan saringan push mengabaikannya bila sempat tersimpan.
- Setiap panggilan diaudit sebagai `call_sent` (kategori Panggilan, entitas divisi sasaran) berisi id penerima, Semua atau tidak, dan pesannya. Manajer melihatnya lewat cakupan divisi audit log revisi 68.
- Revisi 70, panggilan saat aplikasi terbuka: di produksi notifikasi Windows hanya muncul saat Chrome diminimalkan. Kode NVM tidak menahannya (lihat bagian 5, `sw.js`); yang menahan tampilan adalah browser atau sistem operasi saat jendela browser di depan, dan itu di luar kendali halaman. Karena itu:
  - push panggilan membawa `kind: "panggilan"`, dan `sw.js` menampilkannya dengan `requireInteraction: true` di semua keadaan tab, supaya menetap sampai diklik atau ditutup. Tag-nya `notif-<id notifikasi>`, satu per panggilan per penerima, jadi push yang sama tidak menumpuk;
  - tab NVM yang terlihat (`visibilityState` menurut service worker) juga menerima pesan dari `sw.js` dan menampilkan toast "Kamu dipanggil <nama>" dengan pesannya (atau "Tanpa pesan.", sama dengan lonceng dan badan push) di atas bar bawah ponsel. Toast memakai `role="alert"` karena panggilan butuh perhatian segera, menetap sampai ditutup, paling banyak tiga;
  - klik notifikasi panggilan memfokuskan tab NVM yang sudah terbuka tanpa memindah halamannya (panggilan tidak punya halaman tujuan), atau membuka `/` bila belum ada tab;
  - jenis lain tidak berubah: tanpa `kind`, tanpa `requireInteraction`, tanpa toast.
- Migrasi 000040: tabel `calls` (tanpa DELETE di grants), kolom `notifications.call_id`, jenis `panggilan` di CHECK, dan `notifications_subject` yang mewajibkan `call_id` dan melarang `task_id` untuk panggilan.

## 14. Revisi 81: disebut di komentar Whiteboard

- Jenis `wb_mention`, subjeknya `wb_comment_id` (CHECK `notifications_subject`). Penerima disaring di `InsertWbMentionNotifications`: akun manusia aktif, bukan penyebut.
- Lonceng: "Papan <judul>", "<penyebut> menyebutmu di komentar.", dan potongan komentar dengan nama terkini. Klik membuka `/whiteboard/<papan>?kartu=<kartu>&komentar=<komentar>`. Papan yang tidak lagi terlihat: tanpa judul dan potongan.
- Push: judul "Disebut di komentar", isi "Kamu disebut di komentar papan <judul>", tanpa nama penyebut dan isi komentar. Bisa dibisukan di Profil ("Disebut di komentar Whiteboard").
- Aturan lengkap di `docs/sprint.md`, Keputusan revisi 81.

## Riwayat keputusan

- 2026-12-09, N0: rancangan ditulis dan disetujui Rifky.
- 2026-12-09, N0 (diputuskan Rifky): kesembilan pertanyaan bagian 12 memakai pilihan bawaan. 1: `webpush-go` dipakai dengan versi terkunci di `go.mod` dan lisensinya dicek saat ditambahkan (N3). 2: Direksi tidak menerima `task_ready`. 3: divisi tanpa Manajer dan SPV aktif mengalihkan permintaan ke Direksi. 4: isi push tanpa nama pelaku. 5: kemunculan seri berulang tidak mengirim `pic_task`. 6: keluar akun menghapus langganan perangkat itu. 7: pengingat Senin sampai Jumat tanpa kalender libur. 8: peminta tidak bisa membatalkan permintaannya. 9: masa simpan 90 hari.
- 2026-12-09, N0 (diputuskan Rifky): notifikasi memakai migrasi 000036, jadi pembuangan tabel cadangan O6 revisi 63 bergeser ke 000037 (`docs/organisasi.md` bagian 5 dan 8). Sejak 2026-12-11 tidak memesan nomor: memakai nomor kosong berikutnya saat dibuat (000037 dipakai revisi 66, 000038 dan 000039 revisi 68).
- 2026-12-09, N1: server tahu ada notifikasi baru lewat trigger `notifications_announce` (pg_notify kanal `notifications`), bukan dari setiap service. pg_notify di dalam transaksi baru terkirim saat commit, jadi rollback tidak pernah menghasilkan pesan lonceng, dan job lain (pengingat N4) cukup menulis baris notifikasi. Server mendengarkan lewat satu koneksi khusus yang dilepas dari pool dan disambung ulang bila putus; klien mengambil ulang jumlah belum dibaca setiap kali WebSocket tersambung lagi.
- 2026-12-09, N1: saringan penerima ada di satu query (`InsertNotifications`): akun aktif, bukan pelaku, tanpa duplikat. PIC task yang juga PIC sub task di transaksi yang sama (mis. task baru dengan beberapa sub task untuk orang yang sama) hanya mendapat satu notifikasi `pic_task`. Sub task yang ditambahkan belakangan tetap mengirim `pic_subtask`.
- 2026-12-09, N1: `task_ready` hanya untuk pembuat yang masih di divisi task (hak pembuat O2) dan Manajer serta SPV aktif divisi task. Revisi Ready ke On Progress mengabari PIC task dan PIC sub task yang dibuka lagi (termasuk akun AI yang hanya PIC sub task). Buka kembali Completed dan Requested ke On Progress tidak mengirim notifikasi.
- 2026-12-09, N1: notifikasi menyimpan id task, bukan salinan judul; judul dibaca saat daftar dimuat. Task terhapus tetap tampil di lonceng dengan teks "Task sudah dihapus." tanpa tautan. Sub task yang dihapus permanen membuat `subtask_id` menjadi NULL (ON DELETE SET NULL).
- 2026-12-09, N1: lonceng tampil di semua lebar, di kanan top bar. Panel di 768 px ke atas berupa kotak 384 px di bawah lonceng, di bawahnya lembar selebar layar di bawah top bar. Panel yang terbuka memuat ulang daftar hanya bila jumlah belum dibaca bertambah, supaya halaman yang sudah dimuat bertahap tidak terpotong saat item ditandai dibaca.
- 2026-12-09, N1 (ditemukan E2E): panel lonceng tertutup sendiri setiap kali tombol di dalamnya hilang setelah diklik (tandai dibaca, Tandai semua dibaca, Coba lagi), karena focus jatuh ke body dan dianggap keluar panel. Sekarang panel hanya tertutup bila focus pindah ke elemen lain di luar panel, ada klik di luar panel, Escape, tombol tutup, atau pindah halaman; focus dipindah ke tombol buka item atau judul panel sebelum tombolnya hilang.
- 2026-12-09, N1 (ditemukan regresi uji-r63-o1): lonceng menambah 60 px di top bar, dan di 1280 px menu Direksi meluap 64 px (Admin 42 px). Nama dan peran di top bar sekarang baru tampil mulai 1536 px; foto profil tetap tampil, dan nama tetap terbaca pembaca layar.
- 2026-12-09, N2: yang boleh menindaklanjuti permintaan adalah pembuat task (selama `Actor.Creator` berlaku) dan pemimpin divisi task, yaitu peran Manajer di sistem hak (Direksi, Manajer, SPV, dan AI) yang berada di divisi task. Admin tidak bisa meminta maupun menindaklanjuti.
- 2026-12-09, N2: "Minta dicek" selesai (`done`) saat orang yang boleh menindaklanjuti memindah status task ke mana pun. Pindah status oleh orang lain (mis. PIC memindah ke Ready) tidak menutupnya.
- 2026-12-09, N2: saat task dipindah ke Completed, semua permintaan terbuka ditutup dengan status `closed` dan pemintanya tetap mendapat notifikasi `request_done`, dengan teks "Permintaanmu ditutup karena task sudah Completed." di lonceng.
- 2026-12-09, N2: penolakan bisa dilakukan langsung dari lonceng (tombol "Tolak permintaan" hanya bila server mengirim `can_resolve`), selain dari detail task. Dialognya ada di dalam panel, jadi Escape di dialog hanya menutup dialog.
- 2026-12-09, N2: Audit log global hanya menulis jenis permintaan, tanpa alasan. Alasan tampil di riwayat task, yang memang hanya bisa dibuka orang yang boleh melihat task itu.
- 2026-12-09, N0: kunci VAPID hanya di `deploy/.env` di VM. Berkas itu diabaikan git lewat pola `.env` di `.gitignore` dan tidak pernah ter-track; izinnya 600 sejak pemasangan awal (runbook bagian 2). Langkah pembuatan kunci di runbook (N3) tidak mencetak kunci.
- 2026-12-09, N3: `github.com/SherClockHolmes/webpush-go` v1.4.0 (versi terbaru saat ditambahkan), lisensi MIT (dicek dari berkas LICENSE di modul). Versinya terkunci di `backend/go.mod` dan `go.sum`. Dependensinya (`golang-jwt/jwt/v5`, `golang.org/x/crypto`) sudah dipakai backend, jadi tidak ada dependensi tidak langsung baru.
- 2026-12-09, N3: logout di sistem ini menaikkan `token_version`, jadi sesi di semua perangkat berakhir. Karena itu setiap kenaikan `token_version` (logout, ganti password, reset password, Cabut semua sesi, nonaktif) menghapus semua langganan push akun itu di query yang sama, bukan hanya perangkat yang dipakai keluar. Perangkat yang login lagi dengan akun yang sama mendaftar ulang sendiri saat aplikasi dibuka; akun lain di PC yang sama tidak ikut terdaftar, karena klien mencatat akun yang mengaktifkan push di perangkat itu. Keluar akun juga mencabut langganan di browser.
- 2026-12-09, N3: endpoint tidak pernah dikirim balik ke klien maupun lewat query string (query string masuk log Nginx, Caddy, dan Cloudflare). Perangkat ini dikenali dari id yang dijawab `PUT`.
- 2026-12-09, N3: klien HTTP pengirim tidak mengikuti redirect dan berbatas waktu 15 detik. Endpoint diperiksa lagi saat kirim; baris yang host-nya di luar daftar dihapus tanpa POST. Galat jaringan dicatat tanpa URL (path endpoint adalah rahasia langganan).
- 2026-12-09, N3: host uji `PUSH_TEST_HOSTS` dicocokkan persis sebagai host:port dan tetap wajib https (CHECK di tabel). Bila variabel itu terisi, verifikasi sertifikat dimatikan untuk layanan tiruan; server menolak start bila variabel itu terisi di produksi, dan compose produksi tidak meneruskannya.
- 2026-12-09, N3: subperintah `vapid` menolak menulis ke terminal, jadi kunci privat hanya bisa diarahkan ke berkas. `config.Load` menyimpan kunci privat dalam tipe yang tersamar saat dicetak lewat fmt, slog teks, maupun slog JSON. Backend menolak start bila hanya sebagian dari tiga variabel VAPID terisi.
- 2026-12-09, N3: penyaring jenis yang dimatikan (`notification_settings.push_muted_kinds`) sudah dipakai pengirim; API dan UI pengaturannya di N4. Notifikasi yang sudah dibaca sebelum push dikirim tidak dikirim. Task terhapus tetap dikirim, karena `request_done` untuk "Minta dihapus" terjadi justru karena task-nya dihapus.
- 2026-12-09, N4: ambang hari kerja dihitung sampai jam, bukan per tanggal: run Senin 08.00 menganggap task On Progress terbengkalai bila aktivitas terakhirnya sebelum Rabu 08.00 (3 hari kerja), dan Ready bila sebelum Kamis 08.00 (2 hari kerja). Jeda ulang 3 hari kerja dihitung dengan cara yang sama dari pengingat terakhir.
- 2026-12-09, N4: batas 3 kali berlaku per periode diam. Task yang mendapat aktivitas baru (baris audit task apa pun) lalu diam lagi mulai dihitung dari nol. Pengingat sendiri tidak menulis audit, jadi tidak mengulang hitungan.
- 2026-12-09, N4: job berjalan di dalam server: diperiksa setiap 5 menit, mengirim sekali per hari kerja mulai pukul 08.00 WIB. Bila server mati saat pukul 08.00, pengingat hari itu dikirim begitu server hidup. Batas ulang dan indeks unik harian membuat restart di hari yang sama tidak menggandakan. Sabtu dan Minggu tidak ada pengingat.
- 2026-12-09, N4: penerima Ready sama dengan `task_ready` (pembuat yang masih di divisi task, Manajer dan SPV aktif divisi task). Akun nonaktif dan orang yang mematikan "Ingatkan saya tentang task terbengkalai" dilewati; sakelar itu mematikan pengingat di lonceng dan push. Kotak "Pengingat task terbengkalai" di bagian "Kirim ke perangkat" hanya mematikan push-nya.
- 2026-12-09, N4: pengaturan push per kelompok: Jadi PIC (`pic_task`, `pic_subtask`), Ready (`task_ready`), Revisi dan Completed (`task_revision`, `task_completed`), Permintaan (keempat jenis `request_*`), Pengingat (`reminder_stale`). Push permintaan boleh dimatikan; di lonceng permintaan selalu tampil. Server menyimpan daftar jenis berurutan tanpa duplikat dan menolak jenis yang tidak dikenal (400).
- 2026-12-09, N4: `NOTIF_REMINDER` hanya menerima `on` (bawaan) atau `off`; nilai lain membuat backend menolak start, supaya salah ketik tidak diam-diam menyalakan atau mematikan pengingat.
- 2026-12-09, sesudah N4 (diputuskan Rifky): produksi dirilis dengan `NOTIF_REMINDER=off`. Pengingat dinyalakan (`on`) setelah tim dikabari dan task lama dirapikan, supaya rilis pertama tidak mengirim pengingat ke semua task lama sekaligus. Langkahnya, termasuk perkiraan jumlah task yang akan diingatkan, ada di runbook bagian 12 "Rilis pertama revisi 64".
- 2026-12-09, N5: uji E2E dipecah per tahap (`uji-r64-n1.mjs` sampai `uji-r64-n4.mjs`) ditambah `uji-r64-csp.mjs`, bukan satu `uji-r64.mjs` seperti rencana bagian 10. Isi rencana tercakup.
- 2026-12-09, N5: cek CSP di N3 berjalan di dev Vite yang tidak memasang header CSP, jadi belum membuktikan apa pun. `uji-r64-csp.mjs` menyajikan build produksi dengan header yang dibaca langsung dari `frontend/nginx-security-headers.conf`, meneruskan `/api` dan WebSocket ke backend uji dengan Host asli, dan menyuntik satu script inline sebagai kontrol positif sebelum menghitung pelanggaran. Hasilnya nol pelanggaran, sesuai bagian 5: tidak ada direktif yang perlu dibuka.
- 2026-12-09, N5: uji manual di perangkat nyata baru sebagian. Rifky sudah melihat notifikasi di Notification Center Windows (N3). Klik notifikasi membuka task, "Matikan" menghentikan notifikasi, dan Chrome serta Firefox tetap diuji Rifky di produksi setelah rilis.
- 2026-12-09, sesudah N5 (permintaan Rifky): ajakan mengaktifkan notifikasi perangkat setelah login, karena bagian di Profil hampir tidak terlihat. Bentuknya strip di antara top bar dan konten, ikut tergulir, tidak menutupi apa pun. Aktifkan memakai alur yang sama dengan Profil, jadi izin browser tetap hanya diminta dari klik. Nanti dan tombol tutup menunda 7 hari per perangkat lewat `localStorage` (`nvm-push-ajakan`); bila `localStorage` tidak bisa dipakai, ajakan muncul lagi di muat berikutnya.
- 2026-12-09, sesudah N5: syarat tampil: server punya VAPID (`GET /push/key` menjawab `enabled: true`, dicek sekali per muat halaman), browser mendukung push di konteks aman, `Notification.permission` masih "default", perangkat ini belum punya langganan, dan bukan akun layanan. Izin "denied" tidak memunculkan ajakan; cara membuka blokir ada di Profil. Bila dialog izin ditolak dari ajakan, strip menampilkan pesan dan tautan "Buka Profil".
- 2026-12-09, sesudah N5: ajakan tidak tampil di Profil (sudah ada bagian Notifikasi perangkat) dan di Whiteboard (tinggi kanvas dihitung dari layar, jadi strip tambahan akan memotong kanvas). Setelah Aktifkan, Nanti, atau tutup, focus dipindah ke konten supaya tidak jatuh ke body, dan "Notifikasi aktif di perangkat ini." diumumkan lewat live region.
- 2026-12-09, gerbang O6 (ditemukan uji-wss, permintaan Rifky): `GET /api/push/key` tanpa VAPID semula menjawab 404. Klien menanganinya, tetapi browser tetap mencatat "Failed to load resource" di console pada setiap muat halaman sejak ajakan ada, sehingga uji-wss gagal di Chrome dan Edge. Sekarang jawabannya 200 `{"enabled": false}`, dan klien membaca `enabled`. `PUT /api/push/subscriptions` tetap 404 tanpa VAPID, karena hanya dipanggil setelah push aktif.
- 2026-12-14, revisi 69: notifikasi wajib lewat gerbang dan Panggil tim (bagian 13). Keputusan pelaksanaan:
  - Pengecualian pertanyaan 4: push panggilan memuat nama pemanggil, karena panggilan tidak berguna tanpa tahu siapa yang memanggil. Push jenis lain tetap tanpa nama.
  - Batas per orang juga menghitung panggilan lewat Semua, supaya orang yang baru dipanggil lewat Semua tidak langsung dipanggil lagi satu per satu. Batas Semua berdiri sendiri.
  - Browser yang izinnya granted tetapi menolak mendaftar (pesan `AbortError`, umumnya Brave dengan layanan push Google mati) tetap digerbang dengan panduan, karena masalahnya bisa dibereskan pengguna. Layanan push yang ditolak server (400, host di luar daftar) dianggap tidak didukung dan boleh masuk dengan banner.
  - Banner tidak tampil di kanvas Whiteboard; gerbang tetap berlaku.
  - Uji E2E: browser otomasi tidak punya layanan push, jadi di build dev Vite (`import.meta.env.DEV`) gerbang dilewati bila `navigator.webdriver` true. Uji gerbang (`uji-r64-ajakan`, `uji-r69-gerbang`, bagian iPhone `uji-r65-m1`) menyalakannya lagi lewat `localStorage` `nvm-e2e-gerbang`. Build produksi membuang cabang ini (dicek: string itu tidak ada di `dist`), jadi `uji-r64-csp` menguji gerbang sungguhan.
  - Uji push tiruan (`uji-r64-n3`, `uji-r69-panggil`) tidak boleh berjalan bersamaan dengan backend dev lain di database yang sama: backend tanpa `PUSH_TEST_HOSTS` ikut mendengar kanal `notifications` dan menghapus langganan tiruan sebagai endpoint di luar daftar.
- 2026-12-14, gerbang revisi 69 lolos: `check.sh`, `pra-deploy` PASS 359 FAIL 0 (DB uji versi 40, termasuk `TestPanggil` dan `TestTurunNaik000040`), DB dev naik, turun, naik ke 40 oleh Rifky. E2E di 8082/5175, semua gagal 0: `uji-r69-gerbang` 95, `uji-r69-panggil` 68, `uji-r64-ajakan` 94, `uji-r64-csp` 41, `uji-r64-n1` 74, `uji-r64-n2` 67, `uji-r64-n3` 69, `uji-r64-n4` 25, `uji-r65-m1` 431, `uji-r68-p2` 39, `p3` 18, `p4` 40, `p5` 45, `uji-lebar` 326 (360, 768, 1024, 1280). Belum: uji13 semua mode (butuh DEV_* asli, dijalankan Rifky).
- 2026-12-14, uji13 revisi 69 oleh Rifky: `activityfiles` gagal 2 karena uji menempel gambar ke `main textarea` pertama, yang sejak revisi 69 adalah Pesan kartu Panggil di kolom samping papan (tersembunyi di bawah 90rem tetapi ada di DOM). Aplikasi tidak salah; uji kini menyasar textarea berlabel Aktivitas. `activity` di 1920 menghitung textarea terlihat (17 dengan kartu Panggil), kini hanya isian jam. Keduanya dibuktikan di 5173 tanpa mengubah data. Crash `activity` di 360 bukan dari revisi 69: Output sel Staf masih berisi tautan Drive dari uji Manajer hari yang sama, dan chip tautan itu (sengaja di atas tombol sel) menutup titik tengah sel ponsel sehingga klik habis waktu. Sel kini dibuka lewat keyboard, seperti uji Manajer. Run berikutnya gagal 2 di 360: hitungan isian memakai aria-label yang hanya ada di tabel (kartu ponsel memakai label sr-only), kini lewat nama isian; dan teks dari papan tidak terlihat karena baris orang di /aktivitas ponsel hanya terbuka sendiri bila cuma satu orang, sedangkan Staf sementara uji petunjuk (dihapus) dari run sebelumnya ikut tampil. Dibuktikan: isian 360 tersimpan (API memuatnya) dan muncul setelah baris dibuka. Aplikasi tidak salah.
- 2026-12-14, revisi 70: `check.sh` lolos; `uji-r69-panggil` 91/0 dan `uji-r64-n3` 83/0 di 8082/5175 dengan push tiruan, isi push hasil dekripsi dijalankan di service worker sungguhan (`scripts/e2e/sw-push.mjs`), tab terlihat dan tersembunyi (jendela diminimalkan lewat CDP). Tampilan notifikasi oleh Windows saat Chrome di depan belum bisa diuji otomatis; dicek di perangkat sesudah rilis.
