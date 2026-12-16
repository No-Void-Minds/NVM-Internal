# Rancangan akses per divisi (revisi 68, P0)

Status: P0 dijawab Rifky 2026-12-11 (bagian "Jawaban P0"); P1 sampai P6 dikerjakan, kemajuannya di "Riwayat keputusan". Ditulis 2026-12-11. Dokumen ini menjadi acuan tahap P1 sampai P6, seperti `docs/organisasi.md` untuk revisi 63. Keputusan boleh berubah, tetapi perubahan dicatat di "Riwayat keputusan" di akhir.

Revisi 73 (`docs/direksi.md` keputusan 9, diubah 2026-12-16) mengubah aturan cocom di dokumen ini: cocom di divisi Commerce hanya melihat divisinya, meminta izin untuk divisi lain seperti Manajer, SPV, dan Staf, tidak membuka Hub, dan tidak pernah diperlakukan sebagai Manajer. Admin manusia satu-satunya yang melihat semua divisi; Direksi melihat Task, Arsip, dan Timeline semua divisi.

Revisi ini membalik dua keputusan revisi 63 (`docs/organisasi.md`, Ringkasan keputusan):

- "Semua orang bisa melihat semua divisi" diganti: hanya Direksi, Admin, dan cocom yang melihat semua divisi. Manajer, SPV, dan Staf melihat divisinya sendiri, dan divisi lain lewat izin.
- "Task tidak lintas divisi" diganti: PIC task dan PIC sub task boleh dari divisi lain, dengan persetujuan Manajer divisi PIC itu.

## Ringkasan keputusan Rifky (2026-12-11)

1. Melihat semua divisi tanpa izin: Direksi, Admin, dan cocom (akun layanan AI).
2. Manajer, SPV, dan Staf hanya melihat divisinya sendiri di Timeline, Task, Aktivitas, Arsip, dan Whiteboard.
3. Akses ke divisi lain lewat permintaan, per jenis (Timeline, Task, Aktivitas, Arsip, Whiteboard). Memilih divisi lain memunculkan popup "Minta akses ke Manajer <divisi>". Peminta memilih lama akses (pilihan cepat atau tanggal sendiri). Manajer divisi tujuan mendapat notifikasi, lalu Setujui atau Tolak. Akses hanya untuk melihat, bisa dicabut Manajer pemilik kapan saja, dan semua langkahnya diaudit.
4. Setiap divisi punya Manajer. Bila lebih dari satu, semuanya mendapat notifikasi dan cukup satu yang menyetujui.
5. Task lintas tim: semua peran yang bisa membuat task boleh memilih PIC task dan PIC sub task dari divisi lain. Task dibuat di divisi pembuat; PIC dari divisi lain berstatus "menunggu persetujuan" sampai Manajer divisi PIC menyetujui. Ditolak: PIC dilepas dan pembuat diberi tahu. Disetujui: task tampil di papan PIC dengan latar pink muda dan label "Dari tim <divisi>". Manajer divisi PIC bisa melihat task pinjaman itu, hanya lihat.
6. Whiteboard: Hub NVM hanya untuk Direksi. Yang lain langsung masuk papan divisinya. Breadcrumb tidak menautkan ke Hub. Papan divisi lain hanya lewat izin (poin 3).

## Jawaban P0 (Rifky, 2026-12-11)

Jawaban ini mengalahkan isi rancangan di bawahnya bila berbeda.

- a. Admin melihat Hub NVM, hanya lihat. Akun layanan (cocom) sama persis dengan Admin dalam hal melihat. Hub hanya diubah Direksi.
- b. Semua peran berdivisi boleh minta akses: Staf, SPV, Manajer.
- c. Maksimal 90 hari.
- d. Yang bisa dipinjam: Staf, SPV, dan Manajer. Persetujuan tetap ke Manajer divisi orang itu; Manajer yang dipinjam dan satu-satunya Manajer di divisinya menyetujui sendiri, bila ada Manajer lain cukup salah satu. Akun layanan tidak bisa dipinjam karena bukan PIC.
- Akun layanan (cocom): seperti Admin tetapi hanya lihat di seluruh fungsi. Melihat semua divisi, tidak membuat, mengubah, memindah, atau menghapus apa pun, tidak mengelola akun, divisi, atau label, dan tidak bisa menjadi PIC task maupun sub task. Membalik keputusan revisi 60 dan 61. Penugasan lama cocom sebagai PIC tidak diubah migrasi; query di bagian 10 mencarinya untuk ditangani manusia.
- e1 sampai e12 dan f: ikut saran. e6: halaman Pengguna tetap seperti revisi 63.

## 1. Fakta dari kode sekarang

Dibaca 2026-12-11 dari commit 2caed36 ditambah perubahan revisi 67 yang belum di-commit.

### Aturan lihat

- `access.CanView` (`backend/internal/access/access.go`) selalu `true` dan tidak dipanggil di mana pun. Tidak ada satu pun pemeriksaan "boleh melihat" di server. Semua pembatasan baca yang ada sekarang hanya filter tampilan bawaan.
- Filter divisi berupa satu nilai yang boleh NULL (NULL berarti semua divisi): `ListBoardTasks`, `ListArchiveTasks` (`division_id`), `ListActivityPeople`, `ListTimelineEvents`, `ListTimelineNotes`. Klien bebas mengirim `division=all` atau divisi mana pun.
- `GET /tasks/:id`, lampiran task (`/tasks/:id/attachments/:attachmentId`), lampiran aktivitas (`/activities/files/:fileId`), dan semua `GET /whiteboard/*` tidak memeriksa divisi.
- Berkas Whiteboard (`GET /whiteboard/files/:fileId`): `whiteboard.Service.OpenFile` tidak menerima pelaku sama sekali. Siapa pun yang login dan tahu id berkas bisa membukanya, termasuk berkas papan divisi terhapus (temuan L4 audit M6, `docs/hapus.md` bagian 8 nomor 6).
- Pencarian Whiteboard (`SearchWbBoards`, `SearchWbCards`) dan daftar papan untuk "Pindahkan ke papan" (`ListWbBoards`) mencakup semua papan yang belum dihapus.
- `GET /labels` mengembalikan label semua divisi. `GET /people` mengembalikan semua Staf, SPV, dan Manajer aktif dari semua divisi (calon PIC).
- Ekspor Excel Aktivitas (`GET /activities/export`, `activity/xlsx.go`) sudah dibatasi ke pemimpin divisi (`CanLead`), tanpa divisi hanya Direksi dan AI.
- Audit log: Manajer melihat seluruh kejadian (jawaban 9 revisi 63), termasuk judul task dan nama papan divisi lain di kolom nilai lama dan baru.

### Realtime

- `/api/tasks/ws` (`httpapi/task_live.go`): `publish` mengirim setiap event task (id, versi, `division_id`, aksi, nama pelaku) ke semua koneksi. `division_id` dipakai klien untuk menghemat muat ulang, bukan sebagai pengaman (`docs/organisasi.md` bagian 7). `publishTo` sudah ada untuk pesan ke satu pengguna (lonceng).
- `/api/whiteboard/ws` (`whiteboard/hub.go`): `join` menghitung `canWrite` per papan, tetapi tidak memeriksa boleh melihat. Siapa pun bisa bergabung ke papan mana pun dan menerima kehadiran, kursor, kunci, draf teks, dan perubahan kartu.
- `userSockets` (revisi 60) menutup semua koneksi seseorang saat sesinya berakhir. Mengubah peran atau divisi juga menutupnya (O4).

### Task dan PIC

- `task_assignees` dan `subtask_assignees` tidak punya status: baris ada berarti PIC aktif. Keduanya sudah punya hak DELETE (`deploy/sql/10-grants.sql`).
- Task wajib punya minimal satu PIC ("Pilih minimal satu PIC task.", `task/service.go` dan `task/changes.go`).
- O2 menolak PIC baru dari divisi lain. PIC lama dari divisi lain (data sebelum 000033 atau orang yang pindah divisi) tetap menempel dan ditandai `other_division`.
- `task.Actor.On(division, related)`: anggota divisi task atau orang yang terkait (PIC task atau PIC sub task) memakai aturan Staf; pemimpin divisi memakai aturan Manajer; selain itu hanya baca. Jadi PIC lintas divisi yang sudah disetujui otomatis mendapat hak Staf di task itu tanpa aturan baru.
- Kemunculan seri berulang mengambil PIC dari templat seri (`task_series`), tanpa memeriksa ulang divisi.

### Notifikasi

- `notifications.task_id` NOT NULL dan `kind` dibatasi CHECK sepuluh nilai (migrasi 000036). Notifikasi permintaan akses tidak punya task, jadi skema harus diubah.
- Isi Web Push tidak memuat nama pelaku (`docs/notifikasi.md` bagian 5, jawaban N0 nomor 4). Teks notifikasi di keputusan 3 dan 5 memuat nama peminta.
- Divisi tanpa Manajer dan SPV aktif mengalihkan permintaan task ke Direksi (jawaban N0 nomor 3). Kode tidak mewajibkan setiap divisi punya Manajer: menonaktifkan Manajer terakhir sebuah divisi tetap diizinkan.

### Whiteboard

- Hub NVM adalah papan akar (`is_root`). Di dalamnya papan divisi (`is_division_home`, satu per divisi) dan papan bersama (`division_id` NULL) yang dibuat langsung di Hub oleh siapa pun kecuali Admin sejak O4.
- Router frontend: `/whiteboard` membuka papan akar, `/whiteboard/:id` papan lain (`frontend/src/router/index.ts`).

### Lain-lain

- Migrasi terakhir sebelum revisi 68: 000037. Pembuang `org_migration_backup` belum dibuat dan memakai nomor kosong berikutnya saat berkasnya ditulis (golang-migrate tidak menjalankan berkas bernomor di bawah versi DB, jadi nomor tidak dipesan di depan).
- Jaringan keluar berbayar yang pernah dipakai uji: layanan Web Push (sudah diganti layanan tiruan di `uji-r64-n3.mjs`) dan Google Drive (`driveexport`). Revisi ini tidak memanggil keduanya secara langsung.

## 2. Matriks lihat

Istilah: "divisinya" berarti divisi akun itu. "Izin" berarti izin lihat yang masih berlaku untuk jenis dan divisi itu. "Terkait" berarti PIC task atau PIC sub task yang sudah disetujui, atau pembuat task. "Pemimpin PIC pinjaman" berarti Manajer divisi seorang PIC pinjaman yang sudah disetujui di task itu.

| Data | Direksi | Admin | cocom | Manajer | SPV | Staf |
|---|---|---|---|---|---|---|
| Task aktif (papan, detail, lampiran) | Semua | Semua | Semua | Divisinya, izin Task, terkait, pemimpin PIC pinjaman | Divisinya, izin Task, terkait | Divisinya, izin Task, terkait |
| Arsip (task Completed lama dan terhapus) | Semua | Semua | Semua | Divisinya, izin Arsip, terkait, pemimpin PIC pinjaman | Divisinya, izin Arsip, terkait | Divisinya, izin Arsip, terkait |
| Aktivitas Harian (sel, lampiran, ekspor) | Semua | Semua | Semua | Divisinya, izin Aktivitas (tanpa ekspor, pertanyaan 12f) | Divisinya, izin Aktivitas | Divisinya, izin Aktivitas |
| Timeline (launching, produksi, Kehadiran, Important Notes) | Semua | Semua | Semua | Divisinya, izin Timeline | Divisinya, izin Timeline | Divisinya, izin Timeline |
| Whiteboard papan divisi dan isinya (kartu, komentar, berkas, riwayat, Tempat sampah) | Semua | Semua | Semua | Divisinya, izin Whiteboard | Divisinya, izin Whiteboard | Divisinya, izin Whiteboard |
| Whiteboard Hub NVM dan papan bersama | Ya | Pertanyaan 12a | Pertanyaan 12a | Tidak | Tidak | Tidak |

Hak ubah tidak berubah dari revisi 63, dengan satu syarat tambahan: yang tidak boleh dilihat juga tidak boleh diubah. Izin selalu hanya lihat, jadi tombol ubah tidak tampil dan server menjawab 403.

Data yang tetap terbuka untuk semua yang login, karena dibutuhkan lintas divisi:

- Daftar divisi (`GET /divisions`), untuk memilih divisi tujuan permintaan akses.
- Calon PIC (`GET /people`): nama, username, peran, divisi, dan avatar semua Staf, SPV, dan Manajer aktif, karena keputusan 5 menampilkan anggota semua divisi di form task. Tidak memuat task, jumlah task, atau aktivitas orang itu.
- Profil orang (`GET /people/:id`) dan avatar, sama seperti sekarang.

## 3. Lapisan otorisasi

Satu tempat untuk aturan lihat, di paket `access`, seperti aturan ubah di revisi 63:

```go
// Kind: jenis izin (keputusan 3). Arsip dipisah dari Task karena keputusan menyebutnya terpisah.
type Kind string

const (
	KindTimeline   Kind = "timeline"
	KindTask       Kind = "task"
	KindAktivitas  Kind = "aktivitas"
	KindArsip      Kind = "arsip"
	KindWhiteboard Kind = "whiteboard"
)

// Grant: izin lihat yang sudah disetujui. Until dibandingkan dengan jam saat pemeriksaan, jadi izin yang lewat
// waktunya berhenti tanpa menunggu job apa pun.
type Grant struct {
	Kind     Kind
	Division int64
	Until    time.Time
}

// Subject ditambah Grants, dibaca sekali per request bersama baris sesi.
func SeesAll(s Subject) bool                                     // Direksi, Admin, cocom
func CanSee(s Subject, k Kind, division int64, now time.Time) bool // divisinya atau izin berlaku
func VisibleDivisions(s Subject, k Kind, now time.Time) (all bool, ids []int64)
func CanSeeHub(s Subject) bool                                   // pertanyaan 12a
func CanAskAccess(s Subject) bool                                // pertanyaan 12b
func CanApproveAccess(s Subject, division int64) bool            // Manajer divisi itu; cadangan bagian 5
```

- `Subject.Grants` diisi satu query berindeks (`user_id`, status disetujui, `until > now()`), hanya untuk akun yang tidak `SeesAll`. Sekitar 50 pengguna dan beberapa izin per orang, jadi biayanya kecil.
- Hubungan per task (terkait, pemimpin PIC pinjaman) dihitung di paket `task`, bukan di `access`, seperti hubungan pembuat dan PIC sekarang.
- Satu fungsi `task.Visible(sub, taskRow, now)` dipakai detail, lampiran, perpindahan, permintaan, dan event realtime.

### Penegakan per jalur

| Jalur | Aturan |
|---|---|
| `GET /board`, `GET /archive`, `GET /tasks` | Filter divisi menjadi daftar (`division_ids bigint[]`) dari `VisibleDivisions`, ditambah task terkait dan task pemimpin PIC pinjaman lewat `EXISTS`. `division=<id>` di luar daftar: 403 dengan kode `no_access` dan data divisi, supaya frontend memunculkan popup. `division=all` untuk yang tidak `SeesAll` berarti semua yang terlihat. |
| `GET /tasks/:id`, lampiran, `move`, `requests`, sub task, centang | `task.Visible` lebih dulu; tidak terlihat dijawab 404 (bukan 403), supaya keberadaan task divisi lain tidak bocor lewat id berurutan `T-xxxx`. |
| `GET /activities`, `/activities/files/:fileId` | Daftar divisi dari `VisibleDivisions(aktivitas)`; lampiran dicek dari divisi pemilik sel saat ini. |
| `GET /activities/export` | Tetap `CanLead` per divisi; izin tidak memberi ekspor (pertanyaan 12f). |
| `GET /timeline/events`, `/timeline/notes` | Daftar divisi dari `VisibleDivisions(timeline)`. |
| Semua `GET /whiteboard/*` | `whiteboard.Service` menerima pelaku di setiap baca. Papan dicek lewat `division_id` papan (papan bersama dan Hub lewat `CanSeeHub`). |
| `GET /whiteboard/files/:fileId` | `OpenFile` menerima pelaku dan memeriksa papan kartu pemakai berkas. Berkas tanpa kartu hidup (hanya di Tempat sampah) dicek dari papan kartu terakhirnya. Tidak boleh: 404. Menutup temuan L4. |
| Pencarian Whiteboard, "Pindahkan ke papan", Template | Query menerima daftar divisi terlihat dan `hub_ok`. |
| `GET /labels` | Label divisi terlihat ditambah label semua divisi (pertanyaan 12e nomor 6). |
| `GET /notifications` | Notifikasi untuk task yang tidak lagi terlihat (orangnya pindah divisi, izin habis) tetap tampil tanpa judul task: "Task divisi lain". |
| Audit log | Pertanyaan 12e nomor 5. |
| Push dan lonceng | Penerima notifikasi task dihitung dari hubungan task, jadi tidak berubah; PIC pinjaman yang masih menunggu tidak menerima `pic_task` sampai disetujui. |

## 4. Model data

Dua migrasi, keduanya dengan `up` dan `down` dalam satu transaksi, tanpa mengubah atau menghapus baris lama: `000038_akses_izin` (P1) dan `000039_pic_pinjaman` (P4). Nomor dari keputusan Rifky 2026-12-11 (Riwayat).

### Migrasi P1 (000038): izin akses dan notifikasi

```sql
CREATE TABLE access_requests (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  requester_id bigint NOT NULL REFERENCES users (id),
  division_id  bigint NOT NULL REFERENCES divisions (id),
  kind         varchar(12) NOT NULL CHECK (kind IN ('timeline', 'task', 'aktivitas', 'arsip', 'whiteboard')),
  -- Divisi peminta saat meminta; izin gugur bila peminta pindah divisi (bagian 6).
  requester_division_id bigint NOT NULL REFERENCES divisions (id),
  until        timestamptz NOT NULL,
  status       varchar(10) NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled', 'revoked', 'void')),
  decided_by   bigint REFERENCES users (id),
  decided_at   timestamptz,
  reject_note  text CHECK (reject_note IS NULL OR char_length(btrim(reject_note)) BETWEEN 1 AND 300),
  ended_by     bigint REFERENCES users (id),
  ended_at     timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT access_requests_other_division CHECK (division_id <> requester_division_id),
  CONSTRAINT access_requests_decided CHECK ((status = 'pending') = (decided_at IS NULL) OR status = 'cancelled')
);
-- Satu permintaan atau izin terbuka per orang, divisi, dan jenis. Izin yang lewat waktunya ditutup service
-- (status void) saat orang itu meminta lagi, karena now() tidak boleh dipakai di predikat indeks.
CREATE UNIQUE INDEX access_requests_one_open ON access_requests (requester_id, division_id, kind)
  WHERE status IN ('pending', 'approved');
CREATE INDEX access_requests_grants ON access_requests (requester_id, until) WHERE status = 'approved';
CREATE INDEX access_requests_division ON access_requests (division_id, status);
```

- Izin berlaku = baris `approved` dengan `until > now()`. "Kedaluwarsa" tidak disimpan sebagai status; tampilan menghitungnya dari `until`.
- `revoked`: dicabut Manajer pemilik. `cancelled`: dibatalkan peminta sebelum diputus. `void`: gugur karena peminta pindah divisi, dinonaktifkan, dihapus, atau meminta lagi setelah izinnya lewat.
- Satu baris per jenis. Popup boleh mencentang beberapa jenis sekaligus; server menulis satu baris per jenis dalam satu transaksi, dan Manajer menyetujui atau menolaknya bersama atau satu per satu.
- `until` disimpan sebagai akhir hari terpilih di zona kantor (23.59.59 WIB), dihitung server dari tanggal yang dikirim.

Perubahan `notifications`:

```sql
ALTER TABLE notifications ALTER COLUMN task_id DROP NOT NULL;
ALTER TABLE notifications ADD COLUMN access_request_id bigint REFERENCES access_requests (id);
ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN (
  -- revisi 64
  'pic_task', 'pic_subtask', 'task_ready', 'task_revision', 'task_completed', 'request_check', 'request_delete',
  'request_rejected', 'request_done', 'reminder_stale',
  -- revisi 68
  'access_request', 'access_approved', 'access_rejected', 'access_revoked', 'access_expiring',
  'borrow_request', 'borrow_approved', 'borrow_rejected'));
ALTER TABLE notifications ADD CONSTRAINT notifications_subject CHECK (
  CASE WHEN kind LIKE 'access_%' THEN access_request_id IS NOT NULL AND task_id IS NULL
       ELSE task_id IS NOT NULL END);
```

Nama constraint kind diperiksa dulu di DB dev (bawaan Postgres `notifications_kind_check`); migrasi memakai nama yang ditemukan.

### Migrasi P4 (000039): PIC pinjaman

```sql
CREATE TABLE pic_borrows (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  task_id      varchar(10) NOT NULL REFERENCES tasks (id),
  -- NULL berarti PIC task; terisi berarti PIC sub task.
  subtask_id   bigint REFERENCES task_subtasks (id) ON DELETE CASCADE,
  user_id      bigint NOT NULL REFERENCES users (id),
  -- Divisi PIC saat diminta: Manajer divisi ini yang menyetujui, walau PIC pindah divisi sesudahnya.
  division_id  bigint NOT NULL REFERENCES divisions (id),
  requested_by bigint NOT NULL REFERENCES users (id),
  status       varchar(10) NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending', 'approved', 'rejected', 'withdrawn')),
  decided_by   bigint REFERENCES users (id),
  decided_at   timestamptz,
  reject_note  text CHECK (reject_note IS NULL OR char_length(btrim(reject_note)) BETWEEN 1 AND 300),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX pic_borrows_one_open ON pic_borrows (task_id, COALESCE(subtask_id, 0), user_id)
  WHERE status IN ('pending', 'approved');
CREATE INDEX pic_borrows_division ON pic_borrows (division_id, status);

```

- Baris PIC pinjaman yang menunggu hanya ada di `pic_borrows`; baris `task_assignees` atau `subtask_assignees` baru ditulis saat disetujui (keputusan pelaksanaan di Riwayat). Semua query PIC lama tetap hanya melihat PIC aktif.
- Ditolak: tidak ada baris PIC yang ditulis; baris `pic_borrows` tetap sebagai riwayat dengan alasannya.
- `withdrawn`: pembuat atau pemimpin divisi task melepas PIC pinjaman dari form (menunggu maupun sudah disetujui), atau task dihapus.
- `task_borrowed_into(task, divisi)`: ada pinjaman `approved` dari divisi itu yang PIC-nya masih memegang task atau sub task-nya. Dipakai papan, aturan lihat Manajer divisi PIC, dan realtime.
- PIC lama dari divisi lain (sebelum revisi 68) tidak punya baris `pic_borrows`, tetap aktif, dan tidak tampil sebagai kartu pinjaman.

### Grants

Tidak ada tabel baru yang butuh DELETE: permintaan dan pinjaman tidak pernah dihapus, hanya berganti status. Pelepasan PIC memakai DELETE di `task_assignees` dan `subtask_assignees` yang sudah ada. Daftar DELETE di `deploy/sql/10-grants.sql` tetap 15 tabel; hak SELECT, INSERT, UPDATE untuk tabel baru datang dari `ALTER DEFAULT PRIVILEGES`.

### Jalur turun

- P4 turun (000039, dijalankan lebih dulu): PIC pinjaman yang masih menunggu menjadi PIC aktif biasa (tidak dihapus, supaya tidak ada task tanpa PIC), notifikasi `borrow_%` dihapus, kolom `borrow_id` dan tabel `pic_borrows` dibuang, `task_borrowed_into` kembali selalu false.
- P1 turun (000038): hapus notifikasi berjenis `access_%` (turunan, bisa dibuat ulang tidak), kembalikan CHECK dan NOT NULL `task_id`, buang `access_request_id`, buang `access_requests`. Ringkasan izin yang hilang dicetak lewat `RAISE NOTICE` (jumlah per status), dan jejaknya tetap di audit log.
- Latihan dengan salinan produksi memakai `scripts/latihan-migrasi.sh` (naik, turun, naik; versi awal dari dump). Hash tabel lama harus sama setelah turun; `notifications` hanya berbeda di baris jenis baru.

## 5. Alur permintaan akses

1. Peminta memilih divisi lain di filter atau tautan (papan Task, Arsip, Aktivitas, Timeline, atau papan divisi lain di Whiteboard). Server menjawab 403 `no_access` berisi divisi, jenis, Manajer tujuan, dan status permintaan yang sudah ada.
2. Popup "Minta akses ke Manajer <divisi>":
   - Jenis: halaman yang sedang dibuka sudah tercentang; jenis lain bisa ikut dicentang.
   - Lama: 1 hari, 3 hari, 1 minggu, 2 minggu, 1 bulan, atau "Sampai tanggal" (pemilih tanggal, maksimal pertanyaan 12c). Ringkasan di bawahnya: "Berlaku sampai Jumat, 19 Desember 2026, 23.59 WIB."
   - Catatan opsional untuk Manajer, maksimal 300 karakter.
   - Tombol "Kirim permintaan" dan "Batal".
3. Server menulis `access_requests`, audit `access_requested`, dan notifikasi `access_request` ke setiap Manajer aktif divisi tujuan. Teks lonceng: "<nama>, Manajer Commerce, minta melihat Task timmu sampai 19 Des." Isi push mengikuti pertanyaan 12e nomor 2.
4. Manajer menyetujui atau menolak dari lonceng atau halaman Akses. Penolakan wajib alasan singkat. Permintaan yang sudah diputus Manajer lain tampil "Sudah disetujui oleh <nama>", tombolnya hilang (seperti `can_resolve` di revisi 64).
5. Peminta mendapat `access_approved` atau `access_rejected`. Halaman yang masih terbuka memuat ulang lewat pesan `access_changed` di `/tasks/ws`.
6. Manajer mencabut kapan saja: status `revoked`, audit `access_revoked`, notifikasi `access_revoked` ke peminta.
7. Sehari sebelum habis: `access_expiring` ke peminta, sekali (pertanyaan 12e nomor 9).

Penyetuju bila divisi tujuan tidak punya Manajer aktif: Direksi, seperti jawaban N0 nomor 3 (pertanyaan 12e nomor 3). Direksi dan cocom juga bisa menyetujui dan mencabut izin ke divisi mana pun.

Semua langkah diaudit di kategori baru "Akses": `access_requested`, `access_approved`, `access_rejected`, `access_cancelled`, `access_revoked`, `access_void`. Kedaluwarsa tidak menulis audit karena tidak ada pelaku; halaman Akses menampilkannya dari `until`.

Batas: peminta paling banyak 20 permintaan per hari dan satu permintaan terbuka per divisi per jenis (indeks unik). Rute memakai `sameOrigin` dan `requirePasswordChanged` seperti rute tulis lain.

## 6. Kedaluwarsa dan pencabutan saat halaman terbuka

Server tidak pernah menunggu klien: setiap request REST membaca izin dengan `until > now()`, jadi detik setelah izin habis atau dicabut, semua baca ke divisi itu dijawab 403 `no_access` atau 404 untuk detail.

Supaya layar yang sedang terbuka tidak diam-diam basi:

- Pencabutan, penolakan, dan persetujuan mengirim `access_changed` lewat `publishTo` ke koneksi peminta.
- Job satu menit (bersama ticker pengingat yang sudah ada) mencari izin yang habis sejak putaran sebelumnya dan mengirim `access_changed` yang sama.
- Klien yang menerima `access_changed` memanggil ulang `/auth/me` (yang membawa daftar izin) dan memuat ulang halaman yang sedang dilihat. Bila divisi yang dibuka tidak lagi terlihat, halaman berganti ke keadaan terkunci: "Akses kamu ke Task Commerce berakhir pukul 14.05." dengan tombol "Minta akses lagi" dan "Kembali ke divisiku". Tidak ada isian yang hilang karena izin hanya untuk melihat.
- Whiteboard: hub mengeluarkan klien dari papan yang tidak lagi terlihat (`left` dengan alasan), menghapus kursor dan kehadirannya dari papan itu, lalu klien menampilkan keadaan terkunci yang sama.
- Event papan task: lihat bagian 7. Klien yang kehilangan izin berhenti menerima event divisi itu pada event berikutnya.
- Peminta pindah divisi, dinonaktifkan, atau dihapus: semua izin dan permintaannya menjadi `void` di transaksi yang sama (sudah ada titik kait: pengubahan divisi menutup WebSocket sejak O4).

## 7. Realtime

### `/api/tasks/ws`

- `taskLiveClient` menyimpan `Subject` beserta izinnya, dibaca saat koneksi dibuka dan diperbarui saat `access_changed`.
- `publishTask` membaca, dalam satu query, divisi task dan daftar `user_id` terkait (PIC aktif, PIC sub task aktif, pembuat) serta divisi PIC pinjaman yang disetujui. Event dikirim ke klien bila `SeesAll`, atau `CanSee(task atau arsip, divisi task, now)`, atau `user_id`-nya terkait, atau ia Manajer divisi PIC pinjaman.
- Event task yang menjadi tidak terlihat untuk seseorang (mis. PIC pinjaman ditolak) dikirim sekali sebagai `{t: "task_gone", task_id}` ke orang itu saja, supaya kartunya hilang dari papannya tanpa membocorkan isi.
- Uji: koneksi Staf divisi A tidak menerima event task divisi B, menerima setelah izin disetujui, berhenti setelah dicabut.

### `/api/whiteboard/ws`

- `join` memeriksa lihat lebih dulu. Papan yang tidak terlihat dijawab `denied` dengan kode `no_access`, tanpa daftar kehadiran dan kunci.
- Hub menyimpan divisi papan yang sedang dibuka klien, jadi pencabutan izin mengeluarkan klien yang tepat tanpa query per pesan.
- Siaran dari REST (`Changed`, `Deleted`, `Moved`, `Renamed`) tetap per papan; klien yang ada di papan itu sudah lolos `join`.

## 8. Task lintas tim

### Membuat dan mengubah task

- Daftar PIC di form task dan form sub task memuat anggota semua divisi, dikelompokkan per divisi (divisi sendiri paling atas). Orang dari divisi lain diberi tanda "Divisi Creative, perlu persetujuan Manajernya".
- Task dibuat di divisi pembuat (O2). PIC dari divisi lain disimpan dengan `pic_borrows` berstatus `pending`.
- Minimal satu PIC aktif: pertanyaan 12e nomor 4.
- Notifikasi `borrow_request` ke setiap Manajer aktif divisi PIC: "Staf kamu, <nama PIC>, diminta tim Commerce untuk T-0123 Video launching Q1. Setujui?" Push mengikuti pertanyaan 12e nomor 2.
- Sebelum disetujui PIC pinjaman tidak melihat task, tidak menerima `pic_task`, dan tidak dihitung di "Task saya". Pembuat dan Manajer divisi task melihat tanda "Menunggu persetujuan Creative" di kartu, form, dan detail.
- Disetujui: `borrow_approved` ke pembuat, lalu `pic_task` atau `pic_subtask` ke PIC seperti biasa. Ditolak: PIC dilepas, `borrow_rejected` ke pembuat dengan alasan.
- Mengganti PIC: PIC pinjaman yang dihapus dari form menjadi `withdrawn`. Menambah lagi orang yang sama membuat permintaan baru.
- Seri berulang: pertanyaan 12e nomor 7.

### Hak di task pinjaman

- PIC pinjaman yang disetujui memakai aturan Staf di task itu (`Actor.On` dengan `related`), sama seperti sekarang untuk PIC beda divisi.
- Manajer divisi PIC melihat task itu, hanya lihat: detail, lampiran, dan riwayat; tanpa tombol pindah, ubah, centang, atau permintaan. Ia bisa menarik persetujuannya? Tidak di rancangan ini; ia meminta pembuat melepas PIC. (Pertanyaan 12e nomor 8.)
- Pemimpin divisi task tetap menyetujui Ready ke Completed. Manajer divisi PIC tidak.

### Tampilan kartu pinjaman

- Di papan PIC pinjaman dan di papan Manajer divisi PIC: latar `--color-borrowed-bg`, border penuh 1 px `--color-borrowed-line`, dan label teks "Dari tim Commerce" di baris atas kartu. Makna tidak hanya dari warna: label teks selalu ada, juga terbaca pembaca layar (`aria-label` kartu ditambah "dari tim Commerce").
- Token baru (alasan: belum ada warna untuk "milik tim lain", dan warna status tidak boleh dipakai ulang untuk makna lain):

  | Token | Terang | Gelap |
  |---|---|---|
  | `--color-borrowed-bg` | `#fbe9f0` | `#2a1520` |
  | `--color-borrowed-line` | `#a3245a` | `#c75a86` |
  | `--color-borrowed-ink` (label) | `#8a1c4a` | `#f2a7c3` |

  Kontras dihitung dengan `contrast-check.py` antislop: teks ink di latar pink 14,64:1 (terang) dan 14,32:1 (gelap); ink-muted 5,51:1 dan 5,33:1; label 7,68:1 dan 9,04:1; border terhadap surface 7,10:1 dan 4,78:1 (syarat non-teks 3:1). Latar pink terhadap surface hanya 1,17:1 dan 1,12:1, jadi latar sengaja tidak dipakai sebagai satu-satunya pembeda.
- Papan Manajer divisi PIC: filter "Dipinjam tim lain" di bar filter papan, bawaan menyala, supaya kartu pinjaman bisa disembunyikan saat Manajer hanya ingin melihat task timnya.

## 9. Whiteboard tanpa Hub

- `/whiteboard` untuk yang tidak `CanSeeHub` dialihkan server ke papan divisinya: `GET /whiteboard/boards/root` menjawab 403 `no_access` berisi id papan divisi, lalu router frontend mengganti URL ke `/whiteboard/<id>` tanpa menambah riwayat. Tautan lama ke Hub dari luar ikut dialihkan.
- Breadcrumb dimulai dari papan divisi, bukan Hub. Tombol "kembali ke atas" berhenti di papan divisi.
- Kartu papan divisi lain hanya ada di Hub, jadi papan divisi lain dibuka lewat pemilih divisi di kepala Whiteboard ("Papan divisi lain") yang memunculkan popup minta akses bila belum ada izin.
- Pencarian dan "Pindahkan ke papan" hanya menampilkan papan yang terlihat dan boleh diubah.
- Papan bersama yang dibuat di Hub sesudah O4 hanya terlihat oleh yang `CanSeeHub` (pertanyaan 12e nomor 10 dan query di bagian 10).
- Akun tanpa divisi yang tidak `CanSeeHub` (bila jawaban 12a membatasi Admin atau cocom) mendapat pemilih divisi sebagai halaman awal Whiteboard.

## 10. Data produksi

Tidak ada baris yang dihapus atau diubah oleh migrasi naik. Yang berubah hanya siapa yang bisa melihat.

- Task: semua task tetap di divisinya. PIC lama dari divisi lain tetap PIC aktif dan tetap melihat task-nya.
- Papan Commerce: tidak disentuh. Anggota Commerce melihatnya sebagai papan divisinya.
- Hub NVM: tidak disentuh. Isinya (papan bersama dan kartu langsung di Hub) hanya terlihat oleh yang `CanSeeHub`. Sebelum rilis, Rifky menjalankan query hanya baca ini di produksi supaya Direksi bisa memindahkan papan bersama yang masih dipakai tim ke papan divisinya lewat "Pindahkan ke papan":

Query hanya baca di `deploy/sql/laporan-akses-r68.sql` (dijalankan test `TestLaporanAksesR68`, cara menjalankan di VM ada di kepala berkas): papan bersama dan kartu langsung di Hub, PIC lama beda divisi, task dan sub task aktif yang PIC-nya akun layanan, seri berulang yang templatnya menyebut akun layanan, dan divisi aktif tanpa Manajer aktif.

- Usulan penanganan task dengan PIC cocom (bukan migrasi): untuk task Requested dan On Progress, pembuat atau pemimpin divisinya mengganti PIC cocom dengan orang lewat form (sesudah rilis form menolak cocom sebagai PIC baru tetapi tetap menyimpan PIC lama, jadi bisa dilepas kapan saja). cocom tetap PIC aktif sampai dilepas: ia bisa melihat task itu, tetapi `serviceReadOnly` menahan semua tulisannya, jadi task yang hanya punya cocom sebagai PIC tidak akan bergerak sampai PIC manusia dipasang. Kemunculan seri berikutnya otomatis melewati cocom; seri yang PIC-nya hanya cocom berhenti membuat kemunculan (`errNoEligiblePIC`) sampai templatnya diubah.
- Notifikasi lama: tidak berubah. Notifikasi untuk task yang tidak lagi terlihat tampil tanpa judul (bagian 3).

## 11. UI per peran

Semua halaman dan komponen baru mengikuti Standar UI di `CLAUDE.md` dan aturan revisi 65 (`docs/mobile.md`): state memuat, kosong, galat; tap target 44 px; isian 16 px di ponsel; dialog berisi form menjadi lembar dari bawah di bawah 768 px dengan tombol di footer di atas keyboard; tanpa gulir horizontal di 320 sampai 1280 px.

### Popup minta akses

- Desktop: dialog di tengah, lebar 28rem. Ponsel: lembar dari bawah.
- Isi bagian 5 langkah 2. Bila sudah ada permintaan menunggu: "Permintaanmu ke Manajer Commerce masih menunggu, dikirim 10.12." dengan tombol "Batalkan permintaan". Bila ditolak terakhir kali: alasan penolakan tampil di atas form.
- Tanpa Manajer aktif: "Commerce belum punya Manajer aktif. Permintaan dikirim ke Direksi."

### Halaman Akses (`/akses`)

Satu halaman untuk semua permintaan, ditautkan dari lonceng, dari Profil, dan dari menu Lainnya di ponsel. Desktop: masuk menu navigasi sesudah Whiteboard untuk Manajer, dan di menu profil untuk peran lain.

- Tab "Permintaanku" (semua yang boleh meminta): menunggu, berlaku (dengan sisa waktu), selesai (ditolak, dicabut, habis, dibatalkan). Aksi: Batalkan untuk yang menunggu.
- Tab "Ke timku" (Manajer, dan penyetuju cadangan): menunggu dengan Setujui dan Tolak; berlaku dengan Cabut (dialog konfirmasi pendek, tetap di tengah di ponsel); riwayat. Juga daftar "PIC dipinjam tim lain" dengan Setujui dan Tolak untuk `pic_borrows`.
- Ponsel: tab menempel di atas, setiap permintaan satu baris ringkas (nama, divisi, jenis, sampai tanggal), ketuk membuka lembar detail dengan aksinya, seperti pola Pengguna di M5.

### Lonceng

- Item `access_request` dan `borrow_request` punya tombol Setujui dan Tolak langsung, seperti Tolak permintaan di revisi 64. Tolak membuka lembar alasan di ponsel.

### Tanda di halaman

- Saat melihat divisi lain lewat izin: satu baris di bawah judul halaman "Kamu melihat Task Commerce sampai 19 Des. Hanya anggota Commerce yang bisa mengubahnya."
- Filter divisi menampilkan semua divisi; divisi tanpa izin diberi ikon gembok dan teks "Perlu izin", memilihnya membuka popup.

### Whiteboard

- Non-Direksi: tanpa Hub, breadcrumb dari papan divisi, pemilih "Papan divisi lain" di kepala papan (ponsel: di menu Opsi papan dari M4).

## 12. Pertanyaan untuk Rifky

Setiap pertanyaan diberi saran. Sampai dijawab, rancangan memakai saran itu.

a. **Admin dan cocom di Hub NVM.** Keputusan 1 menyebut Admin dan cocom melihat semua, keputusan 6 menyebut Hub khusus Direksi. Saran: Admin boleh membuka Hub hanya lihat (seperti semua data lain untuk Admin), cocom boleh melihat dan mengubah Hub karena tugasnya lintas divisi. Manajer, SPV, Staf tidak.

b. **Siapa yang boleh meminta akses.** Saran: Manajer dan SPV saja. Kerja lintas tim untuk Staf sudah tertampung oleh task lintas tim (keputusan 5), dan membatasi peminta menjaga beban persetujuan Manajer tetap kecil. Bila Staf juga boleh, alur dan UI-nya sama.

c. **Batas maksimal tanggal sendiri.** Saran: 90 hari dari hari ini. Pilihan cepat paling lama 1 bulan. Izin yang perlu lebih lama diminta ulang, jadi Manajer pemilik meninjau lagi.

d. **Siapa yang bisa dipinjam lintas divisi.** Saran: Staf dan SPV dengan persetujuan Manajer divisinya. Manajer tidak bisa dipinjam (menjadi PIC task divisi lain), karena yang menyetujui adalah dirinya sendiri atau Manajer setara. cocom tanpa persetujuan, karena sudah boleh menjadi PIC di divisi mana pun (jawaban 3 revisi 63) dan tidak punya divisi.

e. **Temuan dari kode yang perlu keputusan:**

1. **Nomor migrasi.** Diputuskan 2026-12-11: revisi 68 memakai 000038 (P1) dan 000039 (P4); pembuang `org_migration_backup` memakai nomor kosong berikutnya saat dibuat.
2. **Nama di isi push.** Revisi 64 memutuskan isi push tanpa nama pelaku (N0 nomor 4), sedangkan teks keputusan 3 dan 5 memuat nama. Saran: lonceng memakai teks lengkap dengan nama; push tanpa nama, mis. "Permintaan lihat Task timmu sampai 19 Des" dan "Staf kamu diminta tim Commerce untuk T-0123".
3. **Divisi tanpa Manajer.** Kode sekarang mengizinkan divisi tanpa Manajer aktif. Saran: tidak dipaksa di database; permintaan ke divisi tanpa Manajer dialihkan ke Direksi, seperti N0 nomor 3. Query di bagian 10 menunjukkan divisi mana yang terdampak.
4. **PIC pinjaman satu-satunya ditolak.** Task wajib punya minimal satu PIC. Saran: task boleh dibuat bila semua PIC-nya pinjaman yang masih menunggu. Bila semua ditolak, task tetap di Requested dengan tanda "Belum ada PIC. Pilih PIC baru." untuk pembuat dan pemimpin divisinya, dan task tidak bisa dimulai sampai ada PIC aktif.
5. **Audit log Manajer.** Jawaban 9 revisi 63 membuka seluruh audit log untuk Manajer, termasuk judul task dan nama papan divisi lain. Saran: Manajer hanya melihat kejadian yang pelakunya anggota divisinya atau datanya milik divisinya, ditambah kejadian akses yang menyangkut divisinya. Direksi, Admin, cocom tetap semua.
6. **Label dan halaman Pengguna.** `GET /labels` membuka nama label semua divisi. Saran: hanya label divisi terlihat dan label semua divisi. Halaman Pengguna tetap seperti revisi 63 (Manajer mengelola SPV dan Staf semua divisi, aturan level jawaban 7), karena berisi akun, bukan kerja tim. Mohon konfirmasi.
7. **Seri berulang dengan PIC pinjaman.** Saran: persetujuan sekali untuk seluruh seri. Kemunculan berikutnya memakai PIC yang sudah disetujui tanpa permintaan baru, sampai seri dihentikan atau PIC dilepas.
8. **Manajer divisi PIC menarik persetujuan.** Saran: tidak ada tombol tarik di tahap ini; ia meminta pembuat atau pemimpin divisi task melepas PIC. Bila perlu, ditambah sesudah P6.
9. **Pemberitahuan sebelum izin habis.** Saran: satu notifikasi `access_expiring` sehari sebelum, hanya lonceng (tanpa push).
10. **Papan bersama di Hub.** Papan yang dibuat langsung di Hub oleh Manajer, SPV, atau Staf sesudah O4 tidak akan terlihat lagi oleh pembuatnya. Saran: migrasi tidak memindahkannya (divisinya tidak bisa ditebak); Direksi memindahkannya ke papan divisi sebelum rilis berdasarkan query di bagian 10.
11. **Isi jenis Timeline.** Halaman Timeline memuat launching, produksi, Kehadiran (dengan alasan sakit dan izin), dan Important Notes. Saran: izin Timeline mencakup keempatnya, karena keempatnya satu halaman; alasan Kehadiran tetap terlihat seperti revisi 38.
12. **Pembuat task yang pindah divisi.** Saran: tetap melihat task buatannya di divisi lama (sebagai "terkait"), tanpa hak ubah, seperti aturan pembuat O2.

f. **Ekspor Aktivitas dengan izin.** Saran: izin Aktivitas tidak memberi ekspor Excel. Ekspor tetap hanya untuk pemimpin divisi, Direksi, dan cocom, karena berkas Excel lepas dari kendali pencabutan.

## 13. Rencana tahap

Seperti revisi 63: commit per tahap, rilis sekali sesudah P6. P1 tanpa P2 akan memutus akses lintas divisi tanpa jalan meminta izin, jadi P1 sampai P5 tidak dirilis terpisah. Uji per tahap: `pra-deploy.sh`, `check.sh` tanpa warning, test Go baru, satu E2E `scripts/e2e/uji-r68-pN.mjs` di 1280 dan 360 px (ponsel 320, 390, 412 untuk tahap dengan UI baru), dan regresi yang disebut. Tidak ada uji yang memanggil layanan berbayar: Web Push lewat layanan tiruan `uji-r64-n3.mjs`, Google Drive tidak disentuh.

| Tahap | Isi | Uji khusus |
|---|---|---|
| P1 Fondasi lihat | Migrasi P1. `access.Kind`, `Grant`, `CanSee`, `VisibleDivisions`, `SeesAll`, `CanSeeHub`. Penegakan baca di papan, Arsip, detail dan lampiran task, Aktivitas dan lampirannya, Timeline, semua baca Whiteboard termasuk berkas (L4), pencarian, label, notifikasi tanpa judul. 403 `no_access` dan 404 untuk detail. Filter divisi bawaan tetap divisi sendiri. Belum ada UI permintaan. | Test tabel `access` per peran, jenis, izin berlaku, izin habis, dicabut. Test API per jalur: Staf divisi A tidak bisa membaca setiap jalur divisi B (termasuk berkas Whiteboard lewat id langsung dan pencarian). Naik, turun, naik migrasi di DB test. Regresi uji13 (semua mode), uji-r63-o2, o3, o4, uji-r66. |
| P2 Permintaan akses | Rute permintaan, batal, setujui, tolak, cabut; penyetuju cadangan; audit kategori Akses; notifikasi dan push; ticker kedaluwarsa dan `access_expiring`; popup, halaman `/akses`, aksi di lonceng, tanda "Kamu melihat ...", gembok di filter. | Test service alur penuh dan pagar (bukan Manajer divisi itu, permintaan ganda, tanggal lewat batas, peminta pindah divisi). E2E dua akun: minta, setujui dari lonceng, lihat, cabut, halaman terbuka berganti terkunci. uji-r64-n1, n3 (push tiruan), uji-r64-ajakan regresi. |
| P3 Realtime | Penyaring event `/tasks/ws` per klien, `task_gone`, `access_changed`; hub Whiteboard memeriksa lihat saat `join` dan mengeluarkan klien saat izin berakhir. | Test hub: klien tanpa izin tidak menerima event dan `join` ditolak; izin dicabut mengeluarkan klien. E2E dua browser. Regresi uji-r47, uji-kursor, uji-kunci, uji-restart. |
| P4 Task lintas tim | Migrasi P4. Pilihan PIC semua divisi, `pic_borrows`, persetujuan dan penolakan, notifikasi `borrow_*`, PIC pinjaman di `Actor.On`, kartu pinjaman pink, filter "Dipinjam tim lain", seri berulang, task tanpa PIC aktif. | Test service: PIC menunggu tidak melihat task dan tidak menerima `pic_task`; disetujui melihat dan bisa memindah sesuai aturan Staf; ditolak dilepas; satu-satunya PIC ditolak; seri. Kontras kartu pinjaman di kedua tema. E2E pembuat, Manajer divisi PIC, PIC. Regresi uji13 createtask, subtaskform, centang, completed; uji-r58, uji-r62, uji-r64-n2. |
| P5 Whiteboard tanpa Hub | Pengalihan `/whiteboard`, breadcrumb dari papan divisi, pemilih papan divisi lain dengan popup izin, pencarian dan "Pindahkan ke papan" per izin. | E2E per peran: non-Direksi tidak bisa membuka Hub lewat URL, API, WS, maupun pencarian; Direksi tetap. Regresi uji13 wb1 sampai wb5, uji-r51, uji-r65-m4. |
| P6 Gerbang akhir | Gerbang penuh dari worktree bersih seperti M6; perf A/B papan task, Aktivitas, dan Whiteboard terhadap commit produksi (filter daftar divisi dan `EXISTS` tidak boleh memperlambat papan lebih dari 10 persen); latihan migrasi dengan salinan produksi; audit keamanan seluruh perubahan revisi 68; daftar periksa rilis di runbook bagian 10; daftar uji perangkat. | Gerbang akhir penuh. |

## Riwayat keputusan

- 2026-12-11: P0 ditulis dari keputusan Rifky di revisi 68. Menunggu jawaban bagian 12.
- 2026-12-11: Jawaban P0 masuk (bagian "Jawaban P0"). P1 sampai P6 dikerjakan sekaligus.
- 2026-12-11, keputusan pelaksanaan (bukan aturan bisnis baru):
  - (Diganti 2026-12-11, lihat entri penomoran di bawah.) Awalnya satu migrasi `000039_akses_divisi` untuk izin, PIC pinjaman, dan notifikasi.
  - PIC pinjaman yang menunggu tidak ditulis ke `task_assignees` atau `subtask_assignees` (beda dari bagian 4). Barisnya hanya di `pic_borrows` sampai disetujui, lalu baru ditulis ke tabel PIC. Akibatnya semua query PIC lama (papan, notifikasi, "Task saya", hak Staf) tetap hanya melihat PIC aktif tanpa diubah. Kolom `borrow_id` di tabel PIC tidak ada.
  - Aturan lihat task ada di fungsi SQL `task_visible` dan `task_borrowed_into` (migrasi 000038; 000039 mengisi pemeriksaan pinjamannya), dipakai papan, Arsip, `/api/tasks`, dan pemeriksaan per task, supaya aturannya satu tempat.
  - Filter `?division=` di Aktivitas dan Timeline: tanpa filter, yang tidak melihat semua divisi mendapat divisinya sendiri (bukan gabungan divisi terlihat). Papan Task dan Arsip tanpa filter memuat semua task yang terlihat, termasuk task terkait dari divisi lain.
  - Migrasi DB dev (naik, turun, naik) dijalankan Rifky: skrip pembantu yang memuat `backend/.env` ditolak pemeriksa izin sesi ini. DB uji dinaikkan lewat `scripts/pra-deploy.sh`.
- 2026-12-11, P1 (fondasi lihat), kode selesai:
  - `access`: `Kind`, `Grant`, `SeesAll`, `CanSeeHub`, `CanSee`, `VisibleDivisions`, `CanAskAccess`, `CanApproveAccess`, `ReadOnly`. `CanModify` untuk data bersama (Hub) hanya Direksi; akun layanan tidak mengubah, tidak memimpin, tidak mengelola akun, divisi, atau label.
  - httpapi: izin dibaca sekali per request (`viewer`), 403 `no_access` berisi jenis dan divisi, semua rute `/tasks/:id` lewat `requireTaskVisible` (404).
  - Aktivitas (daftar, ekspor, lampiran), Timeline (acara dan catatan), label, audit log Manajer (e5), Whiteboard (setiap resolusi papan, breadcrumb tanpa Hub, pencarian judul dan isi, daftar Pindahkan, template, Tempat sampah, berkas lewat URL langsung), WS Whiteboard bergabung lewat jalur yang sama.
  - Akun layanan: `taskRole` hanya baca, bukan PIC baru (`Akun AI tidak bisa menjadi PIC task atau sub task.`), Timeline dan Whiteboard hanya lihat.
  - Uji: `access` (unit), `httpapi/akses_p1_db_test.go` (task, akun layanan, Aktivitas dan Timeline, Whiteboard).
- 2026-12-11, P1 selesai dan lolos:
  - Tambahan sesudah uji pertama: semua tulisan akun layanan ditahan satu middleware (`serviceReadOnly` di grup `app`, 403 `Akun AI hanya bisa melihat.`). Yang masih boleh hanya miliknya sendiri: `/api/me/`, notifikasi, push, dan To Do pribadi. Rute baru yang lupa memeriksa `ReadOnly` tetap tertutup.
  - Bug yang ditemukan uji: hitungan "Task saya" di profil memanggil papan tanpa viewer (selalu 0), sudah diperbaiki. Papan divisi baru dulu hanya dibuat saat Hub dibuka; karena orang divisi tidak lagi membuka Hub, pengalihan Hub sekarang juga membuat papan divisi yang belum ada.
  - Uji lama disesuaikan ke aturan revisi 68 (CLAUDE.md mengizinkan bila aturannya berubah): fixture Whiteboard bekerja di papan divisi Marketing, bukan Hub; akun AI tidak lagi dipakai sebagai PIC (diganti Staf); akun AI ditolak mengelola Staf dan mengisi Aktivitas; Manajer tanpa filter melihat Timeline divisinya, divisi lain 403.
  - Hasil: `./scripts/pra-deploy.sh` PASS 346, FAIL 0, SKIP 0 (DB uji versi 39). `./scripts/check.sh` lolos.
  - Belum: migrasi DB dev naik-turun-naik (oleh Rifky, perintah di laporan akhir).
- 2026-12-11, P2 (permintaan akses), kode selesai, E2E belum jalan:
  - Backend: rute `/api/akses` (daftar, target divisi, minta, batal, setujui, tolak, cabut), penyetuju cadangan Direksi, audit kategori Akses, notifikasi `access_*` di lonceng dan push (isi push tanpa nama), ticker satu menit untuk `access_expiring` dan `access_changed`, `/auth/me` membawa `sees_all`, `can_see_hub`, `can_ask_access`, `can_decide_access`, dan `grants`. Jenis `access_request`, `access_approved`, `access_rejected`, `access_revoked` bisa dibisukan untuk push di Profil; `access_expiring` hanya di lonceng.
  - Keputusan pelaksanaan: permintaan yang pemintanya sudah pindah divisi atau nonaktif ditolak saat diputus ("Peminta sudah pindah divisi atau nonaktif, jadi permintaan ini gugur.") dan barisnya digugurkan oleh `VoidStaleAccess`.
  - Frontend: popup minta akses (dipasang sekali di AppShell), keadaan terkunci dan banner "Kamu melihat" di Task, Arsip, Aktivitas, Timeline, filter divisi bertanda "(perlu izin)", "Semua divisi" disembunyikan di Aktivitas dan Timeline untuk yang tidak melihat semua divisi (server memang menjawab divisi sendiri), halaman `/akses` (tab Permintaanku dan Ke timku, lembar detail, tolak dengan alasan, cabut dengan konfirmasi), Setujui dan Tolak di lonceng, notifikasi task yang tidak lagi terlihat tampil "Task divisi lain". Pesan `access_changed` di `/tasks/ws` membaca ulang sesi lalu memuat ulang halaman.
  - Navigasi Akses: menu atas 1280 px hanya untuk Manajer (menu Direksi dan Admin sudah penuh), menu Lainnya untuk semua yang boleh meminta atau menyetujui, tautan di Profil.
  - Hasil: `./scripts/pra-deploy.sh` PASS 350, FAIL 0, SKIP 0. `./scripts/check.sh` lolos.
  - (Sempat tertahan sesi `.auth` dan migrasi DB dev; keduanya sudah dijalankan Rifky.)
- 2026-12-11, penomoran migrasi (keputusan Rifky): revisi 68 dipecah jadi `000038_akses_izin` (P1: `access_requests`, `task_visible`, notifikasi `access_*`) dan `000039_pic_pinjaman` (P4: `pic_borrows`, notifikasi `borrow_*`). Di 000038 `task_borrowed_into` selalu false; 000039 menggantinya dengan pemeriksaan `pic_borrows`, jadi query tidak berubah. Keadaan akhir sama dengan `000039_akses_divisi` sebelumnya, jadi DB uji yang sudah di versi 39 tidak perlu diulang. Pembuang `org_migration_backup` tidak lagi memesan 000038: golang-migrate hanya menjalankan versi di atas versi DB, jadi berkas bernomor lebih kecil yang ditambahkan belakangan tidak akan pernah jalan di produksi. Pembuang itu memakai nomor kosong berikutnya saat dibuat. Uji: `TestTurunNaik000038dan000039` (turun 39, turun 38, naik 38, naik 39 di transaksi).
- 2026-12-11, P2 selesai dan lolos: DB dev versi 39 (naik, turun, naik oleh Rifky). E2E di server uji 8082/5175: `uji-r68-p2` 39 pemeriksaan gagal 0 (1280 dan 360 px: terkunci, gembok filter, popup, setujui dari lonceng, papan terbuka berganti lewat `access_changed`, cabut dari halaman Akses, tolak dengan alasan, batal, Aktivitas dan Timeline tanpa Semua divisi, lembar detail ponsel, pagar API). Regresi: `uji-r64-n1` 74/0, `uji-r64-n3` 67/0, `uji-r64-ajakan` 116/0 (backend uji dengan kunci VAPID sekali pakai dan `PUSH_TEST_HOSTS`).
- 2026-12-11, P3 (realtime) selesai dan lolos:
  - `/tasks/ws`: koneksi menyimpan Subject beserta izinnya. Setiap event membaca audiens task sekali (`TaskLiveAudience`: divisi, pembuat, PIC task, PIC sub task, divisi PIC pinjaman yang disetujui dan masih memegang) sebelum dan sesudah perubahan. Event dikirim ke yang melihat semua divisi, yang melihat divisi itu untuk Task atau Arsip, orang terkait, dan Manajer divisi PIC pinjaman. Yang tadinya melihat lalu tidak lagi (dilepas dari PIC, task pindah divisi) menerima `{t: "task_gone", task_id}` tanpa isi; frontend menampilkannya sebagai "T-xxxx tidak lagi bisa kamu lihat." Task yang gagal dibaca hanya dikirim ke yang melihat semua divisi.
  - `accessChanged` memperbarui izin koneksi `/tasks/ws` dan Whiteboard lebih dulu, baru mengirim `access_changed`.
  - Uji Go: `TestAksesP3TaskLive` (Staf divisi lain tidak menerima event, menerima sesudah izin tanpa menyambung ulang, berhenti sesudah dicabut, PIC lintas divisi yang dilepas menerima `task_gone`), `TestAksesP3WhiteboardWS` (join tanpa izin `no_access`, dengan izin bergabung tetapi menulis ditolak, dicabut dikeluarkan dan kehadirannya hilang). `pra-deploy.sh` PASS 353, FAIL 0. `check.sh` lolos.
  - E2E: `uji-r68-p3` 18/0 (papan Semua divisi tidak dimuat ulang oleh task divisi tanpa izin; dengan izin task baru tampil langsung; 360 px). Regresi `uji-r47` 51/0, `uji-kursor` 200/0, `uji-kunci` 48/0. `uji-restart` butuh kredensial `DEV_*` (login sendiri), dijalankan di gerbang P6.
  - Uji E2E lama yang menaruh papan uji di Hub sebagai Staf atau Manajer dipindah ke papan divisi lewat `wbHome` di `scripts/e2e/sesi.mjs` (aturan Hub berubah di revisi 68). `uji13`, `uji-r60`, dan `uji-r63-o4` disesuaikan di P5.
- 2026-12-11, P4 (task lintas tim) selesai:
  - Backend: `task/borrow.go` (`placePIC`, `DecideBorrow`, `ListBorrows`, persetujuan sekali per seri), Create, Update, `setSubtaskPIC`, dan kemunculan seri memakai `pic_borrows`; `errOtherDivision` dihapus. Penyetuju = `AccessApprovers` divisi PIC (Manajer aktif divisi itu, Direksi bila tidak ada). Pelaku yang termasuk penyetuju langsung disetujui (mis. Manajer yang dipinjam dan satu-satunya Manajer divisinya, atau Direksi untuk divisi tanpa Manajer). Rute `POST /api/akses/borrows/:id/approve` dan `/reject` (alasan wajib), daftar `borrows` di `GET /api/akses`, `borrows` di detail task, `borrowed` di kartu papan, notifikasi `borrow_request`, `borrow_approved`, `borrow_rejected` di lonceng dan push (isi push tanpa nama, e2), audit `borrow_*` di kategori Akses dan riwayat task.
  - Keputusan pelaksanaan: Requested ke On Progress ditolak bila task tanpa PIC aktif ("Belum ada PIC aktif. Tunggu persetujuan PIC dari divisi lain atau pilih PIC baru."), jawaban e4. Penyetuju PIC pinjaman membaca judul task di lonceng walau belum bisa membuka task-nya; tombol lonceng membawanya ke halaman Akses. Kemunculan seri baru menyalin pinjaman yang pernah disetujui di seri itu sebagai `approved`; persetujuan PIC task pada kemunculan terbaru menambahkannya ke templat seri. Akun layanan di templat lama dilewati.
  - Frontend: pemilih PIC dikelompokkan per divisi (divisi task di atas, divisi lain "Divisi X, perlu persetujuan Manajernya"), akun AI tidak lagi ditawarkan; chip "menunggu persetujuan X"; detail "Belum ada PIC. Pilih PIC baru."; kartu pink dengan label "Dari tim X" (juga di nama tombol untuk pembaca layar); saklar "Dipinjam tim lain" (`?borrowed=hide`, hanya di klien); halaman Akses daftar "PIC dipinjam tim lain" dan "PIC dari divisi lain yang kamu minta", tab Ke timku terbuka lebih dulu bila ada yang menunggu; Setujui dan Tolak di lonceng; grup push di Profil. Teks audit `access_*` (sebelumnya tampil mentah) ikut ditulis.
  - Kontras token pinjaman (alat kontras antislop): label 7,68:1 terang dan 9,04:1 gelap; ink-muted di latar pink 5,51:1 dan 5,33:1; border terhadap surface 7,10:1 dan 4,78:1.
  - Uji: `task/borrow_db_test.go` (menunggu, setujui, tolak, bukan penyetuju, dua kali, dilepas, Manajer dipinjam, Direksi untuk divisi tanpa Manajer, sub task, seri). `TestO2PICSatuDivisi` disesuaikan. `./scripts/pra-deploy.sh` PASS 356, FAIL 0. E2E di server uji 8082/5175: `uji-r68-p4` 40/0 (PIC menunggu tidak melihat task dan tidak menerima `pic_task`, Manajer divisi PIC menyetujui dari halaman Akses, PIC lalu melihat task, kartu pink dan kontrasnya di kedua tema, saklar filter, tolak dengan alasan, 360 dan 1280 px). Regresi `uji-r58` 22/0, `uji-r62` 15/0, `uji-r64-n2` 67/0. Regresi uji13 (createtask, subtaskform, centang, completed) butuh kredensial `DEV_*`, dijalankan di gerbang P6.
- 2026-12-11, P5 (Whiteboard tanpa Hub) selesai dan lolos:
  - Backend: `GET /api/whiteboard/homes` (divisi aktif dan papan divisinya; `board_id` hanya untuk divisi yang boleh dilihat, jadi id papan divisi lain tidak bocor). Papan divisi yang belum ada dibuat saat daftar ini dibaca, sama seperti pengalihan Hub. Penegakan Hub, papan, berkas, pencarian, daftar Pindahkan, dan WS sudah di P1 dan P3.
  - Frontend: `/whiteboard` yang dijawab `no_access` dengan `home` diganti ke papan divisi lewat `router.replace` (tanpa riwayat baru, tombol kembali tidak memantul). Papan divisi lain tanpa izin, lewat URL atau dikeluarkan hub (`no_access` di WS, lalu muat ulang lewat REST yang membawa nama divisi), menampilkan `AccessLocked` dengan Minta akses dan Kembali ke divisiku; izin yang disetujui membuka papan tanpa muat ulang (`accessVersion`). Breadcrumb hanya menautkan ke Hub bagi yang boleh membukanya. Pemilih "Papan divisi lain" (`WbDivisionPicker`, lembar dari bawah di ponsel): tombol di kepala papan mulai 768 px, item di menu Opsi papan di ponsel; tidak tampil untuk Direksi, Admin, dan akun layanan karena mereka berpindah lewat Hub. Divisi tanpa izin membuka popup minta akses dari P2.
  - Keputusan pelaksanaan: memindah kartu ke papan yang tidak terlihat (Hub atau papan divisi lain) dijawab 400 "Papan tujuan tidak ditemukan.", sama dengan papan yang tidak ada, supaya keberadaannya tidak bocor.
  - Uji lama disesuaikan ke aturan revisi 68: `uji-r63-o4` (Staf dan Manajer di Hub dan papan divisi lain 403, tanda hanya baca lewat Admin, pindah antarsubtree oleh Direksi), `uji-r60` (akun layanan ditolak membuat task, berkomentar, dan menjadi PIC; label AI tetap di kursor, audit log, daftar pengguna), `uji13` (papan uji Whiteboard di papan divisi lewat `wbHomeOf`, skenario W1 menunggu pengalihan, template papan akar oleh Staf 403).
  - Uji: `TestAksesP1Whiteboard` ditambah pemeriksaan `/whiteboard/homes` sebelum dan sesudah izin. `pra-deploy.sh` PASS 356, FAIL 0. `check.sh` lolos. E2E di 8082/5175: `uji-r68-p5` 45/0 (API, WS, pengalihan tanpa riwayat, pemilih dan popup minta akses, keadaan terkunci, Direksi tetap di Hub, 1280 dan 360 px, kontras keterangan pemilih). Regresi `uji-r63-o4` 59/0, `uji-r60` 34/0, `uji-r51` 22/0, `uji-r65-m4` 160/0. `uji13` wb1 sampai wb5 butuh `DEV_*`, dijalankan di gerbang P6.
- 2026-12-11, P6 (gerbang akhir) dari worktree bersih (HEAD 2c6093a ditambah semua perubahan revisi 68, tanpa `scripts/uji-verify.sh`):
  - `check.sh` lolos di worktree dan repo utama (eslint 0 warning). `pra-deploy.sh` PASS 357, FAIL 0, versi test DB 39.
  - E2E di server uji 8082/5175, semua 0 gagal: r45 sampai r62, `uji-r63-o1` sampai `o5`, `uji-r64-*`, `uji-r65-m1` sampai `m5`, `uji-r66`, `uji-r68-p2` sampai `p5`, `uji-r68-audit` 144, `uji-kursor`, `uji-kunci`, `uji-lebar` (360, 768, 1024, 1280). Setelah perbaikan perf, skrip yang menyentuh papan, izin, dan pinjaman dijalankan ulang dan tetap 0 gagal.
  - Audit keamanan (`uji-r68-audit`): Staf, SPV, Manajer, dan cocom mencoba membaca dan mengubah divisi lain lewat papan, Arsip, detail dan lampiran task, Aktivitas dan ekspor, Timeline, semua jalur Whiteboard (papan, aktivitas, komentar, berkas, cari, template, sampah), WS, notifikasi, audit log, dan aksi izin dan pinjaman milik divisi lain. Tidak ada yang tembus. Kontrol positif per peran memastikan 403 bukan karena sesi rusak.
  - Temuan dan perbaikan: (1) `/whiteboard` untuk yang tidak melihat Hub sempat memanggil Hub dulu sehingga console mencatat 403; sekarang papan divisinya dicari lewat `/whiteboard/homes` lebih dulu. (2) Perf: setelah Postgres beralih ke generic plan, `task_visible` per baris membuat papan Task Staf dan Manajer dua kali lebih lambat (17 ms lawan 8 ms). Query daftar task kini memakai subquery `IN` tanpa korelasi, izin lihat ikut di query sesi (`GetSessionUser.grants`), dan penanda kartu pinjaman ikut di query papan (`BorrowedTaskIDs` dihapus). Hasil akhir terhadap commit produksi, median setelah 150 pemanasan: papan Task +2 sampai 3 persen, Whiteboard 0 sampai 8 persen, Aktivitas lebih cepat, Arsip +0,3 ms (12 persen, tidak termasuk kriteria). (3) Skrip audit sempat lolos palsu karena ganti password kena limiter; sekarang ada kontrol positif dan retry.
  - Uji lama disesuaikan ke aturan revisi 68: `uji-r63-o2` (PIC divisi lain jadi pinjaman, task divisi lain 404, Aktivitas dan ekspor divisi lain 403, filter bertanda perlu izin), `uji-r63-o3` (Timeline dan catatan divisi lain 403, tanpa Semua divisi), `uji-r64-n4` (8 kotak centang), `uji-r65-m1` (menu Akses).
  - Belum dijalankan di sini, perlu Rifky: `uji13` semua mode dan `uji-restart` (butuh DEV_* asli), `latihan-migrasi.sh` (butuh dump produksi), dan `deploy/sql/laporan-akses-r68.sql` di produksi sebelum rilis.
- 2026-12-11, setelah P6, hasil Rifky di backend dev 8080: `uji13` mode bawaan 339/0. Panel tanpa bar aksi untuk Admin di 360, 768, 1280, 1920 bukan regresi: Admin sudah hanya baca di task sejak Sprint 4 (`RoleAdmin`, e413a56) dan revisi 68 tidak mengubahnya. `uji-restart` gagal sebelum memeriksa apa pun karena pemanggil `wbHome` di skrip itu hanya mengembalikan body tanpa status HTTP; diperbaiki, cakupan tetap.
- 2026-12-14, uji13 semua mode oleh Rifky (5173), perbaikan:
  - Bug aplikasi: dialog "Pindahkan ke papan" kosong untuk semua yang tidak melihat Hub (Staf, SPV, Manajer). `GET /whiteboard/boards` mengirim papan divisi dengan `parent_id` Hub yang tidak ada di daftar, dan pohon dialog hanya mulai dari papan tanpa induk. Sekarang induk yang tidak terlihat dikirim null (papan divisi jadi akar pohon, id Hub tidak ikut terkirim). Pindah lewat seret kartu tidak kena. `TestAksesP1Whiteboard` memeriksa `parent_id` daftar ini. Ketahuan dari `uji13 wb3` (wbpindah).
  - Uji: `wbdasar` kembali dari papan anak ke papan divisi (bukan `/whiteboard`), pembersihan papan buatan UI memakai papan divisi, urutan Lainnya Akses lalu Arsip (sesuai bagian 11; juga di `beranda`). `activity`: cek "petunjuk tidak muncul di isian orang lain" terlewat 4 kali karena Staf tidak lagi melihat divisi lain dan Marketing hanya punya satu Staf; sekarang dibuat Staf sementara di divisi yang sama, diisi satu jam oleh Manajer, lalu dihapus. Ringkasan uji13 menyebut "catatan" beserta isinya, tidak lagi semua dihitung sebagai panel tanpa bar aksi.
