// Test unit panduan sejajar dan jarak saat menyeret (revisi 76 D9).
//   cd frontend && npm run test:unit
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { dragGuides } from '../src/utils/wbGuides.ts'

const r = (x: number, y: number, w = 100, h = 50) => ({ x, y, w, h })

test('tepi kiri ditarik ke tepi kiri kartu lain dalam toleransi', () => {
  const g = dragGuides(r(104, 200), [r(100, 0)], 6, true, 96)
  assert.equal(g.dx, -4)
  assert.equal(g.pulledX, true)
  assert.deepEqual(g.lines[0], { x1: 100, y1: 0, x2: 100, y2: 250 })
})

test('di luar toleransi tidak ditarik dan tanpa garis', () => {
  const g = dragGuides(r(110, 200), [r(100, 0)], 6, true, 96)
  assert.equal(g.dx, 0)
  assert.equal(g.lines.length, 0)
})

test('snap mati: tidak ada tarikan, jarak tetap ditampilkan', () => {
  const g = dragGuides(r(216, 3), [r(100, 0)], 6, false, 96)
  assert.equal(g.dx, 0)
  assert.equal(g.dy, 0)
  assert.equal(g.lines.length, 0)
  assert.deepEqual(g.gaps, [{ x1: 200, x2: 216, y1: 26.5, y2: 26.5, gap: 16 }])
})

test('jarak di atas batas tidak ditampilkan, tetangga terdekat yang dipilih', () => {
  const g = dragGuides(r(0, 300), [r(0, 0), r(0, 200)], 6, false, 96)
  assert.equal(g.gaps.length, 1)
  assert.equal(g.gaps[0]!.gap, 50)
})
