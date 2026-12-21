#!/usr/bin/env bash
# Latihan migrasi dengan backup produksi terbaru (runbook bagian 10), dari awal sampai bersih: dari versi produksi
# yang terbaca di dump naik ke migrasi terbaru di repo, turun lagi ke versi awal, lalu naik lagi.
# Backup berisi data asli dan hash kata sandi: skrip tidak pernah mencetak URL, password, atau isi baris. Yang dicetak
# hanya nama file dump, versi migrasi, dan diff snapshot scripts/latihan-migrasi.sql (nama tabel, jumlah, hash).
# Database latihan dan ~/latihan-nvm selalu dihapus di akhir, juga saat gagal atau Ctrl+C.
#
# Pakai, dari root repo di laptop (MSYS2), di commit yang akan dirilis: ./scripts/latihan-migrasi.sh
# DATABASE_URL diambil dari lingkungan, atau dari backend/.env bila kosong. Password postgres ditanya sekali.
set -euo pipefail
cd "$(dirname "$0")/.."

VM=nvmadmin@192.168.68.69
DB=nvm_internal_latihan
DIR="$HOME/latihan-nvm"

die() { echo "BERHENTI: $*" >&2; exit 1; }
# migrate mencetak URL lengkap di sebagian pesan galatnya.
mask() { sed -E 's#postgres(ql)?://[^ ]*#***#g'; }

for cmd in ssh scp sha256sum psql pg_restore migrate diff; do
  command -v "$cmd" >/dev/null || die "perintah $cmd tidak ditemukan"
done
[ -f scripts/latihan-migrasi.sql ] && [ -d backend/migrations ] || die "jalankan dari root repo"

if [ -z "${DATABASE_URL:-}" ]; then
  set -a
  . backend/.env
  set +a
fi
[ -n "${DATABASE_URL:-}" ] || die "DATABASE_URL kosong"

# Ganti nama database saja, query string (mis. sslmode) dipertahankan. Password yang memuat / ? atau # tanpa
# di-encode membuat pola gagal, dan itu sengaja ditolak daripada menebak.
re='^(postgres(ql)?://([^/?#]+))/([^/?#]+)(\?.*)?$'
[[ $DATABASE_URL =~ $re ]] || die "DATABASE_URL tidak berbentuk postgres://.../<database>"
hostport="${BASH_REMATCH[3]##*@}"
L="${BASH_REMATCH[1]}/$DB${BASH_REMATCH[5]}"
[[ $L =~ $re ]] && [ "${BASH_REMATCH[4]}" = "$DB" ] || die "nama database latihan bukan $DB"
# Database latihan dibuat lewat postgres di server lokal, jadi URL dev harus menunjuk server yang sama.
PGH="${hostport%%:*}"
PGP=5432
[[ $hostport == *:* ]] && PGP="${hostport##*:}"
case "$PGH" in localhost | 127.0.0.1) ;; *) die "host DATABASE_URL bukan localhost, latihan hanya di PostgreSQL laptop" ;; esac

read -rsp "Password postgres (lokal, tidak disimpan): " pgpw
echo
pgsu() { PGPASSWORD="$pgpw" psql -X -q -At -v ON_ERROR_STOP=1 -U postgres -h "$PGH" -p "$PGP" -d postgres "$@"; }
pgsu -c "SELECT 1" >/dev/null || die "login postgres gagal"

cleanup() {
  local rc=$? left=0
  set +e
  trap - EXIT INT TERM
  echo
  echo "== Bersih-bersih"
  pgsu -c "DROP DATABASE IF EXISTS $DB WITH (FORCE)" >/dev/null
  rm -rf "$DIR"
  n=$(pgsu -c "SELECT count(*) FROM pg_database WHERE datname = '$DB'")
  if [ "$n" = 0 ]; then echo "database $DB: terhapus"; else echo "database $DB: MASIH ADA" >&2; left=1; fi
  if [ ! -e "$DIR" ]; then echo "folder ~/latihan-nvm: terhapus"; else echo "folder ~/latihan-nvm: MASIH ADA" >&2; left=1; fi
  unset pgpw L DATABASE_URL
  [ "$left" = 0 ] || { echo "Belum bersih, hapus manual (runbook bagian 10)." >&2; rc=1; }
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

echo "== 1. Ambil backup terbaru dari VM"
mkdir -p "$DIR"
chmod 700 "$DIR"
D=$(ssh "$VM" 'ls -t /srv/nvm-internal/backup/db-*.dump | head -n 1')
# Nama dari VM dipakai lagi di perintah ssh, jadi bentuknya dibatasi.
[[ $D =~ ^/srv/nvm-internal/backup/db-[A-Za-z0-9._-]+\.dump$ ]] || die "nama dump tidak dikenal"
echo "dump: $D"
# scp ke nama relatif: path Windows (C:/...) di argumen bisa terbaca sebagai host oleh scp.
(cd "$DIR" && scp -q "$VM:$D" prod.dump)
chmod 600 "$DIR/prod.dump"
h_vm=$(ssh "$VM" "sha256sum -- '$D'" | cut -d' ' -f1)
h_lp=$(sha256sum "$DIR/prod.dump" | cut -d' ' -f1)
[ -n "$h_vm" ] && [ "$h_vm" = "$h_lp" ] || die "sha256 dump di VM dan laptop berbeda"
echo "sha256 cocok"

echo "== 2. Pulihkan ke $DB"
pgsu -c "CREATE DATABASE $DB OWNER nvm_dev"
# Role produksi (nvm_internal_migrator, nvm_internal_app) tidak ada di laptop.
pg_restore -d "$L" --no-owner --no-privileges --exit-on-error "$DIR/prod.dump" 2>&1 | mask
echo "pulih"

echo "== 3. Snapshot awal"
snap() {
  psql -X -q -At -v ON_ERROR_STOP=1 -d "$L" -f scripts/latihan-migrasi.sql >"$DIR/$1.txt"
  echo "snapshot $1: $(head -n 1 "$DIR/$1.txt")"
}
expect() { [ "$(head -n 1 "$DIR/$1.txt")" = "versi|$2|dirty=false" ] || die "snapshot $1 bukan versi $2 bersih"; }

# Versi awal dibaca dari dump, bukan ditulis tetap: produksi sudah naik beberapa kali sejak latihan pertama (31).
snap awal
A=$(head -n 1 "$DIR/awal.txt" | sed -nE 's/^versi\|([0-9]+)\|dirty=false$/\1/p')
[ -n "$A" ] || die "versi dump tidak terbaca atau dirty: $(head -n 1 "$DIR/awal.txt")"
Z=$(find backend/migrations -name '*.up.sql' | sed -E 's#.*/0*([0-9]+)_.*#\1#' | sort -n | tail -n 1)
[ "$A" -lt "$Z" ] || die "dump sudah di versi $A, tidak ada migrasi baru sampai $Z untuk dilatih"
mv "$DIR/awal.txt" "$DIR/$A-awal.txt"

echo "== 3. Naik $A ke $Z, turun ke $A, naik lagi"
migrate -path backend/migrations -database "$L" up 2>&1 | mask
snap "$Z-naik"
expect "$Z-naik" "$Z"
migrate -path backend/migrations -database "$L" goto "$A" 2>&1 | mask
snap "$A-turun"
expect "$A-turun" "$A"
migrate -path backend/migrations -database "$L" up 2>&1 | mask
snap "$Z-naik2"
expect "$Z-naik2" "$Z"

echo "== 4. Bandingkan"
# Jumlah baris divisions dan org_migration_backup sesudah turun harus tepat satu lebih banyak dari awal.
sisa_000042() {
  local t a b
  for t in divisions org_migration_backup; do
    a=$(grep "^tabel|$t|" "$1" | cut -d'|' -f3)
    b=$(grep "^tabel|$t|" "$2" | cut -d'|' -f3)
    [ -n "$a" ] && [ "$b" = $((a + 1)) ] || echo "$t: $a ke $b, mau +1"
  done
}
ok=1
echo "-- $A-awal lawan $A-turun"
# Turun dari 000042 sengaja menyisakan divisi Direksi sebagai divisi biasa dan mencatat id-nya di
# org_migration_backup (runbook bagian 10, kembali darurat revisi 73): dua tabel itu bertambah tepat satu baris.
residu='^tabel\|(divisions|org_migration_backup)\|'
if [ "$A" -lt 42 ] && [ "$Z" -ge 42 ]; then
  sisa=$(sisa_000042 "$DIR/$A-awal.txt" "$DIR/$A-turun.txt")
else
  residu='^$'
  sisa=""
fi
if diff <(grep -vE "$residu" "$DIR/$A-awal.txt") <(grep -vE "$residu" "$DIR/$A-turun.txt") && [ -z "$sisa" ]; then
  [ "$residu" = '^$' ] && echo "$A: SAMA" || echo "$A: SAMA (kecuali sisa 000042: divisions dan org_migration_backup +1)"
else
  echo "$A: BERBEDA (turun tidak mengembalikan data) $sisa"
  ok=0
fi
echo "-- $Z-naik lawan $Z-naik2"
diff "$DIR/$Z-naik.txt" "$DIR/$Z-naik2.txt" || true
# Naik melewati 000035 membuat ulang papan divisi dengan id baru, jadi hanya baris wb_* yang boleh berbeda, dan jumlah
# baris setiap tabel tetap sama. Dari 36 ke 37 keduanya harus identik.
other=$(diff "$DIR/$Z-naik.txt" "$DIR/$Z-naik2.txt" | grep -E '^[<>] ' |
  grep -vE '^[<>] (tabel\|wb_|wb_boards\.parent_id\||wb_cards\.board_id\|)' || true)
counts=$(diff <(grep '^tabel|' "$DIR/$Z-naik.txt" | cut -d'|' -f1-3) <(grep '^tabel|' "$DIR/$Z-naik2.txt" | cut -d'|' -f1-3) || true)
if [ -z "$other" ] && [ -z "$counts" ]; then
  echo "$Z: SESUAI (naik kedua sama dengan naik pertama; bila melewati 000035 hanya id papan wb_* berbeda)"
else
  echo "$Z: TIDAK SESUAI (ada perbedaan di luar papan wb_* atau jumlah baris berubah)"
  ok=0
fi
# 000043: setiap tautan hasil lama harus menjadi tautan pertama sub task-nya di kedua naik (baris ada bila Z >= 43).
for f in "$Z-naik" "$Z-naik2"; do
  hilang=$(sed -nE 's/^subtask_result_links\.tautan_lama_hilang\|([0-9]+)$/\1/p' "$DIR/$f.txt")
  if [ -n "$hilang" ] && [ "$hilang" != 0 ]; then
    echo "$f: $hilang tautan hasil lama hilang atau berubah"
    ok=0
  fi
done
# 000045: semua divisi biasa aktif masuk daftar lihat divisi direksi di kedua naik (baris ada bila Z >= 45).
for f in "$Z-naik" "$Z-naik2"; do
  lewat=$(sed -nE 's/^direksi_views\.divisi_terlewat\|([0-9]+)$/\1/p' "$DIR/$f.txt")
  if [ -n "$lewat" ] && [ "$lewat" != 0 ]; then
    echo "$f: $lewat divisi biasa aktif tidak masuk daftar lihat divisi direksi"
    ok=0
  fi
done
echo "-- $A-awal lawan $Z-naik"
diff "$DIR/$A-awal.txt" "$DIR/$Z-naik.txt" || true

[ "$ok" = 1 ] || die "hasil latihan tidak sesuai, jangan rilis"
echo
echo "LATIHAN LOLOS"
