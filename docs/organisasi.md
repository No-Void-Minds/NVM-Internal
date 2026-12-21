# Rancangan aplikasi untuk seluruh perusahaan (O0)

Status: O0 disetujui dengan jawaban di bagian 9 (2026-12-08). O1 (migrasi 000032), O2 (000033), O3 (000034), O4 (000035), dan O5 (tanpa migrasi) dikerjakan; O6 ditahan sampai revisi 64 (notifikasi) selesai, supaya keduanya ikut gerbang akhir dan rilis yang sama. Ditulis 2026-12-08 untuk revisi 63: aplikasi yang selama ini dipakai tim Commerce dipakai seluruh perusahaan. Dokumen ini menjadi acuan tahap O1 sampai O6, seperti `docs/whiteboard.md` (W0) untuk Whiteboard. Keputusan di sini boleh diubah, tetapi perubahan dicatat di bagian "Riwayat keputusan" di akhir.

## Ringkasan keputusan

Dari Rifky (2026-12-08):

- Tim sama dengan divisi. Satu orang satu divisi. Direksi, Admin, dan akun layanan cocom tidak terikat divisi.
- Peran dari atas: Direksi, Admin, Manajer, SPV, Staf, ditambah penanda akun layanan (AI).
- Semua orang bisa melihat semua divisi. Tampilan bawaan adalah divisi sendiri; divisi lain dibuka lewat filter dalam mode hanya baca (tombol ubah tidak tampil dan server menolak 403).
- Task tidak lintas divisi: PIC task dan penerima sub task hanya dari divisi task itu. Persetujuan task: pembuat (revisi 62), Manajer dan SPV divisinya, dan Direksi.
- Task, Aktivitas, Timeline, Important Notes, dan Kehadiran per divisi, dengan filter divisi.
- Whiteboard: satu papan bersama sebagai akar bernama "Hub NVM" (disimpan sebagai data, bisa diganti Direksi), dilihat dan diedit semua orang. Di dalamnya papan per divisi, diedit anggota divisinya (ditambah Direksi dan cocom), dilihat semua orang.
- Daftar divisi dikelola Direksi, Admin, dan Manajer.
- Hanya Direksi yang bisa memberi atau mencabut peran Direksi. Tidak ada yang bisa mengubah peran dirinya sendiri.
- Semua tindakan tercatat di audit log, termasuk tindakan Direksi.
- Data lama (task, aktivitas, timeline, notes, kehadiran, whiteboard) masuk divisi Commerce, apa pun divisi pembuatnya. Akun uji di divisi lain dilaporkan ke Rifky untuk dinonaktifkan sendiri lewat halaman Pengguna; migrasi tidak menghapus atau menonaktifkan akun.
- Skala: sekitar 5 divisi, 50 pengguna, satu gedung.

Usulan dokumen ini (perlu disetujui, lihat bagian 9):

- `users.role` diubah dari enum menjadi `varchar` dengan CHECK, supaya migrasi turun bisa dijalankan (nilai enum Postgres tidak bisa dihapus).
- Satu paket otorisasi baru, `backend/internal/access`, menjadi satu-satunya tempat aturan "boleh melihat" dan "boleh mengubah" per divisi.
- Divisi task ditetapkan saat task dibuat, tidak lagi diturunkan dari PIC pertama.
- Data lama dipindah ke Commerce dengan tabel cadangan nilai lama, supaya setiap migrasi bisa dibalik tanpa kehilangan divisi asalnya.

## 1. Fakta dari kode sekarang

Migrasi terakhir `000031_user_service`. Produksi di versi 30 (rilis 2026-12-01); 000031 belum dirilis.

### Divisi disimpan di mana

| Tabel | Kolom | Keterangan |
|---|---|---|
| `divisions` | `id`, `name` (unik tanpa beda huruf besar), `is_active` | Seed dev membuat "Marketing" dan "Creative" (`backend/cmd/seed`). Divisi "Commerce" tidak dibuat seed; di produksi belum diperiksa. |
| `users` | `division_id NOT NULL` | Setiap akun, termasuk Admin dan akun layanan, wajib punya divisi. |
| `tasks` | `division_id NOT NULL`, indeks `tasks_division_id_idx` | Diisi dari divisi PIC pertama saat dibuat (`task.Service.Create`, `eligiblePICs`), dan ikut berubah bila PIC pertama berubah (`changes.go`, "Divisi dibaca dari database setelah PIC ditulis"). |
| `labels` | `division_id` boleh NULL | NULL berarti label semua divisi. Staf hanya memasang label divisinya atau label semua divisi (FR-TASK-21, `inScope` di `changes.go`). |

Tabel yang tidak punya divisi sama sekali: `task_series` (templat JSON menyimpan PIC, kemunculan baru mengambil divisi dari PIC pertama di `series.go`), `daily_activities` dan `activity_attachments` (per orang, divisi hanya ditampilkan lewat join ke `users`), `timeline_events` (launching, produksi, kehadiran), `timeline_notes` (Important Notes), semua tabel Whiteboard (`wb_boards` dengan satu papan akar `is_root` berjudul "Whiteboard"), `user_todos` (pribadi, tidak berubah oleh rancangan ini).

### Divisi dipakai di mana

- Papan task dan Arsip: filter `?division=` sudah ada (`board_handlers.go`, `archive_handlers.go`, `task.BoardFilter.DivisionID`). Kartu dan detail menampilkan nama divisi.
- Aktivitas Harian: daftar orang menampilkan `division_name` (`ListDailyActivities`), tanpa filter dan tanpa aturan per divisi.
- Calon PIC (`/api/people`, `ListPeople`): semua Staf dan Manajer aktif dari semua divisi. `GetEligiblePICs` menerima Staf dan Manajer aktif dari divisi mana pun.
- Label: pembatasan Staf di atas.
- Timeline, Important Notes, Kehadiran, Whiteboard: tidak memakai divisi.

### Pemeriksaan peran

| Tempat | Aturan sekarang |
|---|---|
| `requireRole` (`httpapi/rbac.go`) | Middleware per rute. Akun layanan lolos rute yang menyebut Admin (revisi 60). |
| Grup `manage` | `requireRole(admin, manager)`: Pengguna, Divisi, Label (tulis), Audit log. |
| `/drive-export/status` | `requireRole(admin)`: halaman Status. |
| `managerOnly` | `requireRole(manager)`: hanya `/activities/export`. Rute task tidak memakainya lagi sejak revisi 58. |
| `task.PermissionsFor`, `MoveOptions`, `CheckTransition` | Hak per task: Manajer semua; Staf PIC task (label, deliverable, sub task, pindah tanpa Completed); PIC sub task (pindah, revisi 17 dan 22); pembuat Staf (ubah dan hapus selama belum Completed, revisi 58; Ready ke Completed dan Ready kembali ke On Progress, revisi 62); Admin hanya baca. Dikirim ke frontend sebagai `can.*` dan `move_to`. |
| `task.CanCreateTask`, `CanEditBrief` | Membuat task: Manajer dan Staf. Brief: Manajer. |
| `activity.CanEdit` | Manajer isian siapa pun di tanggal berapa pun; Staf isiannya sendiri, hari ini dan dua hari kerja sebelumnya; Admin hanya baca. |
| `timeline.Actor.canWrite`, `canWriteNotes` | Manajer selalu; Staf bila `can_manage_timeline` atau `can_manage_notes` (revisi 38). Kehadiran ikut `canWrite` karena kategori `timeline_events`. |
| `wbCanWrite`, `wbWriter` | Staf dan Manajer menulis di seluruh Whiteboard; Admin hanya baca. Hub memakai `Client.CanWrite` yang ditetapkan sekali per koneksi, bukan per papan. `whiteboard.Actor.Manager` untuk menghapus komentar siapa pun. |
| `account` | Admin dan Manajer mengelola semua akun, termasuk akun Admin. Pagar akun layanan (`ErrServiceVsAdmin`, `ErrServiceSelf`, `ErrServiceSelfSet`). Admin dan Manajer manusia masih bisa mengubah peran dirinya sendiri; hanya akun layanan yang ditolak. `ensureManagerRemains`: minimal satu Admin atau Manajer aktif. |
| `is_service` | CHECK `users_service_manager`: akun layanan selalu Manajer. `requireRole` meloloskannya ke rute Admin. Sesi sliding 400 hari. |
| Frontend | `session.hasRole` dan `meta.roles` di router (`/status` admin; `/pengguna`, `/pengaturan`, `/audit-log` admin dan manager). Ada 19 pemeriksaan peran langsung di 12 berkas (`AppShell.vue`, `TaskDetailBody.vue`, `TaskForm.vue`, `UserFormPanel.vue`, `ActivityPage.vue`, `ArchivePage.vue`, `BoardPage.vue`, `TaskNewPage.vue`, `TaskPage.vue`, `UsersPage.vue`, `router/index.ts`, `stores/session.ts`). |

### Jumlah data per divisi di DB dev

Belum terisi. Query di bawah perlu membaca `DATABASE_URL`, dan aturan kerja melarang saya memuat `backend/.env`. Rifky menjalankannya dari folder `backend` di terminalnya, lalu angkanya dicatat di sini. Query yang sama (hanya baca) dipakai di produksi untuk bagian 5.

```sql
-- Per divisi: akun, akun aktif, task hidup, sel aktivitas terisi, label.
SELECT d.id, d.name, d.is_active,
  (SELECT count(*) FROM users u WHERE u.division_id = d.id) AS akun,
  (SELECT count(*) FROM users u WHERE u.division_id = d.id AND u.is_active) AS akun_aktif,
  (SELECT count(*) FROM tasks t WHERE t.division_id = d.id AND NOT t.is_deleted) AS task,
  (SELECT count(*) FROM daily_activities a JOIN users u ON u.id = a.user_id
     WHERE u.division_id = d.id AND (a.activity IS NOT NULL OR a.output IS NOT NULL)) AS sel_aktivitas,
  (SELECT count(*) FROM labels l WHERE l.division_id = d.id) AS label
FROM divisions d ORDER BY d.id;
-- Peran dan akun layanan.
SELECT role, is_service, is_active, count(*) FROM users GROUP BY 1, 2, 3 ORDER BY 1, 2, 3;
-- Data tanpa divisi.
SELECT category, count(*) FROM timeline_events WHERE NOT is_deleted GROUP BY 1;
SELECT count(*) AS notes FROM timeline_notes WHERE NOT is_deleted;
SELECT count(*) FILTER (WHERE NOT is_root AND deleted_at IS NULL) AS papan,
  (SELECT count(*) FROM wb_cards WHERE deleted_at IS NULL) AS kartu FROM wb_boards;
-- Task yang sudah lintas divisi (PIC atau penerima sub task dari divisi lain).
SELECT count(*) AS task_pic_lintas FROM tasks t WHERE NOT t.is_deleted AND EXISTS (
  SELECT 1 FROM task_assignees a JOIN users u ON u.id = a.user_id WHERE a.task_id = t.id AND u.division_id <> t.division_id);
SELECT count(*) AS subtask_lintas FROM subtask_assignees sa JOIN task_subtasks s ON s.id = sa.subtask_id
  JOIN tasks t ON t.id = s.task_id JOIN users u ON u.id = sa.user_id
  WHERE NOT t.is_deleted AND u.division_id <> t.division_id;
```

| Divisi | Akun | Akun aktif | Task | Sel aktivitas | Label |
|---|---|---|---|---|---|
| (diisi dari hasil query) | | | | | |

## 2. Matriks peran, halaman, dan aksi

Istilah: "divisinya" berarti divisi akun itu. "Semua" berarti semua divisi. "Baca" berarti melihat tanpa tombol ubah, dan server menolak 403 bila dipaksa. AI adalah akun layanan cocom. Pembuat dan PIC adalah hubungan dengan task, bukan peran.

### Task (papan, detail, Arsip, Buat task)

| Aksi | Direksi | Admin | Manajer | SPV | Staf | AI |
|---|---|---|---|---|---|---|
| Lihat | Semua | Semua | Semua | Semua | Semua | Semua |
| Buat | Divisi mana pun (pilih) | Tidak | Divisinya | Divisinya | Divisinya | Divisi mana pun (pilih) |
| Ubah, hapus, hentikan pengulangan | Semua | Tidak | Divisinya | Divisinya | Pembuat, selama belum Completed (revisi 58) | Semua |
| Brief task induk | Semua | Tidak | Divisinya | Divisinya | Tidak | Semua |
| Label, deliverable, tambah sub task | Semua | Tidak | Divisinya | Divisinya | PIC task di divisinya | Semua |
| Mulai, tandai Ready | Semua | Tidak | Divisinya | Divisinya | PIC task atau PIC sub task | Semua |
| Setujui: Ready ke Completed, Ready kembali ke On Progress | Semua | Tidak | Divisinya | Divisinya | Pembuat (revisi 62); PIC hanya mengembalikan | Semua |
| Buka kembali Completed | Semua | Tidak | Divisinya | Divisinya | Tidak | Semua |
| Centang sub task (revisi 34) | Semua | Tidak | Divisinya | Divisinya | PIC sub task itu, PIC task, pembuat | Semua |
| Jadi PIC atau penerima sub task | Tidak (tanpa divisi) | Tidak | Divisinya | Divisinya | Divisinya | Ya, di divisi mana pun (jawaban 3) |

Pembuat yang pindah divisi tetap pembuat task lamanya. Hak pembuat (revisi 58 dan 62) hanya berlaku selama pembuat masih di divisi task itu, supaya orang di divisi lain tidak mengubah task divisi ini (jawaban 4).

### Aktivitas Harian

| Aksi | Direksi | Admin | Manajer | SPV | Staf | AI |
|---|---|---|---|---|---|---|
| Lihat | Semua | Semua | Semua | Semua | Semua | Semua |
| Isi milik sendiri | Tidak punya baris (jawaban 5) | Tidak punya baris (jawaban 5) | Tidak punya baris (seperti sekarang) | Ya, aturan Staf (revisi 37) sampai O2 | Hari ini dan dua hari kerja sebelumnya (revisi 37) | Tidak punya baris |
| Ubah isian orang lain, lampiran, rantai jam | Semua | Tidak | Anggota divisinya | Anggota divisinya | Tidak | Semua |
| Ekspor | Semua | Tidak | Divisinya | Divisinya | Tidak | Semua |

### Timeline, Kehadiran, Important Notes

| Aksi | Direksi | Admin | Manajer | SPV | Staf | AI |
|---|---|---|---|---|---|---|
| Lihat (alasan kehadiran tetap terbuka, revisi 38) | Semua | Semua | Semua | Semua | Semua | Semua |
| Launching, produksi | Semua | Tidak | Divisinya | Divisinya | Divisinya bila punya akses Timeline (revisi 38) | Semua |
| Kehadiran | Semua | Tidak | Anggota divisinya | Anggota divisinya | Anggota divisinya bila punya akses Timeline | Semua |
| Important Notes | Semua | Tidak | Divisinya | Divisinya | Divisinya bila punya akses Notes | Semua |
| Beri akses Timeline atau Notes ke Staf | Staf divisi mana pun | Staf divisi mana pun | Staf divisi mana pun (jawaban 7, keputusan O3) | Tidak | Tidak | Staf mana pun |

### Whiteboard

| Aksi | Direksi | Admin | Manajer | SPV | Staf | AI |
|---|---|---|---|---|---|---|
| Lihat Hub dan semua papan | Ya | Ya | Ya | Ya | Ya | Ya |
| Ubah Hub NVM dan papan bersama di dalamnya | Ya | Tidak (jawaban 6) | Ya | Ya | Ya | Ya |
| Ganti nama Hub NVM | Ya | Tidak | Tidak | Tidak | Tidak | Tidak |
| Ubah papan divisi dan isinya | Semua | Tidak | Divisinya | Divisinya | Divisinya | Semua |
| Hapus komentar orang lain | Semua | Tidak | Divisinya | Divisinya | Tidak | Semua |
| Tempat sampah: pulihkan | Sesuai hak ubah papan asal | | | | | |

### Pengguna, Divisi, Label, Audit log, Status

| Aksi | Direksi | Admin | Manajer | SPV | Staf | AI |
|---|---|---|---|---|---|---|
| Halaman Pengguna (lihat semua) | Ya | Ya | Ya | Tidak | Tidak | Ya |
| Buat, ubah, nonaktifkan, reset password, buka kunci, cabut sesi, penanda layanan | Semua kecuali dirinya | Manajer, SPV, Staf, AI (jawaban 7) | SPV, Staf, AI di semua divisi (jawaban 7) | Tidak | Tidak | SPV dan Staf |
| Beri atau cabut peran Direksi | Ya, bukan untuk dirinya | Tidak | Tidak | Tidak | Tidak | Tidak |
| Ubah peran dirinya sendiri | Tidak ada yang boleh | | | | | |
| Penanda akun layanan (revisi 61) | Ya | Ya | Ya | Tidak | Tidak | Tidak |
| Divisi: buat, ganti nama, nonaktifkan | Ya | Ya | Ya | Tidak | Tidak | Ya |
| Label | Semua | Semua | Label divisinya (jawaban 8) | Tidak | Tidak | Semua |
| Audit log | Semua | Semua | Semua (jawaban 9) | Tidak | Tidak | Semua |
| Status sistem | Ya | Ya | Tidak | Tidak | Tidak | Ya (seperti sekarang) |

To Do pribadi dan Profil tidak berubah: hanya milik sendiri, semua peran.

## 3. Model data

### Peran di `users.role`

Usulan: ganti enum `user_role` menjadi `varchar(20)` dengan CHECK.

```sql
ALTER TABLE users ALTER COLUMN role TYPE varchar(20) USING role::text;
ALTER TABLE users ADD CONSTRAINT users_role_known
  CHECK (role IN ('direksi', 'admin', 'manager', 'spv', 'staff'));
DROP TYPE user_role;
```

Alasan: `ALTER TYPE ... ADD VALUE` tidak punya kebalikan (nilai enum tidak bisa dibuang), jadi migrasi turun harus membuat ulang tipe, dan nilai baru tidak boleh dipakai di transaksi yang sama dengan penambahannya. Dengan CHECK, naik dan turun sama-sama satu transaksi. Di Go, `sqlc.yaml` diberi override kolom `users.role` ke tipe bernama di paket `access` supaya kode tetap memakai konstanta, bukan string lepas. Query yang memakai `'manager'::user_role` (`users.sql`) ikut diganti.

Peran `admin` tetap bernama sama supaya data, sesi, dan audit lama tetap terbaca.

### Divisi akun

```sql
ALTER TABLE users ALTER COLUMN division_id DROP NOT NULL;
ALTER TABLE users ADD CONSTRAINT users_division_by_role CHECK (
  (role IN ('direksi', 'admin') OR is_service) = (division_id IS NULL));
ALTER TABLE users DROP CONSTRAINT users_service_manager;
ALTER TABLE users ADD CONSTRAINT users_service_manager CHECK (NOT is_service OR role = 'manager');
```

- "Satu orang satu divisi" sudah dijaga oleh satu kolom `division_id`; CHECK menambah bahwa Manajer, SPV, dan Staf wajib berdivisi dan Direksi, Admin, dan akun layanan tidak.
- Akun layanan tetap `role = 'manager'` dan `is_service`, dengan `division_id` NULL. Cakupannya seluruh perusahaan dihitung di paket `access`, bukan dari kolom.
- `users_access_staff_only` (revisi 38) tetap: hanya Staf yang menyimpan akses Timeline dan Notes. SPV, Manajer, dan Direksi punya keduanya dari peran.
- Akun Admin yang sekarang punya divisi dikosongkan divisinya di migrasi naik; migrasi turun mengisinya dengan Commerce.

### Kolom `division_id` di data

| Tabel | Kolom | Isi |
|---|---|---|
| `tasks` | sudah ada, NOT NULL | Ditetapkan saat dibuat. Tidak lagi ikut PIC pertama. |
| `task_series` | baru, NOT NULL | Divisi seri; kemunculan baru memakai ini, bukan PIC pertama. |
| `daily_activities` | baru, NOT NULL | Divisi pemilik saat baris pertama ditulis. Supaya data lama bisa ditaruh di Commerce walau pemiliknya akun uji di Creative, dan supaya riwayat tidak ikut pindah saat orang pindah divisi. |
| `activity_attachments` | tidak perlu | Mengikuti sel (`user_id`, `activity_date`, `slot`) di `daily_activities`. |
| `timeline_events` | baru, NOT NULL | Launching dan produksi: divisi pembuat (atau yang dipilih Direksi). Kehadiran: divisi orangnya saat ditulis. |
| `timeline_notes` | baru, NOT NULL | Urutan `position` dihitung per divisi. |
| `labels` | sudah ada, boleh NULL | Tidak berubah. |
| `wb_boards` | baru, boleh NULL | NULL berarti papan bersama (Hub NVM dan papan yang dibuat langsung di Hub). Terisi berarti papan divisi atau papan di dalamnya. |
| `audit_logs` | tidak ditambah | Filter divisi di Audit log memakai divisi pelaku saat ini lewat join. Bila nanti perlu divisi saat kejadian, kolom ditambah di O5. |

Semua kolom baru diberi indeks bersama kolom tanggal yang sudah dipakai filter, misalnya `(division_id, activity_date)` dan `(division_id, start_date)`.

### Papan akar bersama dan papan divisi

- Papan akar (`is_root`) tetap satu. Judulnya diganti "Hub NVM" di migrasi. Hanya Direksi yang bisa mengganti nama papan akar.
- Setiap divisi punya satu papan divisi: `parent_id` = papan akar, `division_id` terisi, dan penanda `is_division_home boolean`. Indeks unik `(division_id) WHERE is_division_home AND deleted_at IS NULL`. Papan divisi tidak bisa dihapus atau dipindah oleh siapa pun selain Direksi; dibuat otomatis saat divisi dibuat.
- Papan di dalam papan divisi mewarisi `division_id` induknya saat dibuat. Memindah papan antarsubtree mengubah `division_id` seluruh subtree dalam transaksi yang sama, dan hanya boleh bila pelaku boleh mengubah papan asal dan tujuan.
- Kartu, penghubung, komentar, dan berkas tidak diberi kolom divisi: haknya dihitung dari papannya.

## 4. Lapisan otorisasi terpusat

Paket baru `backend/internal/access`, tanpa ketergantungan ke `httpapi`, dipakai semua service:

```go
// Subject dibaca dari baris sesi setiap request, jadi perubahan peran dan divisi langsung berlaku.
type Subject struct {
	ID       int64
	Role     Role   // direksi, admin, manager, spv, staff
	Division *int64 // nil untuk Direksi, Admin, akun layanan
	Service  bool
}

func CanView(s Subject) bool                         // selalu true untuk akun yang login; satu tempat bila berubah
func CanModify(s Subject, division *int64) bool      // Direksi dan akun layanan semua; Manajer, SPV, Staf hanya divisinya; Admin tidak
func CanLead(s Subject, division int64) bool         // Direksi, akun layanan, Manajer atau SPV divisi itu: setujui, ubah isian orang lain
func CanManageAccount(s Subject, target Account) error
func CanManageDivisions(s Subject) bool
func CanSeeAudit(s Subject) bool
```

Aturan per modul memanggil fungsi ini dan hanya menambah hubungan khusus modul (pembuat, PIC, akses Timeline). Contoh: `task.PermissionsFor` menerima `Subject` dan divisi task, lalu `Manager` di aturannya sekarang menjadi `CanLead(s, task.Division)`. `requireRole` tetap untuk halaman yang memang per peran (Pengguna, Audit log, Status). `managerOnly` dihapus.

Test tabel di `access` mencoba setiap peran, setiap hubungan (divisi sama, divisi lain, tanpa divisi), dan setiap fungsi, ditulis ulang secara eksplisit seperti `allowed` di `transition_test.go`.

`/api/auth/me` menambah `division_id` (boleh null), `modify_all` (boolean) dan `modify_divisions` (daftar id; dipisah dari `"all"` supaya tipenya tetap satu), `assignable_roles`, dan `module_role` supaya frontend tahu tampilan bawaan dan menampilkan tanda hanya baca. Tombol tetap mengikuti `can.*` per data dari server.

### Rute yang harus diubah

| Rute | Perubahan |
|---|---|
| `GET /auth/me`, `GET /auth/verify` | Peran baru, `division_id` boleh null, `modify_divisions`. |
| `GET /users`, `POST /users`, `PUT /users/:id`, `deactivate`, `activate`, `reset-password`, `unlock`, `revoke-sessions`, `service` | `requireRole` menerima Direksi; aturan target lewat `CanManageAccount` (Direksi hanya oleh Direksi, peran sendiri ditolak, Manajer hanya divisinya bila disetujui, pagar akun layanan diperluas ke Direksi). `ensureManagerRemains` diganti "minimal satu Direksi atau Admin manusia aktif". |
| `GET /divisions`, `POST /divisions`, `PUT /divisions/:id`, `activate`, `deactivate` | Direksi ikut; membuat divisi membuat papan divisi; menonaktifkan divisi yang masih punya akun aktif ditolak. |
| `GET /audit-logs` | Direksi ikut; filter divisi. |
| `GET /drive-export/status` | Direksi ikut. |
| `POST /labels`, `PUT /labels/:id`, `activate`, `deactivate` | Lewat `CanModify` untuk label berdivisi; label semua divisi oleh Direksi dan Admin. |
| `GET /tasks`, `/board`, `/archive` | Filter `division` default divisi sendiri (Direksi, Admin, AI default semua); `move_to` dan `can.*` per divisi task. |
| `GET /people` | Parameter `division` wajib untuk calon PIC; hanya divisi itu (ditambah akun layanan bila disetujui). |
| `POST /tasks`, `PUT /tasks/:id`, `DELETE /tasks/:id`, `stop-series`, `labels`, `deliverable`, `move`, `attachments` (unggah dan hapus), `subtasks` (tambah, ubah, hapus, lampiran, centang) | Service memeriksa `CanModify` atau `CanLead` pada divisi task; PIC dan penerima sub task divalidasi satu divisi dengan task; `division_id` di body `POST /tasks` untuk Direksi dan AI. |
| `GET /tasks/ws` | Event membawa `division_id` (lihat bagian 7). |
| `GET /activities`, `/activities/me`, `PUT /activities`, `PUT /activities/link`, `POST /activities/files`, `DELETE /activities/files/:fileId` | Filter `division`; `activity.CanEdit` memakai `CanLead` untuk isian orang lain. |
| `GET /activities/export` | `managerOnly` diganti `CanLead` per divisi yang diekspor. |
| `GET/POST/PUT/DELETE /timeline/events`, `/timeline/notes`, `PUT /timeline/notes/order` | Filter `division`; tulis lewat `CanModify` plus akses revisi 38; urutan notes per divisi. |
| Semua rute `/whiteboard/*` tulis (`wbWriter`) | `wbWriter` diganti pemeriksaan per papan di service (`CanModify(board.division)`, Hub untuk semua kecuali Admin); `can_write` di jawaban papan dihitung per papan. |
| `GET /whiteboard/ws` | `Client.CanWrite` diganti pemeriksaan per papan saat klien bergabung ke papan. |
| `GET /users/:id/avatar`, `/people/:id`, `/me/*`, `/todos/*` | Tidak berubah. |

## 5. Migrasi data lama ke Commerce

Prinsip: setiap tahap satu migrasi dengan `up` dan `down`, satu transaksi, tanpa menghapus baris apa pun. Nilai lama yang ditimpa disimpan di tabel cadangan, sehingga migrasi turun mengembalikan keadaan persis.

```sql
CREATE TABLE org_migration_backup (
  tbl    text NOT NULL,
  row_id text NOT NULL,
  col    text NOT NULL,
  old    text,
  PRIMARY KEY (tbl, row_id, col)
);
```

Tabel ini hanya untuk migrasi. `ALTER DEFAULT PRIVILEGES` di `00-bootstrap.sql` otomatis memberi app SELECT, INSERT, UPDATE pada tabel baru, jadi migrasinya mencabut hak itu lewat blok `DO` yang memeriksa role `nvm_internal_app` ada (di dev dan test role itu tidak ada). Tabel dibuang dengan migrasi tersendiri (nomor kosong berikutnya saat berkasnya dibuat; 000037 dipakai revisi 66, 000038 dan 000039 revisi 68) di rilis terpisah, sekitar dua minggu setelah rilis 000032 sampai 000036 stabil di produksi, bukan di rilis O6: selama hari-hari pertama cadangan itu yang dipakai migrasi turun bila harus mundur (keputusan Rifky 2026-12-09).

Langkah per tahap (nomor perkiraan, berurutan sesudah 000031):

| Migrasi | Tahap | Isi naik | Isi turun |
|---|---|---|---|
| 000032_org_roles | O1 | `users.role` menjadi varchar dan CHECK; `division_id` boleh NULL dan CHECK per peran; divisi Admin dan akun layanan dikosongkan (nilai lama ke cadangan); tabel cadangan. Divisi Commerce tidak disentuh di O1 (jawaban 2, pemeriksaannya di 000033). | Ditolak dengan pesan jelas bila ada akun Direksi atau SPV; kembalikan divisi dari cadangan (divisi aktif dengan id terkecil, dengan NOTICE, bila tidak ada cadangan); kembalikan enum. |
| 000033_org_tasks_activity | O2 | Cari Commerce dengan `lower(name) = 'commerce'`; berhenti dengan galat bila tidak tepat satu baris (jawaban 2), tanpa membuat baris baru dan tanpa mengubah akun. `tasks.division_id` semua task (termasuk yang dihapus lunak) ke Commerce, nilai lama ke cadangan; `task_series.division_id` dan `daily_activities.division_id` ditambah, diisi Commerce, lalu NOT NULL. | Kembalikan `tasks.division_id` dari cadangan; buang dua kolom. |
| 000034_org_timeline | O3 | `timeline_events.division_id` dan `timeline_notes.division_id` ditambah, diisi Commerce, NOT NULL. | Buang kolom. |
| 000035_org_whiteboard | O4 | `wb_boards.division_id` dan `is_division_home`; judul akar ke "Hub NVM" (judul lama ke cadangan); buat papan divisi untuk setiap divisi; pindahkan semua papan anak akar, kartu, dan penghubung di akar ke papan Commerce (posisi tetap); isi `division_id` seluruh subtree Commerce. | Pindahkan isi papan Commerce kembali ke akar; buang papan divisi buatan migrasi; kembalikan judul; buang kolom. |
| (nomor berikutnya)_org_backup_drop | Rilis terpisah sesudah O6 (nomornya ditentukan saat dibuat, karena golang-migrate tidak menjalankan berkas bernomor di bawah versi DB) | Buang `org_migration_backup`. Belum dibuat: berkasnya baru ditulis saat rilis itu, supaya `rilis.sh` (yang menjalankan semua migrasi di commit target) tidak ikut menaikkannya di rilis O6. | Buat ulang tabel kosong (cadangan tidak bisa dipulihkan; dicatat di runbook). |

Keamanan di produksi:

- Setiap migrasi dijalankan lewat `deploy/rilis.sh`, yang sudah membuat backup sebelum migrasi. Sebelum O2 dan O4, latihan dulu di laptop: pulihkan backup produksi ke database lokal terpisah, jalankan naik, turun, naik, lalu bandingkan hitungan baris per tabel dan isi kolom yang diubah.
- Ukuran data kecil (puluhan pengguna, ratusan task), jadi UPDATE satu transaksi tidak mengunci lama.
- Akun tidak disentuh selain kolom divisi Admin dan akun layanan. Akun uji tidak dihapus atau dinonaktifkan.

Dampak ke `deploy/sql/10-grants.sql`: tidak ada tabel baru yang perlu DELETE. Kolom baru di tabel lama ikut hak per tabel. Tabel cadangan sengaja tanpa hak app. Skrip grants tetap dijalankan `rilis.sh` seperti biasa. Untuk 000032 sampai 000035 isinya tidak berubah, dan komentarnya juga tidak (rencana menambah satu baris komentar tidak dikerjakan; dicek di O6). Skrip itu hanya mengatur DELETE, jadi tidak mengembalikan hak app yang dicabut 000032 dari tabel cadangan. 000036 menambah DELETE untuk `notifications` dan `push_subscriptions` (revisi 64).

### Laporan akun uji di produksi

Dijalankan Rifky di produksi sebelum O2 (hanya baca). Hasilnya dicatat di `docs/sprint.md`, lalu Rifky menonaktifkan akun yang memang akun uji lewat halaman Pengguna.

```sql
SELECT u.id, u.username, u.name, u.role, d.name AS divisi, u.is_active, u.last_login_at,
  (SELECT count(*) FROM tasks t WHERE t.requested_by = u.id AND NOT t.is_deleted) AS task_dibuat,
  (SELECT count(*) FROM task_assignees a WHERE a.user_id = u.id) AS jadi_pic
FROM users u JOIN divisions d ON d.id = u.division_id
WHERE lower(d.name) <> 'commerce'
ORDER BY d.name, u.username;
```

### Divisi Creative dan Marketing

Tetap sebagai baris divisi. Sesudah O2 keduanya kosong dari data (semua data di Commerce), dan hanya berisi akun uji. Keduanya tetap aktif sampai divisi sungguhan dibuat. Bila salah satu nanti dipakai divisi sungguhan dengan nama lain, ganti namanya, bukan membuat baris baru, supaya label yang terikat ke divisi itu ikut. Divisi yang tidak dipakai dinonaktifkan Rifky setelah akun ujinya dinonaktifkan (jawaban 10).

## 6. UI

- Filter divisi di Papan Task, Arsip, Aktivitas, Timeline (termasuk Kehadiran), dan Important Notes. Satu komponen `DivisionFilter` dengan pilihan divisi aktif dan "Semua divisi". Nilai disimpan di URL (`?division=`), seperti filter papan task yang sudah ada. Bawaan: divisi sendiri; Direksi, Admin, dan AI: "Semua divisi". Whiteboard tidak memakai filter karena pembagiannya sudah lewat papan divisi.
- Tanda hanya baca: satu baris di bawah judul halaman saat filter menunjuk divisi yang tidak bisa diubah: "Kamu melihat divisi Creative. Hanya anggota divisi ini yang bisa mengubahnya." Tombol ubah tidak tampil. Di "Semua divisi", tanda per kartu mengikuti `can.*` per item. Di papan divisi Whiteboard, bar alat tidak tampil dan tanda yang sama muncul di kepala papan.
- Label peran: Direksi, Admin, Manajer, SPV, Staf, dan label "AI" yang sudah ada. Satu peta label di `utils/roles.ts`; pemeriksaan peran langsung di 12 berkas frontend diganti pemanggilan `session` yang membaca `modify_divisions` dan `can.*`.
- Halaman Pengguna (sekitar 50 orang): pencarian nama dan username, filter peran dan divisi, kelompok per divisi dengan jumlah anggota, kelompok "Tanpa divisi" untuk Direksi, Admin, dan AI. Tanpa paginasi; kepala kelompok menempel saat digulir. Di 360 px tabel menjadi daftar kartu. Form akun: pilihan divisi disembunyikan untuk Direksi, Admin, dan akun layanan; pilihan Direksi hanya tampil untuk Direksi.
- Halaman Divisi (dipisah dari Pengaturan, atau tab di Pengaturan): daftar divisi dengan jumlah akun aktif, buat, ganti nama, nonaktifkan; menonaktifkan divisi yang masih punya akun aktif menampilkan alasannya.
- Semua halaman baru punya state memuat, kosong, dan galat, dan memenuhi Standar UI di `CLAUDE.md` (kontras dihitung, tap target 44 px, tanpa gulir horizontal di 360, 768, 1280 px).

## 7. Realtime

- Papan task (revisi 47): event hanya berisi id, versi, aksi, dan pelaku, dan semua orang boleh melihat semua task. Siaran tetap ke semua pengguna. Event ditambah `division_id` supaya klien yang sedang memfilter divisi lain tidak mengambil ulang papannya; ini penghemat, bukan pengaman.
- Whiteboard: semua orang boleh melihat semua papan, jadi kehadiran, kursor, dan perubahan tetap disiarkan ke semua yang membuka papan itu. Yang berubah: pesan tulis di hub (kunci lunak, draf teks, seret, pilihan yang mengunci) diperiksa per papan, bukan sekali per koneksi. Klien yang tidak boleh mengubah papan itu menerima `denied` dengan pesan "Kamu hanya bisa melihat papan divisi ini.".
- Perubahan peran atau divisi seseorang menutup koneksi WebSocket-nya seketika lewat registri `userSockets` (revisi 60), seperti cabut sesi, supaya hak hub yang tersimpan di koneksi tidak basi. REST sudah membaca ulang peran setiap request.

## 8. Rencana tahap

Keputusan rilis (Rifky, 2026-12-08, sesudah O1 di-commit): semua tahap O1 sampai O6 di-commit per tahap, lalu dirilis sekali di akhir, bukan satu rilis per tahap. Uji per tahap cukup uji tahap itu ditambah regresi terkait: `pra-deploy.sh`, `check.sh` tanpa warning, test backend baru, satu E2E `uji-r63-oN.mjs` (1280 dan 360 px), dan regresi yang disebut di tabel. Gerbang akhir penuh dan latihan migrasi 000032 sampai 000036 dengan backup produksi di laptop (naik, turun, naik, lalu bandingkan hitungan baris) dikerjakan sekali di O6. Kolom "latihan migrasi" di tabel di bawah berpindah ke O6.

Data produksi per 2026-12-08 (dari Rifky): Commerce id 3 berisi 10 akun dan 118 task, Marketing 1 task, Creative 1 task. Akun dummygd dan adminit sudah dipindah ke Commerce lewat halaman Pengguna, jadi Marketing dan Creative tanpa akun. Sesudah 000033 kedua task itu masuk Commerce.

Pengaman PIC lama (O2): aturan "PIC dan penerima sub task satu divisi dengan task" hanya diperiksa untuk PIC dan penerima sub task yang baru ditambahkan atau diganti. PIC lama yang divisinya berbeda (data sebelum 000033, atau orangnya pindah divisi) tidak membuat task gagal disimpan, tetap tampil, dan diberi tanda kecil "beda divisi" (field `other_division` dari server) di form, detail task, dan baris sub task. Akun layanan tidak pernah ditandai. Test: `TestO2PICSatuDivisi`. Label divisi lain yang sudah menempel diperlakukan sama: tetap menempel, tidak bisa dipasang baru.

| Tahap | Isi | Uji khusus |
|---|---|---|
| O1 Fondasi peran dan divisi | Migrasi 000032. Paket `access` dan test tabelnya. Peran Direksi dan SPV di akun, form Pengguna, label peran. Tidak ada yang mengubah peran sendiri. Hanya Direksi memberi dan mencabut Direksi. Pagar akun layanan diperluas ke Direksi. Perintah `jadikan-direksi` untuk Direksi pertama (jawaban 1). `/auth/me` baru. | Matriks `access` semua peran; up, down, up 000032 di DB test; uji-r60, uji-r61 regresi; uji-kunci. |
| O2 Task dan Aktivitas | Migrasi 000033. Divisi task ditetapkan saat dibuat, PIC dan sub task satu divisi, persetujuan oleh Manajer dan SPV divisinya, filter divisi papan, Arsip, Aktivitas, ekspor. Event realtime membawa divisi. | Test per peran untuk task dan aktivitas di divisi sama dan lain; uji-r58, uji-r62, centang, completed, revision, uji-r47 regresi; latihan migrasi dengan backup produksi. |
| O3 Timeline, Notes, Kehadiran | Migrasi 000034. Filter divisi, tulis per divisi, akses revisi 38 per divisi, urutan notes per divisi. | timeline, aktivitasmundur regresi. |
| O4 Whiteboard | Migrasi 000035. Hub NVM, papan divisi, hak tulis per papan di REST dan hub, pindah papan antarsubtree. | wb1 sampai wb5, uji-kursor, uji-wss, uji-restart regresi; latihan migrasi dengan backup produksi. |
| O5 Pengguna, Divisi, Audit log | Halaman Pengguna dan Divisi dirombak, filter divisi di Audit log, laporan akun uji. | uji-lebar 360, 768, 1024, 1280 px; Delivery Gate. |
| O6 Gerbang akhir | Tanpa migrasi baru: rilis menaikkan 000032 sampai 000036 (000036 notifikasi revisi 64, `docs/notifikasi.md`); pembuang cadangan (nomor kosong berikutnya saat dibuat) ditunda ke rilis terpisah (bagian 5). Gerbang akhir penuh dari salinan bersih hasil commit (`git worktree` dari HEAD), ditambah skenario lima divisi dan 50 akun di DB dev. Latihan migrasi dengan backup produksi di laptop (runbook bagian 10). Daftar periksa rilis di runbook bagian 10. | Gerbang akhir penuh; uji performa A/B papan task, Aktivitas, dan Whiteboard dengan 50 akun terhadap build produksi sekarang. |

Sprint 13 (pengujian) tetap terpisah. Test yang ditulis di O1 sampai O6 hanya untuk aturan baru dan test lama yang aturannya berubah.

## 9. Jawaban Rifky (2026-12-08)

1. **Direksi pertama.** Perintah sekali jalan di VM, tercatat di audit log dengan pelaku "Sistem". Menerima username, menolak akun yang tidak ada atau nonaktif, dan menampilkan ringkasan sebelum menulis. Dibuat sebagai `jadikan-direksi` (`backend/cmd/jadikan-direksi`, runbook bagian 5). Tambahan aman: juga menolak akun layanan, akun yang sudah Direksi, dan bila sudah ada Direksi aktif.
2. **Commerce.** Baris Commerce sudah ada di produksi dan dipakai. Migrasi memakai baris itu (cocok tanpa beda huruf besar), tidak membuat baris baru, dan tidak mengubah akun Commerce. Bila tidak tepat satu baris yang cocok, migrasi berhenti dengan galat. Akun di divisi yang salah dipindah Rifky lewat halaman Pengguna.
3. **AI sebagai PIC.** Boleh menjadi PIC dan penerima sub task di divisi mana pun.
4. **Pembuat yang pindah divisi.** Hak pembuat hilang bila pembuat tidak lagi di divisi task itu (berlaku di O2).
5. **Aktivitas.** Direksi dan Admin tidak punya baris.
6. **Admin.** Hanya baca, juga di Hub NVM.
7. **Aturan level.** Direksi > Admin > Manajer > SPV > Staf. Yang boleh dikelola tiap peran:

   | Pelaku | Akun yang boleh dikelola |
   |---|---|
   | Direksi | Semua akun, termasuk Direksi lain, kecuali dirinya |
   | Admin | Manajer, SPV, Staf, AI |
   | Manajer | SPV, Staf, AI, di semua divisi |
   | AI | SPV dan Staf |
   | SPV, Staf | Tidak ada |

   Berlaku untuk buat, ubah, peran, nonaktifkan, aktifkan, atur ulang password, buka kunci, cabut sesi, dan penanda akun layanan. Tidak ada yang mengubah peran atau penandanya sendiri. Tidak ada yang memberi peran setara atau di atas perannya, kecuali Direksi memberi Direksi. Menggantikan usulan "Manajer hanya divisinya".
8. **Label.** Usulan diterima (O2).
9. **Audit log.** Manajer melihat semua kejadian.
10. **Creative dan Marketing.** Tetap aktif.
11. **Divisi task.** Tidak bisa diubah setelah task dibuat.
12. **Status sistem.** Admin dan Direksi.
13. **Batas minimal.** Minimal satu Direksi atau Admin manusia yang aktif. Revisi 79: minimal satu Admin manusia aktif, dan Admin mengelola semua akun (`docs/direksi.md` Revisi 79).

## Riwayat keputusan

- 2026-12-08: O0 ditulis dari keputusan Rifky di revisi 63.
- 2026-12-08: jawaban Rifky untuk 13 pertanyaan (bagian 9). Aturan level nomor 7 menggantikan usulan pengelolaan akun per divisi.
- 2026-12-08, O1: pemeriksaan Commerce pindah ke 000033 (O2), karena 000032 tidak menyentuh data divisi selain mengosongkan divisi Admin dan akun layanan.
- 2026-12-08, O1: `/auth/me` memakai `modify_all` dan `modify_divisions` (bukan `"all"`), ditambah `assignable_roles` dan `module_role`.
- 2026-12-08, O1: mematikan penanda akun layanan wajib menyebut peran baru (yang boleh diberikan pelaku) dan divisinya, karena akun layanan tidak berdivisi; sebelumnya otomatis menjadi Manajer.
- 2026-12-08, O1: peran modul sementara sampai O2 (`access.ModuleRole`): Direksi diperlakukan seperti Manajer dan SPV seperti Staf di task, Aktivitas, Timeline, dan Whiteboard. Akses tambahan Timeline dan Notes (revisi 38) tetap hanya untuk Staf; untuk SPV diputuskan di O2 atau O3.
- 2026-12-08, O1: sampai O2 divisi task baru diambil dari PIC pertama yang berdivisi, atau divisi pembuat bila tidak ada; ditolak bila keduanya tidak berdivisi.
- 2026-12-08, O1: matriks Aktivitas diperbaiki: Manajer sekarang tidak punya baris (dokumen O0 keliru menyebut Manajer mengisi barisnya sendiri).
- 2026-12-08: rilis sekali di akhir O6, commit per tahap (bagian 8). Latihan migrasi dengan backup produksi digabung di O6.
- 2026-12-08, O2: peran dasar task `task_role` (`/auth/me`): Direksi, Manajer, SPV, dan akun layanan `manager`, Staf `staff`, Admin `admin`. Hak per task dihitung `task.Actor.On(divisi task)`: pemimpin divisi task (Manajer dan SPV divisinya, Direksi, AI) memakai aturan Manajer; anggota divisi, atau PIC task dan PIC sub task dari divisi lain, memakai aturan Staf; selain itu hanya baca. `module_role` tetap untuk Timeline dan Whiteboard sampai O3 dan O4.
- 2026-12-08, O2: divisi task ditetapkan saat dibuat dan tidak berubah: divisi pembuat; Direksi dan AI wajib memilih (`division_id`, 400 "Pilih divisi task."). Akun berdivisi yang mengirim divisi lain ditolak 400. Kemunculan seri memakai `task_series.division_id`.
- 2026-12-08, O2: label: Manajer hanya membuat, mengubah, dan menonaktifkan label divisinya (403); label untuk semua divisi oleh Direksi, Admin, AI; SPV tidak. Memasang label di task, juga oleh Manajer, hanya label divisi task atau label semua divisi.
- 2026-12-08, O2: Aktivitas: baris milik Staf dan SPV manusia. Isian orang lain diubah pemimpin divisi orang itu saat ini (bukan divisi baris), di tanggal berapa pun. Ekspor per divisi untuk pemimpinnya; tanpa divisi (semua) hanya Direksi dan AI. `daily_activities.division_id` diisi divisi orangnya saat baris dibuat, disimpan untuk riwayat; filter halaman memakai divisi orangnya saat ini.
- 2026-12-08, O2: filter divisi papan, Arsip, dan Aktivitas: tanpa parameter berarti divisi sendiri; `division=all` (papan, Arsip) atau `divisi=semua` (Aktivitas) untuk semua divisi. Akun tanpa divisi melihat semua divisi sebagai bawaan. Event realtime task membawa `division_id`; papan dan Arsip yang tersaring ke divisi lain tidak memuat ulang.
- 2026-12-08, O2: baris Aktivitas tetap hanya untuk Staf dan SPV. Dicek atas permintaan Rifky: sejak revisi 21 kode hanya menerima isian untuk akun Staf (`requireStaffOwner`, `myActivities`, kolom `u.role = 'staff'`), O1 menambah SPV, dan matriks bagian 2 sudah dikoreksi di O1 menjadi "Manajer tidak punya baris". Di DB dev sebelum O2 pemilik isian hanya dua Staf (staf.uji 4 jam, staf.a 1 jam, Juli sampai Desember 2026). Tidak ada baris yang hilang dari tampilan: `ListActivityPeople` tetap menampilkan akun apa pun yang punya isian di rentang itu, apa pun perannya (mis. Staf yang kemudian jadi Manajer), hanya tanpa tombol ubah karena akun itu bukan pemilik baris. Data produksi dicek Rifky 2026-12-09: 0 baris isian aktivitas milik akun selain Staf, jadi aturan ini tidak menyembunyikan atau mengunci isian apa pun di produksi.
- 2026-12-08, O2: migrasi 000033 mengecualikan database bernama `*_test` (test lokal dan CI): Commerce dibuat bila belum ada, karena database test dikosongkan setiap test. Dev dan produksi tetap wajib punya tepat satu Commerce.
- 2026-12-09, O3: Timeline (launching, produksi, kehadiran) dan Important Notes per divisi (migrasi 000034). Hak tulis di satu divisi: pemimpin divisi itu (Manajer dan SPV divisinya, Direksi, AI) selalu; Staf hanya di divisinya dan bila punya akses Timeline atau Notes (revisi 38); Admin hanya baca. Pesan 403 untuk divisi lain: "Kamu hanya bisa mengubah Timeline divisimu sendiri.".
- 2026-12-09, O3: SPV otomatis punya akses Timeline dan Notes di divisinya, seperti Manajer, sesuai matriks bagian 2. Alasannya: SPV memimpin divisi bersama Manajer (menyetujui task dan mengubah Aktivitas anggota sejak O2), jadi tidak masuk akal ia butuh izin Manajer untuk menulis jadwal dan pengumuman divisinya. Penanda tersimpan tetap hanya untuk Staf (CHECK `users_access_staff_only` tidak berubah); form Pengguna menampilkan "SPV selalu punya akses ini di divisinya.". Catatan sementara O1 di "Menunggu jawaban Manajer" dihapus.
- 2026-12-09, O3: launching dan produksi masuk divisi pembuatnya; Direksi dan AI wajib memilih (`division_id`, 400 "Pilih divisi kartu ini."). Divisi kartu tidak berubah saat diubah, seperti divisi task (jawaban 11).
- 2026-12-09, O3: kehadiran masuk divisi orangnya saat ditulis. Akun tanpa divisi (Direksi, Admin, AI) tidak punya kehadiran (400). Mengganti orangnya memindah kartu ke divisi orang baru dan menuntut hak di kedua divisi. Mengubah kartu tanpa mengganti orangnya mempertahankan divisi kartu, walau orangnya sudah pindah divisi, supaya pemimpin divisi lama masih bisa merapikan riwayatnya (kalau divisi dihitung ulang setiap simpan, kartu itu hanya bisa diubah Direksi dan AI).
- 2026-12-09, O3: Important Notes per divisi: batas 50 catatan dan urutan `position` per divisi. Mengurutkan hanya saat melihat satu divisi (`can_reorder`); daftar "Semua divisi" dikelompokkan per nama divisi dan setiap catatan menampilkan nama divisinya.
- 2026-12-09, O3: filter divisi Timeline dan Important Notes di URL `?divisi=<id>` atau `?divisi=semua`, sama dengan Aktivitas (API `?division=`, kosong berarti semua). Bawaan divisi sendiri; Direksi, Admin, dan AI semua divisi. Divisi lain hanya baca: tombol Buat kartu dan form catatan tidak tampil, Ubah dan Hapus mengikuti `can_edit` per entri. Di "Semua divisi" tombol per entri tetap mengikuti `can_edit` (bagian 6), dan isian baru masuk divisi sendiri; Direksi dan AI memilih satu divisi dulu, dengan petunjuk "Pilih satu divisi di filter untuk membuat kartu.".
- 2026-12-09, O3: migrasi 000034 hanya menambah kolom baru (diisi Commerce), tidak menimpa nilai lama, jadi tidak ada baris di `org_migration_backup`. Turun membuang kolom dan indeksnya; isi dan urutan catatan tetap. Pengecualian database `*_test` sama dengan 000033.
- 2026-12-09, O3 (diputuskan Rifky): pemberian akses Timeline dan Notes ke Staf mengikuti aturan level akun (jawaban 7): Manajer ke Staf divisi mana pun, begitu juga Admin dan Direksi. SPV dan Staf tidak memberi akses. Akses yang diberikan tetap hanya berlaku di divisi Staf itu. Pembatasan "Manajer hanya Staf divisinya" di matriks lama dibuang. Kode sekarang sudah begini; O5 cukup mempertahankannya dan mengujinya di halaman Pengguna.
- 2026-12-09, O4: hak tulis Whiteboard dihitung per papan oleh service (`writeBoard` dengan `access.CanModify` pada divisi papan): papan bersama (Hub NVM dan papan yang dibuat langsung di Hub, `division_id` NULL) untuk semua kecuali Admin; papan divisi dan isinya untuk anggota divisinya, Direksi, dan akun layanan. `wbWriter` di router hanya menolak akun yang tidak bisa mengubah papan mana pun (Admin). `can_write` di jawaban papan, `can_write` di pilihan "Pindahkan ke papan", dan `can_restore` per batch Tempat sampah dihitung server. 403 untuk papan divisi lain: "Kamu hanya bisa melihat papan divisi ini.". `access.ModuleRole` dan `module_role` di `/auth/me` dibuang karena tidak ada modul yang memakainya lagi.
- 2026-12-09, O4: papan divisi dibuat migrasi untuk setiap divisi aktif (ditambah Commerce), dan untuk divisi baru dibuat saat Hub dibuka berikutnya, atas nama pembukanya (tidak perlu kait di halaman Divisi). Divisi nonaktif tidak mendapat papan baru; papan lamanya tetap. Judul papan divisi mengikuti nama divisinya (disamakan saat Hub dibuka). Papan divisi tidak bisa diganti nama, dihapus, atau dipindah ke papan lain oleh siapa pun, termasuk Direksi; ini lebih ketat dari bagian 3 ("selain Direksi"), karena memindah papan divisi ke subtree lain akan mengubah divisinya dan memecah aturan satu papan per divisi. Posisi kartunya di Hub tetap bisa digeser. Diputuskan Rifky 2026-12-09: berlaku untuk semua orang, termasuk Direksi.
- 2026-12-09, O4: nama Hub NVM hanya diganti Direksi (`can_rename` dari server; 403 "Hanya Direksi yang bisa mengganti nama Hub NVM."). Papan lain diganti namanya oleh yang boleh mengubah papan itu.
- 2026-12-09, O4: papan baru mewarisi divisi induknya (`InsertWbBoard`), termasuk papan dari template. Pindah kartu ke papan lain butuh hak ubah papan asal dan tujuan; papan yang ikut pindah beserta seluruh turunannya, termasuk yang ada di Tempat sampah, mengambil divisi papan tujuan (ke Hub berarti menjadi papan bersama), dalam transaksi yang sama.
- 2026-12-09, O4: komentar ditulis, diubah, dan dihapus hanya di papan yang boleh diubah pelaku. Menghapus komentar orang lain: di papan divisi pemimpin divisinya (Manajer dan SPV divisi itu, Direksi, AI); di papan bersama Manajer dan SPV divisi mana pun, Direksi, dan AI, seperti Manajer sebelum O4.
- 2026-12-09, O4: hub WebSocket menghitung hak tulis klien setiap kali klien bergabung ke papan; pesan tulis (pilih, pegang, seret, gambar, kunci, draf) di papan yang tidak boleh diubah dijawab `denied` dengan pesan yang sama dengan REST. Mengubah peran atau divisi seseorang menutup koneksi WebSocket-nya (`account.Update` mengembalikan `scope`), seperti menonaktifkan akun, supaya hak di hub tidak basi.
- 2026-12-09, O4: migrasi 000035 memindah semua isi Hub lama (kartu, garis, berkas, papan anak, termasuk yang di Tempat sampah) ke papan Commerce dengan posisi tetap. Judul akar lama disimpan di `org_migration_backup`. Turun memindah isi setiap papan divisi (bukan hanya Commerce, supaya isi divisi lain yang dibuat sesudah O4 tidak ikut terhapus) beserta riwayatnya kembali ke akar, lalu membuang papan divisi dan mengembalikan judul. Batas kedalaman papan tetap 8 dari Hub, jadi papan Commerce lama turun satu tingkat; produksi paling dalam 2 tingkat dengan 20 papan (dari Rifky), jadi tetap jauh dari batas.
- 2026-12-09, O4: dialog Tim Whiteboard tidak lagi menampilkan chip divisi kosong untuk Direksi, Admin, dan akun layanan yang tidak berdivisi sejak O1 (mereka tetap ada di "Semua divisi"). Ditemukan saat `uji-r51.mjs` macet di run pembanding sebelum O4.
- 2026-12-09, O5: halaman Pengguna dikelompokkan per divisi (urutan daftar divisi: aktif dulu, lalu nama) dengan kepala kelompok yang menempel saat digulir dan jumlah anggota; bila filter aktif jumlahnya "N dari M anggota". Kelompok "Tanpa divisi" (Direksi, Admin, akun layanan) paling akhir. Kolom Divisi dibuang dari tabel karena sudah menjadi kepala kelompok. Tabel mulai 1024 px, di bawahnya daftar kartu.
- 2026-12-09, O5: form akun layanan tidak menampilkan pilihan divisi dan hanya menampilkan peran Manajer, karena akun layanan selalu Manajer tanpa divisi (server sudah menolak yang lain). Pilihan Direksi tetap dari `assignable_roles`, jadi hanya tampil untuk Direksi.
- 2026-12-09, O5: halaman Divisi tetap bagian di Pengaturan (bagian 6 membolehkan). Divisi yang masih punya akun aktif tidak bisa dinonaktifkan: server menjawab 400 "Divisi X masih punya N akun aktif. Pindahkan atau nonaktifkan akunnya dulu di halaman Pengguna.", dan dialognya menampilkan alasan itu dengan tombol ke halaman Pengguna tanpa tombol Nonaktifkan. Sebelumnya divisi boleh dinonaktifkan dengan anggotanya tetap di dalam; sejak O4 divisi nonaktif tidak mendapat papan divisi dan tidak bisa dipilih, jadi anggota aktif di divisi nonaktif dibuat tidak mungkin (sejalan dengan jawaban 10).
- 2026-12-09, O5 (diputuskan Rifky): penolakan menonaktifkan divisi yang masih punya akun aktif dipertahankan sebagai keputusan tetap, dipindah dari "Menunggu jawaban Manajer" di `docs/sprint.md`.
- 2026-12-09, O5: filter divisi Audit log (`?division=<id>` atau `none`) memakai divisi pelaku saat ini lewat join, sesuai bagian 3; orang yang pindah divisi membawa catatan lamanya ke divisi baru. "Tanpa divisi" juga mencakup baris tanpa pelaku (Sistem, login gagal dengan username tak dikenal).
- 2026-12-09, O5: laporan akun uji produksi menjadi `deploy/sql/laporan-akun-uji.sql` (hanya baca, runbook bagian 5): akun di luar Commerce termasuk yang tanpa divisi, dengan task dibuat, jadi PIC, dan baris Aktivitas, lalu divisi selain Commerce dengan jumlah akun aktifnya.
- 2026-12-09, O5: data uji tampilan di DB dev dibuat `scripts/e2e/data-uji-o5.mjs` lewat API dengan sesi Direksi: 5 divisi "UJI O5 ..." dan 50 akun "uji.o5.01" sampai "uji.o5.50" (per divisi 1 Manajer, 1 SPV, 8 Staf, Staf ke-8 nonaktif, Staf pertama dengan akses Timeline). Dibersihkan dengan `--bersihkan` (menonaktifkan) lalu `scripts/data-uji-o5-hapus.sql` (hapus permanen, dev saja). Skenario 50 akun O6 memakai data ini.
- 2026-12-09, O6 (diputuskan Rifky): migrasi 000037 tidak ikut rilis revisi 63 dan 64. Rilis menaikkan 000032 sampai 000036; `org_migration_backup` tetap ada sekitar dua minggu supaya migrasi turun bisa memulihkan nilai lama bila harus mundur, lalu dibuang di rilis tersendiri. Berkas 000037 belum pernah dibuat, jadi tidak ada yang dipindah dari `backend/migrations`. (2026-12-10: 000037 dipakai revisi 66. 2026-12-11: 000038 dan 000039 dipakai revisi 68; pembuang memakai nomor kosong berikutnya saat dibuat.)
- 2026-12-09, O6: latihan migrasi membandingkan hash isi per tabel tanpa `updated_at` (trigger) serta `version`, `seq`, dan `resync_seq` di `wb_boards`, karena migrasi memakai UPDATE biasa yang menjalankan trigger, dan 000035 sengaja menaikkan versi papan akar supaya klien memuat ulang. Sisanya harus kembali persis sesudah turun (`scripts/latihan-migrasi.sql`, runbook bagian 10).
