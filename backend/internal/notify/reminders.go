package notify

import (
	"context"
	"log/slog"
	"time"
	_ "time/tzdata"

	"github.com/jackc/pgx/v5/pgtype"

	"nvm-internal/internal/db/sqlc"
)

// Pengingat task terbengkalai (revisi 64 N4, docs/notifikasi.md bagian 7).
const (
	// ProgressIdleDays: On Progress tanpa perubahan selama ini (hari kerja) mengingatkan PIC task.
	ProgressIdleDays = 3
	// ReadyIdleDays: Ready tanpa perubahan selama ini mengingatkan pembuat dan pemimpin divisi task.
	ReadyIdleDays = 2
	// RepeatDays: jeda pengingat berikutnya untuk task yang masih diam, paling banyak 3 kali per orang per task.
	RepeatDays = 3
	// ReminderHour: jam kirim di zona kantor. Server yang baru hidup sesudah jam ini tetap mengirim hari itu.
	ReminderHour = 8
)

var officeTZ = func() *time.Location {
	loc, err := time.LoadLocation("Asia/Jakarta")
	if err != nil {
		panic(err)
	}
	return loc
}()

func workday(t time.Time) bool { return t.Weekday() != time.Saturday && t.Weekday() != time.Sunday }

// SubWorkdays mundur n hari kerja (Senin sampai Jumat, tanpa kalender libur: jawaban N0 nomor 7) dengan jam yang
// sama di zona kantor. Jumat 08.00 mundur 3 hari kerja menjadi Selasa 08.00; Senin 08.00 menjadi Rabu 08.00.
func SubWorkdays(t time.Time, n int) time.Time {
	d := t.In(officeTZ)
	for n > 0 {
		d = d.AddDate(0, 0, -1)
		if workday(d) {
			n--
		}
	}
	return d
}

// ReminderDue: pengingat hanya dikirim Senin sampai Jumat mulai pukul 08.00 WIB.
func ReminderDue(now time.Time) bool {
	d := now.In(officeTZ)
	return workday(d) && d.Hour() >= ReminderHour
}

func ts(t time.Time) pgtype.Timestamptz { return pgtype.Timestamptz{Time: t, Valid: true} }

// SendReminders menulis pengingat yang jatuh tempo pada now. Bel dan Web Push mengikuti lewat trigger
// notifications_announce, sama seperti notifikasi lain. Aman dijalankan berulang di hari yang sama.
func SendReminders(ctx context.Context, q *sqlc.Queries, now time.Time) (int, error) {
	rows, err := q.InsertStaleReminders(ctx, sqlc.InsertStaleRemindersParams{
		ProgressBefore: ts(SubWorkdays(now, ProgressIdleDays)),
		ReadyBefore:    ts(SubWorkdays(now, ReadyIdleDays)),
		RepeatAfter:    ts(SubWorkdays(now, RepeatDays)),
		Now:            ts(now),
	})
	return len(rows), err
}

// RunReminderTicker memeriksa setiap `every` dan mengirim sekali per hari kerja setelah pukul 08.00. Tanggal run
// terakhir hanya disimpan di memori: setelah restart job berjalan lagi, dan query-nya sendiri mencegah ganda.
func RunReminderTicker(ctx context.Context, q *sqlc.Queries, log *slog.Logger, every time.Duration) {
	var lastDay string
	check := func() {
		now := time.Now()
		day := now.In(officeTZ).Format(time.DateOnly)
		if !ReminderDue(now) || day == lastDay {
			return
		}
		n, err := SendReminders(ctx, q, now)
		if err != nil {
			log.Error("pengingat task terbengkalai", "err", err)
			return
		}
		lastDay = day
		log.Info("pengingat task terbengkalai dikirim", "jumlah", n)
	}
	check()
	t := time.NewTicker(every)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			check()
		}
	}
}
