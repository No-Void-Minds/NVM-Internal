import { apiGet } from './client'
import type { getBoard } from './whiteboard'

// Revisi 80: router meminta papan bersamaan dengan unduhan chunk Whiteboard, bukan sesudahnya (ponsel: JSON papan baru
// diminta 2,6 detik setelah buka). Modul terpisah supaya bundle awal tidak membawa seluruh api/whiteboard. Permintaannya
// sama dengan getBoard (cookie dan cek akses server sama), dipakai sekali, dan hanya dalam 10 detik supaya halaman
// tidak pernah memakai isi papan yang basi.
type BoardRes = ReturnType<typeof getBoard>
let early: { id: string; at: number; res: BoardRes } | null = null

export function prefetchBoard(id: string) {
  const res = apiGet(`/whiteboard/boards/${encodeURIComponent(id)}`) as BoardRes
  // Galat dibaca load() lewat takeBoard; tanpa ini galat yang tidak dipakai jadi unhandled rejection.
  res.catch(() => undefined)
  early = { id, at: Date.now(), res }
}

export function takeBoard(id: string): BoardRes | null {
  const e = early
  early = null
  return e && e.id === id && Date.now() - e.at < 10_000 ? e.res : null
}
