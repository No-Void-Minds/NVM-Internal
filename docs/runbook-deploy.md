# Runbook deploy NVM-Internal

Dijalankan Rifky di VM `nvm-server` (192.168.68.69, Ubuntu 26.04) sebagai user yang ada di grup `docker`. Hasil akhirnya: `https://novoidminds.xyz` lewat Cloudflare Tunnel `nvm-server`, berdampingan dengan compro (`127.0.0.1:8092`) dan doomsday (`127.0.0.1:8090`), memakai Postgres bersama di container `nvm-internal-postgres`.

| Hal | Nilai |
|---|---|
| Folder repo | `/srv/nvm-internal` |
| Berkas unggahan | `/srv/nvm-internal/storage`, milik UID dan GID **65532** (user `nonroot` di image distroless) |
| Cadangan | `/srv/nvm-internal/backup`, milik user VM, izin 700 |
| Port di host | `127.0.0.1:8094` (Nginx); backend tanpa port di host |
| Jaringan Docker | `172.30.94.0/24`, gateway `172.30.94.1` (compro `.92`, doomsday `.93`) |
| Database | `nvm_internal_prod`, role `nvm_internal_migrator` (pemilik, migrasi) dan `nvm_internal_app` (aplikasi) |

Superuser `nvm_internal` hanya dipakai sekali di langkah 2, tidak pernah oleh aplikasi. Database dev `nvm_internal` dan `nvm_internal_test` tidak disentuh.

## 1. Folder dan repo

`git clone` gagal kalau `/srv/nvm-internal` sudah ada dan berisi. Periksa isinya dulu; folder kosong dihapus dengan `rmdir` (yang menolak menghapus folder berisi, jadi aman). Folder berisi jangan dihapus sebelum jelas isinya apa.

```bash
ls -la /srv/nvm-internal 2>/dev/null
sudo rmdir /srv/nvm-internal                    # hanya bila kosong
sudo git clone https://github.com/No-Void-Minds/NVM-Internal /srv/nvm-internal
sudo chown -R "$USER": /srv/nvm-internal
cd /srv/nvm-internal

# Berkas unggahan ditulis backend sebagai UID 65532 (0600 untuk berkas, 0750 untuk folder).
sudo mkdir -p /srv/nvm-internal/storage
sudo chown -R 65532:65532 /srv/nvm-internal/storage
sudo chmod 750 /srv/nvm-internal/storage

mkdir -p -m 700 /srv/nvm-internal/backup
```

Kalau ada hard disk data terpisah (S14-01), mount ke `/srv/nvm-internal/storage` sebelum `chown`, lalu cek dengan `df -h /srv/nvm-internal/storage`.

## 2. Database, role, dan secret

Buat dua password dengan `openssl rand -hex 32` (hex tidak perlu di-URL-encode). Simpan di pengelola password; jangan ditulis di chat atau tiket.

```bash
openssl rand -hex 32   # password nvm_internal_migrator
openssl rand -hex 32   # password nvm_internal_app
openssl rand -hex 32   # JWT_SECRET
```

Buat role dan database. Password diminta interaktif, jadi tidak tertinggal di riwayat shell:

```bash
docker exec nvm-internal-postgres printenv POSTGRES_USER          # harus nvm_internal
docker cp deploy/sql/00-bootstrap.sql nvm-internal-postgres:/tmp/00-bootstrap.sql
docker exec -it nvm-internal-postgres psql -U nvm_internal -d postgres -f /tmp/00-bootstrap.sql
docker exec nvm-internal-postgres rm /tmp/00-bootstrap.sql
```

Baris terakhir keluaran skrip harus `public | nvm_internal_migrator`. Kalau pemiliknya lain, migrate nanti gagal "permission denied for schema public": template database di cluster ini hasil restore, jadi skema `public` di database baru tidak otomatis milik pemilik database. Perbaiki di dalam `nvm_internal_prod` (bukan di database `postgres`):

```bash
docker exec -it nvm-internal-postgres psql -U nvm_internal -d nvm_internal_prod \
  -c 'ALTER SCHEMA public OWNER TO nvm_internal_migrator' -c 'REVOKE CREATE ON SCHEMA public FROM PUBLIC'
```

Isi `deploy/.env`:

```bash
cp deploy/.env.example deploy/.env
chmod 600 deploy/.env
nano deploy/.env    # ganti setiap GANTI: DATABASE_URL (app), MIGRATOR_URL (migrator), JWT_SECRET
```

Cek nama jaringan Postgres sama dengan `PG_NETWORK` (`nvm-internal_default`):

```bash
docker inspect nvm-internal-postgres --format '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}'
```

Cek isi `.env` sebelum langkah 3, tanpa mencetak secret. Panjang `JWT_SECRET` harus 64, dan password di URL disamarkan:

```bash
set -a; source deploy/.env; set +a
echo "panjang JWT_SECRET: ${#JWT_SECRET}"                          # harus 64
echo "$MIGRATOR_URL" | sed -E 's#(://[^:]+:)[^@]*@#\1****@#'      # user harus nvm_internal_migrator
echo "$DATABASE_URL" | sed -E 's#(://[^:]+:)[^@]*@#\1****@#'      # user harus nvm_internal_app
```

**Setiap kali `deploy/.env` diubah:** source ulang (`set -a; source deploy/.env; set +a`) atau buka sesi SSH baru, lalu buat ulang container dengan `--force-recreate`. Variabel yang sudah di-export di shell mengalahkan isi `--env-file`, dan compose tidak membuat ulang container hanya karena isi env berubah.

```bash
docker compose --env-file deploy/.env -f deploy/docker-compose.yml up -d --force-recreate
```

## 3. Migrasi (A7)

Sama dengan compro: image `migrate/migrate` di jaringan Postgres, sebagai `nvm_internal_migrator`. Setelah setiap migrasi yang menambah tabel, jalankan `10-grants.sql`, karena hak DELETE diberikan per tabel.

```bash
cd /srv/nvm-internal
set -a; source deploy/.env; set +a

docker run --rm --network "$PG_NETWORK" -v "$PWD/backend/migrations:/migrations:ro" \
  migrate/migrate:v4.18.3 -path=/migrations -database "$MIGRATOR_URL" up
docker run --rm --network "$PG_NETWORK" -v "$PWD/backend/migrations:/migrations:ro" \
  migrate/migrate:v4.18.3 -path=/migrations -database "$MIGRATOR_URL" version   # harus 7

docker cp deploy/sql/10-grants.sql "$PG_CONTAINER":/tmp/10-grants.sql
docker exec "$PG_CONTAINER" psql -U nvm_internal_migrator -d nvm_internal_prod -f /tmp/10-grants.sql
docker exec "$PG_CONTAINER" rm /tmp/10-grants.sql
```

Hasil query terakhir di `10-grants.sql` harus tepat delapan belas tabel: `activity_attachments`, `audit_logs`, `direksi_views` (sejak migrasi 000045, revisi 78), `notifications` dan `push_subscriptions` (sejak migrasi 000036, revisi 64), `subtask_assignees`, `subtask_result_links` (sejak migrasi 000043, revisi 76), `task_assignees`, `task_deliverable_links` (sejak migrasi 000041, revisi 72), `task_labels`, `task_subtasks`, `user_sessions`, `user_todos`, `wb_boards`, `wb_cards` (sejak migrasi 000023, Whiteboard W1), `wb_connectors`, `wb_files`, `wb_link_previews` (sejak migrasi 000024, Whiteboard W3).

Cek bahwa role aplikasi tidak bisa mengubah skema (harus `permission denied`):

```bash
docker exec "$PG_CONTAINER" psql -U nvm_internal_app -d nvm_internal_prod -c 'CREATE TABLE coba (x int)'
```

## 4. Build dan nyalakan

Build pertama terjadi di VM (PC kantor tidak punya Docker). Dockerfile backend menggagalkan build bila binary tidak statis.

```bash
cd /srv/nvm-internal
docker compose --env-file deploy/.env -f deploy/docker-compose.yml up -d --build
docker compose --env-file deploy/.env -f deploy/docker-compose.yml ps        # frontend: healthy
curl -s http://127.0.0.1:8094/api/health                                     # {"database":"ok","status":"ok"}
curl -sI http://127.0.0.1:8094/ | grep -iE '^(content-security-policy|x-frame-options|cache-control):'
```

Karena `COOKIE_SECURE=true`, login lewat `http://127.0.0.1:8094` tidak bisa (browser tidak mengirim cookie Secure lewat HTTP). Login diuji lewat domain di langkah 7.

## 5. Akun Admin pertama

`seed` membuat divisi Marketing dan Creative serta akun Admin dengan password sementara (wajib diganti saat login pertama, minimal 6 karakter). Aman dijalankan berulang: akun yang sudah ada tidak diubah.

Di produksi akun Admin pertama bernama `adminit`.

```bash
P="$(openssl rand -base64 18)"; echo "Password sementara adminit: $P"
docker compose --env-file deploy/.env -f deploy/docker-compose.yml run --rm \
  --entrypoint /usr/local/bin/seed -e SEED_ADMIN_USERNAME=adminit -e SEED_ADMIN_PASSWORD="$P" backend
unset P
```

### Direksi pertama (revisi 63)

Peran Direksi hanya bisa diberikan Direksi lewat halaman Pengguna, jadi Direksi pertama dibuat sekali dengan `jadikan-direksi` setelah migrasi 000032. Perintah ini menampilkan ringkasan dan baru menulis bila dijawab `ya`. Ditolak bila akun tidak ada, nonaktif, akun layanan, sudah Direksi, atau sudah ada Direksi aktif. Tercatat di audit log dengan pelaku Sistem. Role aplikasi cukup, tidak perlu `MIGRATOR_URL`.

```bash
docker compose --env-file deploy/.env -f deploy/docker-compose.yml run --rm \
  --entrypoint /usr/local/bin/jadikan-direksi backend <username>
```

### Laporan akun uji (revisi 63 O5)

Hanya membaca. Menampilkan akun di luar Commerce (termasuk yang tanpa divisi) dengan jejak pemakaiannya, lalu divisi selain Commerce dengan jumlah akun aktifnya. Akun yang memang akun uji dinonaktifkan lewat halaman Pengguna; divisi baru bisa dinonaktifkan setelah tidak punya akun aktif.

```bash
cd /srv/nvm-internal
docker exec -i -e PGOPTIONS="-c default_transaction_read_only=on" nvm-internal-postgres   psql -U nvm_internal_migrator -d nvm_internal_prod < deploy/sql/laporan-akun-uji.sql
```

## 6. Cloudflare

Keadaan setelah deploy 2026-11-17 (Zero Trust, Networks, Tunnels):

| Tunnel | Mesin | Route |
|---|---|---|
| `nvm-server` | VM 192.168.68.69 | `novoidminds.xyz` ke `http://127.0.0.1:8094` |
| `nvm-tim-pc` | PC tim 192.168.68.68 | `dash.novoidminds.xyz` dan `studio.novoidminds.xyz` ke `http://127.0.0.1:8088` (Caddy, forward_auth ke `https://novoidminds.xyz/api/auth/verify`) |

- Revisi 74: blok `dash.novoidminds.xyz` di Caddyfile PC tim memakai `forward_auth https://novoidminds.xyz { uri /api/auth/verify?app=dashboard ... }`, supaya hanya Admin dan anggota Commerce yang lolos (403 untuk yang lain). Blok `studio.novoidminds.xyz` tetap `uri /api/auth/verify`. Ubah sesudah rilis revisi 74 naik (backend lama mengabaikan `app`, jadi urutan sebaliknya tetap aman tetapi belum membatasi), lalu `caddy reload`.
- Tulis `127.0.0.1`, bukan `localhost`, karena port hanya terikat di IPv4.
- Jangan isi HTTP Host Header (Additional application settings, HTTP Settings). Backend membandingkan Origin dengan Host asli (S12-15).

**HTTPS.** SSL/TLS, Edge Certificates: Always Use HTTPS menyala, HSTS `max-age` 6 bulan (tanpa preload).

**Rate limit login (A10).** Security, WAF, Rate limiting rules, satu aturan (paket Free):

- Ekspresi: `(http.host eq "novoidminds.xyz" and http.request.uri.path eq "/api/auth/login" and http.request.method eq "POST")`
- Per IP, 5 permintaan per 10 detik, aksi Block selama 10 detik (batas paket Free).
- Aturan ini lapis luar. Di backend masih ada limiter per IP asli (10 percobaan, lalu 1 per 30 detik) dan kuncian akun setelah 5 kali gagal.

## 7. Cek setelah hidup

1. Dari HP dengan **data seluler** (bukan Wi-Fi kantor), buka `https://novoidminds.xyz`, login sebagai `adminit`, ganti password sementara.
2. DevTools, Application, Cookies: `nvm_session` punya Domain `.novoidminds.xyz`, Secure, HttpOnly, SameSite Lax, kedaluwarsa sekitar 9 jam.
3. Setelah login, buka `https://novoidminds.xyz/api/auth/verify`: tab Network menunjukkan 204 dan header `X-NVM-User: adminit`, tanpa `Set-Cookie`.
4. Audit Log: baris "Masuk" dari HP mencatat IP seluler, bukan `172.30.94.1` atau `127.0.0.1`.
5. IP dari tunnel, di VM:

   ```bash
   curl -s -o /dev/null -H 'CF-Connecting-IP: 203.0.113.7' http://127.0.0.1:8094/api/health
   docker compose --env-file deploy/.env -f deploy/docker-compose.yml logs --tail=1 frontend   # mencatat 203.0.113.7
   ```

   Dari komputer lain di LAN, `http://192.168.68.69:8094` harus gagal tersambung (port hanya di 127.0.0.1).
6. Console browser bersih dari galat Content-Security-Policy di halaman Papan, Arsip, Profil (unggah foto), Pengguna, dan detail task (pratinjau lampiran gambar dan PDF, yang memakai `blob:`), serta dialog sel di Aktivitas yang Output-nya tautan file Drive (thumbnail dari `drive.google.com` dan `*.googleusercontent.com`).
7. `https://novoidminds.xyz/api/board` tanpa login: 401 dengan `Cache-Control: no-store`.
8. Revisi 74: `https://novoidminds.xyz/version.json` menjawab `{"version":"..."}` dengan `Cache-Control: no-store`, dan nilainya sama dengan `<meta name="nvm-version">` di sumber halaman. `https://novoidminds.xyz/api/auth/verify?app=dashboard` 204 untuk Admin dan akun Commerce, 403 untuk akun lain; `https://dash.novoidminds.xyz` dari akun Marketing kembali ke Timeline dengan pemberitahuan "Dashboard hanya untuk divisi Commerce dan Admin."

## 8. Backup, restore, dan job harian

Cron milik user VM (`crontab -e`). VM memakai UTC; jadwal dibuat setelah compro dan doomsday (19.00 dan 19.30 UTC):

```cron
# 20.00 UTC = 03.00 WIB: backup database dan storage (14 harian, 8 mingguan)
0 20 * * * /srv/nvm-internal/deploy/backup.sh >>/srv/nvm-internal/backup/cron.log 2>&1
# 20.30 UTC = 03.30 WIB: sesi kedaluwarsa, audit log login lebih dari 1 tahun, berkas yatim
30 20 * * * cd /srv/nvm-internal && docker compose --env-file deploy/.env -f deploy/docker-compose.yml run --rm -T backend maintenance >>/srv/nvm-internal/backup/maintenance.log 2>&1
# 20.45 UTC = 03.45 WIB: salinan berkas ke Google Drive (revisi 25). Baris ini baru dipasang setelah langkah
# persiapan di bagian "Salinan ke Google Drive" di bawah selesai.
45 20 * * * /srv/nvm-internal/deploy/drive-export.sh >>/srv/nvm-internal/backup/drive-cron.log 2>&1
```

Sebelum memasang cron, jalankan sekali dengan tangan:

```bash
/srv/nvm-internal/deploy/backup.sh && tail -1 /srv/nvm-internal/backup/backup.log      # OK db=... storage=...
docker compose --env-file deploy/.env -f deploy/docker-compose.yml run --rm -T backend maintenance --dry-run
```

`backup.log` berisi satu baris per run (OK atau GAGAL dan alasannya). Skrip keluar dengan kode bukan nol bila gagal. Berkas storage dibaca lewat container `alpine` sebagai UID 65532, jadi tidak perlu mengubah izin folder.

#### Snapshot storage inkremental (revisi 24)

Dump database tetap seperti sebelumnya. Storage tidak lagi di-tar setiap hari, tetapi disalin jadi snapshot di `backup/storage-snapshots/<stamp>/`:

- snapshot baru dikloning dari snapshot sebelumnya dengan hardlink, lalu hanya berkas baru yang benar-benar disalin dan berkas yang sudah hilang dari storage dibuang,
- berkas yang tidak berubah tidak memakan blok disk lagi, jadi lampiran 95 MB tidak tersalin 14 kali,
- retensi sama dengan sebelumnya: 14 snapshot harian, dan snapshot hari Minggu (bertanda berkas `.weekly` di dalamnya) disimpan 8 pekan,
- semuanya dikerjakan satu container `alpine` sebagai UID 65532 dengan `--network none` dan storage di-mount baca-saja. `rsync --link-dest` tidak dipakai karena rsync tidak ada di image itu dan memasangnya butuh jaringan.

Arsip `storage-*.tar.gz` lama **tidak dihapus**. Snapshot berjalan di sampingnya, dan arsip lama hilang sendiri karena aturan retensi harian yang sudah ada.

Baris log menjadi `db=... storage=... total=...`: `storage` adalah blok baru snapshot hari ini, `total` seluruh folder snapshot. Keduanya dihitung `du`, yang menghitung hardlink sekali.

Uji di VM, jalankan dua kali berturut-turut:

```bash
/srv/nvm-internal/deploy/backup.sh && /srv/nvm-internal/deploy/backup.sh
tail -2 /srv/nvm-internal/backup/backup.log
cd /srv/nvm-internal/backup/storage-snapshots

# Jumlah berkas harus sama di kedua snapshot (dan sama dengan storage).
for d in */; do echo "$d $(find "$d" -type f ! -name .weekly | wc -l)"; done
sudo find /srv/nvm-internal/storage -type f | wc -l

# Ukuran: tiap snapshot "terlihat" penuh, tetapi totalnya hampir sama dengan satu snapshot saja,
# karena du menghitung hardlink sekali.
du -sh */
du -sh .

# Bukti hardlink: jumlah tautan sebuah berkas harus 2 atau lebih (satu per snapshot).
sudo stat -c '%h %n' "$(sudo find . -type f ! -name .weekly | head -1)"
```

Kalau `du -sh .` kira-kira sebesar satu snapshot, bukan dua, snapshot inkrementalnya bekerja.

### Uji restore pertama (S14-04)

Catat jam mulai dan selesai; targetnya di bawah 4 jam.

```bash
cd /srv/nvm-internal
set -a; source deploy/.env; set +a
DUMP="$(ls -t backup/db-*.dump | head -1)"; SNAP="$(ls -1d backup/storage-snapshots/*/ | tail -1)"
date

# 1. Database kosong untuk uji, dimiliki migrator.
docker exec "$PG_CONTAINER" psql -U nvm_internal -d postgres -c 'CREATE DATABASE nvm_internal_restore OWNER nvm_internal_migrator'
docker exec -i "$PG_CONTAINER" pg_restore -U nvm_internal_migrator -d nvm_internal_restore --no-owner --exit-on-error <"$DUMP"

# 2. Bandingkan jumlah baris dengan produksi.
for db in nvm_internal_prod nvm_internal_restore; do
  docker exec "$PG_CONTAINER" psql -U nvm_internal_migrator -d "$db" -tAc \
    "SELECT '$db', (SELECT count(*) FROM tasks), (SELECT count(*) FROM users), (SELECT count(*) FROM task_attachments)"
done

# 3. Storage dari snapshot ke folder uji, lalu bandingkan jumlah berkas.
mkdir -p /tmp/restore-storage
sudo cp -a "$SNAP." /tmp/restore-storage/
sudo find /tmp/restore-storage -type f ! -name .weekly | wc -l
sudo find /srv/nvm-internal/storage -type f | wc -l
date
```

Snapshot adalah folder biasa, jadi satu berkas bisa diambil sendiri tanpa mengekstrak apa pun:

```bash
sudo cp -a backup/storage-snapshots/<stamp>/attachments/ab/<uuid> /srv/nvm-internal/storage/attachments/ab/
sudo chown 65532:65532 /srv/nvm-internal/storage/attachments/ab/<uuid>
```

Setelah dicatat, bersihkan database uji (`DROP DATABASE nvm_internal_restore` sebagai `nvm_internal`) dan `/tmp/restore-storage`.

Pemulihan sungguhan memakai langkah yang sama, dengan target `nvm_internal_prod` yang dikosongkan dulu dan storage disalin dari satu snapshot:

```bash
SNAP=backup/storage-snapshots/<stamp>
sudo rm -f "$SNAP/.weekly"                      # penanda retensi, bukan berkas aplikasi
sudo cp -a "$SNAP/." /srv/nvm-internal/storage/
sudo chown -R 65532:65532 /srv/nvm-internal/storage
```

`cp -a` dari snapshot tidak memakan ruang dua kali hanya bila targetnya di filesystem yang sama; ke `/srv` yang terpisah, berkasnya benar-benar disalin. Arsip `storage-*.tar.gz` yang masih ada tetap bisa dipakai dengan `tar -xzf` seperti sebelumnya.

### Salinan ke Google Drive (revisi 25)

Setiap malam VM menyalin berkas aplikasi ke Google Drive akun tim dengan struktur yang bisa dibaca orang. VM tetap tempat utama; Drive adalah arsip. Salinannya satu arah dan tidak pernah menghapus: berkas yang dihapus di aplikasi tidak diunggah lagi, tetapi salinan lamanya di Drive dibiarkan.

Struktur di Drive, di dalam folder induk `NVM Internal` yang dibuat rclone sendiri:

```
NVM Internal/
  Aktivitas/2026-11 November/Aktivitas Harian November 2026.xlsx    (ditimpa tiap malam)
  Aktivitas/2026-11 November/18 Rabu/<Nama Staf>/09.00-10.00 - <nama berkas>
  Task/2026-11/T-0012 <judul task>/Brief/<nama berkas>
  Task/2026-11/T-0012 <judul task>/Deliverable/<nama berkas>
  Task/2026-11/T-0012 <judul task>/Sub task 1 - <judul> (<PIC>)/<nama berkas>
  Backup Database/2026-11-18.dump.age
```

Yang mengerjakannya: `deploy/drive-export.sh`, tiga langkah. Pertama perintah `backend drive-export stage` menyusun pohon symlink bernama rapi di `/srv/nvm-internal/drive-staging` (symlink ke berkas di `/data/storage`, jadi tidak ada berkas yang tersalin dan tidak ada disk yang terpakai), menulis ekspor Excel bulan berjalan, dan mengenkripsi dump dengan age. Container rclone ikut memount storage di path yang sama dan dijalankan dengan `--copy-links`, supaya yang terunggah isi berkasnya, bukan symlink-nya. Kedua container rclone resmi menyalin folder itu ke Drive. Ketiga `backend drive-export record` mencatat berkas yang sudah terunggah di tabel `drive_exports`, menulis baris status untuk halaman Status, lalu membuang staging. Kalau langkah mana pun gagal, tidak ada yang tercatat dan malam berikutnya dicoba lagi.

#### 1. Membuat remote rclone dengan client OAuth sendiri

rclone memakai client OAuth milik tim sendiri, bukan client bersama bawaan rclone. Client bersama itu sedang dipensiunkan Google dan kuotanya dibagi dengan semua pengguna rclone di dunia. VM tidak punya browser, jadi izin Google diambil di laptop lalu hasilnya dipindah. **Jangan pernah mengirim token, client secret, atau isi `rclone.conf` lewat chat, dan jangan menempelkannya di tempat yang tidak perlu.**

**a. Project Google Cloud** (sekali saja, di [console.cloud.google.com](https://console.cloud.google.com), masuk dengan akun Google tim):

1. Buat project baru, misalnya `NVM Internal Drive`.
2. APIs & Services, Library: aktifkan **Google Drive API**.
3. **Google Auth Platform**:
   - Audience: **External**.
   - Data Access: tambah scope `https://www.googleapis.com/auth/drive.file` saja.
   - Branding: nama aplikasi, email dukungan, home page `https://novoidminds.xyz`, dan privacy policy `https://novoidminds.xyz/privasi/`. **Jangan unggah logo**: logo memicu verifikasi merek oleh Google, sedangkan tanpa logo aplikasi bisa dipakai langsung.
   - Audience: **Publish app** sampai statusnya **In production**. Di status Testing, token kedaluwarsa setelah 7 hari dan job malam berhenti diam-diam seminggu kemudian.
4. Clients: buat OAuth client bertipe **Desktop app**, lalu unduh berkas JSON-nya. Berkas ini berisi `client_id` dan `client_secret`; simpan di pengelola password, bukan di repo.

Dua hal di konsol yang terlihat seperti masalah tetapi wajar:

- Status Branding "not shown" (merek tidak ditampilkan) memang hasil dari tidak mengunggah logo dan tidak memverifikasi. Biarkan.
- **Jangan submit verifikasi.** `drive.file` bukan scope sensitif, jadi aplikasi tetap jalan In production tanpa verifikasi.

**b. Laptop** (rclone dari [rclone.org/downloads](https://rclone.org/downloads/)). `client_id` dan `client_secret` diambil dari berkas JSON tadi (kunci `installed.client_id` dan `installed.client_secret`):

```powershell
rclone config create nvmdrive drive scope drive.file client_id <client_id dari JSON> client_secret <client_secret dari JSON>
```

Pakai `rclone config create` dengan nilai tertulis seperti di atas, **bukan** `rclone authorize` dengan argumen JSON: tanda kutip ganda di dalam JSON dimakan PowerShell, dan hasilnya galat yang membingungkan.

Browser terbuka. Masuk dengan akun Google tim, lalu:

- Layar **"Google hasn't verified this app"** wajar untuk aplikasi tanpa verifikasi merek. Pilih Advanced, lalu lanjut ke aplikasinya.
- Izinkan akses. `drive.file` berarti rclone hanya bisa melihat dan mengubah berkas yang dia buat sendiri, bukan seluruh Drive akun tim.
- **Biarkan PowerShell menunggu sampai muncul `Got code`.** Menutup jendela PowerShell lebih awal membuat remote tersimpan tanpa token.

Periksa dari laptop bahwa remote-nya jalan:

```powershell
rclone about nvmdrive:
rclone ls "nvmdrive:NVM Internal"
```

Baris kedua kosong sebelum unggahan pertama. Setelah itu, perintah ini cara tercepat memeriksa isi Drive dari laptop. Lokasi berkas konfigurasi laptop dicetak `rclone config file`; blok `[nvmdrive]` di dalamnya yang dipindah ke VM.

**c. VM**: buat folder secrets lalu tempel blok `[nvmdrive]` dari laptop:

```bash
sudo install -d -o 65532 -g 65532 -m 711 /srv/nvm-internal/secrets
sudo nano /srv/nvm-internal/secrets/rclone.conf
```

Isinya lima baris kunci di bawah satu kepala, dengan nilai asli dari laptop:

```ini
[nvmdrive]
type = drive
client_id = <dari laptop>
client_secret = <dari laptop>
scope = drive.file
token = <dari laptop>
```

Dua catatan yang menghabiskan waktu kalau tidak disebut:

- **`sudo nano`, bukan `sudoedit`.** `sudoedit` menolak path yang induknya bisa ditulis user biasa, dan `/srv/nvm-internal` memang begitu.
- **Mode folder 711, bukan 700.** Isinya milik UID 65532 (container rclone), sedangkan `drive-export.sh` berjalan sebagai user VM dan memeriksa dulu apakah `rclone.conf` ada. Dengan 700, user VM bahkan tidak bisa menelusuri folder itu, jadi pemeriksaannya selalu gagal dan skripnya berhenti sebelum mulai. 711 memberi hak menelusuri (`x`) tanpa hak membaca daftar isi (`r`), dan berkasnya tetap 600 milik 65532, jadi isinya tetap tidak bisa dibaca user VM.

Kunci izinnya. Folder di-mount sebagai folder, bukan satu berkas, karena rclone menulis ulang berkas ini setiap kali token diperbarui:

```bash
sudo chown -R 65532:65532 /srv/nvm-internal/secrets
sudo chmod 711 /srv/nvm-internal/secrets
sudo chmod 600 /srv/nvm-internal/secrets/rclone.conf
```

Periksa isinya tanpa mencetak rahasia. Setiap angka harus **1**:

```bash
for k in '^\[nvmdrive\]' '^token *=' '^client_id *=' '^client_secret *='; do
  printf '%-20s %s\n' "$k" "$(sudo grep -c "$k" /srv/nvm-internal/secrets/rclone.conf)"
done
```

Angka 2 berarti bloknya tertempel dua kali (kejadian di nano saat tempel kedua). Perintah ini menyisakan blok pertama saja, lewat berkas sementara bermode 600 supaya isinya tidak pernah terbaca user lain, lalu ulangi pemeriksaan di atas:

```bash
sudo sh -c 'umask 077; f=/srv/nvm-internal/secrets/rclone.conf; awk "/^\[nvmdrive\]\$/{n++} n<=1" "$f" >"$f.baru" && chown 65532:65532 "$f.baru" && mv "$f.baru" "$f"'
```

Periksa remote-nya bisa dipakai dari VM, tanpa mencetak isi rclone.conf:

```bash
docker run --rm --user 65532:65532 -e XDG_CACHE_HOME=/tmp \
  -v /srv/nvm-internal/secrets:/config/rclone rclone/rclone:1.71.0 \
  --config /config/rclone/rclone.conf about nvmdrive:
```

**d. Kalau client_id diganti** (misalnya client lama dihapus atau dibuat ulang): `drive.file` berlaku per client, jadi client baru tidak bisa melihat folder `NVM Internal` buatan client lama dan membuat folder baru bernama sama. Akibatnya:

1. Catatan `drive_exports` harus dikosongkan, supaya semua lampiran terunggah ulang lewat client baru. Ini **DELETE di produksi**, jadi hanya dijalankan dengan izin Rifky, sesudah backup:
   ```bash
   docker exec -i nvm-internal-postgres psql -U nvm_internal_migrator -d nvm_internal_prod -c "DELETE FROM drive_exports"
   ```
   `drive_folders` dibiarkan: nama folder task dan sub task tetap sama di folder yang baru.
2. Jalankan `drive-export.sh` sekali, lalu periksa folder baru dengan `rclone ls "nvmdrive:NVM Internal"` dari laptop.
3. Hapus folder `NVM Internal` lama secara manual lewat Drive di browser. Folder lama itu yang tidak punya isi terbaru.

**e. Halaman privasi.** Tautan privacy policy di layar izin Google menunjuk `https://novoidminds.xyz/privasi/`. Halamannya berkas statis `frontend/public/privasi/index.html` (gayanya di `gaya.css` sebelahnya, karena CSP melarang `<style>` inline), disajikan Nginx lewat location `/privasi/` sendiri tanpa login. Halaman itu harus tetap tayang: jangan pindahkan ke dalam aplikasi Vue dan jangan beri syarat login. Pemeriksaan setelah deploy:

```bash
curl -s https://novoidminds.xyz/privasi/ | grep -o '<title>[^<]*'   # harus: <title>Kebijakan Privasi NVM Internal
```

#### 2. Kunci age untuk dump database

Dump berisi seluruh data akun dan isi task, jadi yang diunggah ke Drive hanya versi terenkripsi. Kunci privatnya tidak pernah ada di VM, jadi siapa pun yang bisa membaca Drive tetap tidak bisa membuka dumpnya.

Di laptop (age dari [github.com/FiloSottile/age/releases](https://github.com/FiloSottile/age/releases)):

```powershell
age-keygen -o nvm-backup-key.txt
```

Berkas itu memuat dua hal: baris `# public key: age1...` dan kunci privat `AGE-SECRET-KEY-1...`.

- Kunci privat disimpan di **dua tempat di luar VM**, misalnya hard disk eksternal yang disimpan di kantor dan satu lagi di pengelola password (sebagai catatan aman), atau di volume BitLocker atau VeraCrypt. Tanpa kunci ini dump di Drive tidak bisa dipulihkan, jadi kehilangan kunci sama dengan kehilangan cadangan itu.
- Kunci privat tidak pernah ditaruh di VM, di repo, atau dikirim lewat chat.

Kunci publiknya dimasukkan ke `deploy/.env` di VM (`sudo nano`, bukan `sudoedit`, dengan alasan yang sama seperti di atas):

```bash
sudo nano /srv/nvm-internal/deploy/.env
# DRIVE_BACKUP_AGE_RECIPIENT=age1contohkuncipublikyangpanjang...
```

Kalau variabel itu kosong, berkas aplikasi tetap diunggah dan dumpnya tidak, dengan alasannya tertulis di `drive.log`.

#### 3. Uji kering dan unggah pertama

Uji kering hanya menyusun staging dan mencetak daftar path, tanpa menyentuh database dan tanpa mengunggah apa pun:

```bash
/srv/nvm-internal/deploy/drive-export.sh --dry-run
```

Daftar path keluar di stdout, dan ringkasan per jenis di stderr, bentuknya seperti ini:

```
ringkasan staging:
  brief            4
  deliverable      2
  sub task         0
  aktivitas        0
  ekspor bulanan   1
  dump             2
dilewati:
  lampiran sudah dihapus           1
```

Periksa strukturnya: nama folder task, nama Staf, jam di depan nama berkas, dan ekspor bulanan. Kalau ada jenis yang nol padahal seharusnya ada isinya, bagian `dilewati` menyebut sebabnya. Tiga perintah baca untuk mendalaminya. Semuanya hanya membaca: query dijalankan dengan `default_transaction_read_only=on`, jadi salah ketik pun tidak bisa mengubah data:

```bash
docker exec -i -e PGOPTIONS="-c default_transaction_read_only=on" nvm-internal-postgres psql -U nvm_internal_migrator -d nvm_internal_prod -c "SELECT a.id::text AS lampiran, a.task_id, t.is_deleted AS task_dihapus, (a.subtask_id IS NOT NULL) AS di_sub_task, EXISTS (SELECT 1 FROM drive_exports d WHERE d.source_kind = 'task_attachment' AND d.source_id = a.id::text) AS sudah_tercatat, 'attachments/' || substr(a.id::text, 1, 2) || '/' || a.id::text AS path_di_storage FROM task_attachments a JOIN tasks t ON t.id = a.task_id WHERE NOT a.is_deleted ORDER BY a.uploaded_at"
```

```bash
docker run --rm --network none --user 65532:65532 -v /srv/nvm-internal/storage:/data/storage:ro alpine:3.22 sh -c 'find /data/storage/attachments -type f | head -20; echo "jumlah: $(find /data/storage/attachments -type f | wc -l)"'
```

```bash
docker exec -i -e PGOPTIONS="-c default_transaction_read_only=on" nvm-internal-postgres psql -U nvm_internal_migrator -d nvm_internal_prod -c "SELECT source_kind, source_id, drive_path, exported_at FROM drive_exports ORDER BY exported_at" -c "SELECT id, finished_at, ok, files, message FROM drive_export_runs ORDER BY id"; tail -5 /srv/nvm-internal/backup/drive.log
```

Yang pertama memperlihatkan apakah task-nya sudah dihapus, apakah berkasnya sudah tercatat, dan di path mana berkasnya seharusnya berada. Yang kedua memperlihatkan berkas yang benar-benar ada di disk, dibaca sebagai UID 65532 dengan storage `:ro`, jadi aman dijalankan saat aplikasi sedang dipakai. Yang ketiga memperlihatkan berkas yang sudah tercatat terunggah dan riwayat run: baris `drive_exports` tanpa run OK yang cocok berarti `record` pernah dijalankan tanpa unggahan. Setelah cocok, jalankan sekali sungguhan:

```bash
/srv/nvm-internal/deploy/drive-export.sh && tail -1 /srv/nvm-internal/backup/drive.log
```

Barisnya berbentuk `OK berkas=12 ukuran=48M`, atau `GAGAL ... pesan=...`. Lalu cek di Drive akun tim lewat browser, dan di aplikasi buka halaman **Status** (Admin): di bawah pemeriksaan koneksi ada "Salinan Drive terakhir" dengan waktu, OK atau galat, dan jumlah berkas.

Staging setelah run yang berhasil kosong isinya, karena dikosongkan perintah `record`. Foldernya sendiri tetap ada, karena itu titik mount container:

```bash
ls -la /srv/nvm-internal/drive-staging
```

Kalau uji kering mencetak daftar path tetapi `rclone copy` gagal dengan "source file not found", berarti symlink di staging menggantung: path storage di dalam container rclone berbeda dari yang dilihat backend. Keduanya harus `/data/storage`:

```bash
docker compose --env-file deploy/.env -f deploy/docker-compose.yml run --rm -T backend drive-export stage --dry-run </dev/null | head -5
ls -l /srv/nvm-internal/drive-staging/Task/*/*/Brief 2>/dev/null | head -3   # symlink harus menunjuk /data/storage/attachments/...
```

#### 4. Memulihkan dump dari Drive

Unduh dumpnya (di laptop, dari Drive lewat browser atau rclone), lalu dekripsi dengan kunci privat age:

```powershell
age --decrypt -i nvm-backup-key.txt -o 2026-11-18.dump 2026-11-18.dump.age
```

Setelah itu pindahkan `.dump` ke VM dan ikuti langkah di bagian **Uji restore pertama** di atas, dengan `$DUMP` menunjuk berkas itu. Berkas lampiran di Drive tidak terenkripsi, jadi bisa disalin langsung ke `/srv/nvm-internal/storage` bila perlu, tetapi namanya di Drive adalah nama yang dibaca orang, bukan UUID yang dipakai aplikasi: untuk pemulihan penuh pakai snapshot storage di VM, bukan Drive.

#### 5. Cron

Cron memanggil skripnya lewat path lengkap, jadi izin eksekusinya harus ada. Izin itu ikut di git (mode 100755),
dan `scripts/check.sh` memeriksanya untuk semua `deploy/*.sh`, karena di Windows git tidak merekam bit itu
sendiri dan `drive-export.sh` pernah ter-commit tanpa izin eksekusi. Setelah `git pull` di VM, pastikan:

```bash
ls -l /srv/nvm-internal/deploy/drive-export.sh   # harus -rwxr-xr-x
```

```cron
# 20.45 UTC = 03.45 WIB: salinan berkas ke Google Drive, setelah backup (20.00) dan job harian (20.30)
45 20 * * * /srv/nvm-internal/deploy/drive-export.sh >>/srv/nvm-internal/backup/drive-cron.log 2>&1
```

Bandwidth tidak dibatasi karena jalannya malam; rclone memakai `--transfers 2` dan percobaan ulang bawaannya.

### Salinan di luar VM (manual)

- Hard disk eksternal: salin `/srv/nvm-internal/backup` mingguan dengan `rsync -a`.
- PC IT: tarik lewat `scp` atau `rsync` dari VM.
- Laptop: hanya dalam bentuk terenkripsi, misalnya `gpg --symmetric --cipher-algo AES256 db-....dump` atau di volume BitLocker atau VeraCrypt. Dump berisi data akun dan isi task.

## 9. Impor Excel (Sprint 12 Bagian B, setelah pemetaan dari Manajer)

Impor memakai `nvm_internal_migrator`, karena `setval` pada nomor task tidak diizinkan untuk role aplikasi. Jalankan `--dry-run` dulu, cocokkan laporannya dengan Manajer, baru impor sungguhan. Impor menolak jalan bila masih ada baris yang ditolak.

```bash
cd /srv/nvm-internal
set -a; source deploy/.env; set +a
chmod 644 /tmp/impor/berkas.xlsx /tmp/impor/pemetaan-nama.csv   # dibaca UID 65532 di container
docker compose --env-file deploy/.env -f deploy/docker-compose.yml run --rm -T \
  --entrypoint /usr/local/bin/import-excel -e DATABASE_URL="$MIGRATOR_URL" \
  -v /tmp/impor:/impor:ro backend --file /impor/berkas.xlsx --map /impor/pemetaan-nama.csv --dry-run
```

Template pemetaan: `deploy/import/pemetaan-nama.example.csv` (kolom `nama_excel,username`).

## 10. Update versi dan rollback

### Sebelum deploy

Di laptop dev, sebelum commit fitur backend dan sebelum `git pull` di VM, jalankan dari root repo:

```bash
./scripts/pra-deploy.sh
```

Baris terakhirnya harus `PRA-DEPLOY LOLOS`. Skrip ini memuat `backend/.env` bila `TEST_DATABASE_URL` belum ada di env, menolak database test yang tidak berakhiran `_test` atau sama dengan database dev, memigrasikan `nvm_internal_test` di PostgreSQL lokal laptop ke versi terbaru (hanya `up`, jadi test DB tidak perlu dimigrasikan manual), menjalankan seluruh test backend tanpa cache, lalu `./scripts/check.sh`. Test yang SKIP dihitung gagal, tanpa pengecualian: bug 500 hapus task dengan `stop_series` (revisi 31) lolos ke produksi karena test DB yang menangkapnya SKIP tanpa ada yang sadar.

Output `-json` test disimpan di `backend/tmp/pra-deploy-test.json` (ditimpa setiap run, URL database disamarkan), untuk melacak test yang lambat.

Skrip yang sama dijalankan GitHub Actions (`.github/workflows/ci.yml`, job `pra-deploy`) untuk setiap push dan pull request ke `main`, dengan PostgreSQL 18 sementara dan role `nvm_dev` seperti di laptop. Output `-json`-nya tersimpan 7 hari sebagai artifact `go-test-json` di halaman run.

### Rilis dengan `deploy/rilis.sh`

Cara biasa menaikkan versi. Dijalankan di VM sebagai `nvmadmin`:

```bash
cd /srv/nvm-internal
./deploy/rilis.sh --uji     # cek saja, tidak mengubah apa pun
./deploy/rilis.sh           # rilis, minta konfirmasi "ya"
./deploy/rilis.sh --kembali # kembalikan image :sebelum, minta konfirmasi "ya"
```

Urutan `rilis.sh` tanpa opsi:

1. `git fetch`, target `origin/main`. Kalau sama dengan `HEAD`: "Tidak ada yang baru." dan selesai. Repo harus di branch `main`, tanpa perubahan lokal, dan bisa fast-forward.
2. Status CI commit target lewat GitHub API publik tanpa token: check run `pra-deploy` dari GitHub Actions harus `completed` dan `success`. Belum selesai, gagal, atau tidak ditemukan berarti berhenti. Tidak ada opsi untuk melewati cek ini. Tanpa token batasnya 60 permintaan per jam per IP.
3. Versi migrasi produksi harus terbaca dan tidak dirty.
4. Ringkasan: commit yang akan naik, migrasi baru (berkas di target dengan nomor di atas versi produksi), apakah `deploy/sql` berubah, dan peringatan bila `deploy/.env.example` berubah. Lanjut hanya bila diketik `ya`.
5. `./deploy/backup.sh`; baris terakhir `backup.log` harus `OK`.
6. Tag `nvm-internal-backend` dan `nvm-internal-frontend` `:latest` menjadi `:sebelum`.
7. `git merge --ff-only <commit target>`. Bukan `git pull`, supaya yang naik tepat commit yang CI-nya sudah dicek.
8. Bila ada migrasi baru: `migrate up` (image `migrate/migrate:v4.18.3` di `PG_NETWORK` dengan `MIGRATOR_URL`), lalu versi harus sama dengan migrasi terbaru dan tidak dirty. Bila ada migrasi baru atau `deploy/sql` berubah: `10-grants.sql` dijalankan sebagai `nvm_internal_migrator`. Berkas itu aman diulang, dan migrasi yang menambah tabel selalu butuh grants ulang walaupun `deploy/sql` tidak berubah. Cek keluarannya sama dengan daftar DELETE di langkah 3 (delapan belas tabel sejak migrasi 000045).
9. `docker compose up -d --build`.
10. Health check `http://127.0.0.1:8094/api/health` berulang sampai 60 detik.
11. Bila build atau health gagal:
    - Rilis tanpa migrasi: image `:sebelum` dipasang lagi, repo kembali ke commit lama, pesan "Rilis dibatalkan, versi lama dipulihkan".
    - Rilis dengan migrasi: tidak ada yang dibalik. Skrip menampilkan langkah manual dan keluar dengan kode gagal. Tidak pernah `migrate down`.
12. Satu baris di `deploy/rilis.log` (tidak masuk git), dipisah tab: waktu, commit lama, commit baru, migrasi (`-` bila tidak ada), hasil.

Dua `rilis.sh` tidak bisa jalan bersamaan (`flock` pada `deploy/.rilis.lock`). Isi `deploy/.env` dimuat tanpa dicetak, dan URL database disamarkan di keluaran migrate.

`--kembali` memasang lagi image `:sebelum` dan menjalankan ulang container tanpa build. Bila entri rilis terakhir di log punya migrasi, skrip memperingatkan bahwa skema tidak ikut kembali. Bila rilis terakhir `BERHASIL` dan repo masih di commit barunya, repo ikut dikembalikan ke commit lama, supaya rilis berikutnya melihat `origin/main` sebagai hal baru.

### Latihan migrasi dengan salinan produksi (revisi 63 O6, umum sejak revisi 66)

Sebelum rilis yang membawa migrasi, migrasinya dilatih di laptop dengan backup produksi terbaru: dari versi produksi yang terbaca di dump naik ke migrasi terbaru di repo, turun lagi ke versi awal, lalu naik lagi. Latihan pertama (revisi 63 dan 64) memakai 31 ke 36; rilis revisi 65 dan 66 memakai 36 ke 37. Backup itu berisi data asli dan hash kata sandi, jadi:

- Simpan hanya di `~/latihan-nvm` (di luar repo, izin 700), jangan disalin ke tempat lain dan jangan dibuka isinya.
- Database latihan bernama `nvm_internal_latihan`, terpisah dari `nvm_internal` (dev) dan `nvm_internal_test`. Backend dev dan `pra-deploy.sh` tidak pernah menyentuhnya.
- Yang dibandingkan dan ditempel ke laporan hanya keluaran `scripts/latihan-migrasi.sql`: nama tabel, jumlah baris, hash isi, dan hitungan per id. Tidak ada isi baris.

Cara utama: `./scripts/latihan-migrasi.sh` dari root repo di laptop (MSYS2), di commit yang akan dirilis. Skrip itu menjalankan langkah 1 sampai 4 di bawah dengan user SSH `nvmadmin`, menanyakan password postgres lokal sekali (tidak disimpan), menolak jalan bila host `DATABASE_URL` bukan localhost atau nama database latihan bukan `nvm_internal_latihan`, membaca versi awal dari snapshot dump (berhenti bila dirty atau sudah sama dengan migrasi terbaru), berhenti di galat pertama, mencetak diff beserta vonisnya (`<awal>: SAMA`, `<terbaru>: SESUAI`, lalu `LATIHAN LOLOS`; untuk rilis revisi 65 dan 66: `36: SAMA`, `37: SESUAI`), dan selalu menghapus database latihan serta `~/latihan-nvm` di akhir, juga saat gagal atau Ctrl+C. Langkah manual di bawah untuk memahami isinya atau bila skrip tidak bisa dipakai. `<user>` adalah user SSH di VM.

```bash
# 1. Ambil backup terbaru dari VM. Folder hanya untuk user sendiri.
mkdir -p ~/latihan-nvm && chmod 700 ~/latihan-nvm
D=$(ssh <user>@192.168.68.69 'ls -t /srv/nvm-internal/backup/db-*.dump | head -n 1'); echo "$D"
scp "<user>@192.168.68.69:$D" ~/latihan-nvm/prod.dump
ssh <user>@192.168.68.69 "sha256sum '$D'" | cut -d' ' -f1; sha256sum ~/latihan-nvm/prod.dump | cut -d' ' -f1   # harus sama

# 2. Database latihan terpisah, dipulihkan sebagai nvm_dev. --no-owner dan --no-privileges karena role produksi
#    (nvm_internal_migrator, nvm_internal_app) tidak ada di laptop.
psql -U postgres -h localhost -c "CREATE DATABASE nvm_internal_latihan OWNER nvm_dev"
set -a; . backend/.env; set +a
L="${DATABASE_URL%/*}/nvm_internal_latihan?sslmode=disable"   # URL dev dengan nama database diganti; tidak dicetak
pg_restore -d "$L" --no-owner --no-privileges --exit-on-error ~/latihan-nvm/prod.dump && echo PULIH

# 3. Snapshot di versi 31, lalu naik, turun sampai 31, dan naik lagi, dengan snapshot setiap tahap.
snap() { psql -X -q -At -v ON_ERROR_STOP=1 -d "$L" -f scripts/latihan-migrasi.sql > ~/latihan-nvm/$1.txt && head -n 1 ~/latihan-nvm/$1.txt; }
snap 31-awal                                                    # versi|31|dirty=false
migrate -path backend/migrations -database "$L" up 2>&1 | sed -E 's#postgres(ql)?://[^ ]*#***#g'
snap 36-naik                                                    # versi|36|dirty=false
migrate -path backend/migrations -database "$L" goto 31 2>&1 | sed -E 's#postgres(ql)?://[^ ]*#***#g'
snap 31-turun                                                   # versi|31|dirty=false
migrate -path backend/migrations -database "$L" up 2>&1 | sed -E 's#postgres(ql)?://[^ ]*#***#g'
snap 36-naik2                                                   # versi|36|dirty=false

# 4. Bandingkan. Keluaran diff ini boleh ditempel ke laporan.
cd ~/latihan-nvm
diff 31-awal.txt 31-turun.txt && echo "31: SAMA"
diff 36-naik.txt 36-naik2.txt
diff 31-awal.txt 36-naik.txt
cd -
```

Langkah manual memakai angka latihan pertama (31 ke 36); untuk rilis lain ganti 31 dengan versi produksi dan 36 dengan migrasi terbaru.

Hasil yang diharapkan, latihan 36 ke 37 (revisi 66):

- `36-awal` dan `36-turun` sama persis: `36: SAMA`. Produksi belum punya data terhapus, jadi turun tidak mengubah nama apa pun.
- `37-naik` dan `37-naik2` identik: `37: SESUAI`.
- `36-awal` ke `37-naik`: hanya hash isi `users`, `divisions`, dan `labels` yang berubah (kolom `raw_name`, `deleted_at`, `deleted_by`, dan `name` turunan ikut di JSON baris). Jumlah baris semua tabel sama.

Hasil yang diharapkan, latihan pertama 31 ke 36 (revisi 63 dan 64):

- `31-awal` dan `31-turun` sama persis: `31: SAMA`. Turun mengembalikan setiap baris dan kolom, kecuali `updated_at` (trigger) serta `version`, `seq`, dan `resync_seq` papan akar Whiteboard, yang memang dinaikkan migrasi dan sengaja tidak di-hash.
- `36-naik` dan `36-naik2` hanya berbeda di baris `tabel|wb_*` dan `wb_*.board_id` atau `parent_id`: papan divisi dibuat ulang dengan id baru saat naik kedua. Jumlah baris setiap tabel sama.
- `31-awal` ke `36-naik`: tabel baru `org_migration_backup`, `notifications`, `task_requests`, `push_subscriptions`, `notification_settings` (empat terakhir kosong); `tasks.division_id` semuanya satu id (Commerce); `users.division_id` NULL untuk Admin dan akun layanan; papan anak akar pindah ke papan Commerce; hash judul akar berubah (Hub NVM). Jumlah baris tabel lama tidak berubah, kecuali `wb_boards` dan `wb_cards`, yang masing-masing bertambah satu baris per divisi aktif ditambah Commerce (papan divisi dan kartunya di Hub).

Bila `migrate` berhenti dengan galat atau versi tercatat `dirty`, catat pesannya (tanpa URL) dan jangan rilis. Hapus database latihan, lalu ulangi dari langkah 2 setelah migrasinya diperbaiki.

Sesudah selesai, hapus semuanya dari laptop:

```bash
psql -U postgres -h localhost -c "DROP DATABASE nvm_internal_latihan"
rm -rf ~/latihan-nvm
unset L D
psql -U postgres -h localhost -Atc "SELECT count(*) FROM pg_database WHERE datname = 'nvm_internal_latihan'"   # 0
ls ~/latihan-nvm 2>&1 | head -n 1                                                                          # No such file
```

`rm` di MSYS2 tidak lewat Recycle Bin. Bila backup sempat disalin lewat Explorer, kosongkan juga Recycle Bin.

### Daftar periksa rilis revisi 63 dan 64

Sudah dirilis 2026-12-09; produksi di versi 36. Daftar ini disimpan sebagai catatan.

Rilis ini menaikkan migrasi 000032 sampai 000036. Migrasi pembuang `org_migration_backup` (tanpa nomor yang dipesan; memakai nomor kosong berikutnya saat dibuat) sengaja tidak ikut: cadangan itu yang dipakai migrasi turun bila harus mundur di hari-hari pertama. Pembuangnya dibuat di rilis tersendiri setelah sekitar dua minggu stabil (`docs/organisasi.md` bagian 5 dan 8).

Sebelum rilis:

- [ ] Gerbang akhir dari salinan bersih hasil commit lolos (`docs/sprint.md` S12u-O6), dan job CI `pra-deploy` commit target hijau.
- [ ] Latihan migrasi di atas selesai dengan hasil yang diharapkan, dan salinan produksi sudah dihapus dari laptop.
- [ ] `deploy/.env`: `NOTIF_REMINDER=off` tepat satu baris (bagian 12 "Rilis pertama revisi 64"), izin `600`:

  ```bash
  cd /srv/nvm-internal
  grep '^NOTIF_REMINDER=' deploy/.env     # NOTIF_REMINDER=off
  stat -c '%a %U' deploy/.env             # 600 dan pemiliknya user deploy
  ```

- [ ] Jaringan keluar ke layanan push (bagian 12 "Cek jaringan keluar"): ketiga host menjawab kode HTTP, bukan `000`.

Rilis:

- [ ] `./deploy/rilis.sh --uji`, lalu `./deploy/rilis.sh`. Ringkasan harus menyebut migrasi 000032 sampai 000036, dan tidak ada 000037. Versi produksi sesudahnya 36, tidak dirty; keluaran grants memuat lima belas tabel DELETE.

Sesudah rilis:

- [ ] Log backend memuat `pengingat task terbengkalai mati`.
- [ ] Direksi pertama: `jadikan-direksi <username>` (bagian 5 "Direksi pertama"), lalu login sebagai akun itu dan buka halaman Pengguna.
- [ ] Laporan akun uji (bagian 5 "Laporan akun uji"). Akun yang memang akun uji dinonaktifkan lewat halaman Pengguna.
- [ ] Kunci VAPID produksi dibuat di VM (bagian 12 "Membuat kunci"), `chmod 600 deploy/.env` lagi, backend dibuat ulang di sesi SSH baru, log memuat `Web Push aktif`.
- [ ] Header `/sw.js` di 127.0.0.1:8094 dan lewat Cloudflare: `cache-control: no-cache`, `cf-cache-status` bukan HIT; aset lain tetap seperti sebelumnya (bagian 12 "Cek jaringan keluar dan service worker").
- [ ] Uji push manual di Chrome, Edge, dan Firefox (bagian 12 "Uji di perangkat nyata"): muncul di Notification Center saat tab tertutup, klik membuka task, Matikan menghentikan notifikasi.
- [ ] Pengingat dinyalakan (`NOTIF_REMINDER=on`) hanya setelah tim dikabari dan task lama dirapikan (bagian 12 "Rilis pertama revisi 64", langkah 3 sampai 5).

### Daftar periksa rilis revisi 65 dan 66 (mobile dan PWA, hapus data nonaktif)

Rilis ini menaikkan 000037 saja (produksi 36 ke 37). Pembuang `org_migration_backup` belum ada di repo dan tetap rilis tersendiri. Grants tidak berubah: hapus memakai `UPDATE` dengan penanda `deleted_at`, jadi daftar DELETE tetap lima belas tabel. Migrasi menulis ulang tabel `users`, `divisions`, dan `labels` (puluhan baris, selesai dalam milidetik) dan mengunci ketiganya sebentar. Revisi 65 tidak punya migrasi: manifest PWA, ikon, halaman `offline.html` dan `offline.css`, service worker yang terdaftar di setiap muat, dan code splitting.

Sebelum rilis:

- [ ] Gerbang M6 dari salinan bersih hasil commit lolos (`docs/sprint.md` S12w-M6), dan job CI `pra-deploy` commit target hijau (termasuk `TestTurunNaik000037`).
- [ ] Latihan migrasi di atas lolos dengan `36: SAMA`, `37: SESUAI`, `LATIHAN LOLOS`, dan salinan produksi sudah terhapus dari laptop.

Rilis:

- [ ] `./deploy/rilis.sh --uji`, lalu `./deploy/rilis.sh`. Ringkasan menyebut migrasi 000037 saja. Versi produksi sesudahnya 37, tidak dirty; keluaran grants tetap lima belas tabel DELETE.

Sesudah rilis, di VM:

- [ ] Manifest, halaman cadangan, dan service worker (bagian 12 "Cek jaringan keluar dan service worker"):

  ```bash
  curl -sI http://127.0.0.1:8094/manifest.webmanifest | grep -iE '^(HTTP|content-type|cache-control|content-security-policy)'
  # HTTP/1.1 200, content-type: application/manifest+json, cache-control: no-cache, CSP memuat manifest-src 'self'
  curl -s -o /dev/null -w '%{http_code}
' http://127.0.0.1:8094/offline.html   # 200
  curl -s -o /dev/null -w '%{http_code}
' http://127.0.0.1:8094/offline.css    # 200
  curl -s -o /dev/null -w '%{http_code}
' http://127.0.0.1:8094/ikon/ikon-maskable-512.png   # 200
  curl -sI http://127.0.0.1:8094/sw.js | grep -i '^cache-control'                # no-cache
  ```

- [ ] Lewat Cloudflare, `manifest.webmanifest` dan `sw.js` tidak tersimpan di edge:

  ```bash
  curl -sI https://novoidminds.xyz/manifest.webmanifest | grep -iE '^(content-type|cache-control|cf-cache-status)'
  curl -sI https://novoidminds.xyz/sw.js | grep -iE '^(cache-control|cf-cache-status)'   # cf-cache-status bukan HIT
  ```

- [ ] Di Chrome desktop: DevTools, Application, Manifest tanpa galat dan keempat ikon terbaca; Service workers menunjukkan `/sw.js` aktif; Cache storage hanya `nvm-offline-v1` berisi `offline.html` dan `offline.css`.
- [ ] Mode offline (DevTools, Network, Offline), lalu muat ulang: halaman "Tidak ada koneksi" tampil dengan gayanya, tanpa galat CSP di console.
- [ ] Tab lama yang dibuka sebelum rilis: buka halaman lain lewat menu; halaman dimuat ulang sekali tanpa layar kosong (chunk lama sudah tidak ada).
- [ ] Halaman Pengguna, Pengaturan, dan Audit log terbuka tanpa galat; nama di riwayat tidak berubah (belum ada yang dihapus).
- [ ] Uji perangkat nyata Android dan iPhone (`docs/mobile.md`, daftar uji perangkat M6).

Memulihkan data yang terhapus (tidak ada tombolnya di UI). Jalankan sebagai `nvm_internal_migrator` di `psql`; data kembali sebagai nonaktif, lalu diaktifkan lewat UI bila perlu:

```sql
-- Akun
UPDATE users SET deleted_at = NULL, deleted_by = NULL WHERE id = <id>;
-- Divisi (label yang ikut terhapus bersamanya dipulihkan terpisah, lihat audit label_deleted dengan with_division)
UPDATE divisions SET deleted_at = NULL, deleted_by = NULL WHERE id = <id>;
UPDATE labels SET deleted_at = NULL, deleted_by = NULL WHERE id = <id>;
```

Divisi dan label yang namanya sudah dipakai lagi ditolak indeks unik (`*_name_lower_key`); ganti dulu nama salah satunya (`UPDATE ... SET raw_name = ...`). Pemulihan tidak tercatat di audit log, jadi catat alasannya di catatan rilis.

### Daftar periksa rilis revisi 68 (akses per divisi, task lintas tim, Whiteboard tanpa Hub)

Rilis ini menaikkan 000038 dan 000039 (produksi 37 ke 39 bila rilis revisi 65 dan 66 sudah naik; revisi 67 tanpa migrasi). Bila produksi masih 36, rilis ini ikut membawa 000037 dan daftar periksa revisi 65 dan 66 di atas berlaku juga. Migrasi hanya menambah tabel `access_requests` dan `pic_borrows`, fungsi `task_visible` dan `task_borrowed_into`, dan jenis notifikasi baru; tidak ada baris lama yang diubah atau dihapus. Grants wajib dijalankan sesudah migrasi (`rilis.sh` melakukannya) supaya app mendapat SELECT, INSERT, dan UPDATE di kedua tabel baru; daftar DELETE tetap lima belas tabel. Aturan dan alasannya di `docs/akses.md`.

Sebelum rilis:

- [ ] Gerbang P6 dari salinan bersih lolos (`docs/akses.md`, Riwayat), dan job CI `pra-deploy` commit target hijau (termasuk `TestTurunNaik000038dan000039` dan `TestLaporanAksesR68`).
- [ ] Latihan migrasi di atas lolos dengan `<versi produksi>: SAMA`, `39: SESUAI`, `LATIHAN LOLOS`, dan salinan produksi sudah terhapus dari laptop.
- [ ] Laporan hanya baca dijalankan di VM (cara di kepala `deploy/sql/laporan-akses-r68.sql`), hasilnya dibaca bersama Direksi:
  - papan bersama dan kartu langsung di Hub: Direksi memindahkan yang masih dipakai tim ke papan divisinya lewat "Pindahkan ke papan", karena sesudah rilis hanya Direksi, Admin, dan akun layanan yang melihat Hub;
  - task dan sub task aktif dengan PIC cocom, serta seri yang templatnya menyebut cocom: pembuat atau pemimpin divisi mengganti PIC-nya (usulan di `docs/akses.md` bagian 10);
  - divisi aktif tanpa Manajer aktif: permintaan akses dan PIC pinjaman ke divisi itu diputus Direksi.
- [ ] Tim diberi tahu: divisi lain di Task, Arsip, Aktivitas, Timeline, dan Whiteboard sekarang lewat Minta akses; PIC dari divisi lain menunggu persetujuan Manajer divisinya.

Rilis:

- [ ] `./deploy/rilis.sh --uji`, lalu `./deploy/rilis.sh`. Ringkasan menyebut migrasi 000038 dan 000039. Versi produksi sesudahnya 39, tidak dirty; keluaran grants tetap lima belas tabel DELETE.

Sesudah rilis:

- [ ] Akun Staf: papan Task hanya divisinya; memilih divisi lain di filter memunculkan popup "Minta akses ke Manajer ..."; `/whiteboard` langsung membuka papan divisinya, breadcrumb tanpa Hub NVM, tombol "Papan divisi lain" ada.
- [ ] Akun Manajer: halaman Akses terbuka dari menu; permintaan uji dari Staf divisi lain muncul di lonceng dengan Setujui dan Tolak; sesudah disetujui, papan divisi itu terbuka di tab Staf tanpa muat ulang.
- [ ] PIC dari divisi lain di form Buat task tercatat "menunggu persetujuan"; Manajer divisi PIC menyetujui dari halaman Akses; kartu tampil pink dengan "Dari tim ..." di papan divisi PIC.
- [ ] Akun Direksi dan Admin: Hub NVM terbuka; Admin dan cocom hanya melihat.
- [ ] Notifikasi push `borrow_request` dan `access_request` tiba di perangkat Manajer tanpa nama orang di isinya.

### Daftar periksa rilis revisi 69 (notifikasi wajib dan Panggil tim)

Rilis ini menaikkan 000040 (produksi 39 ke 40). Migrasi hanya menambah tabel `calls`, kolom `notifications.call_id`, dan jenis notifikasi `panggilan`; tidak ada baris lama yang diubah atau dihapus. `rilis.sh` menjalankan grants sesudahnya supaya app mendapat SELECT, INSERT, dan UPDATE di `calls`; daftar DELETE tetap lima belas tabel (`calls` tidak ada di sana, karena panggilan adalah riwayat). Aturan dan alasannya di `docs/notifikasi.md` bagian 13.

Sesudah rilis, cek gerbang di perangkat sungguhan dengan akun uji. Gerbang muncul sesudah login, layar penuh, tanpa tombol Nanti:

- [ ] Windows, Chrome dan Edge, izin belum pernah diberikan: judul "Aktifkan notifikasi untuk memakai NVM", tombol Aktifkan notifikasi, pilih Izinkan, gerbang tertutup dan papan bisa dipakai. Profil, Notifikasi perangkat memuat perangkat ini tanpa tombol di barisnya.
- [ ] Android, Chrome: sama seperti di atas; panggilan uji dari akun lain tiba sebagai push "Kamu dipanggil <nama>" dengan pesannya.
- [ ] Brave (Windows atau Android) dengan "Gunakan layanan Google untuk pesan push" mati: gerbang "Notifikasi belum bisa diaktifkan" dengan langkah brave://settings/privacy dan tombol Coba lagi. Setelah setelan dinyalakan dan Brave dibuka ulang, Coba lagi menutup gerbang.
- [ ] Izin diblokir (Chrome atau Edge, blokir notifikasi novoidminds.xyz di setelan situs, lalu muat ulang): gerbang "Izin notifikasi diblokir" dengan langkah untuk browser itu dan tombol Cek lagi. Setelah blokir dibuka, Cek lagi menutup gerbang tanpa muat ulang.
- [ ] iPhone, Safari biasa (belum di Layar Utama): gerbang "Pasang NVM ke Layar Utama" dengan tiga langkah dan tombol Lanjut ke NVM tanpa notifikasi. Sesudah Lanjut, banner kuning "Notifikasi belum aktif di iPhone ini..." tetap tampil di atas setiap halaman dan tidak bisa ditutup.
- [ ] iPhone, NVM dibuka dari ikon Layar Utama (iOS 16.4 atau lebih baru): gerbang meminta Aktifkan notifikasi, Izinkan, gerbang tertutup, dan panggilan uji tiba sebagai push.
- [ ] Keyboard di Windows: Tab hanya berputar di dalam gerbang, Escape tidak menutupnya.

Bila salah satu cek gagal untuk sebagian kecil perangkat, catat perangkatnya dan perbaiki lewat rilis biasa. Kembali darurat di bawah hanya untuk gerbang yang mengunci banyak pengguna.

#### Kembali darurat bila gerbang revisi 69 mengunci pengguna

Tanda: pengguna yang sudah mengikuti langkah gerbang tetap tidak bisa masuk ke papan, dan perbaikan tidak bisa dirilis dalam waktu singkat. Yang dikembalikan hanya image; skema tetap di versi 40, jadi `migrate down` tidak dijalankan. Itu aman karena 000040 hanya menambah: kode 2db764e (revisi 68) tidak membaca `calls` maupun `call_id`, query sqlc-nya menyebut kolom satu per satu sehingga kolom baru tidak mengganggu, dan semua jenis notifikasi yang ditulisnya tetap lolos constraint baru. `000040_panggilan.down.sql` justru menghapus notifikasi panggilan, jadi jangan dipakai di sini.

Di VM sebagai `nvmadmin`:

```bash
cd /srv/nvm-internal
tail -n 2 deploy/rilis.log                 # rilis terakhir: commit lama 2db764e..., baru f0e74f7..., migrasi 40, BERHASIL
./deploy/rilis.sh --kembali                # peringatan migrasi 40 memang muncul; ketik ya
```

`--kembali` memasang image `:sebelum` (revisi 68) tanpa build, menjalankan ulang container, mengembalikan repo ke commit lama, lalu health check. Hanya bila `rilis.sh` sendiri bermasalah, pakai blok "Rollback kode" di bagian Darurat di bawah dengan `<commit sebelumnya>` = commit lama dari `rilis.log`.

Cek sesudahnya:

```bash
tail -n 1 deploy/rilis.log                 # ... KEMBALI, sehat
git log --oneline -1                       # 2db764e
curl -s http://127.0.0.1:8094/api/health   # {"database":"ok","status":"ok"}
docker exec -e PGOPTIONS="-c default_transaction_read_only=on" nvm-internal-postgres \
  psql -U nvm_internal_migrator -d nvm_internal_prod -Atc 'SELECT version, dirty FROM schema_migrations'   # 40|f
```

- [ ] Di browser yang tadi terkunci, muat ulang halaman (service worker mengambil halaman dari jaringan dulu, jadi muat ulang cukup): gerbang tidak muncul; yang belum mengaktifkan notifikasi melihat lagi ajakan revisi 67 (strip di atas konten dengan tombol Nanti).
- [ ] Papan, lonceng, dan Profil terbuka tanpa galat di console.
- [ ] Notifikasi panggilan yang terkirim selama revisi 69 jalan tetap ada di database. Lonceng revisi 68 tidak mengenal jenis itu, jadi tampil sebagai item kosong tanpa judul; mengkliknya tidak membuka apa pun. Ini diterima sampai rilis berikutnya, dan tidak ada yang dihapus.

Tambah satu baris catatan di `deploy/rilis.log` supaya alasan kembalinya terbaca di rilis berikutnya (format sama, dipisah tab; kolom kelima diawali `KEMBALI` supaya `--kembali` berikutnya tidak mengira baris ini entri rilis):

```bash
printf '%s\t%s\t%s\t%s\t%s\n' "$(date -Iseconds)" "$(git rev-parse HEAD)" "$(git rev-parse HEAD)" "-" \
  "KEMBALI, catatan: revisi 69, gerbang notifikasi mengunci pengguna; skema tetap 40" >> deploy/rilis.log
```

Rilis perbaikan berikutnya cukup `./deploy/rilis.sh` biasa: ringkasannya tidak menyebut migrasi baru karena produksi sudah di 40.

### Daftar periksa rilis revisi 73 (peran Admin, Direksi, dan cocom)

Rilis ini menaikkan 000042 (produksi 41 ke 42). Berbeda dengan rilis sebelumnya, migrasi ini mengubah data akun: akun Direksi pindah ke divisi baru "Direksi", akun layanan (cocom) pindah ke Commerce, dan CHECK `users_division_by_role` diganti. Kode revisi 72 tidak bisa jalan di atas skema 42 (membuat Direksi tanpa divisi ditolak CHECK baru), jadi kembali ke image lama selalu butuh `migrate down` lebih dulu. Aturan dan alasannya di `docs/direksi.md`.

Sebelum rilis:

- [ ] Gerbang D6 dari salinan bersih lolos (`docs/direksi.md`, Riwayat kemajuan), dan job CI `pra-deploy` commit target hijau (termasuk `TestTurunNaik000042` dan `TestLaporanDireksiR73`).
- [ ] `./scripts/latihan-migrasi.sh` lolos dengan `41: SAMA (kecuali sisa 000042 ...)`, `42: SESUAI`, `LATIHAN LOLOS` (sekaligus latihan kembali darurat, lihat di bawah), dan salinan produksi sudah terhapus dari laptop.
- [ ] Laporan hanya baca dijalankan di VM (cara di kepala `deploy/sql/laporan-direksi-r73.sql`) dan dibaca bersama Direksi:
  - Q1 kosong (tidak ada divisi bernama Direksi), Q2 tepat satu baris Commerce yang aktif. Bila tidak, migrasi berhenti dengan pesan; perbaiki dulu lewat Pengaturan, jangan lewat SQL.
  - Q3 dan Q4: task dan jadwal buatan Direksi tetap di divisinya; yang sebenarnya untuk semua divisi dibuat ulang Direksi sebagai jadwal Seluruh divisi sesudah rilis.
  - Q5: papan dan kartu Hub buatan Direksi; Admin memindahkannya ke Papan Direksi bila masih dipakai, karena Direksi tidak lagi membuka Hub.
  - Q6: permintaan yang menunggu di divisi tanpa Manajer; sesudah rilis diputus Admin.
- [ ] Tim diberi tahu: Admin bisa mengubah semua divisi; Direksi punya Timeline dan Papan Direksi sendiri, tanpa Aktivitas; task dari Direksi tampil kuning "Dari Direksi" di papan Manajer PIC-nya.

Rilis:

- [ ] `./deploy/rilis.sh --uji`, lalu `./deploy/rilis.sh`. Ringkasan menyebut migrasi 000042. Keluaran migrate memuat NOTICE jumlah akun Direksi dan akun layanan yang dipindah. Versi produksi sesudahnya 42, tidak dirty; daftar DELETE grants tetap enam belas tabel (000042 tidak menambah tabel).

Sesudah rilis:

- [ ] Admin: Status terbuka; membuat task wajib memilih divisi; Hub terbuka dan bisa diubah.
- [ ] Direksi: menu tanpa Aktivitas dan Status; bar bawah ponsel Timeline, Task, Arsip, Whiteboard, Lainnya; `/whiteboard` langsung ke Papan Direksi; filter Task bawaan "Task ke Manajer"; jadwal "Seluruh divisi" muncul berlabel "Dari Direksi" di Timeline Manajer.
- [ ] Manajer: task dari Direksi kuning dengan "Dari Direksi" dan saklarnya; Timeline divisinya tidak menampilkan jadwal "Direksi saja".
- [ ] cocom: `/api/drive-export/status` 403, rekap Aktivitas tetap jalan, Hub tetap terbaca.

#### Kembali darurat revisi 73

Hanya bila rilis 73 merusak pekerjaan banyak orang dan perbaikan tidak bisa dirilis dalam waktu singkat. Langkah 2 menjalankan `migrate down` di produksi dan **hanya boleh dijalankan dengan persetujuan Rifky saat itu juga**; tanpa persetujuan, berhenti di langkah 1 dan pakai rilis perbaikan biasa.

Yang hilang saat turun ke 41 (sudah diuji `TestTurunNaik000042` dan latihan di bawah): cakupan jadwal (`timeline_events.scope`, jadwal Seluruh divisi kembali jadi jadwal divisi Direksi), penanda divisi Direksi (`divisions.is_direksi`; id-nya disimpan di `org_migration_backup` supaya naik berikutnya memakai divisi yang sama), dan divisi akun Direksi serta cocom (kembali NULL). Divisi "Direksi" tetap ada sebagai divisi biasa bersama task, jadwal, dan Papan Direksi di dalamnya; tidak ada baris yang dihapus. Kode revisi 72 lalu memperlakukan Direksi seperti sebelumnya (tanpa divisi, melihat dan memimpin semua).

Di VM sebagai `nvmadmin`:

```bash
cd /srv/nvm-internal
tail -n 2 deploy/rilis.log                                  # rilis terakhir: migrasi 42, BERHASIL
set -a; source deploy/.env; set +a
PG_CONTAINER=nvm-internal-postgres
ro() { docker exec -e PGOPTIONS="-c default_transaction_read_only=on" "$PG_CONTAINER" \
  psql -U nvm_internal_migrator -d nvm_internal_prod -Atc "$1"; }

# 1. Cadangan tepat sebelum turun, dan catat keadaan sekarang. Baris terakhir backup.log harus OK.
./deploy/backup.sh && tail -1 backup/backup.log
ro 'SELECT version, dirty FROM schema_migrations'           # 42|f
ro "SELECT count(*) FROM timeline_events WHERE scope = 'semua' AND NOT is_deleted"   # jadwal yang akan jadi jadwal divisi

# 2. Hanya dengan persetujuan Rifky. Hentikan backend supaya tidak ada tulisan selama skema turun, lalu turun satu.
docker compose --env-file deploy/.env -f deploy/docker-compose.yml stop backend
docker run --rm --network "$PG_NETWORK" -v "$PWD/backend/migrations:/migrations:ro" \
  migrate/migrate:v4.18.3 -path=/migrations -database "$MIGRATOR_URL" down 1 2>&1 | sed -E 's#postgres(ql)?://[^ ]*#***#g'
ro 'SELECT version, dirty FROM schema_migrations'           # 41|f

# 3. Kembali ke image :sebelum (revisi 72) dan commit lamanya; skrip menyalakan ulang container dan health check.
./deploy/rilis.sh --kembali                                 # peringatan migrasi 42 muncul; ketik ya
```

Bila `down 1` berhenti dengan galat atau versi `dirty`, jangan ulangi dan jangan `migrate force`: backend tetap mati, lanjut ke langkah 5.

4. Cek sesudahnya:

```bash
tail -n 1 deploy/rilis.log                                  # ... KEMBALI, sehat
git log --oneline -1                                        # commit revisi 72
curl -s http://127.0.0.1:8094/api/health                    # {"database":"ok","status":"ok"}
ro 'SELECT version, dirty FROM schema_migrations'           # 41|f
ro "SELECT count(*) FROM users WHERE (role = 'direksi' OR is_service) AND division_id IS NOT NULL"   # 0
ro "SELECT count(*) FROM information_schema.columns WHERE table_name = 'divisions' AND column_name = 'is_direksi'"   # 0
```

- [ ] Akun Direksi: Hub terbuka, papan Task memuat semua divisi, Aktivitas terbuka seperti revisi 72.
- [ ] Akun Manajer dan Staf: papan, Timeline, dan Whiteboard divisinya terbuka tanpa galat di console.
- [ ] Tambah catatan di `deploy/rilis.log` (format sama dengan catatan revisi 69 di atas): `KEMBALI, catatan: revisi 73, migrate down ke 41 dengan persetujuan Rifky`.

5. Cadangan terakhir, bila langkah 2 gagal atau data sesudah turun tidak cocok: pulihkan dump pra-rilis yang dibuat `rilis.sh` sebelum migrasi (baris `OK` di `backup/backup.log` tepat sebelum waktu rilis 73), bukan dump langkah 1. Caranya sama dengan bagian 8 "Uji restore pertama", tetapi ke database baru `nvm_internal_pulih`, lalu cek versinya 41 dan jumlah baris tabel utama sebelum menukar:

```bash
DUMP=<dump pra-rilis 73>
docker exec "$PG_CONTAINER" psql -U nvm_internal -d postgres -c 'CREATE DATABASE nvm_internal_pulih OWNER nvm_internal_migrator'
docker exec -i "$PG_CONTAINER" pg_restore -U nvm_internal_migrator -d nvm_internal_pulih --no-owner --exit-on-error <"$DUMP"
docker exec "$PG_CONTAINER" psql -U nvm_internal_migrator -d nvm_internal_pulih -Atc 'SELECT version, dirty FROM schema_migrations'   # 41|f
```

Menukar `nvm_internal_pulih` menjadi `nvm_internal_prod` (rename database dengan backend mati, jalankan `10-grants.sql`, lalu `./deploy/rilis.sh --kembali`) dilakukan bersama Rifky. Semua yang ditulis tim sesudah rilis 73 hilang di jalur ini, jadi catat dulu jam rilis dan jam pulih untuk diumumkan.

#### Latihan kembali darurat (gerbang D6)

`./scripts/latihan-migrasi.sh` (Rifky, butuh SSH ke VM dan password postgres lokal) sekaligus melatih jalur kembali darurat dengan dump produksi terbaru: langkah 2 skrip memulihkan dump ke `nvm_internal_latihan` (sama dengan langkah 5 di atas), lalu naik ke 42, turun ke 41 (sama dengan `down 1` di langkah 2), dan naik lagi. Hasil yang diharapkan:

- Keluaran migrate memuat NOTICE "Migrasi 000042: ..." saat naik dan dua NOTICE "Turun 000042: ..." saat turun.
- `41: SAMA (kecuali sisa 000042: divisions dan org_migration_backup +1)`. Turun sengaja menyisakan divisi Direksi sebagai divisi biasa dan id-nya di `org_migration_backup`; skrip memeriksa dua tabel itu bertambah tepat satu baris dan semua tabel lain, termasuk `users`, sama persis dengan awal.
- `42: SESUAI`: naik kedua memakai id divisi Direksi yang sama, jadi identik dengan naik pertama.
- `LATIHAN LOLOS`, lalu database latihan dan `~/latihan-nvm` terhapus.

Langkah 3 (`rilis.sh --kembali` ke image `:sebelum`) tidak berubah sejak revisi 69 dan tidak dilatih ulang di laptop.

### Daftar periksa rilis revisi 76 (hasil sub task banyak tautan)

Rilis ini menaikkan 000043 (produksi 42 ke 43): tabel baru `subtask_result_links`, tautan hasil sub task yang lama dipindah jadi item pertama. Kolom `task_subtasks.deliverable_url` tetap ada dan selalu berisi tautan pertama, jadi kembali darurat ke image `:sebelum` (revisi 75) tidak butuh `migrate down` (pola revisi 72).

- [ ] Cek hanya baca sebelum rilis: hasilnya harus 0. Baris selain 0 berarti ada tautan hasil lama yang bukan http(s); migrasi akan gagal (tanpa data hilang) sampai baris itu dirapikan lewat aplikasi.

```bash
docker exec -i -e PGOPTIONS="-c default_transaction_read_only=on" nvm-internal-postgres \
  psql -U nvm_internal_migrator -d nvm_internal_prod -Atc \
  "SELECT count(*) FROM task_subtasks WHERE btrim(deliverable_url) <> '' AND btrim(deliverable_url) !~* '^https?://'"
```

- [ ] Job CI `pra-deploy` commit target hijau (termasuk `TestTurunNaik000043` dan `TestSubtaskResultLinks`).
- [ ] `./deploy/rilis.sh --uji`, lalu `./deploy/rilis.sh`. Versi sesudahnya 43, tidak dirty; daftar DELETE grants tujuh belas tabel (bagian 3).
- [ ] Sesudah rilis: buka satu sub task yang dulu punya tautan hasil, tautannya tampil sebagai item pertama daftar Tautan hasil.

Kembali darurat: `rilis.sh --kembali` saja. Tautan kedua dan seterusnya yang ditambah sesudah rilis tidak terlihat di image lama (tetap tersimpan di tabel baru); tautan pertama tetap terbaca. `migrate down` hanya bila skema 43 sendiri bermasalah, dan itu menghapus tautan kedua dan seterusnya.

### Daftar periksa rilis revisi 77 (tautan Dashboard per divisi)

Rilis ini menaikkan 000044 (produksi 43 ke 44): kolom `divisions.dashboard_url`, Commerce diisi `https://dash.novoidminds.xyz` (tautan Launcher yang sama dengan `VITE_DASHBOARD_URL`). Tidak ada tabel baru, jadi daftar DELETE grants tetap tujuh belas tabel. Caddyfile PC tim tidak berubah: `verify?app=dashboard` tetap hanya Admin dan Commerce.

- [ ] Job CI `pra-deploy` commit target hijau (termasuk `TestTurunNaik000044` dan `TestDashboardDivisiR77`).
- [ ] `./deploy/rilis.sh --uji`, lalu `./deploy/rilis.sh`. Versi sesudahnya 44, tidak dirty.
- [ ] Sesudah rilis, cek hanya baca: Commerce berisi tautan Launcher, divisi lain kosong.

```bash
docker exec -i -e PGOPTIONS="-c default_transaction_read_only=on" nvm-internal-postgres \
  psql -U nvm_internal_migrator -d nvm_internal_prod -Atc \
  "SELECT raw_name, dashboard_url FROM divisions WHERE deleted_at IS NULL ORDER BY id"
```

- [ ] Akun Commerce: tombol Dashboard membuka Launcher di tab baru. Akun divisi lain: pemberitahuan "Tautan Dashboard divisi belum diatur." sampai Manajernya mengisi di Pengaturan.

Tab yang masih memakai bundle lama tidak menampilkan tombol Dashboard sampai dimuat ulang (field `can_open_dashboard` diganti `can_open_launcher`); banner versi baru sudah meminta muat ulang. Kembali darurat: `rilis.sh --kembali` saja, image lama tidak membaca kolom baru. `migrate down` membuang semua tautan Dashboard divisi (nilainya tetap ada di audit log).

### Daftar periksa rilis revisi 77 dan 78 (dirilis bersama)

Revisi 77 dan 78 naik dalam satu rilis, jadi daftar ini menggantikan daftar revisi 77 di atas. Rilis menaikkan 000044 dan 000045 (produksi 43 ke 45): kolom `divisions.dashboard_url` (Commerce diisi tautan Launcher), peran `sekretaris`, tabel `direksi_views`, divisi Direksi berganti nama jadi Creative Marketing dan melihat semua divisi biasa yang aktif saat migrasi. Akun Direksi lama tetap Direksi di Creative Marketing; task, jadwal, dan papan lama tidak berubah. Aturan lengkap di `docs/direksi.md` bagian Revisi 78. Daftar DELETE grants jadi delapan belas tabel (`direksi_views` baru). Caddyfile tidak berubah.

Sebelum rilis, di laptop:

- [ ] Job CI `pra-deploy` commit target hijau (termasuk `TestTurunNaik000044`, `TestTurunNaik000045`, `TestLaporanR78`, `TestAksesR78`).
- [ ] `./scripts/latihan-migrasi.sh` dengan backup produksi terbaru: `43: SAMA`, `45: SESUAI`, tanpa baris `divisi biasa aktif tidak masuk daftar lihat`, lalu `LATIHAN LOLOS`.

Sebelum rilis, di VM (hanya baca):

- [ ] Laporan `deploy/sql/laporan-r78.sql` (perintah di kepala berkas). Q1 tepat satu baris bernama Direksi dan aktif; Q2 dan Q4 kosong; Q3 berisi divisi yang akan dilihat Creative Marketing (cocokkan dengan Rifky); Q5 divisi nonaktif yang tidak ikut dilihat; Q6 task Direksi yang PIC-nya bukan Manajer divisi aktif (dicatat, tidak menghalangi); Q7 jadwal Seluruh divisi yang akan sampai ke divisi Q3.
- [ ] Revisi 79 (bila ikut rilis ini): minimal satu Admin manusia aktif, karena sesudah rilis hanya Admin yang dihitung penjaga. Kosong berarti jadikan satu akun Admin dulu lewat Direksi sebelum rilis:
  `docker exec -e PGOPTIONS="-c default_transaction_read_only=on" nvm-internal-postgres psql -U nvm_internal_migrator -d nvm_internal_prod -Atc "SELECT id, username FROM users WHERE role = 'admin' AND is_active AND NOT is_service AND deleted_at IS NULL"`

Rilis:

- [ ] `./deploy/rilis.sh --uji`, lalu `./deploy/rilis.sh`. Keluaran migrate memuat NOTICE "Migrasi 000045: divisi direksi id ... bernama Creative Marketing, melihat ... divisi, 0 akun Sekretaris". Versi sesudahnya 45, tidak dirty; daftar DELETE grants delapan belas tabel (bagian 3).
- [ ] Cek hanya baca sesudah rilis:

```bash
ro() { docker exec -e PGOPTIONS="-c default_transaction_read_only=on" nvm-internal-postgres \
  psql -U nvm_internal_migrator -d nvm_internal_prod -Atc "$1"; }
ro 'SELECT version, dirty FROM schema_migrations'                                    # 45|f
ro "SELECT raw_name, is_direksi, dashboard_url FROM divisions WHERE deleted_at IS NULL ORDER BY id"
ro "SELECT count(*) FROM direksi_views"                                              # sama dengan jumlah baris Q3
ro "SELECT role, count(*) FROM users WHERE deleted_at IS NULL GROUP BY role ORDER BY role"   # sama dengan sebelum rilis
```

Sesudah rilis, di browser:

- [ ] Akun Direksi: papan Task bernama "Papan Creative Marketing"; filter Divisi memuat divisi Q3; kartu task lama dari Direksi berlabel "Dari <nama> (Direksi)"; Pengaturan menampilkan "Dashboard divisi" lalu "Divisi direksi" dengan daftar lihat Creative Marketing berisi divisi Q3.
- [ ] Akun Commerce: tombol Dashboard membuka Launcher di tab baru. Divisi lain: pemberitahuan tautan belum diatur.
- [ ] Akun Manajer dan Staf: papan, Timeline, dan Whiteboard divisinya terbuka; jadwal Seluruh divisi berlabel "Dari Creative Marketing".
- [ ] Sekretaris dibuat Direksi atau Admin lewat Pengguna bila memang dibutuhkan; tidak ada Sekretaris dari migrasi.

Tab dengan bundle lama tetap memakai aturan lama sampai dimuat ulang; banner versi baru sudah memintanya. Hak tetap dicek server, jadi bundle lama tidak membuka data baru.

#### Kembali darurat revisi 77 dan 78

Langkah 1 (image saja) cukup selama belum ada akun Sekretaris dan baru ada satu divisi direksi. Image `:sebelum` (revisi 76) berjalan di skema 45 karena query-nya menyebut kolom satu per satu, tetapi tidak mengenal Sekretaris, daftar lihat, dan divisi direksi kedua; Direksi kembali melihat semua divisi seperti revisi 73. Cek dulu:

```bash
ro "SELECT count(*) FROM users WHERE role = 'sekretaris' AND deleted_at IS NULL"    # harus 0 untuk langkah 1 saja
ro "SELECT count(*) FROM divisions WHERE is_direksi AND deleted_at IS NULL"          # harus 1 untuk langkah 1 saja
```

1. `./deploy/rilis.sh --kembali` (ketik ya pada peringatan migrasi). Skema tetap 45. Selesai bila kedua angka di atas 0 dan 1.

2. Bila ada Sekretaris atau lebih dari satu divisi direksi: sebelum langkah 1, selagi image baru masih jalan, Admin atau Direksi mengosongkan, menonaktifkan, dan menghapus divisi direksi tambahan lewat Pengaturan sampai tersisa satu yang aktif. Sesudah langkah 1, turun ke 43 **hanya dengan persetujuan Rifky saat itu juga** (pola kembali darurat revisi 73 di atas: backup dulu, backend dihentikan selama turun):

```bash
./deploy/backup.sh && tail -1 backup/backup.log                                      # OK
docker compose --env-file deploy/.env -f deploy/docker-compose.yml stop backend
docker run --rm --network "$PG_NETWORK" -v "$PWD/backend/migrations:/migrations:ro" \
  migrate/migrate:v4.18.3 -path=/migrations -database "$MIGRATOR_URL" down 2 2>&1 | sed -E 's#postgres(ql)?://[^ ]*#***#g'
ro 'SELECT version, dirty FROM schema_migrations'                                    # 43|f
docker compose --env-file deploy/.env -f deploy/docker-compose.yml up -d backend
```

Turun 000045 mengubah setiap Sekretaris jadi Direksi **nonaktif** dengan sesi dicabut (dicatat di `org_migration_backup`, naik ulang memulihkannya), mengembalikan nama Creative Marketing ke Direksi, dan membuang daftar lihat; turun 000044 membuang tautan Dashboard divisi (nilainya ada di audit log). Turun berhenti tanpa mengubah apa pun bila masih ada lebih dari satu divisi direksi, divisi direksinya nonaktif, atau nama Direksi sudah dipakai divisi lain. Bila `down 2` galat atau `dirty`, jangan ulangi dan jangan `migrate force`: pulihkan dump pra-rilis seperti langkah 5 kembali darurat revisi 73.

Sesudah `down 2`, akun bekas Sekretaris tercatat sebagai Direksi **nonaktif**. Akun itu **tidak boleh diaktifkan lagi** sebelum perannya dibetulkan: di skema 43 akun aktif berperan Direksi mendapat hak Direksi penuh (melihat semua divisi, mengelola Admin dan Direksi lain), jauh di atas hak Sekretaris. Pilihannya: biarkan nonaktif sampai revisi 78 dirilis ulang (naik 000045 memulihkannya jadi Sekretaris dengan status aktif semula), atau Direksi mengubah perannya ke peran lain lewat Pengguna dulu, baru mengaktifkannya. Daftar akunnya (hanya baca, cadangan `r78_sekretaris` tetap ada sampai naik ulang):

```bash
ro "SELECT u.id, u.username, u.name, u.role, u.is_active, b.old AS aktif_sebelum_turun
    FROM org_migration_backup b JOIN users u ON u.id = b.row_id::bigint
    WHERE b.tbl = 'users' AND b.col = 'r78_sekretaris' ORDER BY u.id"
# Harus: role direksi, is_active f. Baris dengan is_active t berarti ada yang mengaktifkannya; nonaktifkan lagi
# lewat Pengguna dan laporkan ke Rifky.
```

- [ ] Kirim daftar akun di atas ke Direksi dan Admin dengan pesan: jangan aktifkan sebelum perannya dibetulkan.
- [ ] Tambah catatan di `deploy/rilis.log`: `KEMBALI, catatan: revisi 77 dan 78, <image saja | migrate down ke 43 dengan persetujuan Rifky>`.

### Daftar periksa rilis revisi 80 gelombang 2 (fitur Whiteboard dan poles UI)

Tanpa migrasi dan tanpa perubahan backend: produksi tetap di versi 45, daftar DELETE grants tidak berubah. Rincian di `docs/optimasi.md` bagian 8 sampai 11.

- [ ] Job CI `pra-deploy` commit target hijau.
- [ ] `./deploy/rilis.sh --uji`, lalu `./deploy/rilis.sh`. Versi sesudahnya tetap 45, tidak dirty.
- [ ] Whiteboard di desktop: Ctrl+F di kanvas membuka "Cari di papan ini", tombol ? membuka daftar pintasan, Riwayat papan menampilkan kelompok "Hari ini".
- [ ] Whiteboard di ponsel: menu Opsi papan berisi "Cari di papan ini"; papan terbuka seperti biasa (JSON papan sekarang diminta bersamaan dengan kode halaman).
- [ ] Kirim daftar perubahan yang terlihat (`docs/optimasi.md` bagian 9) ke tim.

Tab yang masih memakai bundle lama tetap jalan; banner versi baru meminta muat ulang. Kembali darurat: `rilis.sh --kembali` saja (image lama, skema sama). Tidak ada data yang perlu dibetulkan.

### Daftar periksa rilis revisi 81 (sebut orang di komentar, ajak ke tampilanku)

Migrasi 000046 (45 ke 46): kolom `notifications.wb_comment_id` dan jenis `wb_mention`. Tidak ada tabel baru, jadi daftar DELETE grants tidak berubah.

- [ ] Job CI `pra-deploy` commit target hijau (termasuk `TestTurunNaik000046`).
- [ ] `./deploy/rilis.sh --uji`, lalu `./deploy/rilis.sh`. Versi sesudahnya 46, tidak dirty.
- [ ] Komentar kartu Whiteboard: ketik @, pilih nama, kirim. Nama tampil tebal; yang disebut menerima lonceng dan push "Kamu disebut di komentar papan <judul>".
- [ ] Dua orang di papan yang sama: "Ajak ke tampilanku" memindahkan tampilan yang lain, banner "Mengikuti <nama>" tampil, Selesai melepasnya.

Kembali darurat: `rilis.sh --kembali` lalu turun satu versi (`migrate ... down 1`) hanya bila skema 46 bermasalah. Down membuang notifikasi sebutan dan mengubah `<@id>` di komentar jadi `@Nama`; sebutan terstruktur tidak bisa dipulihkan sesudahnya.

### Darurat (manual)

Hanya bila `rilis.sh` tidak bisa dipakai, misalnya GitHub API tidak bisa dihubungi saat perbaikan mendesak. Langkah ini tidak mengecek CI, jadi jalankan `./scripts/pra-deploy.sh` di laptop dulu.

Update:

```bash
cd /srv/nvm-internal
./deploy/backup.sh && tail -1 backup/backup.log                       # harus OK
docker tag nvm-internal-backend:latest nvm-internal-backend:sebelum
docker tag nvm-internal-frontend:latest nvm-internal-frontend:sebelum
git pull
set -a; source deploy/.env; set +a
docker run --rm --network "$PG_NETWORK" -v "$PWD/backend/migrations:/migrations:ro" \
  migrate/migrate:v4.18.3 -path=/migrations -database "$MIGRATOR_URL" up
# Bila ada tabel baru: jalankan lagi 10-grants.sql (langkah 3). Migrasi 000008 menambah task_assignees, jadi wajib.
# Migrasi 000013 (revisi 16, tenggat sub task) dan 000014 (revisi 18, catatan hasil) hanya menambah kolom,
# jadi tidak perlu grants ulang.
# Migrasi 000015 (revisi 19, task berulang) menambah tabel task_series: 10-grants.sql WAJIB dijalankan ulang
# sesudahnya, lalu cek daftar DELETE di keluarannya tetap delapan tabel (task_series tidak boleh ada di sana).
# Migrasi 000016 (revisi 21, Aktivitas Harian) menambah tabel daily_activities: 10-grants.sql WAJIB dijalankan
# ulang sesudahnya, lalu cek daftar DELETE di keluarannya tetap delapan tabel (daily_activities tidak boleh ada
# di sana, karena sel yang dikosongkan disimpan NULL lewat UPDATE).
# Migrasi 000017 (revisi 24, lampiran Aktivitas Harian) menambah tabel activity_attachments: 10-grants.sql WAJIB
# dijalankan ulang sesudahnya, dan tabel itu MEMANG harus ada di daftar DELETE, jadi keluarannya delapan tabel.
# Migrasi 000019 (revisi 28, To Do pribadi) menambah tabel user_todos, yang juga perlu DELETE: 10-grants.sql
# WAJIB dijalankan ulang sesudahnya, dan keluarannya jadi delapan tabel.
# Migrasi 000020 (revisi 30, Timeline) menambah tabel timeline_events dan timeline_notes: 10-grants.sql WAJIB
# dijalankan ulang sesudahnya, lalu cek daftar DELETE tetap delapan tabel (keduanya tidak boleh ada di sana,
# karena hapus memakai is_deleted).
# Migrasi 000022 (revisi 38, akses tambahan) hanya menambah kolom di users: 10-grants.sql TIDAK perlu dijalankan
# ulang, karena hak SELECT, INSERT, UPDATE pada users berlaku per tabel dan ikut mencakup kolom baru.
# Migrasi 000023 (Whiteboard W1) menambah wb_boards, wb_cards, dan wb_activity: 10-grants.sql WAJIB dijalankan
# ulang, dan daftar DELETE jadi sepuluh tabel (wb_boards dan wb_cards untuk hapus permanen Tempat sampah oleh
# job maintenance; wb_activity tidak, karena ikut terhapus lewat ON DELETE CASCADE).
# Migrasi 000024 (Whiteboard W3) menambah wb_files, wb_link_previews, wb_connectors, dan wb_comments: 10-grants.sql
# WAJIB dijalankan ulang, dan daftar DELETE jadi tiga belas tabel (wb_comments tidak, karena hapus memakai
# deleted_at dan barisnya ikut hilang lewat ON DELETE CASCADE).
# Migrasi 000036 (revisi 64, notifikasi) menambah notifications, task_requests, push_subscriptions, dan
# notification_settings: 10-grants.sql WAJIB dijalankan ulang, dan daftar DELETE jadi lima belas tabel (notifications
# untuk pembersihan 90 hari oleh job maintenance, push_subscriptions untuk matikan perangkat dan pembersihannya).
# Migrasi 000031 (revisi 60, akun layanan) hanya menambah kolom is_service di users: 10-grants.sql TIDAK perlu
# dijalankan ulang (hak pada users berlaku per tabel). Akun cocom dibuat Admin lewat halaman Pengguna sesudah rilis,
# lalu "Jadikan akun layanan (AI)"; tidak ada akun di seed atau migrasi.
# Migrasi 000037 (revisi 66, hapus data nonaktif) hanya mengubah kolom users, divisions, dan labels: 10-grants.sql
# TIDAK perlu dijalankan ulang, dan daftar DELETE tetap lima belas tabel.
docker compose --env-file deploy/.env -f deploy/docker-compose.yml up -d --build
curl -s http://127.0.0.1:8094/api/health
```

Rollback kode (tanpa migrasi baru): kembalikan image sebelumnya, tanpa build.

```bash
docker tag nvm-internal-backend:sebelum nvm-internal-backend:latest
docker tag nvm-internal-frontend:sebelum nvm-internal-frontend:latest
docker compose --env-file deploy/.env -f deploy/docker-compose.yml up -d --no-build
git reset --hard <commit sebelumnya>  # supaya repo sama dengan yang jalan; tetap di branch main untuk rilis.sh
```

Rollback bila migrasi baru ternyata bermasalah: jangan `migrate down` di produksi tanpa membaca isi berkas `.down.sql` (bisa menghapus data). Pilihan yang lebih aman adalah memulihkan dump dari backup sebelum update (bagian 8), lalu kembalikan image.

## 11. Font DIN berlisensi (revisi 59)

FF DIN berlisensi dan repo ini publik, jadi berkas fontnya tidak pernah masuk git maupun image Docker (`.gitignore`, `frontend/.dockerignore`, dan `scripts/cek-font.sh` di `check.sh` menjaganya). Di produksi berkas disimpan di VM di luar repo dan dipasang read-only ke kontainer frontend di `/usr/share/nginx/html/fonts/din/` (URL `/fonts/din/`) lewat volume di `deploy/docker-compose.yml`. **Pemakaian di produksi menunggu konfirmasi lisensi web**: jangan pasang berkasnya sebelum lisensi webfont-nya jelas. Tanpa berkas, aplikasi tetap jalan dengan D-DIN (OFL, ikut di image) lalu `system-ui`.

| Hal | Nilai |
|---|---|
| Folder di VM | `/srv/nvm-internal-private/fonts/din` (bisa diganti lewat `NVM_FONT_DIR` di `deploy/.env`) |
| Pemilik dan izin | folder `root:root` 755, berkas `root:root` 644 (Nginx di kontainer hanya membaca) |
| Berkas | `DIN-Light.ttf`, `DIN-Regular.ttf`, `DIN-Medium.ttf`, `DIN-Bold.ttf`, `DIN-BlackAlternate.ttf` (RegularAlternate tidak dipakai) |
| Cache | `/fonts/din/` setahun; URL di CSS membawa `?v=1` |

Pemasangan (sekali, atau saat berkas diganti). Salin dari laptop lewat `scp` ke folder sementara milik user, bukan ke repo:

```bash
# Di laptop (Git Bash), dari root repo:
scp frontend/public/fonts/din/DIN-{Light,Regular,Medium,Bold,BlackAlternate}.ttf <user>@192.168.68.69:/tmp/din/

# Di VM:
sudo install -d -o root -g root -m 755 /srv/nvm-internal-private /srv/nvm-internal-private/fonts /srv/nvm-internal-private/fonts/din
sudo install -o root -g root -m 644 /tmp/din/DIN-*.ttf /srv/nvm-internal-private/fonts/din/
rm -r /tmp/din
ls -l /srv/nvm-internal-private/fonts/din            # lima berkas, root root, -rw-r--r--

# Volume baru butuh kontainer frontend dibuat ulang (rilis berikutnya lewat rilis.sh juga melakukannya).
docker compose --env-file deploy/.env -f deploy/docker-compose.yml up -d --no-build frontend
curl -sI http://127.0.0.1:8094/fonts/din/DIN-Regular.ttf?v=1 | grep -iE '^(HTTP|content-type|cache-control|access-control)'
# Harus: HTTP/1.1 200, content-type: font/ttf, cache-control: public, max-age=31536000, tanpa access-control-*.
```

Cek di browser: buka `https://novoidminds.xyz`, DevTools, tab Network, filter `din`: `DIN-Regular.ttf` dan `DIN-Medium.ttf` 200 (preload). Tanpa berkas (folder kosong) keduanya 404 dan halaman tetap rapi dengan font cadangan.

Mengganti berkas: pasang berkas baru dengan langkah yang sama, lalu naikkan `?v=1` menjadi `?v=2` di `frontend/src/style.css` dan `frontend/index.html` dan rilis seperti biasa, karena browser menyimpan berkas lama setahun.

Mencabut (mis. lisensi berakhir): `sudo rm /srv/nvm-internal-private/fonts/din/DIN-*.ttf`. Kontainer tidak perlu dibuat ulang; browser yang sudah menyimpan berkas di cache tetap memakainya sampai cache-nya habis, jadi naikkan `?v` di rilis berikutnya.

## 12. Web Push (revisi 64)

Notifikasi perangkat (Notification Center Windows) memakai Web Push dengan kunci VAPID. Kunci privat hanya ada di `deploy/.env` di VM: tidak di repo, tidak di image, tidak dicetak ke layar atau log (`config.Load` menyembunyikannya, dan subperintah `vapid` menolak menulis ke terminal). Tanpa kunci, push mati dan lonceng tetap jalan. Rancangan lengkap: `docs/notifikasi.md` bagian 5.

`deploy/.env` sudah diabaikan git (pola `.env` di `.gitignore`) dan izinnya 600 (bagian 2). Cek sekali:

```bash
cd /srv/nvm-internal
git check-ignore -v deploy/.env          # harus menyebut .gitignore
git log --all --oneline -- deploy/.env   # harus kosong: berkas ini tidak pernah ter-track
stat -c '%a %U' deploy/.env              # 600 dan pemiliknya user deploy
```

### Membuat kunci (sekali, sesudah rilis yang memuat N3)

Subperintah `vapid` baru ada di image rilis N3, jadi jalankan sesudah `./deploy/rilis.sh`. Keluaran langsung ditambahkan ke `deploy/.env`; kunci tidak pernah tampil.

```bash
cd /srv/nvm-internal
grep -c '^VAPID_' deploy/.env   # harus 0. Bila bukan 0, kunci sudah ada: jangan buat lagi, lihat "Mengganti kunci"
docker compose --env-file deploy/.env -f deploy/docker-compose.yml run --rm -T --no-deps backend vapid >> deploy/.env
echo 'VAPID_SUBJECT=mailto:<alamat admin>' >> deploy/.env   # ganti dengan alamat yang dibaca layanan push bila ada masalah
chmod 600 deploy/.env
grep -o '^VAPID_[A-Z_]*' deploy/.env   # hanya nama: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT, masing-masing sekali
```

Lalu buat ulang backend di sesi SSH baru (variabel yang sudah di-export mengalahkan `--env-file`, bagian 2):

```bash
docker compose --env-file deploy/.env -f deploy/docker-compose.yml up -d --no-build --force-recreate backend
docker compose --env-file deploy/.env -f deploy/docker-compose.yml logs backend | grep 'Web Push'   # "Web Push aktif"
```

Backend menolak start bila hanya sebagian dari ketiga variabel terisi, atau bila `PUSH_TEST_HOSTS` terisi di produksi (variabel itu hanya untuk uji dan tidak diteruskan compose).

### Cek jaringan keluar dan service worker

Backend mengirim push langsung dari VM (bukan lewat Cloudflare Tunnel) ke layanan push browser. Image backend tidak punya `curl`, jadi cek memakai kontainer sementara:

```bash
for h in fcm.googleapis.com updates.push.services.mozilla.com wns2-sg2p.notify.windows.com; do
  docker run --rm curlimages/curl:8.11.1 -s -o /dev/null -w "$h %{http_code}\n" --max-time 10 "https://$h/"
done
# Setiap baris harus berisi kode HTTP (berapa pun, mis. 404 atau 405). 000 berarti koneksi keluar diblokir.

curl -sI http://127.0.0.1:8094/sw.js | grep -iE '^(HTTP|content-type|cache-control)'
# Harus: HTTP/1.1 200, content-type: application/javascript, cache-control: no-cache.

# Lewat Cloudflare: sw.js tidak boleh tersimpan di cache tepi (.js termasuk ekstensi yang di-cache Cloudflare secara
# bawaan, tetapi Cloudflare mengikuti Cache-Control no-cache dari origin).
curl -sI https://novoidminds.xyz/sw.js | grep -iE '^(cache-control|cf-cache-status)'
# Harus: cache-control: no-cache, cf-cache-status bukan HIT (DYNAMIC, BYPASS, MISS, atau EXPIRED).

# Header aset lain tidak berubah oleh rilis N3:
asset=$(curl -s http://127.0.0.1:8094/ | grep -oE '/assets/[^"]+\.js' | head -n 1)
curl -sI "http://127.0.0.1:8094$asset" | grep -i '^cache-control'   # public, max-age=31536000, immutable
curl -sI http://127.0.0.1:8094/ | grep -i '^cache-control'          # no-cache
curl -sI http://127.0.0.1:8094/favicon-32.png | grep -i '^cache-control'   # no-cache (location /, sama seperti sebelumnya)

# Sejak revisi 65 M1: manifest PWA punya location sendiri, dan SW didaftarkan di setiap muat (bukan hanya saat push aktif).
curl -sI http://127.0.0.1:8094/manifest.webmanifest | grep -iE '^(HTTP|content-type|cache-control|content-security-policy)'
# Harus: HTTP/1.1 200, content-type: application/manifest+json, cache-control: no-cache, CSP memuat manifest-src 'self'.
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8094/offline.html   # 200
```

### Uji di perangkat nyata (Rifky)

Di Chrome, Edge, dan Firefox di Windows, lewat `https://novoidminds.xyz`:

1. Profil, "Aktifkan notifikasi di perangkat ini", izinkan. Perangkat tampil dengan tanda "Perangkat ini".
2. Tutup tab aplikasi (browser tetap berjalan). Dari akun lain, jadikan akun ini PIC sebuah task. Notifikasi "T-xxxx Judul" dengan isi "Kamu jadi PIC task ini" muncul di Notification Center.
3. Klik notifikasinya: aplikasi terbuka di detail task, dan item di lonceng sudah terbaca.
4. "Matikan" di Profil: notifikasi berikutnya tidak muncul lagi di perangkat itu.

### Mengganti kunci atau mematikan push

- Mematikan: hapus ketiga baris `VAPID_` dari `deploy/.env`, lalu buat ulang backend seperti di atas. Lonceng tetap jalan, dan langganan yang tersimpan tidak dikirimi apa pun.
- Mengganti kunci (mis. kunci privat diduga bocor): hapus baris `VAPID_PUBLIC_KEY` dan `VAPID_PRIVATE_KEY`, buat lagi dengan perintah di atas, lalu buat ulang backend. Langganan lama tidak bisa dipakai dengan kunci baru. Browser yang membuka aplikasi lagi mendaftar ulang sendiri dengan kunci baru tanpa meminta izin lagi; perangkat yang tidak pernah membuka aplikasi lagi terhapus oleh job maintenance setelah 90 hari.

```bash
sed -i '/^VAPID_PUBLIC_KEY=/d; /^VAPID_PRIVATE_KEY=/d' deploy/.env
```

### Yang menghapus langganan

- "Matikan" di Profil (per perangkat).
- Keluar akun, ganti password, reset password, Cabut semua sesi, dan menonaktifkan akun: semua langganan akun itu, karena sesi di semua perangkat berakhir. Perangkat yang login lagi dengan akun yang sama mendaftar ulang sendiri; akun lain di PC yang sama tidak ikut terdaftar.
- Jawaban 404 atau 410 dari layanan push.
- Job maintenance harian: perangkat yang tidak membuka aplikasi lebih dari 90 hari (`perangkat_push_lama` di laporan).

### Pengingat task terbengkalai (revisi 64 N4)

Backend mengirim pengingat sendiri, tanpa cron: diperiksa setiap 5 menit, sekali per hari kerja mulai pukul 08.00 WIB (`docs/notifikasi.md` bagian 7). Log backend mencatat `pengingat task terbengkalai dikirim` beserta jumlahnya.

```bash
docker compose --env-file deploy/.env -f deploy/docker-compose.yml logs backend | grep 'pengingat task terbengkalai'
```

Mematikan untuk semua orang: tambahkan `NOTIF_REMINDER=off` ke `deploy/.env`, lalu buat ulang backend di sesi SSH baru seperti langkah VAPID di atas. Nilai selain `on` dan `off` membuat backend menolak start. Setiap orang juga bisa mematikannya sendiri di Profil.

**Rilis pertama revisi 64: pengingat mati dulu.** Bawaan `NOTIF_REMINDER` adalah `on`, dan run pertama mengingatkan semua task On Progress dan Ready yang sudah lama diam sekaligus. Karena itu produksi dirilis dengan pengingat mati, lalu dinyalakan setelah tim dikabari dan task lama dirapikan.

1. Sebelum `./deploy/rilis.sh`:

   ```bash
   cd /srv/nvm-internal
   grep -q '^NOTIF_REMINDER=' deploy/.env || echo 'NOTIF_REMINDER=off' >> deploy/.env
   grep '^NOTIF_REMINDER=' deploy/.env   # harus NOTIF_REMINDER=off, tepat satu baris
   ```

2. Sesudah rilis, di sesi SSH baru:

   ```bash
   docker compose --env-file deploy/.env -f deploy/docker-compose.yml logs backend | grep 'pengingat task terbengkalai mati'
   ```

   Baris itu harus ada. Bila tidak ada, backend masih memakai `on`: ubah `deploy/.env` dan buat ulang backend sebelum pukul 08.00 hari kerja berikutnya.

3. Kabari tim (isi pengingat, ambang 3 dan 2 hari kerja, jam kirim, cara mematikannya di Profil), lalu rapikan task lama: pindahkan, selesaikan, atau hapus task On Progress dan Ready yang memang sudah tidak dikerjakan.

4. Perkiraan jumlah task yang akan diingatkan pada run pertama, hanya baca. Ambangnya dihitung hari kalender, jadi hasilnya perkiraan atas (lebih banyak atau sama dengan yang sebenarnya):

   ```bash
   docker exec -i -e PGOPTIONS="-c default_transaction_read_only=on" nvm-internal-postgres      psql -U nvm_internal_migrator -d nvm_internal_prod <<'SQL'
   SELECT t.status, count(*) AS task
   FROM tasks t
   WHERE NOT t.is_deleted AND t.status IN ('on_progress', 'ready')
     AND coalesce((SELECT max(a.occurred_at) FROM audit_logs a WHERE a.entity = 'task' AND a.entity_id = t.id), t.created_at)
         < now() - CASE t.status WHEN 'on_progress' THEN interval '3 days' ELSE interval '2 days' END
   GROUP BY t.status;
   SQL
   ```

5. Bila jumlahnya sudah wajar, nyalakan: ubah barisnya menjadi `NOTIF_REMINDER=on` (`sed -i 's/^NOTIF_REMINDER=.*/NOTIF_REMINDER=on/' deploy/.env`), buat ulang backend di sesi SSH baru, lalu pastikan log tidak lagi memuat `pengingat task terbengkalai mati`. Pengingat pertama terkirim pada hari kerja itu juga bila sudah lewat pukul 08.00, atau pukul 08.00 hari kerja berikutnya.

