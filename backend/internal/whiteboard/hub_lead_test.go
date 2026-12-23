package whiteboard

import (
	"context"
	"encoding/json"
	"testing"
	"time"
)

// Revisi 81: "Ajak ke tampilanku" lewat hub, tanpa database. Klien dipasang langsung di ruangan papan, seperti
// sesudah join yang lolos CanSeeBoard.
func TestHubAjakKeTampilan(t *testing.T) {
	h := NewHub(nil)
	now := time.Unix(1000, 0)
	h.now = func() time.Time { return now }
	room := func(board string, cs ...*Client) {
		h.rooms[board] = map[*Client]bool{}
		for _, c := range cs {
			c.board = board
			h.rooms[board][c] = true
		}
	}
	a, a2 := NewClient(1, "Ana", nil, seeAll.Sub), NewClient(1, "Ana", nil, seeAll.Sub)
	b, c := NewClient(2, "Budi", nil, seeAll.Sub), NewClient(3, "Cici", nil, seeAll.Sub)
	other := NewClient(4, "Dodi", nil, seeAll.Sub)
	room("p1", a, a2, b, c)
	room("p2", other)
	recv := func(cl *Client) []map[string]any {
		out := []map[string]any{}
		for {
			select {
			case raw := <-cl.Send:
				var m map[string]any
				_ = json.Unmarshal(raw, &m)
				out = append(out, m)
			default:
				return out
			}
		}
	}
	last := func(cl *Client, kind string) (map[string]any, int) {
		var got map[string]any
		n := 0
		for _, m := range recv(cl) {
			if m["t"] == kind {
				got = m
				n++
			}
		}
		return got, n
	}
	send := func(cl *Client, v string) { h.Handle(context.Background(), cl, []byte(v)) }

	send(a, `{"t":"lead_start","x":10,"y":20,"zoom":99}`)
	if _, n := last(b, "follow"); n != 0 {
		t.Fatal("zoom di luar batas diteruskan")
	}
	send(a, `{"t":"lead_start","x":10,"y":20,"zoom":1.5}`)
	if m, _ := last(b, "follow"); m == nil || m["x"] != 10.0 || m["zoom"] != 1.5 {
		t.Fatalf("Budi tidak mengikuti: %v", m)
	}
	if _, n := last(c, "follow"); n != 1 {
		t.Fatal("Cici tidak mengikuti")
	}
	if _, n := last(a2, "follow"); n != 0 {
		t.Fatal("tab lain milik pengaju ikut mengikuti")
	}
	if _, n := last(other, "follow"); n != 0 {
		t.Fatal("papan lain menerima ajakan")
	}
	if m, _ := last(a, "lead_count"); m == nil || m["n"] != 2.0 {
		t.Fatalf("jumlah pengikut %v", m)
	}

	// Batas laju 10 per detik.
	for range 15 {
		send(a, `{"t":"lead_view","x":1,"y":2,"zoom":1}`)
	}
	if _, n := last(b, "lead_view"); n != 10 {
		t.Fatalf("lead_view diteruskan %d kali, mau 10", n)
	}
	now = now.Add(time.Second)
	send(a, `{"t":"lead_view","x":1,"y":2,"zoom":1}`)
	if _, n := last(c, "lead_view"); n != 11 {
		t.Fatalf("Cici menerima %d, mau 11", n)
	}
	// Bukan pengaju tidak bisa menyiarkan posisi.
	send(b, `{"t":"lead_view","x":1,"y":2,"zoom":1}`)
	if _, n := last(c, "lead_view"); n != 0 {
		t.Fatal("posisi dari bukan pengaju diteruskan")
	}

	recv(b)
	send(b, `{"t":"unfollow"}`)
	if m, _ := last(a, "lead_count"); m == nil || m["n"] != 1.0 {
		t.Fatalf("setelah Budi berhenti %v", m)
	}
	send(a, `{"t":"lead_view","x":3,"y":4,"zoom":1}`)
	if _, n := last(b, "lead_view"); n != 0 {
		t.Fatal("Budi masih menerima posisi setelah berhenti")
	}

	// Yang terakhir mengajak menang; pengaju lama diberi tahu dan ikut mengikuti.
	send(c, `{"t":"lead_start","x":0,"y":0,"zoom":1}`)
	if m, _ := last(a, "lead_taken"); m == nil {
		t.Fatal("pengaju lama tidak diberi tahu")
	}
	recv(a)
	send(c, `{"t":"lead_view","x":5,"y":5,"zoom":1}`)
	if _, n := last(a, "lead_view"); n != 1 {
		t.Fatal("pengaju lama tidak mengikuti pengaju baru")
	}
	recv(b)

	// Pengaju keluar papan: semua pengikut dilepas.
	h.mu.Lock()
	h.leave(c)
	h.mu.Unlock()
	if _, n := last(b, "lead_end"); n != 1 {
		t.Fatal("pengikut tidak dilepas saat pengaju keluar")
	}
	if len(h.leaders) != 0 || len(h.followers) != 0 {
		t.Fatalf("sisa leaders %d followers %d", len(h.leaders), len(h.followers))
	}
}
