// Test unit pengaman ?kembali= ke dashboard (revisi 74): akun tanpa can_open_dashboard tidak dikirim balik ke
// dashboard, karena verify?app=dashboard menolaknya dan Caddy mengirimnya ke login lagi (putaran tanpa henti).
//   cd frontend && npm run test:unit
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { blockedDashboard, returnTarget } from '../src/router/redirect.ts'

const dash = 'dash.novoidminds.xyz'

test('dashboard diabaikan hanya untuk akun tanpa akses', () => {
  assert.equal(blockedDashboard('https://dash.novoidminds.xyz/', false, dash), true)
  assert.equal(blockedDashboard('https://DASH.novoidminds.xyz/app?x=1', false, dash), true)
  assert.equal(blockedDashboard('https://dash.novoidminds.xyz/', true, dash), false)
})

test('studio dan host lain tidak terkena', () => {
  assert.equal(blockedDashboard('https://studio.novoidminds.xyz/', false, dash), false)
  assert.equal(blockedDashboard('https://dash.novoidminds.xyz.evil.test/', false, dash), false)
})

test('tanpa VITE_DASHBOARD_URL tidak ada yang diblokir', () => {
  assert.equal(blockedDashboard('https://dash.novoidminds.xyz/', false, ''), false)
  assert.equal(blockedDashboard('bukan url', false, dash), false)
})

test('returnTarget tetap menerima dashboard; pemblokiran di langkah terpisah', () => {
  assert.deepEqual(returnTarget('https://dash.novoidminds.xyz/', [dash]), {
    external: 'https://dash.novoidminds.xyz/',
  })
})
