// Test unit kalender Timeline (revisi 30).
//   cd frontend && npm run test:unit
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { direksiLabel, monthGrid, shiftMonth, weekdayIndex } from '../src/utils/timeline.ts'

test('grid mulai Senin dan tanggal 1 jatuh di hari yang benar', () => {
  // 1 November 2026 hari Minggu, jadi grid mulai Senin 26 Oktober.
  const nov = monthGrid('2026-11')
  assert.equal(nov[0], '2026-10-26')
  assert.equal(nov.indexOf('2026-11-01') % 7, 6)
  assert.equal(nov.length % 7, 0)
  assert.equal(nov.at(-1), '2026-12-06')
  // Februari 2027 mulai Senin dan pas empat minggu.
  assert.deepEqual([monthGrid('2027-02')[0], monthGrid('2027-02').length], ['2027-02-01', 28])
  assert.equal(weekdayIndex('2026-11-23'), 0)
})

test('geser bulan melewati batas tahun', () => {
  assert.equal(shiftMonth('2026-12', 1), '2027-01')
  assert.equal(shiftMonth('2026-01', -1), '2025-12')
})

// Revisi 73: jadwal Direksi "Seluruh divisi" berlabel "Dari Direksi" di divisi lain, "Seluruh divisi" di divisi
// Direksi sendiri, dan jadwal biasa tanpa label.
test('label jadwal Direksi mengikuti scope dan divisi penonton', () => {
  assert.equal(direksiLabel({ scope: 'semua', division_id: 9 }, 2), 'Dari Direksi')
  assert.equal(direksiLabel({ scope: 'semua', division_id: 9 }, null), 'Dari Direksi')
  assert.equal(direksiLabel({ scope: 'semua', division_id: 9 }, 9), 'Seluruh divisi')
  assert.equal(direksiLabel({ scope: 'divisi', division_id: 9 }, 2), null)
})
