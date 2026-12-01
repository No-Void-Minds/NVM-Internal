// Event batas BPMN (revisi 57d4): event antara yang dilepas di tepi task atau sub-proses menempel ke sisi itu, ikut
// saat task digeser, dan pindah sepanjang sisinya saat task diubah ukurannya. Yang disimpan hanya sisi dan posisi
// di sepanjang sisi (persen) di isi event; letak event dihitung ulang dari kotak task. Bagian murni supaya bisa
// diuji dengan node --test.

import type { Attach, Box, Pt, Side } from './wbShapes.ts'

// Bentuk yang bisa ditempeli event batas, dan bentuk yang bisa menempel.
export const BOUNDARY_HOSTS = new Set(['bpmn_task', 'bpmn_subprocess'])
export const BOUNDARY_SHAPE = 'bpmn_intermediate'
// Jarak pusat event dari garis tepi task (px dunia) yang masih dianggap "dilepas di tepi".
export const ATTACH_TOL = 20

const round1 = (v: number) => Math.round(v * 10) / 10
const clamp100 = (v: number) => Math.min(100, Math.max(0, v))

// Sisi task terdekat dari titik pusat event, bila jaraknya ke garis tepi paling jauh tol dan proyeksinya jatuh di
// sisi itu (sudut ikut sisi yang lebih dekat). Null bila tidak dekat tepi mana pun.
export function attachAt(task: Box, p: Pt, tol = ATTACH_TOL): Omit<Attach, 'card'> | null {
  const within = (v: number, a: number, b: number) => v >= a - tol && v <= b + tol
  const cands: { side: Side; dist: number; at: number }[] = []
  if (within(p.x, task.x, task.x + task.w)) {
    const at = ((p.x - task.x) / task.w) * 100
    cands.push({ side: 'top', dist: Math.abs(p.y - task.y), at })
    cands.push({ side: 'bottom', dist: Math.abs(p.y - (task.y + task.h)), at })
  }
  if (within(p.y, task.y, task.y + task.h)) {
    const at = ((p.y - task.y) / task.h) * 100
    cands.push({ side: 'left', dist: Math.abs(p.x - task.x), at })
    cands.push({ side: 'right', dist: Math.abs(p.x - (task.x + task.w)), at })
  }
  const best = cands.filter((c) => c.dist <= tol).sort((a, b) => a.dist - b.dist)[0]
  return best ? { side: best.side, at: round1(clamp100(best.at)) } : null
}

// Titik pusat event di tepi task.
export function attachPoint(task: Box, a: Pick<Attach, 'side' | 'at'>): Pt {
  const k = clamp100(a.at) / 100
  switch (a.side) {
    case 'top':
      return { x: task.x + task.w * k, y: task.y }
    case 'bottom':
      return { x: task.x + task.w * k, y: task.y + task.h }
    case 'left':
      return { x: task.x, y: task.y + task.h * k }
    case 'right':
      return { x: task.x + task.w, y: task.y + task.h * k }
  }
}

// Letak kiri atas event berukuran w x h yang menempel di task.
export function attachedBox(task: Box, a: Pick<Attach, 'side' | 'at'>, w: number, h: number): Pt {
  const c = attachPoint(task, a)
  return { x: Math.round(c.x - w / 2), y: Math.round(c.y - h / 2) }
}
