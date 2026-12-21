package task

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"

	"nvm-internal/internal/apperr"
	"nvm-internal/internal/testdb"
)

// Revisi 76: hasil sub task berisi daftar tautan. Hak tambah dan hapus sama dengan mengisi hasil sub task.
func TestSubtaskResultLinks(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	outsider := Actor{ID: testdb.User(t, f.pool, "staf.luar", "staff", f.marketing, true), Role: RoleStaff, DivisionID: f.marketing}
	id := f.newTask(t, f.stafA.ID)
	sub, err := f.svc.AddSubtask(ctx, f.stafA, id, SubtaskFields{Title: "Desain poster", PICID: f.stafC.ID})
	if err != nil {
		t.Fatal(err)
	}
	var ve *apperr.Validation

	first, err := f.svc.AddSubtaskResultLink(ctx, f.stafC, id, sub, "  https://drive.google.com/folder/abc  ")
	if err != nil {
		t.Fatalf("PIC sub task menambah tautan: %v", err)
	}
	if _, err := f.svc.AddSubtaskResultLink(ctx, f.manager, id, sub, "http://contoh.id/b"); err != nil {
		t.Fatalf("Manajer menambah tautan kedua: %v", err)
	}
	if _, err := f.svc.AddSubtaskResultLink(ctx, f.stafA, id, sub, "https://contoh.id/pic-task"); err != nil {
		t.Fatalf("PIC task menambah tautan: %v", err)
	}
	for name, link := range map[string]string{
		"javascript": "javascript:alert(1)", "kosong": "   ", "tanpa host": "https://",
		"duplikat": "https://drive.google.com/folder/abc", "terlalu panjang": "https://contoh.id/" + strings.Repeat("a", 2000),
	} {
		if _, err := f.svc.AddSubtaskResultLink(ctx, f.stafC, id, sub, link); !errors.As(err, &ve) {
			t.Errorf("%s: err %v, mau Validation", name, err)
		}
	}
	if _, err := f.svc.AddSubtaskResultLink(ctx, outsider, id, sub, "https://contoh.id/c"); !errors.Is(err, ErrForbidden) {
		t.Errorf("orang tanpa hak menambah: err %v, mau ErrForbidden", err)
	}
	if err := f.svc.RemoveSubtaskResultLink(ctx, outsider, id, sub, first); !errors.Is(err, ErrForbidden) {
		t.Errorf("orang tanpa hak menghapus: err %v, mau ErrForbidden", err)
	}

	column := func() (u string) {
		t.Helper()
		if err := f.pool.QueryRow(ctx, `SELECT deliverable_url FROM task_subtasks WHERE id = $1`, sub).Scan(&u); err != nil {
			t.Fatal(err)
		}
		return u
	}
	if u := column(); u != "https://drive.google.com/folder/abc" {
		t.Fatalf("kolom lama %q, mau tautan pertama", u)
	}
	if err := f.svc.RemoveSubtaskResultLink(ctx, f.stafC, id, sub, first); err != nil {
		t.Fatalf("PIC sub task menghapus tautan: %v", err)
	}
	if u := column(); u != "http://contoh.id/b" {
		t.Fatalf("kolom lama sesudah hapus %q, mau tautan kedua", u)
	}
	if err := f.svc.RemoveSubtaskResultLink(ctx, f.stafC, id, sub, first); !errors.Is(err, ErrSubtaskResultLinkNotFound) {
		t.Fatalf("hapus dua kali: err %v, mau ErrSubtaskResultLinkNotFound", err)
	}
	// Urungkan: tautan yang dihapus boleh ditambah lagi.
	if _, err := f.svc.AddSubtaskResultLink(ctx, f.stafC, id, sub, "https://drive.google.com/folder/abc"); err != nil {
		t.Fatalf("menambah ulang tautan yang dihapus: %v", err)
	}
	var added, removed int
	var gone string
	if err := f.pool.QueryRow(ctx, `SELECT count(*) FILTER (WHERE action = 'subtask_result_link_added'),
		count(*) FILTER (WHERE action = 'subtask_result_link_removed'),
		coalesce(max(old_value->>'url') FILTER (WHERE action = 'subtask_result_link_removed'), '')
		FROM audit_logs WHERE entity_id = $1`, id).Scan(&added, &removed, &gone); err != nil {
		t.Fatal(err)
	}
	if added != 4 || removed != 1 || gone != "https://drive.google.com/folder/abc" {
		t.Fatalf("audit tambah %d hapus %d alamat %q, mau 4, 1, tautan pertama", added, removed, gone)
	}

	// Batas 20 per sub task; tautan sub task lain tidak bisa dihapus lewat sub task ini.
	for i := 4; i <= maxSubtaskResultLinks; i++ {
		if _, err := f.svc.AddSubtaskResultLink(ctx, f.manager, id, sub, fmt.Sprintf("https://contoh.id/%d", i)); err != nil {
			t.Fatalf("tautan ke-%d: %v", i, err)
		}
	}
	if _, err := f.svc.AddSubtaskResultLink(ctx, f.manager, id, sub, "https://contoh.id/21"); !errors.As(err, &ve) {
		t.Fatalf("tautan ke-21: err %v, mau Validation", err)
	}
	d, err := f.svc.Get(ctx, id)
	views := d.Subtasks
	if err != nil || len(views) != 1 || len(views[0].ResultLinks) != maxSubtaskResultLinks || views[0].ResultLinks[0].Url != "http://contoh.id/b" {
		t.Fatalf("daftar tautan di detail salah, err %v", err)
	}
	other, err := f.svc.AddSubtask(ctx, f.stafA, id, SubtaskFields{Title: "Caption"})
	if err != nil {
		t.Fatal(err)
	}
	if err := f.svc.RemoveSubtaskResultLink(ctx, f.stafA, id, other, views[0].ResultLinks[0].ID); !errors.Is(err, ErrSubtaskResultLinkNotFound) {
		t.Fatalf("hapus tautan sub task lain: err %v, mau ErrSubtaskResultLinkNotFound", err)
	}
	// Klien lama yang membuat sub task dengan deliverable_url: tautannya jadi item pertama daftar.
	legacy, err := f.svc.AddSubtask(ctx, f.stafA, id, SubtaskFields{Title: "Video", Deliverable: "https://contoh.id/lama"})
	if err != nil {
		t.Fatal(err)
	}
	var n int
	if err := f.pool.QueryRow(ctx, `SELECT count(*) FROM subtask_result_links WHERE subtask_id = $1 AND url = 'https://contoh.id/lama'`, legacy).Scan(&n); err != nil || n != 1 {
		t.Fatalf("tautan dari form buat sub task: %d baris, err %v", n, err)
	}

	// Di luar jendela Requested dan On Progress, tautan hasil ikut terkunci. Status dipasang langsung, karena yang diuji
	// jendelanya, bukan aturan pindah status.
	if _, err := f.pool.Exec(ctx, `UPDATE tasks SET status = $2 WHERE id = $1`, id, string(Ready)); err != nil {
		t.Fatal(err)
	}
	if _, err := f.svc.AddSubtaskResultLink(ctx, f.stafA, id, other, "https://contoh.id/telat"); !errors.As(err, &ve) {
		t.Fatalf("tambah saat Ready: err %v, mau Validation", err)
	}
}
