// Uji browser revisi 60 di 1280 px: akun layanan untuk agen AI cocom. Memakai akun uji "uji.cocom" di database
// dev (dibuat bila belum ada, kata sandinya acak tiap run dan tidak pernah dicetak), yang penandanya dinyalakan Admin
// lewat menu halaman Pengguna. Memeriksa: label "AI" (kontras AA) di daftar pengguna, komentar dan kursor Whiteboard,
// riwayat task, dan audit log; Status tertutup untuk akun layanan (revisi 73); akun layanan ditolak 403 dengan pesan jelas
// terhadap akun Admin; "Cabut semua sesi" oleh Admin memutus REST dan WebSocket akun layanan seketika (halaman
// Whiteboard-nya kembali ke halaman masuk). Di akhir akun uji dinonaktifkan lagi.
// Revisi 68: akun layanan hanya bisa melihat dan bukan PIC, jadi membuat task, berkomentar, dan menjadi PIC diuji
// sebagai penolakan; label AI diuji di kursor Whiteboard, audit log, dan daftar pengguna. Revisi 73 keputusan 9:
// akun layanan hanya melihat Commerce, jadi kursornya di papan Marketing butuh izin Whiteboard yang disetujui Manajer.
//
// Cara menjalankan (dari scripts/e2e; sesi dari .auth atau variabel DEV_* seperti uji13.mjs, ditambah
// DEV_ADMIN_USERNAME dan DEV_ADMIN_PASSWORD bila sesi Admin tersimpan tidak sah):
//   E2E_BASE=http://localhost:5174 node uji-r60.mjs
import crypto from "node:crypto";
import { chromium } from "playwright-core";
import { api, contrastOf, realLogins, session, wbHome } from "./sesi.mjs";

const BASE = process.env.E2E_BASE || "http://localhost:5173";
const browser = await chromium.launch({ channel: "msedge", headless: true });
let checks = 0;
const fails = [];
const expect = (ok, where, msg) => {
  checks++;
  if (!ok) fails.push(`${where}: ${msg}`);
};

// Konteks browser yang login sebagai akun tertentu lewat API (cookie tersimpan di konteks itu).
async function loginContext(username, password) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const res = await ctx.request.post(BASE + "/api/auth/login", {
    headers: { Origin: BASE, "Content-Type": "application/json" },
    data: JSON.stringify({ username, password }),
  });
  if (res.status() !== 200) throw new Error(`login ${username} gagal: HTTP ${res.status()}`);
  return ctx;
}
const call = async (ctx, method, url, data) => {
  const res = await ctx.request.fetch(BASE + "/api" + url, {
    method,
    headers: { Origin: BASE, "Content-Type": "application/json" },
    data: data === undefined ? undefined : JSON.stringify(data),
  });
  let body = null;
  try {
    body = await res.json();
  } catch {
    // 204 tanpa isi.
  }
  return { status: res.status(), body };
};
const saved = (p) =>
  p.waitForFunction(() => document.querySelector("[data-testid=wb-save]")?.textContent?.trim() === "Tersimpan", null, { timeout: 15000 }).catch(() => {});

// Sesi Admin dari .auth seperti peran lain (revisi 63), jadi run beruntun tidak menambah login sungguhan.
const adminS = await session(browser, BASE, "admin");
const admin = await browser.newContext({ storageState: adminS.state, viewport: { width: 1280, height: 800 } });
const staf = await session(browser, BASE, "staf");
const sApi = await api(browser, BASE, staf.state);
const USERNAME = "uji.cocom";
// Revisi 63: Admin tidak berdivisi, jadi divisi akun uji dan peran sesudah penanda dimatikan diambil dari Staf.
const DIV = (await sApi.call("GET", "/auth/me")).body.user.division_id;
const OFF = { on: false, role: "staff", division_id: DIV };
let cocomID = 0;
let cocom = null;
let manApi = null;
let grantId = 0;
const holders = [];

try {
  // 1. Akun uji: buat atau aktifkan ulang dengan kata sandi acak, lalu ganti kata sandi sementaranya.
  const users = (await call(admin, "GET", "/users")).body.users;
  const me = (await call(admin, "GET", "/auth/me")).body.user;
  const temp = crypto.randomBytes(12).toString("base64url");
  let row = users.find((u) => u.username === USERNAME);
  if (!row) {
    const r = await call(admin, "POST", "/users", { name: "Cocom Uji", username: USERNAME, role: "staff", division_id: DIV, password: temp, can_manage_timeline: false, can_manage_notes: false });
    expect(r.status === 201, "buat akun uji", `${r.status}`);
    cocomID = r.body.id;
  } else {
    cocomID = row.id;
    if (row.status === "nonaktif") await call(admin, "POST", `/users/${cocomID}/activate`);
    if (row.is_service) await call(admin, "POST", `/users/${cocomID}/service`, OFF);
    const r = await call(admin, "POST", `/users/${cocomID}/reset-password`, { password: temp });
    expect(r.status === 204, "reset akun uji", `${r.status}`);
  }
  // Ganti kata sandi menerbitkan sesi baru di konteks yang sama, jadi konteks itu langsung dipakai sebagai sesi cocom
  // (login dibatasi limiter per IP, dan uji ini tidak perlu login kedua).
  const pass = crypto.randomBytes(15).toString("base64url");
  cocom = await loginContext(USERNAME, temp);
  {
    const r = await call(cocom, "POST", "/auth/change-password", { current_password: temp, new_password: pass });
    expect(r.status < 300, "ganti kata sandi sementara", `${r.status}`);
  }

  // 2. Admin menyalakan penanda lewat menu halaman Pengguna; label AI tampil, kontras AA.
  const pa = await admin.newPage();
  const errors = [];
  pa.on("pageerror", (e) => errors.push(String(e)));
  await pa.goto(BASE + "/pengguna");
  const rowEl = pa.locator("tr", { hasText: USERNAME });
  await rowEl.waitFor({ timeout: 10000 });
  await rowEl.getByRole("button", { name: /Aksi/ }).click();
  await pa.getByRole("menuitem", { name: "Jadikan akun layanan (AI)" }).click();
  await pa.waitForTimeout(800);
  const badge = rowEl.locator("[data-ai-badge]");
  expect(await badge.isVisible(), "label AI di daftar pengguna", "label tidak tampil");
  const ratio = await contrastOf(badge);
  expect(ratio >= 4.5, "kontras label AI", `${ratio.toFixed(2)}:1`);
  expect((await badge.textContent()).trim().startsWith("AI"), "teks label", await badge.textContent());
  expect((await rowEl.textContent()).includes("Manajer"), "akun layanan berperan Manajer", await rowEl.textContent());

  // Revisi 61: Manajer manusia juga melihat menu penanda dan bisa mengubahnya; penanda akunnya sendiri ditolak 403.
  const man = await session(browser, BASE, "manajer");
  const mApi = await api(browser, BASE, man.state);
  try {
    const mMe = (await mApi.call("GET", "/auth/me")).body.user;
    const pm = await (await browser.newContext({ storageState: man.state, viewport: { width: 1280, height: 800 } })).newPage();
    pm.on("pageerror", (e) => errors.push(String(e)));
    await pm.goto(BASE + "/pengguna");
    const mRow = pm.locator("tr", { hasText: USERNAME });
    await mRow.waitFor({ timeout: 10000 });
    await mRow.getByRole("button", { name: /Aksi/ }).click();
    expect(await pm.getByRole("menuitem", { name: "Matikan akun layanan" }).isVisible(), "menu penanda untuk Manajer", "menu tidak tampil");
    await pm.keyboard.press("Escape");
    // Revisi 63: baris akun sendiri tidak punya menu sama sekali.
    const ownRow = pm.locator("tr", { hasText: mMe.username });
    expect((await ownRow.getByRole("button", { name: /Aksi/ }).count()) === 0, "tanpa menu untuk diri sendiri", "menu tampil di akun sendiri");
    await pm.close();
    const off = await mApi.call("POST", `/users/${cocomID}/service`, OFF);
    const on = await mApi.call("POST", `/users/${cocomID}/service`, { on: true });
    expect(off.status === 204 && on.status === 204, "Manajer mengubah penanda", `${off.status} ${on.status}`);
    const self = await mApi.call("POST", `/users/${mMe.id}/service`, { on: true });
    expect(self.status === 403 && /kunmu sendiri/i.test(JSON.stringify(self.body)), "Manajer menandai dirinya ditolak", `${self.status} ${JSON.stringify(self.body)}`);
  } finally {
    await mApi.ctx.close();
  }

  const meC = (await call(cocom, "GET", "/auth/me")).body.user;
  expect(meC.is_service === true && meC.role === "manager", "/auth/me akun layanan", JSON.stringify({ s: meC.is_service, r: meC.role }));

  // 3. Revisi 73 (keputusan c6): Status hanya untuk Admin manusia, jadi akun layanan mendapat 404 tanpa menu Status.
  const pc = await cocom.newPage();
  pc.on("pageerror", (e) => errors.push(String(e)));
  await pc.goto(BASE + "/status");
  await pc.waitForLoadState("networkidle");
  expect((await pc.getByText("Halaman tidak ditemukan").count()) > 0, "halaman Status", "akun layanan membuka Status");
  expect((await pc.getByRole("link", { name: "Status" }).count()) === 0, "menu Status", "menu Status tampil untuk akun layanan");

  // 4. Pagar: akun layanan terhadap akun Admin ditolak 403 dengan pesan jelas (revisi 63: aturan level); terhadap
  // Staf tidak.
  const adminRow = (await call(admin, "GET", "/users")).body.users.find((u) => u.id === me.id);
  for (const [name, method, url, data] of [
    ["reset password Admin", "POST", `/users/${adminRow.id}/reset-password`, { password: "bukan-dipakai-1" }],
    ["cabut sesi Admin", "POST", `/users/${adminRow.id}/revoke-sessions`, undefined],
    ["nonaktifkan Admin", "POST", `/users/${adminRow.id}/deactivate`, undefined],
    ["ubah profil Admin", "PUT", `/users/${adminRow.id}`, { name: adminRow.name, role: "admin", division_id: adminRow.division_id }],
    ["penanda layanan sendiri", "POST", `/users/${cocomID}/service`, { on: false }],
    ["penanda layanan Staf", "POST", `/users/${(await call(sApi.ctx, "GET", "/auth/me")).body.user.id}/service`, { on: true }],
  ]) {
    const r = await call(cocom, method, url, data);
    expect(r.status === 403 && /level|layanan|hanya bisa melihat/.test(r.body?.message ?? r.body?.error?.message ?? JSON.stringify(r.body)), `pagar ${name}`, `${r.status} ${JSON.stringify(r.body)}`);
  }
  expect((await call(admin, "GET", "/auth/me")).status === 200, "sesi Admin utuh", "Admin kehilangan sesi");

  // 5. Jejak cocom: task (riwayat) dan komentar serta kursor Whiteboard, dilihat Staf dan Admin.
  const stafMe = (await call(sApi.ctx, "GET", "/auth/me")).body.user;
  const t = await call(cocom, "POST", "/tasks", { title: `E2E r60 ${Date.now()}`, urgency: "medium", division_id: stafMe.division_id, pic_ids: [stafMe.id], label_ids: [], subtasks: [] });
  expect(t.status === 403 && /hanya bisa melihat/.test(JSON.stringify(t.body)), "akun layanan tidak membuat task", `${t.status} ${JSON.stringify(t.body)}`);
  const home = await wbHome(sApi.call);
  const holder = (await sApi.call("POST", `/whiteboard/boards/${home}/cards`, { kind: "board", title: `E2E r60 ${Date.now()}`, x: 9900, y: 16000, w: 200, h: 120 })).body.card;
  holders.push([home, holder.id]);
  const board = holder.ref.id;
  const note = (await sApi.call("POST", `/whiteboard/boards/${board}/cards`, { kind: "note", x: 0, y: 0, w: 220, h: 140, content: { doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Catatan uji" }] }] } } })).body.card;
  const cm = await call(cocom, "POST", `/whiteboard/boards/${board}/cards/${note.id}/comments`, { body: "Komentar dari agen AI" });
  expect(cm.status === 403, "akun layanan tidak berkomentar", `${cm.status}`);

  // Revisi 73 keputusan 9: cocom di Commerce tidak melihat papan Marketing tanpa izin; ia meminta izin Whiteboard
  // seperti peran lain dan Manajer Marketing menyetujuinya.
  const before = await call(cocom, "GET", `/whiteboard/boards/${board}`);
  expect(before.status === 403 || before.status === 404, "cocom tanpa izin papan Marketing", `${before.status}`);
  const until = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date(Date.now() + 864e5));
  const ask = await call(cocom, "POST", "/akses/requests", { division_id: stafMe.division_id, kinds: ["whiteboard"], until, note: "Uji kursor AI" });
  expect(ask.status === 201, "cocom meminta izin Whiteboard", `${ask.status} ${JSON.stringify(ask.body)}`);
  const man2 = await session(browser, BASE, "manajer");
  manApi = await api(browser, BASE, man2.state);
  grantId = ask.body?.ids?.[0] ?? 0;
  const ok = await manApi.call("POST", `/akses/requests/${grantId}/approve`);
  expect(ok.status === 204, "Manajer menyetujui izin cocom", `${ok.status}`);

  const ps = await (await browser.newContext({ storageState: staf.state, viewport: { width: 1280, height: 800 } })).newPage();
  ps.on("pageerror", (e) => errors.push(String(e)));
  await ps.goto(BASE + `/whiteboard/${board}`);
  await saved(ps);
  // Kursor cocom: halaman Whiteboard cocom menggerakkan kursornya di papan yang sama (melihat tetap boleh).
  await pc.goto(BASE + `/whiteboard/${board}`);
  await saved(pc);
  for (let i = 0; i < 6; i++) {
    await pc.mouse.move(500 + i * 20, 400 + i * 10);
    await pc.waitForTimeout(120);
  }
  const cursor = ps.locator('[data-testid="wb-cursor"]', { hasText: "Cocom Uji" });
  await cursor.first().waitFor({ timeout: 8000 }).catch(() => {});
  expect((await cursor.locator("[data-ai-badge]").count()) >= 1, "label AI di kursor", "kursor atau label tidak tampil");

  // Audit log (Admin): aksi cocom berlabel AI.
  await pa.goto(BASE + "/audit-log");
  await pa.waitForLoadState("networkidle");
  await pa.waitForTimeout(600);
  expect((await pa.locator("tr", { hasText: "Cocom Uji" }).locator("[data-ai-badge]").count()) >= 1, "label AI di audit log", "label tidak tampil");

  // 5b. 360 px: label AI tanpa gulir mendatar dan tanpa memotong nama di daftar pengguna; akun AI ditolak sebagai PIC
  // dan tidak ditawarkan di pilihan PIC. Tangkapan layar ke R60_SHOT bila diisi.
  const t2 = await sApi.call("POST", "/tasks", { title: `E2E r60 PIC ${Date.now()}`, urgency: "medium", pic_ids: [cocomID], label_ids: [], subtasks: [] });
  expect(t2.status === 400 && /tidak bisa menjadi PIC/.test(JSON.stringify(t2.body)), "cocom bukan PIC", `${t2.status} ${JSON.stringify(t2.body)}`);
  const adminState = await admin.storageState();
  const narrow = async (state, name, url, prepare) => {
    const ctx = await browser.newContext({ storageState: state, viewport: { width: 360, height: 740 } });
    const p = await ctx.newPage();
    p.on("pageerror", (e) => errors.push(String(e)));
    await p.goto(BASE + url);
    await p.waitForLoadState("networkidle");
    const box = await prepare(p);
    await p.waitForTimeout(400);
    const where = `360 ${name}`;
    expect(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${where} gulir mendatar`, "halaman bisa digulir mendatar");
    const badge = box.locator("[data-ai-badge]").first();
    expect(await badge.isVisible().catch(() => false), `${where} label AI`, "label tidak tampil");
    const bb = await badge.boundingBox().catch(() => null);
    expect(bb && bb.x >= 0 && bb.x + bb.width <= 360, `${where} label di dalam layar`, JSON.stringify(bb));
    // Nama tidak terpotong: elemen terdalam yang memuat "Cocom Uji" tidak meluap dan tidak berellipsis.
    const clipped = await box.evaluate((root) => {
      const els = [...root.querySelectorAll("*")].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.includes("Cocom Uji")));
      return els.filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== "visible").map((e) => e.outerHTML.slice(0, 80));
    });
    expect(clipped.length === 0, `${where} nama tidak terpotong`, clipped.join(" | "));
    if (process.env.R60_SHOT) await box.screenshot({ path: `${process.env.R60_SHOT}/r60-360-${name}.png` });
    await ctx.close();
  };
  await narrow(adminState, "daftar-pengguna", "/pengguna", async (p) => {
    const card = p.locator("li, tr", { hasText: USERNAME }).filter({ visible: true }).first();
    await card.waitFor({ timeout: 10000 });
    return card;
  });
  // Pilihan PIC tidak lagi menawarkan akun AI.
  {
    const ctx = await browser.newContext({ storageState: staf.state, viewport: { width: 360, height: 740 } });
    const p = await ctx.newPage();
    await p.goto(BASE + "/task/baru");
    await p.getByRole("button", { name: /Pilih PIC/ }).first().click();
    await p.getByPlaceholder("Cari nama atau divisi").first().fill("Cocom");
    await p.waitForTimeout(500);
    expect((await p.locator("label", { hasText: "Cocom Uji" }).count()) === 0, "360 akun AI tidak ditawarkan sebagai PIC", "masih tampil");
    await ctx.close();
  }

  // 6. Admin mencabut semua sesi cocom dari menu: Whiteboard cocom kembali ke halaman masuk, REST 401.
  await pa.goto(BASE + "/pengguna");
  const rowEl2 = pa.locator("tr", { hasText: USERNAME });
  await rowEl2.getByRole("button", { name: /Aksi/ }).click();
  const t0 = Date.now();
  await pa.getByRole("menuitem", { name: "Cabut semua sesi" }).click();
  await pc.waitForURL((u) => !u.pathname.startsWith("/whiteboard"), { timeout: 15000 }).catch(() => {});
  const took = Date.now() - t0;
  expect(!new URL(pc.url()).pathname.startsWith("/whiteboard"), "WebSocket dicabut", `halaman tetap ${pc.url()}`);
  expect(took < 10000, "dicabut seketika", `${took} ms`);
  expect((await call(cocom, "GET", "/auth/me")).status === 401, "REST sesudah dicabut", "masih 200");
  expect(errors.length === 0, "galat halaman", errors.join(" | "));
} finally {
  for (const f of fails) console.log("GAGAL", f);
  if (manApi) {
    if (grantId) await manApi.call("POST", `/akses/requests/${grantId}/revoke`);
    await manApi.ctx.close();
  }
  if (cocomID) {
    await call(admin, "POST", `/users/${cocomID}/service`, OFF);
    await call(admin, "POST", `/users/${cocomID}/deactivate`);
  }
  for (const [b, id] of holders) await sApi.call("POST", `/whiteboard/boards/${b}/cards/delete`, { ids: [id] });
  await sApi.ctx.close();
  await browser.close();
}

console.log(`pemeriksaan: ${checks}, gagal: ${fails.length}, login sungguhan: ${realLogins}`);
process.exit(fails.length ? 1 : 0);
