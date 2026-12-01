// Revisi 57d4 dan 57d5: event batas menempel di tepi task, dan ekor callout yang bisa diarahkan.
//   cd frontend && npm run test:unit
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { attachAt, attachPoint, attachedBox } from '../src/utils/wbBoundary.ts'
import { calloutPath, clampTail, isContainer, shapeInset } from '../src/utils/wbShapes.ts'

const task = { x: 100, y: 100, w: 200, h: 100 }

test('event dilepas di dekat tepi menempel ke sisi terdekat', () => {
  assert.deepEqual(attachAt(task, { x: 150, y: 210 }), { side: 'bottom', at: 25 })
  assert.deepEqual(attachAt(task, { x: 305, y: 150 }), { side: 'right', at: 50 })
  assert.deepEqual(attachAt(task, { x: 200, y: 92 }), { side: 'top', at: 50 })
  assert.deepEqual(attachAt(task, { x: 95, y: 175 }), { side: 'left', at: 75 })
})

test('event jauh dari tepi atau di tengah task tidak menempel', () => {
  assert.equal(attachAt(task, { x: 200, y: 150 }), null)
  assert.equal(attachAt(task, { x: 200, y: 240 }), null)
  assert.equal(attachAt(task, { x: 400, y: 150 }), null)
})

test('sudut ikut sisi yang lebih dekat, posisi dibatasi 0 sampai 100', () => {
  assert.deepEqual(attachAt(task, { x: 92, y: 204 }), { side: 'bottom', at: 0 })
})

test('titik event mengikuti kotak task sesudah diubah ukurannya', () => {
  const a = { side: 'bottom' as const, at: 25 }
  assert.deepEqual(attachPoint(task, a), { x: 150, y: 200 })
  assert.deepEqual(attachPoint({ x: 100, y: 100, w: 400, h: 160 }, a), { x: 200, y: 260 })
  assert.deepEqual(attachedBox({ x: 100, y: 100, w: 400, h: 160 }, a, 40, 40), { x: 180, y: 240 })
  assert.deepEqual(attachPoint(task, { side: 'right', at: 50 }), { x: 300, y: 150 })
})

test('ekor callout keluar dari sisi yang menghadap ujungnya', () => {
  // Ujung di bawah: ekor di sisi bawah, ujungnya tepat di titik itu.
  assert.match(calloutPath(200, 100, { x: 0.2, y: 1.5 }), /L40 150/)
  // Ujung di kanan.
  assert.match(calloutPath(200, 100, { x: 1.6, y: 0.5 }), /L320 50L200/)
  // Ujung di dalam badan: tanpa ekor (hanya kotak sudut bulat).
  assert.doesNotMatch(calloutPath(200, 100, { x: 0.5, y: 0.5 }), /L100 50/)
  assert.deepEqual(clampTail({ x: 5, y: -9 }), { x: 3, y: -2 })
})

test('wadah per isi: paket, zona, dan sub-proses terbuka', () => {
  assert.equal(isContainer('uml_package'), true)
  assert.equal(isContainer('arch_zone'), true)
  assert.equal(isContainer({ shape: 'bpmn_subprocess', variant: 'expanded' }), true)
  assert.equal(isContainer({ shape: 'bpmn_subprocess', variant: 'collapsed' }), false)
  assert.equal(isContainer({ shape: 'bpmn_subprocess' }), false)
  assert.equal(shapeInset({ shape: 'callout', tail: { x: 0, y: 2 } }).bottom, '8px')
  assert.equal(shapeInset('callout').bottom, '28%')
})
