import { apiGet, apiPut, request } from './client'

// Web Push per perangkat (revisi 64 N3). Endpoint langganan tidak pernah dikirim balik server; perangkat ini
// dikenali dari id yang dijawab PUT.
export type PushDevice = { id: number; label: string; created_at: string; last_seen_at: string }

// enabled false: VAPID belum dipasang di server, jadi push mati dan lonceng tetap jalan.
export function getPushKey() {
  return apiGet<{ enabled: boolean; key?: string }>('/push/key')
}

export function listPushDevices() {
  return apiGet<{ items: PushDevice[] }>('/push/subscriptions')
}

export function savePushSubscription(sub: PushSubscriptionJSON) {
  return apiPut<{ id: number }>('/push/subscriptions', sub)
}

export function deletePushDevice(id: number) {
  return request<void>('DELETE', `/push/subscriptions/${id}`)
}
