// Package task berisi aturan dan penyimpanan task.
package task

import (
	"errors"
	"strings"
	"unicode/utf8"
)

type Status string

const (
	Requested  Status = "requested"
	OnProgress Status = "on_progress"
	Ready      Status = "ready"
	Completed  Status = "completed"
)

type Role string

const (
	RoleAdmin   Role = "admin"
	RoleManager Role = "manager"
	RoleStaff   Role = "staff"
)

var (
	// ErrInvalidTransition berarti perpindahan itu tidak ada di alur status, siapa pun pelakunya.
	ErrInvalidTransition = errors.New("perpindahan status tidak dikenal")
	// ErrTransitionForbidden berarti perpindahannya ada, tetapi bukan hak pelaku ini.
	ErrTransitionForbidden = errors.New("tidak punya hak memindahkan task ini")
	ErrNoteRequired        = errors.New("catatan revisi wajib diisi")
	ErrNoteTooLong         = errors.New("catatan revisi terlalu panjang")
)

const MaxNoteLength = 500

type edge struct{ from, to Status }

// Alur status (BR-03). staffPIC menandai perpindahan yang juga boleh dilakukan Staf yang menjadi PIC task;
// subtaskPIC yang boleh dilakukan Staf yang menjadi PIC salah satu sub task (revisi 17 dan 22); creator yang boleh
// dilakukan Staf pembuat task (requested_by), yaitu menyetujui hasil seperti Manajer (revisi 62). Manajer boleh semua
// perpindahan di sini (FR-TASK-07); Admin tidak boleh satu pun (FR-TASK-19).
var edges = map[edge]struct{ staffPIC, subtaskPIC, creator, needsNote bool }{
	{Requested, OnProgress}: {staffPIC: true, subtaskPIC: true},
	{OnProgress, Ready}:     {staffPIC: true, subtaskPIC: true},
	{Ready, OnProgress}:     {staffPIC: true, subtaskPIC: true, creator: true, needsNote: true}, // revisi (FR-TASK-22, revisi 22)
	{Ready, Completed}:      {creator: true},                                                    // Manajer atau pembuat, setelah memeriksa hasil (revisi 62)
	// Buka kembali hanya Manajer: pembuat tidak boleh mengubah task Completed (revisi 58).
	{Completed, OnProgress}: {},
}

// IsSubtaskRevision: Staf yang hanya PIC sub task (bukan PIC task, bukan pembuat) mengembalikan task Ready ke On
// Progress (revisi 22). Jalur ini membuka lagi sub task yang dia pilih dan alasannya opsional; Manajer, PIC task, dan
// pembuat (revisi 62) tetap memakai jalur revisi biasa dengan catatan wajib.
func IsSubtaskRevision(role Role, isPIC, isSubtaskPIC, isCreator bool, from, to Status) bool {
	return role == RoleStaff && !isPIC && !isCreator && isSubtaskPIC && from == Ready && to == OnProgress
}

// CheckTransition memeriksa apakah pelaku boleh memindahkan task dari from ke to.
// isPIC (PIC task), isSubtaskPIC (PIC salah satu sub task task ini), dan isCreator (pembuat task) hanya berpengaruh
// untuk Staf. Catatan yang dikembalikan sudah dirapikan.
func CheckTransition(role Role, isPIC, isSubtaskPIC, isCreator bool, from, to Status, note string) (string, error) {
	rule, ok := edges[edge{from, to}]
	if !ok {
		return "", ErrInvalidTransition
	}

	switch role {
	case RoleManager:
	case RoleStaff:
		if !(isPIC && rule.staffPIC) && !(isSubtaskPIC && rule.subtaskPIC) && !(isCreator && rule.creator) {
			return "", ErrTransitionForbidden
		}
	default:
		return "", ErrTransitionForbidden
	}

	note = strings.TrimSpace(note)
	if rule.needsNote && note == "" && !IsSubtaskRevision(role, isPIC, isSubtaskPIC, isCreator, from, to) {
		return "", ErrNoteRequired
	}
	if utf8.RuneCountInString(note) > MaxNoteLength {
		return "", ErrNoteTooLong
	}
	return note, nil
}
