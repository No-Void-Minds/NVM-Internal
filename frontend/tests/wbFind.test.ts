// Revisi 80 O4: cari di papan ini, Riwayat papan per hari, dan kelengkapan daftar pintasan.
//   cd frontend && npm run test:unit
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { activityDays, findCards, type Activity, type Card } from '../src/utils/whiteboard.ts'
import { HELP, SHORTCUTS, helpIds, type ShortcutId } from '../src/utils/wbShortcuts.ts'

const card = (id: string, x: number, y: number, kind: Card['kind'], content: unknown): Card =>
  ({ id, board_id: 'b', kind, x, y, w: 100, h: 60, z: 0, color: null, content }) as unknown as Card

test('findCards: tanpa beda huruf besar, urutan baca, isi bentuk dan sel tabel ikut', () => {
  const cards = [
    card('b', 300, 0, 'heading', { text: 'Rencana Kampanye', level: 1 }),
    card('a', 0, 0, 'shape', { shape: 'rect', text: 'kampanye  ramadan' }),
    card('t', 0, 400, 'table', {
      header: true,
      rows: [
        ['Kanal', 'Target'],
        ['IG', 'Kampanye Q1'],
      ],
    }),
    card('x', 0, 800, 'heading', { text: 'Lain', level: 1 }),
  ]
  assert.deepEqual(findCards(cards, 'KAMPANYE'), ['a', 'b', 't'])
  assert.deepEqual(findCards(cards, 'kampanye ramadan'), ['a'])
  assert.deepEqual(findCards(cards, '   '), [])
  assert.deepEqual(findCards(cards, 'tidak ada'), [])
})

const act = (id: number, at: string): Activity => ({
  id,
  action: 'card_edited',
  entity_id: null,
  summary: {},
  created_at: at,
  updated_at: at,
  user_id: 1,
  user_name: 'A',
})

test('activityDays: hari kantor Asia/Jakarta, Hari ini dan Kemarin, urutan server dipertahankan', () => {
  const now = new Date('2026-12-22T03:00:00Z') // 10.00 WIB
  const days = activityDays(
    [
      act(4, '2026-12-22T01:00:00Z'),
      act(3, '2026-12-21T18:30:00Z'), // 01.30 WIB tanggal 22
      act(2, '2026-12-21T16:00:00Z'), // 23.00 WIB tanggal 21
      act(1, '2026-12-10T05:00:00Z'),
    ],
    now,
  )
  assert.deepEqual(
    days.map((d) => [d.label, d.items.map((a) => a.id)]),
    [
      ['Hari ini', [4, 3]],
      ['Kemarin', [2]],
      [days[2]!.label, [1]],
    ],
  )
  assert.match(days[2]!.label, /10 Desember 2026/)
})

test('daftar pintasan memuat setiap pintasan tepat sekali dan setiap baris berisi teks', () => {
  const ids = Object.keys(SHORTCUTS) as ShortcutId[]
  assert.deepEqual([...helpIds].sort(), [...ids].sort())
  for (const s of HELP) for (const r of s.rows) assert.ok(r.keys && r.text, `${s.title}: baris kosong`)
})
