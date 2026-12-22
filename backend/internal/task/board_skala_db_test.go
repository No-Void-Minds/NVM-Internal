package task

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"nvm-internal/internal/testdb"
)

// Revisi 80 O1: papan di skala seed O0 (satu divisi 1.400 task, 26 akun, PIC dan sub task), untuk dua hal:
// Counts harus sama dengan jumlah kartu Board, dan rencana query papan dicatat lewat EXPLAIN ANALYZE ke
// backend/tmp/explain-board.txt supaya keputusan indeks berdasarkan rencana nyata, bukan tebakan.
func TestBoardSkalaO0(t *testing.T) {
	pool := testdb.Pool(t)
	ctx := context.Background()
	div := testdb.Division(t, pool, "Skala Utama", true)
	mgr := testdb.User(t, pool, "skala.m", "manager", div, true)
	users := []int64{mgr}
	for i := 2; i <= 26; i++ {
		users = append(users, testdb.User(t, pool, fmt.Sprintf("skala.u%02d", i), "staff", div, true))
	}
	// Status per nomor: 25 persen Requested, 35 On Progress, 15 Ready, 25 Completed (setengahnya di luar 7 hari).
	seed := []struct {
		sql  string
		args []any
	}{
		{`INSERT INTO tasks (id, title, urgency, division_id, requested_by, status, start_date, due_date, solved_date)
		 SELECT 'T-' || lpad(n::text, 4, '0'), 'Skala ' || n, (ARRAY['low','medium','high'])[1 + n % 3]::task_urgency, $1, $2,
		        (CASE WHEN n % 20 < 5 THEN 'requested' WHEN n % 20 < 12 THEN 'on_progress' WHEN n % 20 < 15 THEN 'ready'
		              ELSE 'completed' END)::task_status,
		        current_date - (n % 45), current_date + (n % 20),
		        CASE WHEN n % 20 >= 15 THEN now() - make_interval(days => n % 14) END
		 FROM generate_series(1, 1400) n`, []any{div, mgr}},
		{`INSERT INTO task_assignees (task_id, user_id, assigned_by)
		 SELECT DISTINCT 'T-' || lpad(n::text, 4, '0'), u, $1::bigint FROM generate_series(1, 1400) n,
		        unnest(ARRAY[($2::bigint[])[1 + n % 26], ($2::bigint[])[1 + (n * 7) % 26]]) u`, []any{mgr, users}},
		{`INSERT INTO task_subtasks (task_id, title, position)
		 SELECT 'T-' || lpad(n::text, 4, '0'), 'Langkah ' || k, k FROM generate_series(1, 1400) n, generate_series(1, n % 5) k`, nil},
		{`INSERT INTO subtask_assignees (subtask_id, user_id, assigned_by)
		 SELECT id, ($2::bigint[])[1 + id % 26], $1::bigint FROM task_subtasks WHERE id % 2 = 0`, []any{mgr, users}},
	}
	for _, q := range seed {
		if _, err := pool.Exec(ctx, q.sql, q.args...); err != nil {
			t.Fatalf("%v\n%s", err, q.sql)
		}
	}
	if _, err := pool.Exec(ctx, `ANALYZE`); err != nil {
		t.Fatal(err)
	}

	// Pool kedua dengan tracer: mencatat setiap query papan beserta argumennya untuk di-EXPLAIN sesudahnya.
	cfg, err := pgxpool.ParseConfig(os.Getenv("TEST_DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	rec := &queryRecorder{}
	cfg.ConnConfig.Tracer = rec
	traced, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer traced.Close()
	svc := NewService(traced)
	f := BoardFilter{DivisionID: &div, Viewer: Viewer{ID: mgr, TaskDivisions: []int64{div}, ArsipDivisions: []int64{div}, LeadDivision: &div, OwnDivision: &div}}

	cols, err := svc.Board(ctx, f, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	queries := slices.Clone(rec.take())
	counts, err := svc.Counts(ctx, f, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	total := 0
	for _, c := range cols {
		total += len(c.Tasks)
		if counts[c.Status] != len(c.Tasks) {
			t.Errorf("Counts %s = %d, Board %d", c.Status, counts[c.Status], len(c.Tasks))
		}
	}
	if total < 1000 {
		t.Fatalf("papan skala hanya %d kartu", total)
	}
	mine := mineFilterForTest(f, users[1])
	mineCols, err := svc.Board(ctx, mine, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	mineCounts, err := svc.Counts(ctx, mine, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range mineCols {
		if mineCounts[c.Status] != len(c.Tasks) {
			t.Errorf("Counts Task saya %s = %d, Board %d", c.Status, mineCounts[c.Status], len(c.Tasks))
		}
	}

	timing := func(name string, fn func() error) time.Duration {
		var ds []time.Duration
		for range 7 {
			t0 := time.Now()
			if err := fn(); err != nil {
				t.Fatal(err)
			}
			ds = append(ds, time.Since(t0))
		}
		slices.Sort(ds)
		return ds[len(ds)/2]
	}
	var out strings.Builder
	fmt.Fprintf(&out, "Papan skala O0: %d kartu, %d query per Board\n", total, len(queries))
	fmt.Fprintf(&out, "median Board %v, median Counts %v\n\n", timing("board", func() error {
		_, err := svc.Board(ctx, f, time.Now())
		return err
	}), timing("counts", func() error {
		_, err := svc.Counts(ctx, f, time.Now())
		return err
	}))
	for _, q := range queries {
		rows, err := pool.Query(ctx, "EXPLAIN (ANALYZE, BUFFERS) "+q.sql, q.args...)
		if err != nil {
			t.Fatalf("EXPLAIN: %v\n%s", err, q.sql)
		}
		fmt.Fprintf(&out, "== %s\n", firstLine(q.sql))
		for rows.Next() {
			var line string
			if err := rows.Scan(&line); err != nil {
				t.Fatal(err)
			}
			out.WriteString(line + "\n")
		}
		rows.Close()
		out.WriteString("\n")
	}
	dir := filepath.Join("..", "..", "tmp")
	if err := os.MkdirAll(dir, 0o755); err == nil {
		_ = os.WriteFile(filepath.Join(dir, "explain-board.txt"), []byte(out.String()), 0o644)
	}
	t.Log(strings.SplitN(out.String(), "\n\n", 2)[0])
}

// mineFilterForTest meniru mineFilter di httpapi: PIC atau peminta adalah orang itu.
func mineFilterForTest(f BoardFilter, id int64) BoardFilter {
	f.PICIDs = []int64{id}
	f.RequesterID = &id
	return f
}

func firstLine(sql string) string {
	for _, l := range strings.Split(sql, "\n") {
		if l = strings.TrimSpace(l); l != "" {
			return l
		}
	}
	return ""
}

type tracedQuery struct {
	sql  string
	args []any
}

type queryRecorder struct {
	mu sync.Mutex
	qs []tracedQuery
}

func (r *queryRecorder) TraceQueryStart(ctx context.Context, _ *pgx.Conn, d pgx.TraceQueryStartData) context.Context {
	r.mu.Lock()
	r.qs = append(r.qs, tracedQuery{d.SQL, d.Args})
	r.mu.Unlock()
	return ctx
}

func (r *queryRecorder) TraceQueryEnd(context.Context, *pgx.Conn, pgx.TraceQueryEndData) {}

func (r *queryRecorder) take() []tracedQuery {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := r.qs
	r.qs = nil
	return out
}
