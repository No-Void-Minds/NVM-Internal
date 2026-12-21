import type { AuditEntry } from '../api/audit'
import { roleLabel, roles, type Role } from './roles'
import { statusLabel, type TaskStatus } from './task'
import { subtaskRevisionText } from './taskHistory'

// Durasi per tahap kuncian, sama dengan backend (lockout.go).
const lockMinutes: Record<number, number> = { 1: 5, 2: 15, 3: 30 }

const failReason: Record<string, string> = {
  wrong_password: 'password salah',
  locked: 'akun sedang dikunci',
  inactive: 'akun nonaktif',
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : String(v ?? '')
}

function names(v: unknown): string {
  return Array.isArray(v) && v.length ? `(${v.map(str).join(', ')})` : '(kosong)'
}

function role(v: unknown): string {
  return typeof v === 'string' && roles.includes(v as Role) ? roleLabel(v as Role) : str(v)
}

// describeAudit mengubah satu baris audit log menjadi kalimat, mis. "Menonaktifkan akun Staf C".
// divisionName dipakai untuk perubahan divisi akun, yang di audit log hanya menyimpan id divisi.
const accessLabel: Record<string, string> = {
  can_manage_timeline: '"Kelola Timeline"',
  can_manage_notes: '"Kelola Important Notes"',
}
const onOff = (v: unknown) => (v === true ? 'aktif' : 'nonaktif')

const accessWord: Record<string, string> = {
  task: 'Task',
  arsip: 'Arsip',
  aktivitas: 'Aktivitas',
  timeline: 'Timeline',
  whiteboard: 'Whiteboard',
}

export function describeAudit(e: AuditEntry, divisionName: (id: number) => string): string {
  const target = e.target?.name ?? `#${e.target?.id ?? ''}`
  const before = e.old_value ?? {}
  const after = e.new_value ?? {}

  switch (e.action) {
    case 'login_success':
      return 'Masuk'
    case 'login_failed':
      if (after.reason === 'unknown_user')
        return `Gagal masuk dengan username tidak terdaftar "${str(after.username)}"`
      return `Gagal masuk, ${failReason[str(after.reason)] ?? 'alasan tidak tercatat'}`
    case 'account_locked': {
      const minutes = lockMinutes[Number(after.level)]
      return minutes
        ? `Gagal masuk 5 kali, akun dikunci ${minutes} menit`
        : 'Gagal masuk 5 kali, akun dikunci'
    }
    case 'logout':
      return 'Keluar dari semua perangkat'
    case 'password_changed':
      return 'Mengganti password sendiri'
    case 'password_change_failed':
      return 'Gagal mengganti password, password lama salah'
    case 'user_created':
      return `Membuat akun ${target} sebagai ${role(after.role)}`
    case 'user_updated': {
      const changes: string[] = []
      if ('name' in after) changes.push(`nama "${str(before.name)}" menjadi "${str(after.name)}"`)
      if ('role' in after) changes.push(`peran ${role(before.role)} menjadi ${role(after.role)}`)
      if ('division_id' in after) {
        // Revisi 63: Direksi, Admin, dan akun layanan tidak berdivisi (null).
        const div = (v: unknown) => (v == null ? 'tanpa divisi' : divisionName(Number(v)))
        changes.push(`divisi ${div(before.division_id)} menjadi ${div(after.division_id)}`)
      }
      // Revisi 38: setiap akses tambahan yang berubah disebut dengan nilai sebelum dan sesudahnya.
      for (const [key, label] of Object.entries(accessLabel)) {
        if (key in after) changes.push(`akses ${label} ${onOff(before[key])} menjadi ${onOff(after[key])}`)
      }
      return `Mengubah akun ${target}: ${changes.join(', ')}`
    }
    case 'profile_updated': {
      // Pelaku dan sasaran selalu akun yang sama, karena profil hanya bisa diubah pemiliknya.
      const changes: string[] = []
      if ('name' in after) changes.push(`nama "${str(before.name)}" menjadi "${str(after.name)}"`)
      if ('job_title' in after) {
        const old = before.job_title ? `"${str(before.job_title)}"` : 'kosong'
        changes.push(
          after.job_title ? `jabatan ${old} menjadi "${str(after.job_title)}"` : `jabatan ${old} dikosongkan`,
        )
      }
      if (after.avatar === 'diganti') changes.push('mengganti foto profil')
      if (after.avatar === 'dihapus') changes.push('menghapus foto profil')
      return `Mengubah profil sendiri: ${changes.join(', ')}`
    }
    case 'user_activated':
      return `Mengaktifkan akun ${target}`
    case 'user_deactivated':
      return `Menonaktifkan akun ${target}`
    case 'password_reset':
      return `Mengatur ulang password ${target}`
    case 'user_unlocked':
      return `Membuka kunci akun ${target}`
    case 'sessions_revoked':
      return `Mencabut semua sesi ${target}`
    case 'user_service_on':
      return `Menjadikan ${target} akun layanan (AI)`
    case 'user_service_off':
      return `Mematikan akun layanan ${target}`
    // Revisi 66: nama sasaran sudah bertanda (dihapus) dari server; username diambil dari cuplikan old_value.
    case 'user_deleted':
      return `Menghapus akun ${target}, username ${str(before.username)}`
    case 'division_created':
      return `Membuat divisi ${str(after.name)}`
    case 'division_renamed':
      return `Mengganti nama divisi "${str(before.name)}" menjadi "${str(after.name)}"`
    // Revisi 77: tautan kosong berarti belum diatur.
    case 'division_dashboard_changed':
      return `Mengubah tautan Dashboard divisi ${target} dari ${str(before.dashboard_url) || '(kosong)'} menjadi ${str(after.dashboard_url) || '(kosong)'}`
    // Revisi 78: daftar lihat menyimpan nama divisi saat diubah.
    case 'direksi_division_created':
      return `Membuat divisi direksi ${str(after.name)}`
    case 'direksi_views_changed':
      return `Mengubah daftar lihat divisi direksi ${target} dari ${names(before.divisions)} menjadi ${names(after.divisions)}`
    case 'division_activated':
      return `Mengaktifkan divisi ${target}`
    case 'division_deactivated':
      return `Menonaktifkan divisi ${target}`
    case 'division_deleted':
      return `Menghapus divisi ${target}`
    case 'label_created':
      return `Membuat label ${str(after.name)}`
    case 'label_updated':
      return `Mengubah label ${target}`
    case 'label_activated':
      return `Mengaktifkan label ${target}`
    case 'label_deactivated':
      return `Menonaktifkan label ${target}`
    case 'label_deleted':
      return after.with_division ? `Menghapus label ${target} bersama divisinya` : `Menghapus label ${target}`
    case 'task_created':
      return `Membuat task ${e.target?.id ?? ''}`
    case 'series_created':
      return `Menjadikan task ${e.target?.id ?? ''} berulang`
    case 'series_updated':
      // Revisi 29: perubahan sub task di kemunculan terbaru ikut memperbarui templat.
      if (after.source === 'subtask')
        return `Memperbarui sub task templat task berulang dari ${e.target?.id ?? ''}`
      return `Mengubah jadwal task berulang dari ${e.target?.id ?? ''}`
    case 'series_stopped':
      return `Menghentikan pengulangan task ${e.target?.id ?? ''}`
    case 'activity_updated': {
      // Hanya perubahan Manajer pada isian orang lain yang tercatat (revisi 21).
      const nama = str(after.name) || target
      return `Mengubah aktivitas ${nama} ${str(after.date)} jam ${str(after.time)}`
    }
    case 'occurrence_created':
      return `Membuat kemunculan task berulang ${e.target?.id ?? ''}`
    case 'task_updated':
      return `Mengubah task ${e.target?.id ?? ''}`
    case 'task_deleted':
      return `Menghapus task ${e.target?.id ?? ''}`
    case 'task_labels_changed':
      return `Mengubah label task ${e.target?.id ?? ''}`
    case 'task_deliverable_changed':
      return `Mengubah tautan deliverable ${e.target?.id ?? ''}`
    case 'task_deliverable_link_added':
      return `Menambah tautan deliverable ${str(after.url)} ke ${e.target?.id ?? ''}`
    case 'task_deliverable_link_removed':
      return `Menghapus tautan deliverable ${str(before.url)} dari ${e.target?.id ?? ''}`
    case 'subtask_result_link_added':
      return `Menambah tautan hasil ${str(after.url)} ke sub task "${str(after.title)}" ${e.target?.id ?? ''}`
    case 'subtask_result_link_removed':
      return `Menghapus tautan hasil ${str(before.url)} dari sub task "${str(before.title)}" ${e.target?.id ?? ''}`
    case 'task_status_changed': {
      // Revisi 22: kalimat yang sama dengan riwayat task, ditambah ID task.
      const reopened = subtaskRevisionText(after)
      if (reopened) return reopened.replace('mengembalikan ke', `Mengembalikan ${e.target?.id ?? ''} ke`)
      return `Memindahkan ${e.target?.id ?? ''} ke ${statusLabel[after.status as TaskStatus] ?? str(after.status)}`
    }
    case 'attachment_added':
      return `Mengunggah ${str(after.name)} ke ${e.target?.id ?? ''}`
    case 'attachment_deleted':
      return `Menghapus lampiran dari ${e.target?.id ?? ''}`
    case 'subtask_added':
      return `Menambah sub task "${str(after.title)}" ke ${e.target?.id ?? ''}`
    case 'subtask_removed':
      return `Menghapus sub task "${str(before.title)}" dari ${e.target?.id ?? ''}`
    // Satu kejadian untuk nama dan PIC sekalian (revisi 7), jadi teksnya mengikuti apa yang benar-benar berubah.
    case 'subtask_renamed':
      if (before.title !== after.title) {
        return `Mengganti nama sub task "${str(before.title)}" menjadi "${str(after.title)}" di ${e.target?.id ?? ''}`
      }
      return `Mengubah PIC sub task "${str(after.title)}" di ${e.target?.id ?? ''}`
    case 'task_pics_changed':
      return `Mengubah PIC task ${e.target?.id ?? ''}`
    // Revisi 64. Alasan tidak ditulis di audit log; ia ada di riwayat task.
    case 'task_request_created':
      return `Minta task ${e.target?.id ?? ''} ${after.kind === 'delete' ? 'dihapus' : 'dicek'}`
    case 'task_request_rejected':
      return `Menolak permintaan ${after.kind === 'delete' ? 'hapus' : 'cek'} di ${e.target?.id ?? ''}`
    case 'task_request_done':
      return `Menindaklanjuti permintaan ${after.kind === 'delete' ? 'hapus' : 'cek'} di ${e.target?.id ?? ''}`
    case 'task_request_closed':
      return `Menutup permintaan ${after.kind === 'delete' ? 'hapus' : 'cek'} di ${e.target?.id ?? ''} karena Completed`
    // Kejadian lama dari sebelum revisi 7. Teksnya dipertahankan untuk riwayat yang sudah tercatat.
    case 'subtask_assignees_changed':
      return `Mengubah PIC sub task "${str(after.title)}" di ${e.target?.id ?? ''}`
    case 'subtask_checked':
      return `Mencentang sub task "${str(after.title)}" di ${e.target?.id ?? ''}`
    case 'subtask_unchecked':
      return `Melepas centang sub task "${str(after.title)}" di ${e.target?.id ?? ''}`
    case 'subtask_reordered':
      return `Mengubah urutan sub task ${e.target?.id ?? ''}`
    // Revisi 30. Kehadiran dicatat dengan nama orangnya saja, tanpa alasan: Admin juga membaca audit log.
    case 'timeline_event_created':
    case 'timeline_event_updated':
    case 'timeline_event_deleted': {
      const v = e.action === 'timeline_event_deleted' ? before : after
      const verb = { created: 'Membuat', updated: 'Mengubah', deleted: 'Menghapus' }[e.action.slice(15)]
      const what = v.category === 'kehadiran' ? `kehadiran ${str(v.name)}` : `"${str(v.title)}"`
      return `${verb} kartu Timeline ${what} (${str(v.start_date)})`
    }
    case 'timeline_note_created':
      return `Menambah catatan penting "${str(after.title)}"`
    case 'timeline_note_updated':
      return `Mengubah catatan penting "${str(after.title)}"`
    case 'timeline_note_deleted':
      return `Menghapus catatan penting "${str(before.title)}"`
    // Whiteboard: hanya hapus, pulihkan, dan hapus permanen yang masuk audit log; perubahan isi ada di riwayat papan.
    case 'wb_deleted':
    case 'wb_restored': {
      const boards = Array.isArray(after.boards) ? after.boards.map(String) : []
      const verb =
        e.action === 'wb_deleted' ? 'Memindahkan ke Tempat sampah' : 'Memulihkan dari Tempat sampah'
      const what = boards.length
        ? `papan "${boards[0]}"${boards.length > 1 ? ` beserta ${boards.length - 1} papan di dalamnya` : ''}`
        : `${str(after.cards)} kartu`
      return `${verb} ${what} di papan Whiteboard "${str(after.board)}"`
    }
    case 'wb_purged':
      return `Menghapus permanen isi Tempat sampah Whiteboard (${str(after.boards)} folder atau papan, ${str(after.cards)} kartu)`
    // Revisi 68: izin lihat divisi lain dan PIC pinjaman lintas divisi.
    case 'access_requested':
    case 'access_approved':
    case 'access_rejected':
    case 'access_cancelled':
    case 'access_revoked': {
      const what = `${accessWord[str(after.kind)] ?? str(after.kind)} ${divisionName(Number(after.division_id))}`
      const verb: Record<string, string> = {
        access_requested: 'Minta akses lihat',
        access_approved: 'Menyetujui akses lihat',
        access_rejected: 'Menolak akses lihat',
        access_cancelled: 'Membatalkan permintaan akses lihat',
        access_revoked: 'Mencabut akses lihat',
      }
      return `${verb[e.action]} ${what}`
    }
    case 'borrow_requested':
      return after.status === 'approved'
        ? `Memasang PIC dari ${divisionName(Number(after.division_id))} di ${e.target?.id ?? ''}`
        : `Meminta PIC dari ${divisionName(Number(after.division_id))} untuk ${e.target?.id ?? ''}`
    case 'borrow_approved':
      return `Menyetujui PIC dari ${divisionName(Number(after.division_id))} untuk ${e.target?.id ?? ''}`
    case 'borrow_rejected':
      return `Menolak PIC dari ${divisionName(Number(after.division_id))} untuk ${e.target?.id ?? ''}`
    // Revisi 69: Panggil tim. Nama penerima tidak disimpan; jumlahnya dari daftar id.
    case 'call_sent': {
      const n = Array.isArray(after.to) ? after.to.length : 0
      const who = after.everyone === true ? `semua anggota (${n} orang)` : `${n} orang`
      const msg = str(after.message)
      return `Memanggil ${who} di ${e.target?.name ?? divisionName(Number(e.target?.id))}${msg ? `: "${msg}"` : ''}`
    }
    default:
      return e.action
  }
}
