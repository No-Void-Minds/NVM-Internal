# Rancangan peran Admin, Direksi, dan cocom (revisi 73, P0)

Status: P0, menunggu jawaban Rifky di bagian 10. Ditulis 2026-12-16 dari produksi di migrasi 41 (HEAD sesudah revisi 72). Hanya dokumen: belum ada kode atau migrasi. Dokumen ini menjadi acuan tahap D1 sampai D6, seperti `docs/akses.md` untuk revisi 68. Perubahan keputusan dicatat di "Riwayat keputusan" di akhir.

Revisi ini membalik beberapa keputusan lama:

- Admin hanya baca di task (Sprint 4) dan hanya baca di semua modul (revisi 68, `access.ReadOnly`): Admin sekarang mengubah apa pun di semua divisi.
- Direksi tanpa divisi, melihat dan memimpin semua divisi, dan satu-satunya pengubah Hub NVM (revisi 63 dan 68): Direksi sekarang divisi sendiri, hanya memimpin divisi itu, melihat Task dan Timeline divisi lain tanpa mengubahnya, tidak melihat Aktivitas, dan hanya membuka Papan Direksi di Whiteboard.
- cocom tanpa divisi dan melihat semua divisi (revisi 60, 61, 68): cocom sekarang di divisi Commerce, hanya melihat divisinya (divisi lain lewat permintaan akses), tetap hanya baca.

## Ringkasan keputusan Rifky (2026-12-16)

Admin

1. Admin bisa semua hal di semua divisi tanpa minta akses: membuat, mengubah, memindah, dan menghapus task; mengedit semua Whiteboard termasuk Hub NVM; melihat Aktivitas, Arsip, dan Timeline semua divisi. Setiap aksinya diaudit.
2. Admin tetap tidak bisa jadi PIC task atau sub task.
3. Halaman Status sistem dan API-nya hanya untuk Admin. Status hilang dari navbar Direksi.

Direksi

4. Direksi menjadi divisi khusus "Direksi" dengan timeline dan papan Whiteboard sendiri. Akun Direksi masuk divisi ini. Direksi tetap bisa menjadikan akun lain Direksi lewat halaman Pengguna.
5. Timeline: bawaan Direksi adalah timeline Direksi. Jadwal baru punya pilihan "Direksi saja" atau "Seluruh divisi". Jadwal "Seluruh divisi" tampil di timeline setiap divisi dengan label "Dari Direksi" dan hanya diubah atau dihapus Direksi. Direksi melihat timeline divisi lain tanpa minta akses, satu divisi per tampilan, tanpa pilihan "Semua divisi".
6. Task: PIC task buatan Direksi hanya Manajer (divisi mana pun, boleh lebih dari satu), tanpa persetujuan pinjaman. Di papan Manajer kartunya berbeda dari kartu pinjaman (pink): latar kuning muda dan label teks "Dari Direksi", kontras AA, makna tidak hanya dari warna. Direksi melihat task semua divisi lewat filter, hanya lihat. Filter bawaan Direksi "Task ke Manajer" (task buatan Direksi).
7. Aktivitas: Direksi tidak punya menu Aktivitas; API Aktivitas menolak Direksi (403), termasuk URL langsung dan ekspor.
8. Whiteboard: papan baru "Papan Direksi" untuk semua Direksi. Direksi hanya melihat papan itu, tidak papan divisi lain maupun Hub. Hub NVM tetap ada, isinya tidak disentuh, hanya bisa dibuka Admin.

cocom

9. cocom masuk divisi Commerce, tetap hanya baca dan tetap bukan PIC. Diubah Rifky 2026-12-16 sebelum rilis: cocom hanya melihat divisinya sendiri (Commerce); divisi lain lewat permintaan akses seperti peran lain (revisi 68). Perannya `manager`, tetapi akun layanan tidak pernah diperlakukan sebagai Manajer: bukan calon PIC task Direksi, bukan penerima atau penyetuju permintaan akses dan pinjaman, bukan penerima notifikasi pemimpin divisi, tidak memanggil dan tidak dipanggil, tidak dihitung sebagai Manajer di UI, dan tidak melihat task karena PIC pinjaman dari divisinya. Divisi yang Manajernya hanya akun layanan dianggap tanpa Manajer, jadi penyetujunya Admin (c7). Commerce di produksi punya satu Manajer manusia (Q8), jadi dia penyetujunya.

## 1. Fakta dari kode sekarang

Dibaca 2026-12-16.

### Peran dan divisi

- `users_division_by_role` (migrasi 000032): `(role IN ('direksi', 'admin') OR is_service) = (division_id IS NULL)`. Direksi, Admin, dan akun layanan dijamin database tanpa divisi. Keputusan 4 dan 9 butuh constraint ini diganti.
- `users_service_manager`: akun layanan selalu berperan `manager`. Begitu cocom berdivisi Commerce, setiap query yang mencari "Manajer divisi X" wajib menyaring `NOT is_service`. Yang sudah menyaring: `AccessApprovers`, daftar Panggil (`calls.sql`), calon PIC. Sisanya diperiksa satu per satu di D1 (bagian 9).
- `divisions` tidak punya penanda jenis. Commerce hanya dikenali dari nama (`lower(name) = 'commerce'`, migrasi 000033). Nama divisi unik di antara yang belum dihapus.
- `account.go` baris 514 dan 521: akun layanan dan peran tanpa divisi (`!role.HasDivision()`) dipaksa tanpa divisi. `cmd/jadikan-direksi` menulis `division_id = NULL`.

### Aturan di paket `access` (`backend/internal/access`)

- `SeesAll`: Direksi, Admin, akun layanan, untuk semua jenis sekaligus. Dipakai papan dan Arsip (`httpapi/view.go`), Aktivitas (`activity_handlers.go`), audit log, `/tasks/ws` (`task_live.go`), Whiteboard (`whiteboard/view.go`, `w3.go`), dan `/auth/me` (`sees_all`).
- `CanSeeHub = SeesAll`. `CanModify`: Direksi semua divisi dan Hub; Admin dan akun layanan tidak sama sekali (`ReadOnly`). `CanLead`: Direksi semua divisi. `CanSeeStatus`: akun layanan, Direksi, Admin.
- `task.Actor.On` (`task/service.go`): `DivisionID == 0` berarti memimpin semua divisi; itu jalur Direksi sekarang. `taskRole` (`httpapi/subject.go`) memetakan Direksi ke `RoleManager`, Admin dan akun layanan ke `RoleAdmin` (hanya baca).
- Timeline (`timeline/timeline.go`): `anywhere` dan `can` menganggap Direksi menulis di semua divisi; Direksi dan Admin wajib memilih divisi kartu.
- Aktivitas (`activity/activity.go`): `CanExport` memberi Direksi dan akun layanan ekspor semua divisi.
- Panggil (`panggil/panggil.go`): Direksi dan Admin memilih divisi mana pun; yang lain selalu divisinya. Daftar orang menyaring akun layanan.
- Whiteboard: `whiteboard/org.go` baris 34 menolak tulisan Admin; `whiteboard.go` baris 381 dan 409: hanya Direksi yang mengganti nama dan mengubah papan akar.
- Persetujuan cadangan (`AccessApprovers`, `ListBorrows`): divisi tanpa Manajer manusia aktif dialihkan ke Direksi. Revisi 64 N0 nomor 3 juga mengalihkan permintaan task di divisi tanpa Manajer dan SPV ke Direksi.
- `serviceReadOnly` (`httpapi/rbac.go`) menahan semua tulisan akun layanan di grup `app`; tidak berubah.

### UI

- Navbar (`AppShell.vue`): Status untuk `['direksi', 'admin']`; Pengguna, Pengaturan, Audit Log untuk `['direksi', 'admin', 'manager']`. Router `/status` meta `roles: ['direksi', 'admin']`.
- "Semua divisi" di Aktivitas dan Timeline muncul dari `session.user.sees_all`.
- Bar bawah ponsel (revisi 65): Timeline, Task, Aktivitas, Whiteboard, Lainnya.
- Kartu pinjaman memakai token `--color-borrowed-*` (pink, revisi 68).

## 2. Matriks lihat dan ubah

"Divisinya" = divisi akun itu. "Izin" = izin lihat revisi 68 yang masih berlaku. "Terkait" = PIC task, PIC sub task, atau pembuat. Tanda **[B]** berarti berubah dari revisi 68.

| Modul | Admin | Direksi | Manajer | SPV | Staf | cocom |
|---|---|---|---|---|---|---|
| Timeline: lihat | Semua divisi **[B: tetap]** | Divisi Direksi; divisi lain satu per tampilan tanpa izin; tanpa "Semua divisi" **[B]** | Divisinya, izin, plus jadwal "Seluruh divisi" **[B]** | sama Manajer **[B]** | sama Manajer **[B]** | sama Manajer **[B]** |
| Timeline: ubah | Semua divisi, termasuk jadwal "Seluruh divisi" (pertanyaan c3) **[B]** | Divisi Direksi dan jadwal "Seluruh divisi" **[B]** | Divisinya | Divisinya | Divisinya bila punya akses Timeline (revisi 38) | Tidak |
| Task: lihat | Semua | Semua lewat filter, hanya lihat **[B: tidak ubah divisi lain]** | Divisinya, izin, terkait, pemimpin PIC pinjaman, task Direksi yang ia PIC-nya **[B]** | Divisinya, izin, terkait | Divisinya, izin, terkait | Divisinya, izin; bukan pemimpin PIC pinjaman **[B]** |
| Task: buat, ubah, pindah, hapus | Semua divisi, pilih divisi saat membuat, tidak bisa jadi PIC **[B]** | Hanya task divisi Direksi; PIC hanya Manajer **[B]** | Divisinya; task Direksi sebagai PIC (aturan Staf, pertanyaan b) **[B]** | Divisinya | Divisinya dan task terkait | Tidak |
| Arsip | Semua | Semua, hanya lihat (pertanyaan c1) **[B]** | Divisinya, izin, terkait | sama | sama | Divisinya, izin **[B]** |
| Aktivitas: lihat | Semua | Tidak, 403 di semua jalur **[B]** | Divisinya, izin | Divisinya, izin | Divisinya, izin | Divisinya, izin **[B]** |
| Aktivitas: ubah isian orang lain dan ekspor | Lihat dan ekspor semua divisi; ubah isian (pertanyaan c2) **[B]** | Tidak **[B]** | Divisinya | Divisinya | Isiannya sendiri | Ekspor divisinya, tanpa ubah **[B]** |
| Whiteboard: lihat | Semua papan dan Hub **[B: Hub]** | Hanya Papan Direksi **[B]** | Papan divisinya, izin | sama | sama | Papan divisinya, izin; tanpa Hub **[B]** |
| Whiteboard: ubah | Semua papan dan Hub **[B]** | Papan Direksi **[B]** | Papan divisinya | sama | sama | Tidak |
| Pengguna | Seperti revisi 63 (Manajer, SPV, Staf, AI) | Semua akun termasuk Direksi; memberi peran Direksi memindah akun ke divisi Direksi **[B]** | SPV, Staf, AI | Tidak | Tidak | Tidak |
| Pengaturan (divisi, label) | Semua | Semua; divisi Direksi tidak bisa dinonaktifkan atau dihapus **[B]** | Label divisinya | Tidak | Tidak | Tidak |
| Audit Log | Semua | Semua kecuali kategori Aktivitas (pertanyaan c5) **[B]** | Aturan e5 revisi 68 | Tidak | Tidak | Divisinya, seperti Manajer **[B]** |
| Status sistem dan status ekspor Drive | Ya | Tidak **[B]** | Tidak | Tidak | Tidak | Tidak (pertanyaan c6) **[B]** |
| Akses (izin lihat) | Tidak meminta (melihat semua); penyetuju cadangan (pertanyaan c7) **[B]** | Tidak meminta, bukan penyetuju cadangan **[B]** | Meminta; menyetujui ke divisinya | Meminta | Meminta | Meminta; bukan penyetuju **[B]** |
| Panggil | Memilih divisi mana pun | Memilih divisi mana pun (pertanyaan c8) | Divisinya | Divisinya | Divisinya | Tidak (hanya baca) |
| Notifikasi | Cadangan permintaan task dan akses divisi tanpa Manajer (pertanyaan c7) **[B]** | Notifikasi task Direksi (Ready, permintaan dari PIC) **[B]** | `pic_task` untuk task Direksi; lainnya tetap | tetap | tetap | Lonceng sendiri saja |

Data yang tetap terbuka untuk semua yang login: daftar divisi, calon PIC, profil orang, avatar (seperti revisi 68). Divisi Direksi ikut di daftar divisi supaya nama divisi tampil di profil dan audit, tetapi tidak menjadi pilihan di filter Aktivitas, permintaan akses, atau divisi task milik non-Direksi.

## 3. Lapisan otorisasi

Satu tempat tetap paket `access`. Inti perubahannya: "melihat semua divisi" jadi per jenis, dan jalur "tanpa divisi memimpin semua" pindah dari Direksi ke Admin.

```go
// SeesAllKind: Admin semua jenis; Direksi hanya Task, Arsip, dan Timeline; akun layanan tidak (keputusan 9).
func SeesAllKind(s Subject, k Kind) bool

// IsDireksi: peran Direksi manusia. Divisinya selalu divisi Direksi (dijaga trigger, bagian 4).
func IsDireksi(s Subject) bool

// CanModify: Admin semua divisi dan Hub; Direksi, Manajer, SPV, Staf hanya divisinya; akun layanan tidak.
// CanLead: Admin semua divisi; Direksi divisi Direksi; Manajer dan SPV divisinya.
// ReadOnly: hanya akun layanan.
// CanSeeHub: Admin saja (c4 diganti keputusan 9 yang diubah).
// CanSeeStatus: Admin manusia.
// CanAskAccess: Manajer, SPV, Staf berdivisi selain divisi Direksi.
```

- `SeesAll` lama dihapus, bukan dipertahankan berdampingan, supaya tidak ada pemanggil yang lupa diganti. Kompilasi gagal di setiap pemanggil; masing-masing memilih jenisnya.
- `task.Actor`: Admin mendapat `RoleManager` dengan `DivisionID 0` (memimpin semua). Direksi mendapat `RoleManager` dengan `DivisionID` divisi Direksi, jadi di task divisi lain `On` menurunkannya ke hanya baca. Admin tidak masuk daftar calon PIC karena calon PIC sudah dibatasi Staf, SPV, Manajer.
- Task Direksi dikenali dari divisinya (`divisions.is_direksi`), bukan kolom baru di `tasks`.

### Penegakan per jalur

| Jalur | Aturan |
|---|---|
| `GET /board`, `/archive`, `/tasks` | Direksi: semua divisi (lihat), filter bawaan `?scope=direksi` (task divisi Direksi). Kartu membawa `from_direksi`. |
| `POST /tasks` | Admin wajib `division_id` (400 "Pilih divisi task."). Direksi: divisi selalu Direksi; PIC selain Manajer 400 "Task Direksi hanya untuk Manajer."; PIC Manajer divisi lain langsung aktif tanpa `pic_borrows`. |
| `PUT /tasks/:id`, `move`, `delete`, sub task, lampiran, label, tautan Deliverable | `Actor.On` dengan aturan baru. Direksi di task divisi lain 403 dengan pesan "Direksi hanya bisa melihat task divisi lain." |
| Semua `/activities*` termasuk ekspor dan lampiran | Direksi 403 "Aktivitas tidak tersedia untuk Direksi." sebelum query apa pun (middleware di grup rute Aktivitas). |
| `GET /timeline/events`, `/notes` | Direksi tanpa `division` mendapat divisi Direksi; `division=all` 400 untuk Direksi; divisi lain boleh tanpa izin. Setiap jawaban divisi mana pun menyertakan jadwal `scope = 'semua'`. |
| Tulis Timeline | Jadwal `scope = 'semua'` hanya dibuat di divisi Direksi, hanya kategori launching dan produksi; diubah dan dihapus Direksi (dan Admin bila c3 ya). |
| Semua `GET /whiteboard/*`, berkas, pencarian, Pindahkan, template, Tempat sampah, `/whiteboard/ws` | Lewat resolusi papan revisi 68 dengan aturan baru: Direksi hanya subtree Papan Direksi; Hub hanya `CanSeeHub`. `/whiteboard` untuk Direksi dialihkan ke Papan Direksi seperti pengalihan revisi 68. |
| `GET /status`, `/drive-export/status` | `requireAdmin` manusia. |
| `/api/akses` | Divisi Direksi tidak bisa jadi tujuan permintaan (400 "Divisi Direksi tidak menerima permintaan akses."). Direksi tidak meminta. |
| `/tasks/ws` | Audiens dihitung dengan `SeesAllKind(task)` dan `CanSee`; Direksi menerima event semua divisi. |
| Audit log | Direksi tanpa kategori Aktivitas (bila c5 ya). |

## 4. Model data dan migrasi

Satu migrasi `000042_divisi_direksi`, up dan down dalam satu transaksi. Tidak ada baris lama yang dihapus.

### Up

```sql
-- Penanda divisi Direksi; paling banyak satu.
ALTER TABLE divisions ADD COLUMN is_direksi boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX divisions_one_direksi ON divisions (is_direksi) WHERE is_direksi;

-- Gagal dengan pesan jelas bila nama "Direksi" sudah dipakai divisi yang belum dihapus (query Q1).
INSERT INTO divisions (raw_name, is_direksi) VALUES ('Direksi', true);

-- Admin satu-satunya peran tanpa divisi.
ALTER TABLE users DROP CONSTRAINT users_division_by_role;
UPDATE users SET division_id = (SELECT id FROM divisions WHERE is_direksi) WHERE role = 'direksi';
UPDATE users SET division_id = (SELECT id FROM divisions WHERE lower(name) = 'commerce' AND deleted_at IS NULL)
  WHERE is_service;   -- gagal bila Commerce tidak ada (query Q2)
ALTER TABLE users ADD CONSTRAINT users_division_by_role
  CHECK ((role = 'admin' AND NOT is_service) = (division_id IS NULL));

-- Peran Direksi selalu di divisi Direksi, dan divisi Direksi hanya berisi Direksi. CHECK tidak bisa membaca tabel
-- lain, jadi trigger.
CREATE FUNCTION users_direksi_division() RETURNS trigger ...;  -- tolak bila (role = 'direksi') <> divisi is_direksi
CREATE TRIGGER users_direksi_division BEFORE INSERT OR UPDATE OF role, division_id ON users ...;

-- Cakupan jadwal Timeline.
ALTER TABLE timeline_events ADD COLUMN scope varchar(6) NOT NULL DEFAULT 'divisi'
  CHECK (scope IN ('divisi', 'semua'));
ALTER TABLE timeline_events ADD CONSTRAINT timeline_events_scope_kind
  CHECK (scope = 'divisi' OR category <> 'kehadiran');
CREATE INDEX timeline_events_semua ON timeline_events (start_date) WHERE scope = 'semua' AND NOT is_deleted;
```

- Papan Direksi: papan divisi (`is_division_home`) untuk divisi Direksi, dibuat migrasi di bawah Hub, judulnya "Papan " ditambah nama divisi ("Papan Direksi"), ikut berubah bila divisi diganti nama (`SyncWbHomeTitles`). Memakai mekanisme papan divisi yang sudah ada (O4), jadi aturan lihat, berkas, pencarian, dan WS tidak butuh jalur baru.
- Task Direksi: `tasks.division_id` = divisi Direksi. Tanpa kolom baru.
- Jadwal "Seluruh divisi": baris di divisi Direksi dengan `scope = 'semua'`. Bahwa `scope = 'semua'` hanya di divisi Direksi dijaga service dan test (CHECK tidak bisa membaca `divisions`).
- `jadikan-direksi` dan `account` ikut: memberi peran Direksi mengisi divisi Direksi; mencabut peran Direksi mewajibkan divisi baru di form ("Pilih divisi untuk akun ini.").

### Down

- Jadwal `scope = 'semua'` tetap ada sebagai jadwal divisi Direksi; kolom `scope` dibuang (NOTICE jumlahnya).
- Direksi dan akun layanan kembali `division_id = NULL`; trigger dan fungsi dibuang; constraint lama dipasang lagi.
- Divisi Direksi, task, jadwal, dan papannya tidak dihapus. Kolom `is_direksi` dibuang, jadi divisi itu menjadi divisi biasa bernama "Direksi" (NOTICE: jumlah task, jadwal, kartu). Kode revisi 72 membacanya seperti divisi lain.
- Uji `TestTurunNaik000042` (naik, turun, naik di transaksi) dengan Direksi, akun layanan, jadwal "Seluruh divisi", dan task Direksi.

### Grants

Tidak ada tabel baru. Kolom baru mendapat hak dari hak tabel yang sudah ada. Daftar DELETE tetap enam belas tabel. Trigger berjalan dengan hak pemilik fungsi (migrator), jadi app tidak butuh hak tambahan. `10-grants.sql` tetap dijalankan sesudah migrasi seperti biasa (`rilis.sh`).

## 5. Data produksi

Migrasi tidak menghapus atau memindah task, jadwal, papan, atau isi Hub. Yang berubah hanya divisi akun Direksi dan cocom, dan siapa yang boleh apa.

- **Task lama buatan Direksi** (dibuat di divisi pilihan, PIC Staf atau Manajer divisi itu): tetap di divisi itu dan tetap task biasa, tanpa label "Dari Direksi". Direksi kehilangan hak ubah dan hak pembuat (hak pembuat hanya untuk anggota divisi task, revisi 63 jawaban 4); Manajer divisi itu dan Admin tetap bisa. Q3 mendaftar yang belum Completed supaya Direksi bisa menutup atau menyerahkannya sebelum rilis.
- **Jadwal lama buatan Direksi**: tetap jadwal divisi tempatnya dibuat (`scope = 'divisi'`). Sesudah rilis Direksi hanya melihatnya; Manajer divisi itu dan Admin yang mengubah. Q4 mendaftarnya. Bila ada yang sebenarnya untuk semua divisi, Direksi membuat ulang sebagai "Seluruh divisi" dan Manajer divisi menghapus salinan lama.
- **Hub NVM dan papan di dalamnya**: tidak disentuh. Sesudah rilis hanya Admin yang membukanya. Direksi kehilangan akses ke papan yang mereka buat di Hub; Q5 mendaftar papan dan kartu Hub buatan Direksi supaya Admin memindahkannya ke Papan Direksi bila masih dipakai.
- **Papan divisi lain yang diubah Direksi**: tetap milik divisinya.
- **Izin akses dan pinjaman**: Direksi tidak pernah meminta izin (dulu melihat semua). Persetujuan cadangan yang sudah diputus Direksi tetap sah. Permintaan menunggu yang hanya bisa diputus Direksi (divisi tanpa Manajer, Q6) dialihkan ke penyetuju cadangan baru (c7).
- **Notifikasi lama**: tidak berubah. Notifikasi task yang tidak lagi terlihat tampil "Task divisi lain" seperti revisi 68. Untuk Direksi itu hanya Aktivitas dan Whiteboard, yang memang tidak punya notifikasi task.
- **Audit**: tidak diubah. Audit perubahan divisi Direksi dan cocom oleh migrasi ditulis dengan pelaku "Sistem" (`user_updated`, nilai lama NULL, nilai baru divisi).

## 6. Interaksi dengan revisi 68

- **Permintaan akses ke divisi Direksi**: tidak bisa (saran, pertanyaan a terkait). Timeline Direksi yang perlu dilihat semua divisi diterbitkan sebagai "Seluruh divisi"; task dan papan Direksi tidak dibuka lewat izin. Divisi Direksi tidak tampil di filter divisi milik non-Direksi, jadi tidak ada gembok yang mengundang permintaan.
- **Direksi meminta akses**: tidak. Task dan Timeline sudah terbuka; Aktivitas dan Whiteboard divisi lain memang tertutup untuk Direksi (keputusan 7 dan 8), jadi izin tidak boleh membukanya. `CanAskAccess` false untuk Direksi.
- **Penyetuju permintaan akses dan pinjaman**: Manajer manusia aktif divisi tujuan, seperti sekarang. Cadangan untuk divisi tanpa Manajer berpindah dari Direksi ke Admin manusia aktif (c7), karena Direksi tidak lagi melihat Aktivitas dan Whiteboard divisi lain dan tidak bisa menilai permintaan itu.
- **Pinjaman di task Direksi**: PIC task Manajer divisi lain tidak lewat `pic_borrows` (keputusan 6). PIC sub task di task Direksi mengikuti aturan pinjaman revisi 68: Manajer PIC yang memasang Staf divisinya sebagai PIC sub task adalah penyetujunya sendiri, jadi langsung disetujui oleh kode yang sudah ada (pelaku termasuk penyetuju). Staf divisi lain tetap butuh persetujuan Manajernya.
- **Kartu**: kartu task Direksi di papan Manajer memakai gaya Direksi, bukan pink, walau secara data PIC-nya lintas divisi. Satu kartu tidak pernah punya dua gaya: `from_direksi` mengalahkan `borrowed`.
- **Panggil**: Direksi berdivisi, jadi daftar orang divisi Direksi bisa dipanggil sesama Direksi. Direksi tetap memilih divisi mana pun seperti sekarang (c8). Anggota divisi lain tidak bisa memanggil Direksi, karena Panggil selalu ke divisi sendiri.
- **Permintaan task revisi 64** (cek, hapus): permintaan PIC di task Direksi ke pembuatnya (Direksi). Cadangan divisi tanpa Manajer dan SPV: Admin (c7).

## 7. Realtime

- `/tasks/ws`: koneksi Direksi menerima event task semua divisi (`SeesAllKind(task)`). Event yang membuat task tidak lagi terlihat tetap `task_gone`.
- `/whiteboard/ws`: `join` lewat aturan lihat papan baru. Saat migrasi naik dan server baru menyala, koneksi lama putus karena server berganti; Direksi yang membuka Hub mendapat `no_access` saat menyambung ulang lalu dialihkan ke Papan Direksi.
- Mengubah peran ke atau dari Direksi menutup koneksi akun itu (sudah ada sejak O4 untuk perubahan peran dan divisi).
- Jadwal "Seluruh divisi" tidak punya realtime (Timeline memang tanpa WS); muncul saat halaman dimuat ulang.

## 8. UI per peran

Mengikuti Standar UI `CLAUDE.md` dan revisi 65 (`docs/mobile.md`): state memuat, kosong, galat; tap target 44 px; isian 16 px di ponsel; dialog berisi form jadi lembar dari bawah di bawah 768 px; tanpa gulir horizontal 320 sampai 1280 px.

### Navigasi

| Peran | Desktop | Bar bawah ponsel | Lainnya (ponsel) |
|---|---|---|---|
| Admin | Timeline, Task, Aktivitas, Arsip, Whiteboard, Pengguna, Pengaturan, Audit Log, Status | Timeline, Task, Aktivitas, Whiteboard, Lainnya | Arsip, Pengguna, Pengaturan, Audit Log, Status, Profil |
| Direksi | Timeline, Task, Arsip, Whiteboard, Pengguna, Pengaturan, Audit Log | Timeline, Task, Arsip, Whiteboard, Lainnya (Arsip mengisi tempat Aktivitas) | Pengguna, Pengaturan, Audit Log, Profil |
| Manajer, SPV, Staf | tetap | tetap | tetap |
| cocom | tetap tanpa Status (c6) | tetap | tetap |

Router menolak `/aktivitas` untuk Direksi dan `/status` untuk selain Admin dengan halaman 404 aplikasi, sama seperti `hideFromOthers` sekarang. Server tetap 403; UI hanya mengikuti.

### Timeline

- Direksi: pemilih divisi berisi "Direksi" (bawaan) dan divisi aktif lain, tanpa "Semua divisi". Di divisi lain ada baris keterangan "Kamu melihat Timeline Marketing. Hanya anggota Marketing yang bisa mengubahnya." dan tombol Buat kartu tidak tampil.
- Form jadwal Direksi (hanya launching dan produksi): kelompok pilihan "Tampil di" dengan dua radio, "Direksi saja" (bawaan) dan "Seluruh divisi", plus keterangan "Jadwal ini tampil di Timeline setiap divisi.". Kehadiran tidak punya pilihan ini.
- Jadwal "Seluruh divisi" di timeline divisi mana pun: label teks "Dari Direksi" di kartu dan di popover hari, gaya kuning yang sama dengan kartu task Direksi, tombol Ubah dan Hapus hanya bila `can_edit`.

### Task

- Direksi: filter bawaan "Task ke Manajer". Pilihan lain "Semua divisi" dan per divisi, hanya lihat, dengan baris keterangan seperti Timeline.
- Form task Direksi: pemilih PIC hanya Manajer, dikelompokkan per divisi, tanpa tanda "perlu persetujuan". Kosong: "Belum ada Manajer aktif.".
- Admin: form task punya pilihan divisi (wajib), PIC dari divisi itu, dan PIC divisi lain lewat pinjaman revisi 68 (c9).
- Kartu task Direksi di papan Manajer: latar dan border kuning, label "Dari Direksi" di baris atas, `aria-label` kartu ditambah "dari Direksi". Token baru (alasan: belum ada warna untuk "dari pimpinan", dan pink sudah berarti pinjaman):

  | Token | Terang | Gelap |
  |---|---|---|
  | `--color-direksi-bg` | `#fdf3c4` | `#26210d` |
  | `--color-direksi-line` | `#8a6a00` | `#c9a227` |
  | `--color-direksi-ink` (label) | `#6b4f00` | `#f0d77a` |

  Kontras dihitung dengan `contrast-check.py` antislop: ink di latar kuning 15,27:1 (terang) dan 13,45:1 (gelap); ink-muted 5,74:1 dan 5,01:1; label 6,85:1 dan 11,26:1; border terhadap surface 5,07:1 dan 7,93:1 (syarat non-teks 3:1). Latar terhadap surface hanya 1,12:1 dan 1,19:1, dan latar kuning terhadap pink 1,04:1, jadi label teks wajib ada dan latar bukan satu-satunya pembeda.
- Saklar di papan Manajer: "Dari Direksi" (bawaan menyala) di samping "Dipinjam tim lain".

### Whiteboard

- Direksi: `/whiteboard` langsung ke Papan Direksi. Breadcrumb mulai dari Papan Direksi. Tanpa pemilih "Papan divisi lain".
- Admin: Hub seperti Direksi dulu, termasuk ganti nama Hub.

### Pengguna

- Memberi peran Direksi: pilihan divisi disembunyikan dan diganti teks "Akun Direksi masuk divisi Direksi.". Mencabut peran Direksi: pilihan divisi wajib dan tidak menawarkan divisi Direksi.
- Akun layanan: pilihan divisi dikunci ke Commerce dengan teks "Akun AI tercatat di Commerce." (c10).

## 9. Rencana tahap

Commit per tahap, rilis sekali sesudah D6, karena D1 tanpa D2 sampai D4 akan mencabut hak Direksi tanpa memberi penggantinya. Uji per tahap: `pra-deploy.sh` (SKIP dihitung gagal), `check.sh` tanpa warning, test Go baru, satu E2E `scripts/e2e/uji-r73-dN.mjs` di 1280 dan 360 px (ponsel 320, 390, 412 untuk tahap dengan UI baru), dan regresi yang disebut. Tidak ada uji yang memanggil layanan berbayar: Web Push lewat layanan tiruan (`sw-push.mjs`, `PUSH_TEST_HOSTS`), Google Drive tidak disentuh (status ekspor diuji lewat respons tanpa memanggil Drive).

| Tahap | Isi | Uji khusus | Gerbang |
|---|---|---|---|
| D1 Fondasi | Migrasi 000042, trigger, `access` per jenis (`SeesAllKind`, `IsDireksi`, `CanModify`, `CanLead`, `ReadOnly`, `CanSeeHub`, `CanSeeStatus`, `CanAskAccess`), `taskRole` dan `Actor.On`, `jadikan-direksi`, `account` (divisi saat ganti peran), pemeriksaan semua query "Manajer divisi" agar menyaring akun layanan, `deploy/sql/laporan-direksi-r73.sql`. | Test tabel `access` semua peran dan jenis; `TestTurunNaik000042`; test trigger (Direksi di divisi lain ditolak, Staf di divisi Direksi ditolak); test akun ganti peran ke dan dari Direksi; `TestLaporanDireksiR73` menjalankan query bagian 11. | pra-deploy, check.sh |
| D2 Admin penuh | Tulis Admin di task (pilih divisi), Timeline, Whiteboard dan Hub; Status dan status Drive hanya Admin; penyetuju cadangan Admin (akses, pinjaman, permintaan task). | Test service per modul: Admin membuat, mengubah, memindah, menghapus task divisi mana pun; Admin bukan calon PIC; audit setiap aksi. Test API Status 403 untuk Direksi dan cocom. E2E Admin di 1280 dan 360. Regresi `uji-r68-audit`, `uji-r64-n1`, `uji-r64-n3` (push tiruan). | pra-deploy, check.sh, E2E |
| D3 Direksi di Task dan Aktivitas | Task Direksi (PIC hanya Manajer, tanpa pinjaman, `from_direksi`, filter "Task ke Manajer"), hanya lihat di task divisi lain, Arsip; Aktivitas 403 di semua jalur termasuk ekspor dan lampiran; kartu kuning dan saklar; navigasi dan bar bawah Direksi. | Test service: PIC selain Manajer 400; Manajer PIC menerima `pic_task`, aturan Staf di task itu; Direksi 403 mengubah task divisi lain; `/activities*` 403 untuk Direksi lewat URL langsung. Kontras kartu kuning di kedua tema. E2E Direksi, Manajer PIC, Staf divisi Manajer (pertanyaan b). Regresi uji13 `createtask`, `centang`, `completed`, `uji-r68-p4`. | pra-deploy, check.sh, E2E |
| D4 Timeline Direksi | `scope`, form "Tampil di", jadwal "Seluruh divisi" di setiap divisi dengan label, Direksi melihat divisi lain satu per tampilan, tanpa "Semua divisi". | Test service: `scope = 'semua'` di luar divisi Direksi ditolak, kehadiran ditolak, hanya Direksi (dan Admin, c3) mengubahnya, jadwal muncul di jawaban setiap divisi, `division=all` 400 untuk Direksi. E2E di 320, 360, 390, 412, 1280. Regresi uji13 `timeline`, `uji-r63-o3`. | pra-deploy, check.sh, E2E |
| D5 Whiteboard | Papan Direksi, Direksi tanpa Hub dan papan divisi lain (REST, berkas, pencarian, Pindahkan, template, Tempat sampah, WS), pengalihan `/whiteboard`, Admin mengubah Hub. | Test: Direksi 404 atau `no_access` di setiap jalur ke Hub dan papan Marketing, termasuk berkas lewat id langsung dan WS `join`; Admin menulis di Hub. E2E Direksi dan Admin. Regresi uji13 `wb1` sampai `wb5`, `uji-r68-p5`, `uji-r63-o4`, `uji-kursor`, `uji-kunci`. | pra-deploy, check.sh, E2E |
| D6 Gerbang akhir | Worktree bersih; audit keamanan per peran (pola `uji-r68-audit`: Direksi mencoba Aktivitas, Hub, papan divisi lain, Status, ubah task dan jadwal divisi lain lewat API, WS, pencarian, ekspor; cocom mencoba menulis; Admin mencoba menjadi PIC); perf A/B papan Task, Timeline, Whiteboard terhadap commit produksi (paling lambat +10 persen); latihan migrasi dengan salinan produksi (`latihan-migrasi.sh`); query bagian 11 di produksi; daftar periksa rilis di runbook bagian 10 termasuk langkah kembali darurat. | Gerbang penuh; uji13 semua mode oleh Rifky. | Semua 0 gagal |

Catatan kembali darurat: image `:sebelum` (revisi 72) tidak bisa jalan di skema 42 tanpa migrate down, karena kodenya menganggap Direksi dan akun layanan tanpa divisi (mis. `jadikan-direksi`, form akun, `HasDivision`) dan CHECK baru menolak menyimpan akun layanan tanpa divisi. Runbook revisi 73 karena itu butuh langkah migrate down 1 sebelum kembali ke image lama, berbeda dari revisi 69. Ini diuji di D6 dengan salinan produksi.

## 10. Pertanyaan untuk Rifky

Setiap pertanyaan diberi saran. Sampai dijawab, rancangan memakai saran itu.

a. **Jadwal "Direksi saja" untuk Manajer, SPV, Staf.** Saran: sama sekali tidak terlihat. Yang perlu diketahui divisi lain diterbitkan "Seluruh divisi"; membuka sebagian akan menimbulkan pertanyaan berikutnya (Staf boleh? lewat izin?). Konsekuensinya divisi Direksi tidak bisa jadi tujuan permintaan akses.

b. **Task dari Direksi di divisi Manajer.**
   - Siapa yang melihat: saran hanya PIC (Manajer) dan orang yang ia libatkan sebagai PIC sub task. Anggota lain divisi Manajer tidak melihatnya, karena task itu milik divisi Direksi dan revisi 68 membatasi task ke divisinya dan orang terkait.
   - Siapa yang memindah status: saran PIC (Manajer) memindah Requested sampai Ready dengan aturan Staf, PIC sub task mencentang sub task-nya, dan Ready ke Completed disetujui Direksi (pemimpin divisi task, termasuk pembuat) atau Admin. Manajer PIC tidak menyetujui task-nya sendiri.

c. **Temuan dari kode:**
   1. **Arsip untuk Direksi.** Keputusan tidak menyebut Arsip. Saran: semua divisi, hanya lihat, sama dengan Task.
   2. **Admin di Aktivitas.** Keputusan 1 menyebut melihat. Saran: Admin melihat dan mengekspor semua divisi, juga mengubah isian orang lain seperti pemimpin divisi, diaudit, supaya "semua hal" konsisten. Admin tetap tanpa baris Aktivitas sendiri.
   3. **Jadwal "Seluruh divisi" oleh Admin.** Keputusan 5 "hanya Direksi" bertabrakan dengan keputusan 1 "Admin semua hal". Saran: Admin juga boleh, diaudit.
   4. **cocom dan Hub.** Keputusan 8 "Hub hanya Admin" bertabrakan dengan keputusan 9 "aturan revisi 68 cocom tidak berubah" (cocom melihat Hub, jawaban a revisi 68). Saran: cocom tetap melihat Hub, hanya baca. Gugur 2026-12-16: keputusan 9 diubah, cocom tidak membuka Hub.
   5. **Audit log Direksi.** Saran: Direksi tetap melihat seluruh audit log kecuali kategori Aktivitas, supaya keputusan 7 tidak bisa diakali lewat nilai lama dan baru di audit.
   6. **Status untuk cocom.** Sekarang cocom melihat Status (revisi 60). Saran: hanya Admin manusia, sesuai keputusan 3; cocom tidak butuh Status untuk rekap.
   7. **Penyetuju cadangan.** Divisi tanpa Manajer aktif sekarang dialihkan ke Direksi (izin akses, pinjaman, permintaan task revisi 64). Saran: Admin manusia aktif, karena Direksi tidak lagi melihat Aktivitas dan Whiteboard divisi lain.
   8. **Panggil oleh Direksi.** Saran: tetap memilih divisi mana pun, termasuk divisi Direksi. Panggil hanya notifikasi, tidak membuka data divisi itu.
   9. **PIC lintas divisi di task buatan Admin.** Saran: lewat pinjaman revisi 68 seperti pembuat lain; pengecualian tanpa persetujuan hanya untuk Direksi (keputusan 6).
   10. **cocom di Commerce.** Commerce dikenali dari nama. Saran: migrasi gagal dengan pesan jelas bila Commerce tidak ada atau terhapus (Q2), bukan membuat divisi baru. Form akun layanan mengunci divisinya ke Commerce.
   11. **Divisi Direksi di Pengaturan.** Saran: tidak bisa dinonaktifkan atau dihapus; namanya boleh diganti Direksi dan Admin; tidak muncul sebagai pilihan divisi untuk akun non-Direksi; label khusus divisi Direksi boleh dibuat seperti divisi lain.
   12. **Kehadiran Direksi.** Direksi sekarang berdivisi, jadi bisa punya kartu Kehadiran di Timeline Direksi. Saran: boleh, diisi sesama Direksi atau Admin; tidak tampil di divisi lain.
   13. **Important Notes Direksi.** Keputusan hanya menyebut jadwal. Saran: Important Notes Direksi hanya di divisi Direksi, tanpa pilihan "Seluruh divisi" di tahap ini.
   14. **Kembali darurat.** Bagian 9: rilis ini butuh migrate down untuk kembali ke image lama. Saran: setuju, dan latihan turun-naik dengan salinan produksi jadi syarat gerbang D6.

## 11. Query hanya baca untuk produksi sebelum rilis

Ditulis sebagai `deploy/sql/laporan-direksi-r73.sql` di D1 (dijalankan test `TestLaporanDireksiR73`), dijalankan Rifky di VM seperti `laporan-akses-r68.sql`. Hanya `SELECT`.

- Q1. Divisi bernama "Direksi" (beda huruf besar kecil) yang belum dihapus: harus kosong, atau diganti nama dulu.
- Q2. Divisi Commerce: harus tepat satu, aktif, belum dihapus.
- Q3. Task belum Completed yang dibuat akun Direksi: id, judul, divisi, status, PIC.
- Q4. Jadwal Timeline (launching dan produksi, belum dihapus, tanggal akhir hari ini atau sesudahnya) yang dibuat akun Direksi: id, judul, divisi, tanggal.
- Q5. Papan dan kartu di Hub NVM (papan bersama dan kartu langsung di Hub) yang dibuat atau terakhir diubah akun Direksi.
- Q6. Permintaan akses dan pinjaman yang masih menunggu di divisi tanpa Manajer manusia aktif (yang sekarang hanya bisa diputus Direksi).
- Q7. Akun Direksi dan akun layanan: jumlah, aktif, divisi sekarang (harus NULL sebelum rilis).
- Q8. Manajer per divisi, dipisah: `manajer_manusia` (yang dihitung query "Manajer divisi") dan `akun_layanan` (berperan `manager` tetapi tidak pernah diperlakukan sebagai Manajer). Divisi dengan `manajer_manusia` 0 dilayani Admin sebagai penyetuju cadangan.

## Riwayat keputusan

- 2026-12-16: P0 ditulis dari keputusan Rifky di revisi 73. Menunggu jawaban bagian 10.
- 2026-12-16, sesudah commit revisi 73 dan sebelum rilis: Rifky mengubah keputusan 9. cocom hanya melihat Commerce, divisi lain lewat permintaan akses; akun layanan tidak pernah diperlakukan sebagai Manajer walau perannya `manager` (laporan Q8 produksi: Commerce `manajer` 1, `termasuk_akun_ai` 2). Jawaban c4 gugur.
- 2026-12-16: Rifky menjawab bagian 10: a, b, dan c1 sampai c14 ikut saran. Tambahan c14: runbook bagian 10 memuat langkah kembali darurat lengkap (migrate down 000042 hanya dengan persetujuan Rifky saat itu, image `:sebelum`, cek sesudahnya, restore backup pra-rilis sebagai cadangan terakhir), dilatih di D6 dengan salinan produksi. D1 sampai D6 dikerjakan sekaligus.

## Riwayat kemajuan

Dicatat per tahap supaya kerja bisa dilanjutkan kalau sesi putus. Uji backend dijalankan pada `nvm_internal_test` (migrasi naik sampai 42 otomatis oleh skrip uji, sama dengan job CI `pra-deploy`).

- 2026-12-16, D1 Fondasi selesai. Migrasi 000042 (up dan down), trigger `users_direksi_division`, CHECK `users_division_by_role` baru, `timeline_events.scope`. Paket `access` per jenis (`SeesAll(s, k)`, `SeesEverything`, `IsDireksi`, `NoAktivitas`, `CanModify`, `CanLead`, `ReadOnly` hanya akun layanan, `CanSeeStatus` hanya Admin manusia, `CanAskAccess`, `CanApproveAccess`). `taskRole`: Admin jadi `RoleManager` tanpa divisi (memimpin semua), akun layanan `RoleAdmin` (hanya baca). `jadikan-direksi` memindah akun ke divisi Direksi. `account.resolveDivision` (Direksi ke divisi Direksi, akun layanan ke Commerce, divisi Direksi tidak bisa dipilih akun lain). Query cadangan penyetuju ke Admin. `deploy/sql/laporan-direksi-r73.sql` Q1 sampai Q8. Uji: `TestTurunNaik000042` (dua putaran turun-naik dan tujuh penolakan), `TestLaporanDireksiR73`, tabel `access`, test akun ganti peran. Hasil: semua paket backend lolos.
- 2026-12-16, D2 Admin penuh (backend) selesai. Admin menulis task (wajib pilih divisi), Timeline, Whiteboard, Hub; Status dan status Drive hanya Admin manusia (`requireStatus`); Aktivitas diblok untuk Direksi di depan semua rute (`noDireksiAktivitas`); audit log Direksi tanpa kategori Aktivitas (`Filter.Exclude`); penyetuju cadangan Admin untuk akses, pinjaman, dan permintaan task. Test lama yang memakai Admin sebagai pembaca saja dipindah ke akun layanan; test baru `TestAdminMenulisTask`, `TestTaskDireksi`, `TestTimelineDireksi`, `TestAksesR73PerPeran` (API: Aktivitas, Status, Hub, papan Marketing, ubah task divisi lain, task Direksi hanya terlihat PIC, permintaan akses, audit log). Field `from_direksi` di papan, Arsip, daftar, dan detail task. Hasil: `gotest ./...` semua lolos, `check.sh` lolos.
- 2026-12-16, D2 sampai D5 UI, kode selesai, uji E2E belum. `/api/auth/me` membawa `sees_all_kinds`, `can_see_status`, `can_see_aktivitas`; router dan menu memakai flag itu (Status hanya Admin manusia, Aktivitas tertutup untuk Direksi, Arsip naik ke bar bawah ponsel Direksi). Pilihan divisi di papan, Arsip, Timeline, dan Aktivitas lewat `choosableDivisions` (divisi Direksi hanya untuk Direksi dan yang melihat semua). Form task: task Direksi hanya ke Manajer tanpa persetujuan. Kartu "Dari Direksi" kuning (token `--color-direksi-*`, terang dan gelap) dengan saklar sembunyikan di papan. Banner hanya baca untuk divisi lain. Timeline: "Tampil di" (Direksi saja atau Seluruh divisi) untuk Direksi, label "Seluruh divisi" atau "Dari Direksi" di kalender, agenda, dan popover. Pengguna dan Pengaturan: divisi Direksi tidak bisa dipilih untuk akun lain, hanya bisa diganti nama. Whiteboard: tombol papan divisi lain hanya untuk yang bisa minta akses. Runbook bagian 10: daftar periksa rilis revisi 73 dan langkah kembali darurat (migrate down dengan persetujuan Rifky, `rilis.sh --kembali`, cek, restore dump pra-rilis), isinya dicocokkan dengan `000042_divisi_direksi.down.sql`. Hasil: `check.sh` lolos, `npm run test:unit` 122 lolos. Berhenti di sini: DB dev masih 41, uji E2E revisi 73 dan regresi `uji-r*` menunggu Rifky memigrasikannya ke 42.
- 2026-12-16, lanjutan sesudah DB dev 42. Judul papan divisi Direksi jadi "Papan Direksi" (`ListWbMissingHomes` dan `SyncWbHomeTitles`, "Papan " ditambah nama divisi). Celah ditemukan saat menyiapkan E2E: papan bawaan Manajer mengirim `division` divisinya sendiri sehingga task Direksi tidak tampil; filter divisi papan dan Arsip kini juga memuat task Direksi yang PIC task atau PIC sub task-nya di divisi itu (aturan lihat tetap berlaku). `TestAksesR73PerPeran` ditambah judul Papan Direksi dan papan Manajer PIC lawan Staf. E2E baru `scripts/e2e/uji-r73.mjs` (navigasi, form, kartu kuning, saklar, Timeline, Whiteboard; 1280 dan 360, terang dan gelap). Hasil: test httpapi dan whiteboard lolos, `check.sh` lolos. Berhenti: semua sesi `scripts/e2e/.auth` kedaluwarsa (401), menunggu Rifky login ulang dengan DEV_* asli.
- 2026-12-16, D6 sebagian. Gerbang dari worktree bersih (HEAD ed40df0 ditambah perubahan revisi 73, tanpa CLAUDE.md dan uji-verify.sh): `pra-deploy` PASS 368, FAIL 0, SKIP 0 di skema 42; `check.sh` lolos. E2E di 8082/5175: `uji-r73` 99 lolos; regresi semua `uji-r*` (kecuali push tiruan), `uji-lebar` 326 (360, 768, 1024, 1280), `uji-kursor` 200, `uji-kunci` 48. Skrip lama yang menguji aturan yang berubah disesuaikan: r60 dan o1 (Status hanya Admin manusia, Direksi di divisi Direksi), o2, o3, o4, r68-audit, r68-p4, r68-p5 (pemimpin semua divisi dan pemegang Hub kini Admin), o5 (akun AI di Commerce), r72 (pihak hanya baca kini Direksi di task divisi lain); hasil ulang: r60 34, o1 57, o2 50, o3 47, o4 58, o5 66, ajakan 94, csp 41, r68-audit 144, r68-p4 40, r68-p5 45, r72 68, semua tanpa gagal. Audit keamanan Direksi ditambah ke `TestAksesR73PerPeran`: berkas papan Marketing lewat id langsung 404, WS join papan Marketing dan Hub `no_access`, pencarian Whiteboard tanpa papan Marketing, berkas Aktivitas 403 (API, ekspor, Status, dan Aktivitas sudah di D2). `latihan-migrasi.sh` disesuaikan untuk sisa turun 000042 yang disengaja, logikanya diuji dengan snapshot buatan. Sisa: `uji-r64-n3` dan `uji-r69-panggil` (push tiruan, butuh 8080 mati) dan `latihan-migrasi.sh` (Rifky, SSH).
- 2026-12-16, D6 uji push tiruan dengan backend 8080 mati dan 8082 memakai `PUSH_TEST_HOSTS`: `uji-r64-n3` 83 lolos, `uji-r69-panggil` 91 lolos. Gerbang kode D6 selesai; sisa `./scripts/latihan-migrasi.sh` oleh Rifky sebelum rilis (runbook bagian 10, daftar periksa rilis revisi 73).
- 2026-12-16, perubahan keputusan 9 (cocom hanya Commerce). `access.SeesAll`, `SeesEverything`, dan `CanSeeHub` tidak lagi memberi akun layanan semua divisi; `CanAskAccess` memasukkan akun layanan, dan `serviceReadOnly` meloloskan buat dan batal permintaan akses (setuju, tolak, cabut tetap ditolak di service). Ekspor Aktivitas akun layanan hanya divisinya. Semua query "Manajer divisi" sudah menyaring `NOT is_service` sejak D1 (penyetuju akses dan pinjaman, penerima Ready dan pengingat, penanggap permintaan task, daftar Panggil, calon PIC); `taskViewer` dan `/tasks/ws` tidak memberi akun layanan hak pemimpin PIC pinjaman. Laporan Q8 kini memisahkan Manajer manusia dari akun layanan. Test baru `TestAksesR73CocomHanyaDivisinya`; test lama yang mengharapkan cocom melihat semua disesuaikan (`akses_p1`, `p2`, `p3`, `akses_r73`, tabel `access`). E2E `uji-r68-audit` (cocom tanpa izin ditolak di papan, Whiteboard, Hub, Aktivitas, ekspor, Timeline, task, dan Arsip; meminta dan membatalkan izin; bukan PIC task Direksi, bukan penyetuju, tidak di daftar Panggil) dan `uji-r60` (kursor cocom di papan Marketing lewat izin Whiteboard yang disetujui Manajer). Hasil: `gotest ./...` lolos, `pra-deploy` PASS 369, FAIL 0, SKIP 0, `check.sh` lolos, `uji-r73` 99, `uji-r68-audit` 158, `uji-r63-o5` 66, `uji-r60` 37, semua tanpa gagal.

# Revisi 78: Sekretaris dan beberapa divisi direksi (P0, 2026-12-21)

Revisi 77 sudah di-commit (9013233) tetapi belum dirilis; keduanya dirilis bersama. Migrasi baru mulai 000045. Bagian ini mengubah bagian 2 sampai 11 di atas; yang tidak disebut di sini tetap seperti revisi 73.

## R78-1. Keputusan Rifky (ringkas)

1. Divisi "Direksi" diganti nama menjadi "Creative Marketing" (papannya "Papan Creative Marketing" lewat aturan judul revisi 73). Isinya Direksi dan Sekretaris.
2. Divisi direksi (`is_direksi`) boleh lebih dari satu. Direksi dan Admin menambah divisi direksi di Pengaturan, bagian "Divisi direksi" tepat di bawah "Dashboard divisi". Trigger revisi 73: Direksi dan Sekretaris wajib di salah satu divisi direksi.
3. Setiap divisi direksi punya daftar divisi biasa yang boleh dilihatnya, diatur Admin dan Direksi divisi direksi itu (Sekretaris tidak). Divisi direksi baru mulai kosong. Creative Marketing diisi semua divisi biasa yang aktif saat migrasi; divisi baru sesudahnya tidak otomatis masuk.
4. Aturan lihat Direksi revisi 73 (Task, Arsip, Timeline, filter, kartu "Dari ...", pilihan PIC Manajer) dibatasi ke daftar itu. Divisi di luar daftar diperlakukan seperti divisi lain bagi peran biasa (minta akses revisi 68).
5. Divisi direksi melihat isi divisi direksi lain (Task, Timeline, Arsip, Whiteboard), hanya lihat, untuk sementara.
6. Peran baru Sekretaris: hak sama dengan Direksi, kecuali tidak mengubah, menonaktifkan, menghapus, atau mengganti peran akun Direksi, dan tidak mengatur daftar lihat (poin 3). Sekretaris dibuat dan dikelola hanya oleh Direksi dan Admin. Sekretaris mengelola Manajer, SPV, dan Staf, tidak mengelola Admin maupun Sekretaris lain.
7. Task dari Direksi atau Sekretaris: PIC hanya Manajer dari divisi di daftar divisi direksi pembuatnya, tanpa pinjaman. Label kartu kuning menjadi "Dari <nama pembuat> (<peran>)", juga untuk task lama. Ready ke Completed disetujui Direksi, Sekretaris, atau Admin.
8. Jadwal "Seluruh divisi" dari sebuah divisi direksi hanya dikirim ke divisi di daftarnya. "Direksi saja" hanya untuk divisi direksi itu.
9. Whiteboard: setiap divisi direksi punya papannya sendiri; Hub tetap hanya Admin.
10. Tautan Dashboard revisi 77 berlaku untuk setiap divisi direksi, diatur Direksi dan Sekretaris divisi itu serta Admin.
11. Menghapus divisi direksi mengikuti revisi 66 (kosongkan, nonaktifkan, hapus), dengan syarat minimal satu divisi direksi aktif tetap ada.
12. cocom dan aturan akun layanan tidak berubah.

### Keputusan yang tidak tercakup (pilihan paling aman, disetujui Rifky 2026-12-21)

Keputusan e1 sampai e10 disetujui Rifky 2026-12-21.

- e1. Sekretaris tidak mengelola akun AI. Poin 6 hanya menyebut Manajer, SPV, dan Staf.
- e2. Membuat, mengganti nama, menonaktifkan, dan menghapus divisi direksi hanya Admin dan Direksi (poin 2 menyebut keduanya). Sekretaris dan Manajer tidak; sebelumnya Manajer masih bisa mengganti nama divisi Direksi lewat Pengaturan.
- e3. Direksi dan Admin menempatkan akun Direksi atau Sekretaris di divisi direksi mana pun, supaya divisi direksi baru bisa diisi. Sekretaris tidak memberi peran Direksi atau Sekretaris, jadi tidak menempatkannya.
- e4. Direksi dan Sekretaris boleh minta akses (revisi 68) ke divisi biasa di luar daftar untuk Task, Arsip, dan Timeline. Aktivitas dan Whiteboard divisi biasa tetap tertutup seperti revisi 73, jadi tidak bisa diminta. Penyetujunya Manajer divisi tujuan, cadangan Admin. Divisi direksi tetap bukan tujuan permintaan akses.
- e5. Panggil: Direksi dan Sekretaris memilih divisinya sendiri atau divisi di daftarnya (revisi 73 c8 "divisi mana pun" ikut dibatasi poin 4). Admin semua divisi.
- e6. Label jadwal "Seluruh divisi" di Timeline divisi lain menjadi "Dari <nama divisi direksi>" (contoh "Dari Creative Marketing"), karena divisi direksi bisa lebih dari satu. Di Timeline divisi direksinya sendiri tetap "Seluruh divisi".
- e7. Audit log Direksi dan Sekretaris dibatasi seperti Manajer, tetapi untuk divisinya, divisi di daftarnya, dan divisi direksi lain; kategori Aktivitas tetap tidak terlihat. Tanpa batas ini judul task divisi di luar daftar bocor lewat audit log.
- e8. Turun 000045 (kembali darurat): Sekretaris menjadi Direksi nonaktif dengan sesi dicabut, dicatat di `org_migration_backup` supaya naik ulang memulihkannya. Turun ditolak bila ada lebih dari satu divisi direksi atau divisi direksi nonaktif; daftar lihat dibuang dan naik ulang mengisinya lagi dari semua divisi biasa aktif.
- e9. Akun Direksi atau Sekretaris yang dikirim dengan divisi biasa ditolak (400 di `division_id`), tidak lagi dipindah diam-diam ke divisi direksi seperti revisi 73, karena sekarang ada lebih dari satu divisi direksi. Tanpa divisi, akun ikut satu-satunya divisi direksi aktif; bila ada beberapa, pilihan divisi wajib.
- e10. Permintaan akses ke divisi yang sudah ada di daftar lihat ditolak (400, "Divisi itu sudah ada di daftar lihat divisi direksimu."), supaya tidak ada izin ganda yang membingungkan saat daftar diubah.

## R78-2. Matriks per peran yang berubah

Baris akun Direksi dan Admin di tabel ini diganti revisi 79 (Admin mengelola semua akun), lihat bagian Revisi 79.

Lihat (L), ubah (U), minta akses (M). "Daftar" = divisi biasa di daftar divisi direksi pelaku. "Direksi lain" = divisi direksi lain yang belum dihapus.

| Data | Direksi | Sekretaris | Admin | Manajer, SPV, Staf | cocom |
|---|---|---|---|---|---|
| Task, Arsip divisi sendiri | L, U | L, U | L, U | tetap | tetap |
| Task, Arsip, Timeline divisi di daftar | L | L | L, U | tetap | tetap |
| Task, Arsip, Timeline divisi biasa di luar daftar | M (Task, Arsip, Timeline) | M | L, U | tetap | tetap |
| Task, Arsip, Timeline, Whiteboard direksi lain | L | L | L, U | tidak, bukan tujuan akses | tidak |
| Whiteboard divisi biasa | tidak | tidak | L, U | tetap | tetap |
| Aktivitas | tidak | tidak | L, U | tetap | tetap |
| Hub NVM | tidak | tidak | L, U | tidak | tidak |
| Akun Direksi | kelola, beri peran | tidak | tidak | tidak | tidak |
| Akun Sekretaris | kelola, beri peran | tidak | kelola, beri peran | tidak | tidak |
| Akun Admin | kelola | tidak | tidak | tidak | tidak |
| Akun Manajer, SPV, Staf | kelola | kelola | kelola | tetap | tidak |
| Akun AI | kelola | tidak (e1) | kelola | tetap | tidak |
| Daftar lihat divisi direksinya | atur | lihat | atur (semua divisi direksi) | tidak | tidak |
| Divisi direksi (buat, nama, nonaktif, hapus) | ya (e2) | tidak | ya | tidak | tidak |
| Tautan Dashboard divisi direksinya | atur | atur | atur | tidak | tidak |
| Setujui Ready ke Completed task divisi direksinya | ya | ya | ya | tidak | tidak |
| Audit log | divisi sendiri, daftar, direksi lain, tanpa Aktivitas (e7) | sama | semua | tetap | tetap |

## R78-3. Model data dan migrasi 000045

Up (`000045_sekretaris_divisi_direksi.up.sql`):

1. CHECK `users_role_known` ditambah `sekretaris`.
2. `DROP INDEX divisions_one_direksi` dan `DROP CONSTRAINT divisions_direksi_active`: divisi direksi boleh banyak dan boleh dinonaktifkan atau dihapus lewat service (minimal satu aktif dijaga service dengan kunci baris semua divisi direksi).
3. Fungsi trigger `users_direksi_division` diganti: `role IN ('direksi','sekretaris')` setara dengan divisinya `is_direksi`.
4. Divisi direksi yang ada diganti nama menjadi "Creative Marketing" bila namanya masih "Direksi". Berhenti dengan pesan jelas bila nama "Creative Marketing" sudah dipakai divisi lain yang belum dihapus.
5. Tabel baru `direksi_views (direksi_id, division_id, created_by, created_at)`, kunci utama `(direksi_id, division_id)`, keduanya FK ke `divisions`. Isi awal: Creative Marketing melihat semua divisi biasa yang aktif dan belum dihapus. Bahwa `direksi_id` divisi direksi dan `division_id` divisi biasa dijaga service dan diperiksa laporan Q5.
6. Naik ulang sesudah turun memulihkan peran Sekretaris dan status aktifnya dari `org_migration_backup`.

Down: lihat e8. Grants: `direksi_views` masuk daftar DELETE di `deploy/sql/10-grants.sql` (daftar lihat bisa dikurangi).

## R78-4. Aturan di server

- `access.Subject` mendapat `Sees` (daftar divisi biasa divisi direksi pelaku) dan `Peers` (divisi direksi lain yang belum dihapus), dibaca di `GetSessionUser` setiap request, jadi perubahan daftar langsung berlaku. Hanya terisi untuk Direksi dan Sekretaris manusia.
- `SeesAll(s, k)` kini hanya Admin manusia. `CanSee` dan `VisibleDivisions` untuk Direksi dan Sekretaris: divisi sendiri; `Sees` untuk Task, Arsip, Timeline; `Peers` untuk Task, Arsip, Timeline, Whiteboard; izin akses yang berlaku. Karena semua query papan, Arsip, daftar task, detail task, berkas lampiran, WS task, Timeline, Whiteboard (REST, WS, berkas, pencarian, Tempat sampah) sudah memakai `VisibleDivisions` atau `CanSee`, pembatasannya ikut tanpa jalur baru.
- `IsDireksi` berarti Direksi atau Sekretaris manusia (Aktivitas tertutup, audit tanpa Aktivitas, task divisi direksi). `IsSekretaris` untuk pengecualian poin 6.
- Kelas akun Sekretaris: dikelola dan diberikan oleh Direksi dan Admin; mengelola dan memberi Manajer, SPV, Staf. `Keeper` tetap Direksi dan Admin.
- `CanLead`, `CanSeeAudit`, `CanManageLabel`, `CanEditDashboard`, grup rute `manage`, penerima notifikasi pemimpin (`manager`, `spv`, `direksi`, `sekretaris`): Sekretaris sama dengan Direksi.
- Task divisi direksi: PIC utama hanya Manajer manusia aktif yang divisinya ada di `direksi_views` divisi task; selain itu ditolak dengan pesan yang menyebut divisi. Daftar calon PIC di form mengikuti daftar dari server.
- Label kartu: server mengirim `from_direksi` (divisi task divisi direksi, dari kolom `is_direksi` per baris, bukan satu id) dan `from_label` "Dari <nama pembuat> (<peran>)" dari `requested_by` sekarang.
- Timeline `ListTimelineEvents`: jadwal `semua` tampil di divisi X hanya bila X ada di daftar divisi direksi penerbitnya. Admin tanpa filter tetap melihat semua.
- Daftar lihat: `GET /api/direksi-divisions` (Admin semua divisi direksi; Direksi dan Sekretaris divisinya, untuk Sekretaris hanya baca), `POST /api/direksi-divisions` (buat divisi direksi, Admin dan Direksi), `PUT /api/direksi-divisions/:id/views` (Admin, Direksi divisi itu). Audit `direksi_division_created` dan `direksi_views_changed` dengan daftar lama dan baru.
- Realtime: koneksi WS task menyimpan Subject saat dibuka. Perubahan daftar lihat memperbarui `Sees` semua koneksi anggota divisi direksi itu lalu mengirim `access_changed`, sama dengan pola izin revisi 68.
- Audit log (e7): `scope_divisions` berupa array; Direksi dan Sekretaris memakai divisi sendiri, `Sees`, dan `Peers`.

## R78-5. Data produksi

- Akun Direksi lama tetap Direksi, divisinya tetap (berganti nama menjadi Creative Marketing). Task, jadwal, papan, dan tautan Dashboard divisi itu tetap di baris yang sama. Judul Papan Direksi menjadi "Papan Creative Marketing" lewat `SyncWbHomeTitles`.
- Creative Marketing melihat semua divisi biasa yang aktif saat migrasi, jadi pada hari rilis Direksi melihat apa yang dilihatnya sekarang, kecuali divisi nonaktif (yang memang tidak punya task berjalan).
- Task lama dari Direksi memakai label baru otomatis karena dihitung saat dibaca.

## R78-6. UI per peran

- Pengaturan, bagian "Divisi direksi" di bawah "Dashboard divisi": daftar divisi direksi dengan jumlah anggota; tombol "Tambah divisi direksi" (Admin, Direksi); per divisi direksi daftar centang divisi biasa aktif yang boleh dilihat dengan tombol "Simpan daftar" (Admin, Direksi divisi itu). Sekretaris melihat daftar divisinya tanpa centang aktif dan dengan keterangan siapa yang bisa mengubahnya. State memuat, kosong ("Belum ada divisi yang boleh dilihat"), galat dekat tombol. Ponsel: satu kolom, centang 44 px.
- Pengguna: peran Sekretaris di pilihan (Direksi dan Admin). Peran Direksi dan Sekretaris memilih divisi direksi (pilihan hanya divisi direksi aktif); peran biasa tidak melihat divisi direksi.
- Kartu task: "Dari Budi (Direksi)" kuning, saklar papan berlabel "Dari divisi direksi".
- Timeline: label e6. Pilihan "Direksi saja" dan "Seluruh divisi" tetap; keterangannya menyebut nama divisi direksi dan bahwa "Seluruh divisi" hanya dikirim ke divisi di daftarnya.
- Pemilih divisi (papan, Arsip, Timeline): divisi di luar daftar tetap tampil dan membuka popup minta akses; divisi direksi lain tampil untuk Direksi dan Sekretaris. Pemilih "Papan divisi lain" di Whiteboard untuk Direksi dan Sekretaris hanya berisi papan divisi direksi lain (`/whiteboard/homes` menyaringnya di server).
- Navigasi ponsel dan desktop Sekretaris sama dengan Direksi.

## R78-7. Tahap

- F1 Fondasi: migrasi 000045 up dan down, test turun-naik, `access` (Sekretaris, `Sees`, `Peers`), sesi, laporan `deploy/sql/laporan-r78.sql`, grants.
- F2 Server: akun, divisi direksi dan daftar lihat (API dan audit), task (PIC, label, setuju), Timeline, Panggil, akses, audit log, realtime, `jadikan-direksi`.
- F3 UI: Pengaturan, Pengguna, kartu, Timeline, pemilih divisi.
- F4 Uji: Go (akses per peran dan divisi direksi kedua), E2E `uji-r78` ponsel dan desktop, regresi, audit keamanan, gerbang akhir bersama revisi 77, runbook.

- 2026-12-21, F1 sampai F4 selesai di DB dev 45 dan backend 8080. `pra-deploy` PASS 381, FAIL 0, SKIP 0 di skema 45; `check.sh` lolos; unit frontend 130. E2E: `uji-r78` 70 (Sekretaris dan Direksi divisi direksi kedua, 1280 dan 360, termasuk coba tembus API, WS, berkas, ekspor), `uji-r77` 199, `uji-r74` 121 (build produksi), `uji-r73` 99, `uji-r68-audit` 226, `uji-lebar` 326 (360, 768, 1024, 1280), dan regresi r60, r63-o1 sampai o5, r64-n1, n2, n4, r66, r68-p2 sampai p5, r69-gerbang, r71-panel, r72, r76, semua tanpa gagal. Skrip lama yang menguji aturan yang berubah disesuaikan: r73 (petunjuk "Seluruh divisi", pemilih papan Direksi hanya papan divisi direksi lain), r63-o1 (peran Sekretaris, Direksi memilih divisi direksi, nama Creative Marketing), r68-p5 (nama divisi dicocokkan di awal tombol). Dua regresi ditemukan dan diperbaiki: kolom notifikasi kosong menghalangi ketukan di 360 px (revisi 77, `AppShell`), dan banner izin kehilangan "sampai" karena `view_divisions` ikut memuat divisi lewat izin (`AccessBanner`). Sisa untuk Rifky: uji13 dan latihan migrasi.
- 2026-12-21, perbaikan temuan lama sejak revisi 73: pemilih "Papan divisi lain" (`/whiteboard/homes`) untuk peran biasa menawarkan papan divisi direksi sebagai "minta akses", lalu dialog berakhir galat. Sekarang server hanya menawarkan papan yang terlihat atau yang izin Whiteboard-nya bisa diminta peran itu: divisi direksi bukan tujuan akses, Direksi dan Sekretaris tidak meminta Whiteboard, dan peran tanpa `CanAskAccess` hanya melihat papan yang terlihat. Test `TestHomesHanyaYangBisaDiminta` (Staf, cocom, Direksi; divisi direksi sendiri, divisi direksi kedua, divisi biasa). `pra-deploy` PASS 382, FAIL 0, SKIP 0.
- 2026-12-21, uji push tiruan dengan backend uji ber-`PUSH_TEST_HOSTS` dan kunci VAPID sementara: `uji-r64-n3` 83, `uji-r69-panggil` 104, `uji-r64-ajakan` 94, `uji-r64-csp` 41, semua tanpa gagal. `uji-r69-panggil` kini memasukkan divisi ujinya ke daftar lihat Direksi lalu mengembalikannya (divisi baru tidak otomatis masuk, keputusan 3); `uji-r64-csp` membuang perangkat dari lebar sebelumnya, karena putaran lama tanpa VAPID melewati bagian Profil dan tidak pernah menghitungnya.

## R78-8. Query hanya baca untuk produksi (`deploy/sql/laporan-r78.sql`)

- Q1. Divisi direksi: id, nama, aktif, jumlah anggota per peran (harus satu, bernama Direksi, aktif, sebelum rilis).
- Q2. Nama "Creative Marketing" sudah dipakai divisi lain yang belum dihapus (harus kosong).
- Q3. Divisi biasa aktif yang akan masuk daftar lihat Creative Marketing.
- Q4. Akun dengan peran di luar daftar yang dikenal, dan akun Direksi di luar divisi direksi (harus kosong).
- Q5. Divisi biasa nonaktif atau sudah dihapus: tidak masuk daftar lihat, jadi Direksi kehilangan lihat Task, Arsip, dan Timeline-nya sesudah rilis. (Produksi masih skema 43 saat laporan dijalankan, jadi laporan tidak memakai `direksi_views`; isinya diperiksa TestTurunNaik000045.)
- Q6. Task belum Completed di divisi direksi yang PIC utamanya bukan Manajer di divisi biasa aktif (task tetap jalan; PIC baru nanti harus Manajer dari divisi di daftar lihat).
- Q7. Jadwal `semua` yang belum lewat: id, judul, divisi direksi, jumlah divisi penerima (sama dengan jumlah baris Q3).

# Revisi 79: Admin mengelola semua akun (2026-12-21)

## R79-1. Keputusan

1. Admin manusia boleh membuat, mengubah, mengganti peran, mengganti divisi, mereset password, mencabut sesi, menonaktifkan, dan menghapus akun dengan peran apa pun: Direksi, Sekretaris, Admin lain, Manajer, SPV, Staf, dan akun layanan. Pengecualian dari aturan level revisi 63, hanya untuk Admin.
2. Peran lain tetap memakai aturan level revisi 63 dan aturan Sekretaris revisi 78. Direksi tetap mengelola Admin (jawaban Rifky 2026-12-21, karena bagian Uji permintaan revisi 79 menyebut "Direksi tidak bisa mengelola Admin" yang bertentangan dengan poin 1). Sekretaris tetap tidak mengelola Admin.
3. Pengaman untuk semua peran termasuk Admin: akun sendiri tidak dinonaktifkan, dihapus, atau diturunkan perannya (halaman Pengguna menolak akun sendiri sama sekali, `ErrSelf`); minimal satu Admin manusia aktif (409 "Harus ada minimal satu Admin manusia yang aktif."), menggantikan "minimal satu Direksi atau Admin manusia aktif" revisi 63; Direksi dan Sekretaris wajib di divisi direksi (trigger revisi 78); minimal satu divisi direksi aktif.

## R79-2. Matriks kelola akun (menggantikan baris akun di R78-2)

| Sasaran | Direksi | Sekretaris | Admin | Manajer | SPV, Staf, cocom |
|---|---|---|---|---|---|
| Akun Direksi | kelola, beri peran | tidak | kelola, beri peran | tidak | tidak |
| Akun Sekretaris | kelola, beri peran | tidak | kelola, beri peran | tidak | tidak |
| Akun Admin lain | kelola, beri peran | tidak | kelola, beri peran | tidak | tidak |
| Akun Manajer | kelola, beri peran | kelola, beri peran | kelola, beri peran | tidak | tidak |
| Akun SPV, Staf | kelola, beri peran | kelola, beri peran | kelola, beri peran | kelola, beri peran | tidak |
| Akun AI | kelola | tidak (e1) | kelola | kelola | tidak |
| Akun sendiri | tidak (Profil) | tidak | tidak | tidak | tidak |

## R79-3. Server dan data

- `access`: kelas Admin di `manages` dan `assigns` mencakup semua kelas dan peran. Akun layanan berperan Admin tetap kelas AI, jadi tidak ikut. `Keeper` hanya Admin manusia; `LockActiveKeepers` mengunci Admin manusia aktif saja.
- Tanpa migrasi: batas Admin terakhir dijaga service, tidak ada trigger yang menghitung pengelola.
- Halaman Pengguna tidak berubah: menu baris mengikuti `can_manage` dan `can_set_service`, pilihan peran mengikuti `assignable_roles`.
- Audit memakai jalur yang sama (`user_created`, `user_updated`, `user_deactivated`, `user_deleted`, dan seterusnya), pelaku tercatat di `user_id`.
- Produksi: sebelum rilis pastikan ada minimal satu Admin manusia aktif (`SELECT id, username FROM users WHERE role = 'admin' AND is_active AND NOT is_service AND deleted_at IS NULL;`). Bila kosong, Direksi aktif terakhir tetap bisa dinonaktifkan sesudah rilis, dan hapus akun ditolak sampai ada Admin.

## R79-4. Uji

- Go: tabel `access_test.go` (Admin ke semua kelas), `TestLastKeeperProtected` (Admin terakhir, Direksi bukan penjaga), `TestAdminKelolaSemuaAkun` (buat, ganti peran dan divisi, reset password, cabut sesi, nonaktif, hapus Direksi dan Admin lain, audit pelaku, akun sendiri ditolak, Sekretaris tidak mengelola Admin).
- E2E: `uji-r79` sebagai Admin di 1280 dan 360 (aksi pada akun Direksi tampil dan jalan); regresi `uji-r78`, `uji-r63-o1`, `uji-r66`.
