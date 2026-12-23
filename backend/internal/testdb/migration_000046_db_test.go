package testdb

import (
	"context"
	"fmt"
	"testing"
)

// Revisi 81: naik 000046 menambah jenis wb_mention dan kolom wb_comment_id; turun membuang notifikasinya dan
// mengubah token <@id> di komentar jadi @Nama. Diuji turun, naik, turun, naik di transaksi yang di-rollback.
func TestTurunNaik000046(t *testing.T) {
	pool := Pool(t)
	ctx := context.Background()
	div := Division(t, pool, "Marketing", true)
	rina := User(t, pool, "rina", "staff", div, true)
	nala := User(t, pool, "nala", "manager", div, true)
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var board, card string
	if err := tx.QueryRow(ctx, `INSERT INTO wb_boards (is_root, title, created_by, updated_by) VALUES (true, 'Uji', $1, $1)
		RETURNING id`, rina).Scan(&board); err != nil {
		t.Fatal(err)
	}
	if err := tx.QueryRow(ctx, `INSERT INTO wb_cards (board_id, kind, x, y, w, h, content, created_by, updated_by)
		VALUES ($1, 'note', 0, 0, 100, 100, '{}', $2, $2) RETURNING id`, board, rina).Scan(&card); err != nil {
		t.Fatal(err)
	}
	for round := 1; round <= 2; round++ {
		var comment string
		body := fmt.Sprintf("Cek <@%d> dan <@%d> <@%d>", nala, rina, nala)
		if err := tx.QueryRow(ctx, `INSERT INTO wb_comments (card_id, user_id, body) VALUES ($1, $2, $3) RETURNING id`,
			card, rina, body).Scan(&comment); err != nil {
			t.Fatalf("naik %d: komentar: %v", round, err)
		}
		if _, err := tx.Exec(ctx, `INSERT INTO notifications (user_id, kind, wb_comment_id, actor_id) VALUES ($1, 'wb_mention', $2, $3)`,
			nala, comment, rina); err != nil {
			t.Fatalf("naik %d: notifikasi: %v", round, err)
		}
		if _, err := tx.Exec(ctx, downSQL(t, "000046_sebut_komentar.down.sql")); err != nil {
			t.Fatalf("turun %d: %v", round, err)
		}
		var got string
		if err := tx.QueryRow(ctx, `SELECT body FROM wb_comments WHERE id = $1`, comment).Scan(&got); err != nil {
			t.Fatal(err)
		}
		if got != "Cek @nala dan @rina @nala" {
			t.Fatalf("turun %d: isi %q", round, got)
		}
		var n int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM information_schema.columns
			WHERE table_name = 'notifications' AND column_name = 'wb_comment_id'`).Scan(&n); err != nil || n != 0 {
			t.Fatalf("turun %d: kolom masih ada (%d), err %v", round, n, err)
		}
		if _, err := tx.Exec(ctx, downSQL(t, "000046_sebut_komentar.up.sql")); err != nil {
			t.Fatalf("naik %d: %v", round, err)
		}
	}
	// Terakhir, karena galat CHECK membatalkan transaksinya.
	if _, err := tx.Exec(ctx, `INSERT INTO notifications (user_id, kind, actor_id) VALUES ($1, 'wb_mention', $2)`, nala, rina); err == nil {
		t.Fatal("wb_mention tanpa komentar diterima CHECK")
	}
}
