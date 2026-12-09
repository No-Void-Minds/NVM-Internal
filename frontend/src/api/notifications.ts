import { apiGet, apiPost } from './client'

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
