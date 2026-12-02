#!/usr/bin/env bash
# Pengaman font berlisensi (revisi 59): repo publik, jadi berkas font tidak boleh ter-track git dalam bentuk apa pun.
# Gagal bila (1) ada berkas font di indeks git (termasuk yang sudah di-stage atau dipaksa dengan git add -f) selain
# D-DIN yang berlisensi SIL OFL dan ikut di repo sejak Sprint 11b, atau (2) folder DIN tidak lagi diabaikan .gitignore.
# Dijalankan dari root repo mana pun (dipakai check.sh, dan diuji di repo sementara).
set -euo pipefail

# Hanya berkas OFL ini yang boleh; lisensinya di frontend/public/fonts/OFL.txt.
allowed='^frontend/public/fonts/(D-DIN|D-DIN-Bold)\.woff2$'

tracked=$(git ls-files --cached | grep -iE '\.(ttf|otf|woff|woff2|eot|ttc|dfont)$' | grep -vE "$allowed" || true)
if [ -n "$tracked" ]; then
  echo "Berkas font ter-track git (repo publik; font berlisensi tidak boleh masuk). Keluarkan dari indeks:"
  echo "$tracked" | sed 's/^/  git rm --cached /'
  exit 1
fi

if ! git check-ignore -q frontend/public/fonts/din/DIN-Regular.ttf; then
  echo "frontend/public/fonts/din/ tidak lagi diabaikan git. Kembalikan barisnya di .gitignore."
  exit 1
fi
