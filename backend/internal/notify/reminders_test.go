package notify

import (
	"testing"
	"time"
)

func wib(s string) time.Time {
	t, err := time.ParseInLocation("2006-01-02 15:04", s, officeTZ)
	if err != nil {
		panic(err)
	}
	return t
}

// Revisi 64 N4: hari kerja Senin sampai Jumat tanpa kalender libur, jam tetap.
func TestSubWorkdays(t *testing.T) {
	cases := []struct {
		now  string
		n    int
		want string
	}{
		{"2026-12-11 08:00", 3, "2026-12-08 08:00"}, // Jumat ke Selasa
		{"2026-12-14 08:00", 3, "2026-12-09 08:00"}, // Senin ke Rabu, melewati akhir pekan
		{"2026-12-14 08:00", 2, "2026-12-10 08:00"}, // Senin ke Kamis
		{"2026-12-15 08:30", 2, "2026-12-11 08:30"}, // Selasa ke Jumat
		{"2026-12-14 08:00", 0, "2026-12-14 08:00"},
	}
	for _, c := range cases {
		if got := SubWorkdays(wib(c.now), c.n); !got.Equal(wib(c.want)) {
			t.Errorf("%s mundur %d: %s, mau %s", c.now, c.n, got.Format("2006-01-02 15:04 Mon"), c.want)
		}
	}
}

func TestReminderDue(t *testing.T) {
	for s, want := range map[string]bool{
		"2026-12-14 07:59": false, // Senin sebelum jam kirim
		"2026-12-14 08:00": true,
		"2026-12-18 21:00": true,  // Jumat malam: server yang baru hidup tetap mengirim hari itu
		"2026-12-19 09:00": false, // Sabtu
		"2026-12-20 09:00": false, // Minggu
	} {
		if got := ReminderDue(wib(s)); got != want {
			t.Errorf("%s: %v, mau %v", s, got, want)
		}
	}
	// Jam diukur di WIB walaupun waktu datang dalam UTC: Senin 01.00 UTC adalah 08.00 WIB.
	if !ReminderDue(time.Date(2026, 12, 14, 1, 0, 0, 0, time.UTC)) {
		t.Error("zona waktu kantor tidak dipakai")
	}
}
