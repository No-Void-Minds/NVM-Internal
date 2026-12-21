# Hapus data nonaktif (revisi 66)

Status: **H0 disetujui 2026-12-10 dengan koreksi. H1 sampai H3 dikerjakan; E2E menunggu DB dev versi 37.** Dikerjakan sebelum M1 revisi 65 karena menyentuh halaman Pengguna dan Pengaturan.

Tujuan: item yang sudah nonaktif bisa dihapus supaya hilang dari semua daftar, pilihan, filter, dan pencarian untuk selamanya, tanpa merusak riwayat lama. Di riwayat, namanya tetap tampil dengan tanda "(dihapus)". Tidak ada tombol pulihkan di UI.

## 1. Data yang punya status nonaktif

Hasil pencarian `is_active` dan `active` di `backend/migrations` dan `backend/internal/db/queries`, serta kata "nonaktif" di `frontend/src`:

| Tabel | Kolom | Masuk revisi 66 | Alasan |
|---|---|---|---|
| `users` | `is_active` | Ya | Akun nonaktif muncul di halaman Pengguna, filter Aktivitas, alat Tim Whiteboard, dan filter "Nonaktif". |
| `divisions` | `is_active` | Ya | Divisi nonaktif muncul di Pengaturan dan di filter divisi papan dan Arsip dengan tanda "(nonaktif)". |
| `labels` | `is_active` | Ya | Label nonaktif muncul di Pengaturan, filter label papan dan Arsip, dan tetap menempel di task lama. |
| `task_series` | `active` | Tidak | Seri yang dihentikan tidak punya daftar sendiri; dia hanya muncul di detail task sebagai riwayat pengulangan. Tidak ada yang bisa "dibersihkan" dari daftar. |
| `tasks`, `task_attachments`, `timeline_events`, `timeline_notes` | `is_deleted` | Tidak | Sudah berupa hapus, bukan nonaktif. |
| `wb_boards`, `wb_cards`, `wb_connectors`, `wb_comments` | `deleted_at` | Tidak | Sudah punya Tempat sampah 30 hari. |

Jadi revisi 66 mencakup tiga tabel: `users`, `divisions`, `labels`.

## 2. Model data

Satu migrasi, `000037_hapus_nonaktif` (bagian 7). Ketiga tabel mendapat pola yang sama:

```sql
-- users (divisions dan labels sama, dengan panjang nama 50)
ALTER TABLE users RENAME COLUMN name TO raw_name;
ALTER TABLE users
  ADD COLUMN deleted_at timestamptz,
  ADD COLUMN deleted_by bigint REFERENCES users (id),
  ADD CONSTRAINT users_deleted_pair CHECK ((deleted_at IS NULL) = (deleted_by IS NULL)),
  ADD CONSTRAINT users_deleted_inactive CHECK (deleted_at IS NULL OR NOT is_active),
  ADD COLUMN name text NOT NULL GENERATED ALWAYS AS (
    CASE WHEN deleted_at IS NULL THEN raw_name::text ELSE raw_name::text || ' (dihapus)' END) STORED;
```

- `raw_name` menyimpan nama yang diisi pengguna. `name` adalah kolom turunan yang otomatis menambah " (dihapus)" begitu `deleted_at` terisi.
- `deleted_inactive`: yang dihapus pasti nonaktif. Karena itu, pemeriksaan login dan sesi yang sudah menolak akun nonaktif juga menolak akun yang dihapus, tanpa kode baru.
- Untuk `divisions` dan `labels`, `deleted_by` juga merujuk `users (id)`.

### Kenapa nama turunan, bukan penanda di setiap respons

Nama orang, divisi, dan label dibaca di sekitar 70 join, tersebar di 15 berkas query: riwayat task, komentar Whiteboard, Aktivitas, Timeline, lonceng, audit log, salinan Drive, dan ekspor. Kolom `name` tetap ada dengan isi yang sudah bertanda, jadi semua tempat itu otomatis menampilkan "Budi (dihapus)" tanpa satu pun query baca diubah, termasuk tempat yang terlewat saat audit.

Query yang menulis nama yang perlu diubah ke `raw_name` hanya enam: `CreateUser`, `UpdateUserProfile`, `UpdateOwnProfile`, `CreateDivision`, `RenameDivision`, `CreateLabel` dan `UpdateLabel`. Kolom turunan tidak bisa ditulis, jadi `sqlc generate` dan `go build` menangkap yang terlewat.

Kekurangannya:
- Teks Indonesia " (dihapus)" ada di database. Aplikasi ini memang satu bahasa.
- Nama yang berakhiran "(dihapus)" ditolak validasi saat membuat atau mengganti nama (`apperr.Invalid`), supaya akun hidup tidak bisa menyamar sebagai akun yang dihapus.
- sqlc 1.31.1 membaca kolom turunan dengan benar asalkan ditulis `NOT NULL`; tanpa itu tipenya jadi `pgtype.Text` dan semua pemakai `Name` di Go harus diubah.

### Indeks unik dan nama yang dipakai lagi

| Data | Boleh dipakai lagi | Indeks | Alasan |
|---|---|---|---|
| Username | Tidak | `users_username_lower_key` tetap penuh | Username adalah identitas login. Baris audit "gagal masuk" menyimpan username sebagai teks, dan orang di luar aplikasi (cocom, chat tim) menyebut orang dengan username. Satu username harus tetap berarti satu orang selamanya. |
| Nama divisi | Ya | `divisions_name_lower_key` jadi `(lower(raw_name)) WHERE deleted_at IS NULL` | Di riwayat, divisi lama tampil "Creative (dihapus)", jadi tidak tertukar dengan "Creative" yang baru. Membentuk ulang divisi dengan nama lama adalah kebutuhan organisasi yang wajar. |
| Nama label | Ya | `labels_name_lower_key` jadi `(lower(raw_name)) WHERE deleted_at IS NULL` | Alasannya sama. Label lama di task tampil "Promo (dihapus)". |

## 3. Arti "hilang dari semua daftar"

Setiap query yang membangun daftar, pilihan, filter, atau pencarian mendapat `deleted_at IS NULL`. Karena yang dihapus pasti nonaktif (CHECK `*_deleted_inactive`), daftar yang sudah menyaring `is_active` otomatis ikut membuangnya. Yang perlu filter baru hanya daftar yang juga menampilkan item nonaktif: `ListUsers`, `ListLabels`, `ListWbPeople`, pencarian kartu orang Whiteboard, dan aksi per baris (`Get*ForUpdate` menjawab 404 untuk data terhapus).

Join untuk riwayat tidak difilter. Di sana nama tampil lewat kolom turunan.

`GET /divisions` dipakai halaman Audit log untuk menerjemahkan `division_id` di riwayat ("divisi A menjadi B"). Karena itu respons ini tetap memuat divisi yang dihapus, dengan `deleted: true`. Semua pemilih dan filter di frontend membuangnya. Ini satu-satunya daftar yang membawa item terhapus, dan alasannya ditulis di komentar query.

Tempat di frontend yang sekarang menambah "(nonaktif)" atau "Akun nonaktif" tidak boleh menumpuk dua tanda ("Budi (dihapus) (nonaktif)"). Respons yang memuat `is_active` untuk tampilan riwayat mendapat `deleted`, dan tanda nonaktif disembunyikan bila `deleted`. Tempatnya: label di detail task, PersonPopover, kartu orang Whiteboard (`wbPerson.ts`), dan nama orang di Aktivitas.

## 4. Siapa boleh menghapus, dan pagarnya

| Data | Pelaku | Syarat |
|---|---|---|
| Akun | Mengikuti `access.CanManageAccount` (aturan level revisi 63): Direksi semua kecuali dirinya, Admin ke Manajer, SPV, dan Staf, Manajer ke SPV dan Staf. Akun sendiri tidak bisa dihapus. | Nonaktif. Bukan akun layanan (`is_service`). Bukan Direksi atau Admin manusia terakhir (lihat catatan). |
| Divisi | `access.CanManageDivisions`: Direksi, Admin, Manajer | Nonaktif. Tidak punya akun yang belum dihapus, aktif maupun nonaktif. Tidak punya task yang belum Completed. Tidak punya seri berulang yang masih jalan. |
| Label | `access.CanManageLabel`: Direksi dan Admin semua label, Manajer label divisinya | Nonaktif. |

Catatan:
- **Direksi atau Admin manusia terakhir.** `ensureKeeperRemains` sudah menjamin selalu ada minimal satu Direksi atau Admin manusia yang aktif. Akun yang boleh dihapus pasti nonaktif, jadi akun yang dihapus tidak pernah menjadi penjaga yang terakhir. Pagarnya tetap ditulis eksplisit: hapus ditolak kalau sesudahnya tidak tersisa satu pun Direksi atau Admin manusia yang aktif dan belum dihapus. Pemeriksaannya memakai `LockActiveKeepers` yang sama. Biayanya satu baris, dan aturannya tidak lagi bergantung pada aturan nonaktif.
- **Akun layanan sebagai pelaku.** Akun layanan (cocom) tidak bisa menghapus apa pun: 403 "Akun layanan tidak bisa menghapus data. Hapus hanya oleh Direksi, Admin, atau Manajer." Hapus tidak bisa dipulihkan dari UI, jadi hanya manusia, sama seperti penanda layanan (`CanSetService`).
- **Akun layanan sebagai sasaran.** Ditolak selama penanda `is_service` masih menyala. Mematikan penanda dulu lalu menghapus adalah dua aksi sengaja dan tercatat di audit. Keputusan 2026-12-10: dibiarkan.
- **Syarat tambahan divisi** (task belum Completed dan seri yang jalan) bukan bagian dari permintaan. Kutambahkan karena tanpa itu task yang masih berjalan akan tertinggal di divisi yang tidak terlihat di filter mana pun. Keputusan 2026-12-10: dipakai.
- **Pagar ketik ulang.** Konfirmasi dicek di server, bukan hanya di dialog. Body `{"confirm": "..."}` harus sama dengan username akun (tanpa beda huruf besar dan kecil, seperti login) atau nama divisi atau label (sama persis setelah `btrim`). Akun layanan yang memakai API juga melewati pagar ini.

Pesan galat (400 atau 409):
- "Nonaktifkan akun ini dulu sebelum menghapusnya."
- "Akun layanan tidak bisa dihapus."
- "Harus ada minimal satu Direksi atau Admin manusia aktif." (Revisi 79: "Harus ada minimal satu Admin manusia yang aktif.", penjaganya hanya Admin manusia.)
- "Ketik username {username} persis untuk menghapus." (divisi dan label: "Ketik nama ... persis untuk menghapus.")
- "Divisi ini masih punya {n} akun. Pindahkan atau hapus akunnya dulu."
- "Divisi ini masih punya {n} task yang belum Completed."
- "Divisi ini masih punya {n} task berulang yang berjalan. Hentikan pengulangannya dulu."

## 5. Divisi yang dihapus dan Whiteboard

Dalam satu transaksi:
- Divisi mendapat `deleted_at`.
- Label milik divisi itu (`division_id` sama) ikut mendapat `deleted_at`, karena label berdivisi hanya bisa dipasang di task divisi itu. Setiap label tercatat di audit sebagai `label_deleted`. Label yang masih aktif dinonaktifkan sekaligus.
- Papan divisinya (`is_division_home`) dan semua sub papannya **tidak disentuh**. Kartu, berkas, dan komentarnya tetap utuh, tidak masuk Tempat sampah, dan tidak dibuang job maintenance (job itu hanya membuang `deleted_at` lebih dari 30 hari).

Papan itu disembunyikan lewat pemeriksaan baca, bukan dengan mengubah datanya:
- Fungsi SQL `division_deleted(id)` dipakai query papan (`GetWbBoard`, `GetWbBoardForUpdate`, daftar, pencarian, templat, Tempat sampah). Papan divisi terhapus dan sub papannya dijawab 404 seperti papan yang tidak ada, untuk semua peran.
- Kartu papan di Hub yang menunjuk papan divisi itu tidak ikut dimuat.
- Pencarian Whiteboard dan "Papan terakhir" membuang papan itu.
- `ListWbMissingHomes` sudah hanya membaca divisi aktif, jadi Hub tidak membuatkan papan baru. `SyncWbHomeTitles` melewati divisi terhapus, supaya judul papannya tidak berganti jadi "... (dihapus)".

Pemulihan hanya lewat SQL oleh Rifky (mengosongkan `deleted_at`). Caranya kucatat di runbook, bukan di UI.

## 6. API dan audit

- `POST /api/users/:id/delete`, `POST /api/divisions/:id/delete`, `POST /api/labels/:id/delete`, dengan body `{"confirm": "..."}`, jawaban 204. Bentuknya mengikuti `deactivate` dan `activate` di grup `manage`. Bukan HTTP `DELETE`, karena butuh body.
- `activate`, ubah, reset password, buka kunci, cabut sesi, penanda layanan, dan hapus kedua kali pada data terhapus dijawab 404.
- Respons daftar membawa `can_delete` (akun, divisi, label) yang dihitung server. Frontend hanya menampilkan item menu bila nilainya benar.
- Aksi audit baru: `user_deleted`, `division_deleted`, `label_deleted`, di kategori yang sama dengan aksi lain untuk data itu di `audit/list.go`.
  - `old_value`: akun `{name, username, role, division_id}`, divisi `{name}`, label `{name, color, division_id}`.
  - Label yang ikut terhapus bersama divisinya mendapat `new_value` `{"with_division": true}`.
  - Teks: "Menghapus akun Budi (dihapus), username budi", "Menghapus divisi Creative (dihapus)", "Menghapus label Promo (dihapus) bersama divisinya".
- UI:
  - Pengguna: menu baris akun dengan `can_delete` mendapat "Hapus akun". Dialog `DeleteDialog` meminta mengetik username; tombol "Hapus akun" aktif hanya bila ketikannya cocok. Server memeriksa ketikan yang sama.
  - Pengaturan, Divisi dan Label: polanya sama, dengan "Hapus divisi" dan "Hapus label".
  - Teks dialog: "{Data} ini hilang dari semua daftar, pilihan, dan pencarian, dan tidak bisa dipulihkan dari aplikasi. Riwayat lamanya tetap ada dengan nama bertanda (dihapus)."
  - Halaman Pengguna nanti dirombak di M5 (mobile), jadi revisi 66 hanya menambah item menu dan dialog.

## 7. Migrasi, grants, dan rilis

**Penomoran.** O6 (000032 sampai 000036) sudah dirilis ke produksi 2026-12-09; versi produksi 36. Revisi 66 memakai 000037. Pembuang `org_migration_backup` yang sebelumnya dipesan sebagai 000037 tidak lagi memesan nomor: 000038 dan 000039 dipakai revisi 68 (`docs/akses.md`), dan pembuang itu memakai nomor kosong berikutnya saat berkasnya dibuat, karena golang-migrate tidak menjalankan berkas bernomor di bawah versi DB.

**Isi naik (000037), dalam satu transaksi:**
1. Untuk `users`, `divisions`, dan `labels`: ganti nama `name` menjadi `raw_name`, tambah `deleted_at` dan `deleted_by` beserta CHECK-nya, lalu tambah `name` sebagai kolom turunan `STORED NOT NULL`. Tabelnya kecil (puluhan baris), jadi penulisan ulang tabel selesai dalam milidetik.
2. Untuk `divisions` dan `labels`: ganti indeks unik nama menjadi indeks parsial pada `lower(raw_name) WHERE deleted_at IS NULL`, dengan nama indeks yang sama.
3. Fungsi `division_deleted(bigint)` untuk query Whiteboard.
4. CHECK `btrim(name) <> ''` ikut pindah ke `raw_name` otomatis karena kolomnya diganti nama, bukan dibuat baru.

**Isi turun:** buang fungsi dan `name` turunan, beri tanda pada baris yang dihapus (akun: `raw_name || ' (dihapus)'`; divisi dan label: `raw_name || ' (dihapus ' || id || ')'` supaya indeks unik penuh bisa dibuat lagi), lalu kembalikan `raw_name` menjadi `name` dan buang kolom serta CHECK baru. Setelah turun, data terhapus muncul lagi sebagai data nonaktif dengan tanda di namanya. Test: `TestTurunNaik000037` (turun lalu naik dalam transaksi yang dibatalkan, di DB test).

**Grants tidak berubah.** Hapus hanya memakai `UPDATE`, yang sudah dimiliki app. `deploy/sql/10-grants.sql` tetap lima belas tabel `DELETE`.

**Memulihkan data terhapus** hanya lewat SQL oleh Rifky, dicatat di `docs/runbook-deploy.md` bagian 10: `UPDATE users SET deleted_at = NULL, deleted_by = NULL WHERE id = ...;` (data kembali sebagai nonaktif). Untuk divisi dan label, nama yang sama mungkin sudah dipakai lagi; indeks unik parsial akan menolak pemulihan itu sampai salah satu namanya diganti.

## 8. Menunggu jawaban Manajer

Keputusan di luar rancangan yang kuambil saat H1 sampai H3, dengan pilihan paling aman:

1. **Nama berakhiran "(dihapus)" ditolak** saat membuat atau mengganti nama akun, divisi, dan label, supaya data hidup tidak bisa menyamar sebagai data terhapus.
2. **`GET /divisions` tetap memuat divisi terhapus** dengan `deleted: true`, karena halaman Audit log butuh namanya untuk riwayat lama. Semua pemilih dan filter membuangnya; Audit log memintanya lewat `listDivisions({ withDeleted: true })`.
3. **Label terhapus yang masih menempel di task** tetap tampil "(dihapus)" di detail task dan bisa dilepas dari editor label task, tetapi tidak bisa dipasang lagi.
4. **Tempat sampah Whiteboard** tidak menampilkan papan, kartu, dan garis dari papan divisi terhapus, supaya isinya tidak bisa dipulihkan ke papan yang tersembunyi.
5. **Kartu orang Whiteboard** untuk akun terhapus tetap ada di papan dengan nama "(dihapus)", tetapi akun itu tidak muncul lagi di pencarian dan alat Tim.
6. **Berkas Whiteboard** (`/api/wb/files/:fileId`) dari papan divisi terhapus masih bisa dibuka oleh pengguna Whiteboard yang tahu alamatnya. Ini sama dengan aturan berkas papan lain sekarang (tidak dicek per papan). Tautannya tidak lagi muncul di mana pun.

## 9. Rencana tahap

| Tahap | Isi | Uji |
|---|---|---|
| H0 | Rancangan ini | Disetujui 2026-12-10 dengan koreksi |
| H1 | Migrasi 000037, pembuang cadangan tidak memakai 000037, `sqlc generate`, query tulis ke `raw_name`, filter daftar | `TestTurunNaik000037` di DB test, `go build`, `check.sh` |
| H2 | Service hapus akun, divisi, label (pagar, audit), rute `POST .../delete`, 404 untuk aksi pada data terhapus, papan divisi tersembunyi | `TestHapusAkun`, `TestHapusDivisi`, `TestHapusLabel`, `TestPapanDivisiTerhapusTersembunyi` di DB test |
| H3 | UI: item "Hapus" dan `DeleteDialog` di Pengguna, Divisi, dan Label, tanda "(dihapus)" tidak bertumpuk dengan "(nonaktif)", teks audit | Unit test `wbPerson`, E2E `scripts/e2e/uji-r66.mjs` di 1280 dan 360 px (API dan browser), Delivery Gate |

## Riwayat keputusan

- 2026-12-10, H0: rancangan ditulis.
- 2026-12-10, H0 disetujui Rifky dengan koreksi:
  - O6 sudah dirilis 2026-12-09, produksi di versi 36. Revisi 66 memakai 000037; pembuang `org_migration_backup` memakai nomor kosong berikutnya saat dibuat (2026-12-11: 000038 dan 000039 dipakai revisi 68).
  - Tidak ada hapus permanen. Semua hapus memakai penanda `deleted_at`. Grants tidak berubah (lima belas tabel `DELETE`), tanpa savepoint dan tanpa test `pg_constraint`.
  - Username akun yang dihapus tidak bisa dipakai lagi; nama divisi dan label boleh.
  - Akun layanan tidak bisa menghapus.
  - Mematikan penanda layanan lalu menghapus akun itu dibolehkan.
  - Divisi tidak bisa dihapus selama masih punya task yang belum Completed atau seri berulang yang berjalan.
  - Label milik divisi ikut terhapus bersama divisinya.
