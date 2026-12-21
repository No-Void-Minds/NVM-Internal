package httpapi

import (
	"net/http"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"

	"nvm-internal/internal/access"

	"nvm-internal/internal/db/sqlc"
	"nvm-internal/internal/task"
)

// archive menerima q (kata kunci), scope (mine/all), pic, division, label, urgency, from, to (tanggal selesai,
// YYYY-MM-DD), sort (newest/oldest/urgency), dan page. Seperti papan, scope=mine mengabaikan pic dan memuat task
// yang diminta akun itu (revisi 47).
func (s *Server) archive(c *gin.Context) {
	f := task.ArchiveFilter{
		Keyword: c.Query("q"), Urgency: c.Query("urgency"), Sort: c.Query("sort"),
		SolvedFrom: c.Query("from"), SolvedTo: c.Query("to"), Page: 1,
	}
	if c.Query("scope") == "mine" {
		id := currentUser(c).ID
		f.PICIDs, f.RequesterID = []int64{id}, &id
	} else if p := c.Query("pic"); p != "" {
		f.PICUsernames = strings.Split(p, ",")
	}
	var ok bool
	if f.DivisionID, ok = s.filterDivision(c, access.KindArsip); !ok {
		return
	}
	f.Viewer = s.taskViewer(c)
	if f.LabelID, ok = queryID(c, "label"); !ok {
		return
	}
	if f.SeriesID, ok = queryID(c, "series"); !ok {
		return
	}
	if raw := c.Query("page"); raw != "" {
		n, err := strconv.Atoi(raw)
		// Batas atas menjaga offset tetap muat di int32.
		if err != nil || n < 1 || n > 100000 {
			writeError(c, http.StatusBadRequest, CodeBadRequest, "Nomor halaman tidak valid.")
			return
		}
		f.Page = n
	}

	res, err := s.tasks.Archive(c.Request.Context(), f)
	if err != nil {
		s.writeTaskError(c, err)
		return
	}
	actor := taskActor(c)
	mine, err := s.mySubtasks(c, actor, res.Tasks)
	if err != nil {
		s.internalError(c, err)
		return
	}
	ids := make([]string, len(res.Tasks))
	for i, r := range res.Tasks {
		ids[i] = r.Task.ID
	}
	from, ok := s.direksiOrigins(c, ids)
	if !ok {
		return
	}
	items := make([]boardTask, 0, len(res.Tasks))
	for _, r := range res.Tasks {
		item := withMoveTo(actor, r, mine[r.Task.ID])
		item.FromLabel, item.FromDireksi = from[r.Task.ID], from[r.Task.ID] != ""
		items = append(items, item)
	}
	c.JSON(http.StatusOK, gin.H{
		"tasks": items, "total": res.Total, "page": res.Page, "page_size": task.ArchivePageSize,
	})
}

// withMoveTo memakai aturan hak yang sama dengan papan, supaya tombol "Buka kembali" di Arsip hanya
// muncul untuk yang memang boleh.
func withMoveTo(actor task.Actor, r task.Summary, mine []sqlc.ListMySubtasksRow) boardTask {
	isPIC := false
	for _, a := range r.Assignees {
		if a.ID == actor.ID {
			isPIC = true
			break
		}
	}
	// PIC sub task dicek dari daftar PIC sub task kartu ini, karena mine hanya memuat sub task yang dipegang.
	subPIC := false
	for _, p := range r.SubtaskPICs {
		if p.ID == actor.ID {
			subPIC = true
			break
		}
	}
	// Peran terhadap divisi task ini (revisi 63 O2). Hubungan PIC hanya dipakai aturan Staf, sama dengan Move.
	actor = actor.On(r.Task.DivisionID, isPIC || subPIC || len(mine) > 0)
	if actor.Role != task.RoleStaff {
		isPIC, mine = false, nil
	}
	// Pembuat ikut dihitung karena boleh menyetujui task Ready (revisi 62); tombol Ubah dan Hapus tetap hanya di
	// detail task.
	isCreator := actor.Creator(r.Task.RequestedBy)
	can, choices := task.MoveOptions(actor.Role, isPIC, isCreator, mine, task.Status(r.Task.Status))
	return boardTask{
		taskSummary: summaryOf(r), MoveTo: can.MoveTo, RevisionSubtasks: choices,
		RevisionNoteRequired: task.RevisionNoteRequired(actor.Role, isPIC, len(mine) > 0, isCreator),
		RequesterOnly:        isCreator && !isPIC && !subPIC,
	}
}

// mySubtasks: Admin tidak boleh apa pun, jadi tidak membayar query. Peran lain ikut dihitung karena Manajer atau
// SPV divisi lain yang memegang sub task diperlakukan sebagai Staf di task itu (revisi 63 O2, Actor.On).
func (s *Server) mySubtasks(c *gin.Context, actor task.Actor, list []task.Summary) (map[string][]sqlc.ListMySubtasksRow, error) {
	if actor.Role == task.RoleAdmin {
		return map[string][]sqlc.ListMySubtasksRow{}, nil
	}
	ids := make([]string, len(list))
	for i, r := range list {
		ids[i] = r.Task.ID
	}
	return s.tasks.MySubtasks(c.Request.Context(), actor.ID, ids)
}
