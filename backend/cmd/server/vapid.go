package main

import (
	"fmt"
	"io"
	"os"

	"nvm-internal/internal/push"
)

// runVapid menulis pasangan kunci VAPID baru sebagai baris env. Keluaran ke terminal ditolak, supaya kunci privat
// tidak pernah tampil di layar atau masuk riwayat scrollback; keluaran harus diarahkan ke berkas env.
func runVapid(stdout io.Writer, stderr io.Writer) int {
	if f, ok := stdout.(*os.File); ok {
		if st, err := f.Stat(); err == nil && st.Mode()&os.ModeCharDevice != 0 {
			fmt.Fprintln(stderr, "Kunci tidak dicetak ke layar. Arahkan keluaran ke berkas env, mis. `... run --rm -T backend vapid >> deploy/.env`.")
			return 2
		}
	}
	private, public, err := push.GenerateKeys()
	if err != nil {
		fmt.Fprintln(stderr, "gagal membuat kunci VAPID:", err)
		return 1
	}
	if _, err := fmt.Fprintf(stdout, "VAPID_PUBLIC_KEY=%s\nVAPID_PRIVATE_KEY=%s\n", public, private); err != nil {
		fmt.Fprintln(stderr, "gagal menulis kunci VAPID:", err)
		return 1
	}
	fmt.Fprintln(stderr, "Kunci VAPID ditulis. Tambahkan VAPID_SUBJECT=mailto:<alamat admin> ke berkas yang sama.")
	return 0
}
