package notify

import (
	"context"
	"fmt"
	"sort"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"nvm-internal/internal/db/sqlc"
	"nvm-internal/internal/testdb"
)

// Revisi 64 N4: pengingat task terbengkalai. On Progress 3 hari kerja ke PIC task, Ready 2 hari kerja ke pembuat yang
// masih di divisi task dan pemimpin divisinya; akun nonaktif dan yang mematikan pengingat dilewati; ulang setiap
// 3 hari kerja paling banyak 3 kali; aktivitas baru mengulang hitungan; run ganda di hari yang sama tidak menggandakan.
func TestPengingatTaskTerbengkalai(t *testing.T) {
	ctx := context.Background()
	pool := testdb.Pool(t)
	q := sqlc.New(pool)
	div := testdb.Division(t, pool, "Marketing", true)
	other := testdb.Division(t, pool, "Creative", true)
	maker := testdb.User(t, pool, "manajer.a", "manager", div, true)
	spv := testdb.User(t, pool, "spv.a", "spv", div, true)
	pic := testdb.User(t, pool, "staf.a", "staff", div, true)
	muted := testdb.User(t, pool, "staf.b", "staff", div, true)
	gone := testdb.User(t, pool, "staf.c", "staff", div, false)
	moved := testdb.User(t, pool, "staf.d", "staff", other, true)
	testdb.User(t, pool, "manajer.b", "manager", other, true)
	if _, err := pool.Exec(ctx, `INSERT INTO notification_settings (user_id, reminder_enabled) VALUES ($1, false)`, muted); err != nil {
		t.Fatal(err)
	}

	// Semua task dibuat 1 Desember; aktivitas terakhir diatur lewat audit_logs.
	task := func(status string, creator int64, deleted bool, pics []int64, lastAudit string) string {
		t.Helper()
		var id string
		if err := pool.QueryRow(ctx, `INSERT INTO tasks (title, urgency, division_id, requested_by, status, is_deleted, created_at)
			VALUES ('Poster', 'low', $1, $2, $3::task_status, $4, $5) RETURNING id`,
			div, creator, status, deleted, wib("2026-12-01 09:00")).Scan(&id); err != nil {
			t.Fatal(err)
		}
		for _, p := range pics {
			if _, err := pool.Exec(ctx, `INSERT INTO task_assignees (task_id, user_id, assigned_by) VALUES ($1, $2, $3)`, id, p, creator); err != nil {
				t.Fatal(err)
			}
		}
		if lastAudit != "" {
			audit(t, ctx, pool, id, lastAudit)
		}
		return id
	}
	a := task("on_progress", maker, false, []int64{pic, muted, gone}, "2026-12-08 10:00")
	b := task("on_progress", maker, false, []int64{pic}, "2026-12-09 10:00") // Senin 08.00 masih di bawah 3 hari kerja
	c := task("ready", maker, false, []int64{pic}, "2026-12-09 10:00")
	d := task("ready", moved, false, nil, "2026-12-01 10:00") // pembuat sudah pindah divisi
	e := task("on_progress", maker, false, []int64{pic}, "")  // tanpa audit: dihitung dari created_at
	task("on_progress", maker, true, []int64{pic}, "")        // terhapus
	task("requested", maker, false, []int64{pic}, "")         // bukan On Progress atau Ready

	got := func() []string {
		t.Helper()
		rows, err := pool.Query(ctx, `SELECT user_id, task_id, count(*) FROM notifications WHERE kind = 'reminder_stale'
			GROUP BY user_id, task_id`)
		if err != nil {
			t.Fatal(err)
		}
		defer rows.Close()
		var out []string
		for rows.Next() {
			var u int64
			var id string
			var n int
			if err := rows.Scan(&u, &id, &n); err != nil {
				t.Fatal(err)
			}
			out = append(out, fmt.Sprintf("%d:%s:%d", u, id, n))
		}
		sort.Strings(out)
		return out
	}
	want := func(times int, extra ...string) []string {
		out := []string{
			fmt.Sprintf("%d:%s:%d", pic, a, times), fmt.Sprintf("%d:%s:%d", pic, e, times),
			fmt.Sprintf("%d:%s:%d", maker, c, times), fmt.Sprintf("%d:%s:%d", spv, c, times),
			fmt.Sprintf("%d:%s:%d", maker, d, times), fmt.Sprintf("%d:%s:%d", spv, d, times),
		}
		out = append(out, extra...)
		sort.Strings(out)
		return out
	}
	run := func(at string, wantSent int) {
		t.Helper()
		n, err := SendReminders(ctx, q, wib(at))
		if err != nil || n != wantSent {
			t.Fatalf("%s: terkirim %d, mau %d, err %v", at, n, wantSent, err)
		}
	}
	same := func(at string, a, b []string) {
		t.Helper()
		if fmt.Sprint(a) != fmt.Sprint(b) {
			t.Fatalf("%s:\n dapat %v\n mau   %v", at, a, b)
		}
	}

	run("2026-12-14 08:00", 6) // Senin: ambang On Progress Rabu 08.00, Ready Kamis 08.00
	same("Senin", got(), want(1))
	// Ambang dihitung sampai jam: B baru terbengkalai Senin 10.00. Sesudah ini B dikeluarkan dari skenario.
	if _, err := pool.Exec(ctx, `UPDATE tasks SET is_deleted = true WHERE id = $1`, b); err != nil {
		t.Fatal(err)
	}
	run("2026-12-14 15:00", 0) // run ganda di hari yang sama
	run("2026-12-15 08:00", 0) // belum 3 hari kerja sejak pengingat pertama
	run("2026-12-17 08:00", 6) // Kamis: tepat 3 hari kerja
	run("2026-12-22 08:00", 6) // Selasa: ketiga
	same("ketiga", got(), want(3))
	run("2026-12-25 08:00", 0) // batas 3 kali

	// Task A bergerak lagi lalu diam: hitungan mulai dari nol untuk task itu saja.
	audit(t, ctx, pool, a, "2026-12-28 09:00")
	run("2026-12-31 08:00", 0)
	run("2027-01-01 08:00", 1)
	same("sesudah aktivitas", got(), func() []string {
		w := want(3)
		for i, s := range w {
			if s == fmt.Sprintf("%d:%s:3", pic, a) {
				w[i] = fmt.Sprintf("%d:%s:4", pic, a)
			}
		}
		return w
	}())
}

func audit(t *testing.T, ctx context.Context, pool *pgxpool.Pool, id, at string) {
	t.Helper()
	if _, err := pool.Exec(ctx, `INSERT INTO audit_logs (action, entity, entity_id, occurred_at) VALUES ('task_updated', 'task', $1, $2)`,
		id, wib(at)); err != nil {
		t.Fatal(err)
	}
}
