import type { Rect } from './whiteboard.ts'

export type GuideLine = { x1: number; y1: number; x2: number; y2: number }
export type GapGuide = GuideLine & { gap: number }
export type DragGuides = {
  dx: number
  dy: number
  pulledX: boolean
  pulledY: boolean
  lines: GuideLine[]
  gaps: GapGuide[]
}

const xs = (r: Rect) => [r.x, r.x + r.w / 2, r.x + r.w]
const ys = (r: Rect) => [r.y, r.y + r.h / 2, r.y + r.h]

function nearest(mine: number[], others: Rect[], feats: (r: Rect) => number[], tol: number) {
  let best: { d: number; at: number } | null = null
  for (const o of others)
    for (const b of feats(o))
      for (const a of mine) {
        const d = b - a
        if (Math.abs(d) <= tol && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, at: b }
      }
  return best
}

// Panduan saat menyeret (revisi 76 D9): tepi atau tengah kartu yang diseret ditarik ke tepi atau tengah kartu lain
// dalam tol (hanya bila pull, yaitu snap menyala); jarak ke tetangga terdekat di keempat arah hanya ditampilkan,
// tidak pernah ditarik, supaya pengguna tetap bebas menaruh kartu.
export function dragGuides(m: Rect, others: Rect[], tol: number, pull: boolean, maxGap: number): DragGuides {
  const bx = pull ? nearest(xs(m), others, xs, tol) : null
  const by = pull ? nearest(ys(m), others, ys, tol) : null
  const r = { ...m, x: m.x + (bx?.d ?? 0), y: m.y + (by?.d ?? 0) }
  const lines: GuideLine[] = []
  if (bx) {
    const hit = others.filter((o) => xs(o).some((v) => Math.abs(v - bx.at) < 0.5))
    const top = Math.min(r.y, ...hit.map((o) => o.y))
    const bottom = Math.max(r.y + r.h, ...hit.map((o) => o.y + o.h))
    lines.push({ x1: bx.at, y1: top, x2: bx.at, y2: bottom })
  }
  if (by) {
    const hit = others.filter((o) => ys(o).some((v) => Math.abs(v - by.at) < 0.5))
    const left = Math.min(r.x, ...hit.map((o) => o.x))
    const right = Math.max(r.x + r.w, ...hit.map((o) => o.x + o.w))
    lines.push({ x1: left, y1: by.at, x2: right, y2: by.at })
  }
  const gaps: GapGuide[] = []
  const pick = (cands: GapGuide[]) => {
    const g = cands.filter((c) => c.gap > 0 && c.gap <= maxGap).sort((a, b) => a.gap - b.gap)[0]
    if (g) gaps.push({ ...g, gap: Math.round(g.gap) })
  }
  const rowMates = others.filter((o) => o.y < r.y + r.h && r.y < o.y + o.h)
  const colMates = others.filter((o) => o.x < r.x + r.w && r.x < o.x + o.w)
  const midY = (o: Rect) => (Math.max(r.y, o.y) + Math.min(r.y + r.h, o.y + o.h)) / 2
  const midX = (o: Rect) => (Math.max(r.x, o.x) + Math.min(r.x + r.w, o.x + o.w)) / 2
  pick(rowMates.map((o) => ({ x1: r.x + r.w, x2: o.x, y1: midY(o), y2: midY(o), gap: o.x - r.x - r.w })))
  pick(rowMates.map((o) => ({ x1: o.x + o.w, x2: r.x, y1: midY(o), y2: midY(o), gap: r.x - o.x - o.w })))
  pick(colMates.map((o) => ({ y1: r.y + r.h, y2: o.y, x1: midX(o), x2: midX(o), gap: o.y - r.y - r.h })))
  pick(colMates.map((o) => ({ y1: o.y + o.h, y2: r.y, x1: midX(o), x2: midX(o), gap: r.y - o.y - o.h })))
  return { dx: bx?.d ?? 0, dy: by?.d ?? 0, pulledX: !!bx, pulledY: !!by, lines, gaps }
}
