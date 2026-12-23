import { apiGet, apiPost, apiPut } from './client'
import type { AccessKind } from '../stores/session'

// Lonceng notifikasi (revisi 64). Semua endpoint memakai akun yang login.
export type NotificationKind =
  | 'pic_task'
  | 'pic_subtask'
  | 'task_ready'
  | 'task_revision'
  | 'task_completed'
  | 'request_check'
  | 'request_delete'
  | 'request_rejected'
  | 'request_done'
  | 'reminder_stale'
  | 'access_request'
  | 'access_approved'
  | 'access_rejected'
  | 'access_revoked'
  | 'access_expiring'
  | 'borrow_request'
  | 'borrow_approved'
  | 'borrow_rejected'
  | 'panggilan'
  | 'wb_mention'

export type NotificationItem = {
  id: number
  kind: NotificationKind
  task_id: string
  task_title: string
  task_deleted: boolean
  subtask_title: string | null
  actor_name: string | null
  created_at: string
  read: boolean
  // Revisi 64 N2: keadaan permintaan saat ini untuk notifikasi request_*.
  request: {
    id: number
    kind: 'check' | 'delete'
    status: 'open' | 'done' | 'rejected' | 'closed'
    reason: string
    resolve_note: string | null
    can_resolve: boolean
  } | null
  // Revisi 68: task yang tidak lagi terlihat (izin habis, pindah divisi) tampil tanpa judul.
  task_hidden: boolean
  // Revisi 68: keadaan permintaan izin lihat saat ini untuk notifikasi access_*. status mentah dari server.
  access: {
    id: number
    kind: AccessKind
    division: { id: number; name: string }
    status: string
    until: string
    reject_note: string | null
    can_decide: boolean
  } | null
  // Revisi 68 P4: PIC pinjaman untuk notifikasi borrow_*. user: nama PIC, task_division: divisi peminjam.
  borrow: {
    id: number
    status: string
    user: string
    division: { id: number; name: string }
    task_division: string
    reject_note: string | null
    can_decide: boolean
  } | null
  // Revisi 69: pesan panggilan; null untuk jenis lain, '' bila dipanggil tanpa pesan.
  call_message: string | null
  // Revisi 81: komentar Whiteboard yang menyebut penerima. hidden: papan tidak lagi terlihat (tanpa judul dan potongan);
  // gone: komentar, kartu, atau papannya sudah dihapus.
  mention: {
    board_id: string
    card_id: string
    comment_id: string
    board_title: string
    excerpt: string
    hidden: boolean
    gone: boolean
  } | null
}

export type NotificationPage = { items: NotificationItem[]; unread: number; next_before: number | null }

export function listNotifications(before?: number, limit?: number): Promise<NotificationPage> {
  const q = new URLSearchParams()
  if (before) q.set('before', String(before))
  if (limit) q.set('limit', String(limit))
  const s = q.toString()
  return apiGet<NotificationPage>(`/notifications${s ? `?${s}` : ''}`)
}

export function markNotificationRead(id: number) {
  return apiPost<void>(`/notifications/${id}/read`)
}

export function markAllNotificationsRead() {
  return apiPost<void>('/notifications/read-all')
}

// Revisi 64 N4: pengaturan per orang. push_muted_kinds hanya untuk Web Push; reminder_enabled juga mematikan
// pengingat di lonceng.
export type NotificationSettings = { push_muted_kinds: NotificationKind[]; reminder_enabled: boolean }

export function getNotificationSettings() {
  return apiGet<NotificationSettings>('/notifications/settings')
}

export function saveNotificationSettings(s: NotificationSettings) {
  return apiPut<NotificationSettings>('/notifications/settings', s)
}
