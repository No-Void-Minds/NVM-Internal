package whiteboard

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgtype"
)

// Revisi 57d3 sampai 57d5: penanda task, event batas, sub-proses, ekor callout, tautan konektor, dan alamat browser
// hanya diterima di bentuknya masing-masing dan dalam batasnya.
func TestReferensiBentuk(t *testing.T) {
	const task = "0b6f3c1e-7f43-4c2a-9a52-1d0e1f2a3b4c"
	ok := func(mut func(map[string]any)) ShapeContent {
		t.Helper()
		v, _, err := CleanShape(shapeJSON(t, mut))
		if err != nil {
			t.Fatalf("ditolak: %v", err)
		}
		return v
	}
	bad := func(part string, mut func(map[string]any)) {
		t.Helper()
		_, _, err := CleanShape(shapeJSON(t, mut))
		if err == nil || !strings.Contains(err.Error(), part) {
			t.Fatalf("mau galat %q, dapat %v", part, err)
		}
	}

	ok(func(m map[string]any) { m["shape"] = "arch_zone" })
	ok(func(m map[string]any) { m["shape"] = "bpmn_subprocess"; m["variant"] = "expanded" })
	bad("Varian bentuk", func(m map[string]any) { m["shape"] = "bpmn_subprocess"; m["variant"] = "terbuka" })

	if v := ok(func(m map[string]any) { m["shape"] = "bpmn_task"; m["marker"] = "loop" }); v.Marker != "loop" {
		t.Fatalf("penanda: %q", v.Marker)
	}
	bad("Penanda hanya", func(m map[string]any) { m["shape"] = "bpmn_task"; m["marker"] = "kompensasi" })
	bad("Penanda hanya", func(m map[string]any) { m["shape"] = "rect"; m["marker"] = "loop" })

	v := ok(func(m map[string]any) {
		m["shape"] = "bpmn_intermediate"
		m["attach"] = map[string]any{"card": task, "side": "bottom", "at": 25.04}
	})
	if v.Attach == nil || v.Attach.Card != task || v.Attach.At != 25 {
		t.Fatalf("event batas: %+v", v.Attach)
	}
	bad("Hanya event antara", func(m map[string]any) {
		m["shape"] = "bpmn_start"
		m["attach"] = map[string]any{"card": task, "side": "bottom", "at": 25}
	})
	for _, a := range []map[string]any{
		{"card": "bukan-id", "side": "bottom", "at": 25},
		{"card": task, "side": "tengah", "at": 25},
		{"card": task, "side": "top", "at": 101},
	} {
		bad("Tempat menempel", func(m map[string]any) { m["shape"] = "bpmn_intermediate"; m["attach"] = a })
	}

	ok(func(m map[string]any) { m["shape"] = "callout"; m["tail"] = map[string]any{"x": -1.5, "y": 2.9} })
	bad("Ujung ekor", func(m map[string]any) { m["shape"] = "callout"; m["tail"] = map[string]any{"x": 3.5, "y": 0} })
	bad("Ekor hanya", func(m map[string]any) { m["shape"] = "rect"; m["tail"] = map[string]any{"x": 0, "y": 2} })

	ok(func(m map[string]any) {
		m["shape"] = "fc_offpage"
		m["link"] = map[string]any{"kind": "board", "id": task}
	})
	ok(func(m map[string]any) {
		m["shape"] = "fc_offpage"
		m["link"] = map[string]any{"kind": "card", "id": task}
	})
	bad("kartu atau papan", func(m map[string]any) {
		m["shape"] = "fc_offpage"
		m["link"] = map[string]any{"kind": "url", "id": "https://contoh.invalid"}
	})
	bad("kartu atau papan", func(m map[string]any) {
		m["shape"] = "fc_offpage"
		m["link"] = map[string]any{"kind": "board", "id": "https://contoh.invalid"}
	})
	bad("Tautan hanya", func(m map[string]any) {
		m["shape"] = "process"
		m["link"] = map[string]any{"kind": "board", "id": task}
	})

	v, plain, err := CleanShape(shapeJSON(t, func(m map[string]any) {
		m["shape"] = "wf_browser"
		m["address"] = "  nvm.id/promo  "
	}))
	if err != nil || v.Address != "nvm.id/promo" || !strings.Contains(plain, "nvm.id/promo") {
		t.Fatalf("alamat: %q, cari %q, %v", v.Address, plain, err)
	}
	bad("Alamat maksimal", func(m map[string]any) { m["shape"] = "wf_browser"; m["address"] = strings.Repeat("a", 201) })
	bad("Alamat hanya", func(m map[string]any) { m["shape"] = "rect"; m["address"] = "nvm.id" })
	// Kelas dan tabel tidak boleh membawa isian ini juga (cabang kelas dan tabel kembali lebih awal).
	bad("Ekor hanya", func(m map[string]any) { m["shape"] = "uml_class"; m["tail"] = map[string]any{"x": 0, "y": 2} })
	bad("Tautan hanya", func(m map[string]any) {
		m["shape"] = "erd_table"
		m["link"] = map[string]any{"kind": "board", "id": task}
	})
}

// Salinan template: event batas dan tautan ikut id salinan; event yang task-nya tidak tersalin dilepas, tautan ke
// papan di luar template tetap.
func TestRemapReferensiTemplate(t *testing.T) {
	id := func(s string) pgtype.UUID {
		u, err := ParseID(s)
		if err != nil {
			t.Fatal(err)
		}
		return u
	}
	oldTask, newTask := id("11111111-1111-4111-8111-111111111111"), id("22222222-2222-4222-8222-222222222222")
	oldBoard, newBoard := id("33333333-3333-4333-8333-333333333333"), id("44444444-4444-4444-8444-444444444444")
	outside := "55555555-5555-4555-8555-555555555555"
	cards := map[[16]byte]pgtype.UUID{oldTask.Bytes: newTask}
	boards := map[[16]byte]pgtype.UUID{oldBoard.Bytes: newBoard}
	read := func(b []byte) map[string]any {
		var m map[string]any
		if err := json.Unmarshal(b, &m); err != nil {
			t.Fatal(err)
		}
		return m
	}

	got := read(remapShapeRefs(KindShape, []byte(`{"shape":"bpmn_intermediate","text":"t","attach":{"card":"`+idString(oldTask)+`","side":"top","at":50}}`), cards, boards))
	if got["attach"].(map[string]any)["card"] != idString(newTask) || got["text"] != "t" {
		t.Fatalf("event batas: %v", got)
	}
	got = read(remapShapeRefs(KindShape, []byte(`{"shape":"bpmn_intermediate","attach":{"card":"`+outside+`","side":"top","at":50}}`), cards, boards))
	if _, ok := got["attach"]; ok {
		t.Fatalf("event tanpa task salinan harus dilepas: %v", got)
	}
	got = read(remapShapeRefs(KindShape, []byte(`{"shape":"fc_offpage","link":{"kind":"board","id":"`+idString(oldBoard)+`"}}`), cards, boards))
	if got["link"].(map[string]any)["id"] != idString(newBoard) {
		t.Fatalf("tautan papan template: %v", got)
	}
	got = read(remapShapeRefs(KindShape, []byte(`{"shape":"fc_offpage","link":{"kind":"board","id":"`+outside+`"}}`), cards, boards))
	if got["link"].(map[string]any)["id"] != outside {
		t.Fatalf("tautan papan luar harus tetap: %v", got)
	}
	got = read(remapShapeRefs(KindShape, []byte(`{"shape":"fc_offpage","link":{"kind":"card","id":"`+idString(oldTask)+`"}}`), cards, boards))
	if got["link"].(map[string]any)["id"] != idString(newTask) {
		t.Fatalf("tautan kartu template: %v", got)
	}
	note := []byte(`{"text":"tanpa rujukan"}`)
	if string(remapShapeRefs(KindNote, note, cards, boards)) != string(note) {
		t.Fatal("kartu selain bentuk harus disalin apa adanya")
	}
}
