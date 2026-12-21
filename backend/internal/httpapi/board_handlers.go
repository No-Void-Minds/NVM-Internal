package httpapi

import (
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"nvm-internal/internal/access"

	"nvm-internal/internal/db/sqlc"
	"nvm-internal/internal/task"
)

// boardTask menambahkan tujuan perpindahan yang boleh bagi pengguna ini. Dihitung dengan aturan yang sama
// dengan detail task, supaya tombol di kartu tidak pernah menawarkan perpindahan yang akan ditolak.
type boardTask struct {
	taskSummary
	MoveTo []task.Status `json:"move_to"`
	// RevisionSubtasks terisi hanya bila pelaku memakai jalur revisi PIC sub task (revisi 22): sub task
	// miliknya yang tercentang, untuk daftar centang di dialog Pindahkan.
	RevisionSubtasks []task.SubtaskRef `json:"revision_subtasks"`
	// Sama dengan detail task. Di papan dan Arsip pilihan untuk PIC task dan Manajer tidak dikirim (butuh semua
	// sub task setiap kartu), jadi mereka memilih sub task dari panel detail.
	RevisionNoteRequired bool `json:"revision_note_required"`
	// RequesterOnly: pelaku peminta task ini tetapi bukan PIC task atau PIC sub task (penanda "Kamu peminta",
	// revisi 45). Tidak mengubah hak apa pun.
	RequesterOnly bool `json:"requester_only"`
	// Borrowed: task divisi lain yang meminjam PIC dari divisi penonton (revisi 68 P4), kartu pink "Dari tim ...".
	Borrowed bool `json:"borrowed"`
}

// mineFilter: "Task saya" adalah task yang orang ini pegang sebagai PIC task atau PIC sub task, atau yang dia
// minta (revisi 45). Dipakai papan dan hitungan di kartu profil, supaya angkanya sama.
func mineFilter(f task.BoardFilter, userID int64) task.BoardFilter {
	f.PICIDs = []int64{userID}
	f.RequesterID = &userID
	return f
}

type boardColumn struct {
	Status string      `json:"status"`
	Count  int         `json:"count"`
	Tasks  []boardTask `json:"tasks"`
}

type person struct {
	ID           int64   `json:"id"`
	Name         string  `json:"name"`
	Username     string  `json:"username"`
	Role         string  `json:"role"`
	DivisionName string  `json:"division_name"`
	AvatarID     *string `json:"avatar_id"`
	// Revisi 63 O2: form task menyaring calon PIC menurut divisi task; akun layanan boleh di divisi mana pun.
	DivisionID *int64 `json:"division_id"`
	IsService  bool   `json:"is_service"`
}

// board menerima scope (mine/all), pic (username, dipisah koma), division, label, urgency, dan due.
// scope=mine selalu memakai akun yang login dan mengabaikan pic, supaya URL yang membawa keduanya tidak ambigu.
// Sejak revisi 45 scope=mine juga memuat task yang diminta akun itu.
func (s *Server) board(c *gin.Context) {
	f := task.BoardFilter{Urgency: c.Query("urgency"), Due: c.Query("due"), Keyword: c.Query("q")}
	if c.Query("scope") == "mine" {
		f = mineFilter(f, currentUser(c).ID)
	} else if p := c.Query("pic"); p != "" {
		f.PICUsernames = strings.Split(p, ",")
	}
	var ok bool
	if f.DivisionID, ok = s.filterDivision(c, access.KindTask); !ok {
		return
	}
	if f.LabelID, ok = queryID(c, "label"); !ok {
		return
	}
	f.Viewer = s.taskViewer(c)

	cols, err := s.tasks.Board(c.Request.Context(), f, time.Now())
	if err != nil {
		s.writeTaskError(c, err)
		return
	}
	actor := taskActor(c)
	var all []task.Summary
	for _, col := range cols {
		all = append(all, col.Tasks...)
	}
	mine, err := s.mySubtasks(c, actor, all)
	if err != nil {
		s.internalError(c, err)
		return
	}
	ids := make([]string, len(all))
	for i, r := range all {
		ids[i] = r.Task.ID
	}
	from, ok := s.direksiOrigins(c, ids)
	if !ok {
		return
	}
	out := make([]boardColumn, 0, len(cols))
	for _, col := range cols {
		items := make([]boardTask, 0, len(col.Tasks))
		for _, r := range col.Tasks {
			item := withMoveTo(actor, r, mine[r.Task.ID])
			item.Borrowed = r.Task.Borrowed
			item.FromLabel, item.FromDireksi = from[r.Task.ID], from[r.Task.ID] != ""
			items = append(items, item)
		}
		// count adalah total yang cocok dengan filter; di Completed bisa lebih dari kartu yang dikirim (revisi 40).
		out = append(out, boardColumn{Status: string(col.Status), Count: col.Total, Tasks: items})
	}
	c.JSON(http.StatusOK, gin.H{"columns": out, "completed_days": task.CompletedDays})
}

func (s *Server) listPeople(c *gin.Context) {
	rows, err := s.tasks.People(c.Request.Context())
	if err != nil {
		s.internalError(c, err)
		return
	}
	out := make([]person, 0, len(rows))
	for _, r := range rows {
		out = append(out, person{
			ID: r.ID, Name: r.Name, Username: r.Username, Role: string(r.Role), DivisionName: r.DivisionName,
			AvatarID: avatarID(r.AvatarID), DivisionID: int8Ptr(r.DivisionID), IsService: r.IsService,
		})
	}
	c.JSON(http.StatusOK, gin.H{"people": out})
}

// personCard adalah isi kartu profil (revisi 14). Sengaja tanpa username dan data akun lain: endpoint ini
// terbuka untuk semua pengguna yang login, termasuk Staf.
type personCard struct {
	ID           int64   `json:"id"`
	Name         string  `json:"name"`
	DivisionName string  `json:"division_name"`
	JobTitle     *string `json:"job_title"`
	Role         string  `json:"role"`
	IsActive     bool    `json:"is_active"`
	Deleted      bool    `json:"deleted"`
	AvatarURL    *string `json:"avatar_url"`
}

func (s *Server) getPerson(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	p, err := s.accounts.PersonCard(c.Request.Context(), id)
	if err != nil {
		s.writeAccountError(c, err)
		return
	}
	var avatar *string
	if v := avatarID(p.AvatarID); v != nil {
		u := fmt.Sprintf("/api/users/%d/avatar?v=%s", p.ID, *v)
		avatar = &u
	}
	c.JSON(http.StatusOK, personCard{
		ID: p.ID, Name: p.Name, DivisionName: p.DivisionName, JobTitle: textPtr(p.JobTitle),
		Role: string(p.Role), IsActive: p.IsActive, Deleted: p.Deleted, AvatarURL: avatar,
	})
}

// queryID membaca parameter angka opsional. Nilai yang bukan angka positif dibalas 400, bukan diabaikan,
// supaya filter yang salah tidak diam-diam menampilkan semua task.
func queryID(c *gin.Context, key string) (*int64, bool) {
	raw := c.Query(key)
	if raw == "" {
		return nil, true
	}
	id, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || id <= 0 {
		writeError(c, http.StatusBadRequest, CodeBadRequest, "Filter "+key+" tidak valid.")
		return nil, false
	}
	return &id, true
}

// roleLabel: nama peran di teks pengguna.
var roleLabel = map[access.Role]string{
	access.RoleDireksi: "Direksi", access.RoleSekretaris: "Sekretaris", access.RoleAdmin: "Admin",
	access.RoleManager: "Manajer", access.RoleSPV: "SPV", access.RoleStaff: "Staf",
}

// direksiOrigins: label "Dari <nama> (<peran>)" untuk task divisi direksi di antara ids (revisi 78 poin 7). Task yang
// tidak ada di peta bukan task divisi direksi.
func (s *Server) direksiOrigins(c *gin.Context, ids []string) (map[string]string, bool) {
	rows, err := sqlc.New(s.pool).DireksiTaskOrigins(c.Request.Context(), append([]string{}, ids...))
	if err != nil {
		s.internalError(c, err)
		return nil, false
	}
	out := make(map[string]string, len(rows))
	for _, r := range rows {
		out[r.ID] = "Dari " + r.Name + " (" + roleLabel[r.Role] + ")"
	}
	return out, true
}

func summaryOf(r task.Summary) taskSummary {
	t := r.Task
	return taskSummary{
		ID:             t.ID,
		Title:          t.Title,
		Status:         string(t.Status),
		Urgency:        string(t.Urgency),
		Division:       idName{ID: t.DivisionID, Name: t.DivisionName},
		StartDate:      dateString(t.StartDate),
		DueDate:        dateString(t.DueDate),
		SolvedDate:     timePtr(t.SolvedDate),
		Version:        t.Version,
		Assignees:      people(r.Assignees),
		Labels:         labelsOf(r.Labels),
		SubtaskTotal:   r.SubtaskTotal,
		SubtaskDone:    r.SubtaskDone,
		SubtaskPICs:    subtaskPICs(r.SubtaskPICs),
		SeriesFreq:     seriesFreq(t.SeriesFreq),
		OccurrenceDate: dateString(t.OccurrenceDate),
	}
}

func subtaskPICs(rows []sqlc.ListSubtaskPICsRow) []taskPerson {
	out := make([]taskPerson, 0, len(rows))
	for _, p := range rows {
		out = append(out, taskPerson{ID: p.ID, Name: p.Name, Username: p.Username, AvatarID: avatarID(p.AvatarID)})
	}
	return out
}
