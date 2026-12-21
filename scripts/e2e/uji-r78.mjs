// Uji revisi 78, Sekretaris dan beberapa divisi direksi, di server dev Vite (desktop 1280 dan ponsel 360, 390):
// - Pengaturan: "Divisi direksi" tepat di bawah "Dashboard divisi" untuk Direksi, Sekretaris, dan Admin, tidak ada untuk
//   Manajer. Direksi mencentang dan menyimpan daftar lihat divisinya; Sekretaris hanya membaca (tanpa Simpan dan
//   tanpa Tambah). Dialog Tambah divisi direksi: nama kosong ditolak, Escape menutup, Simpan membuat divisi baru.
// - Divisi direksi kedua (Direksi sementara): tanpa daftar lihat tidak membuka papan Marketing (403), sesudah Admin
//   mencentang Marketing lewat Pengaturan papan itu terbuka; papan Creative Marketing terbuka (saling lihat).
// - Form Pengguna: peran Sekretaris hanya menawarkan divisi direksi, peran Staf hanya divisi biasa.
// - Label kartu "Dari <nama> (Sekretaris)" di papan Manajer PIC.
// - Tata letak: tanpa gulir horizontal dan tombol di bawah 44 px di semua lebar.
// Divisi, akun, dan task uji dibuat lewat API Admin lalu dibersihkan; daftar lihat Creative Marketing dikembalikan.
// Cara menjalankan (dari scripts/e2e), dengan backend kode terbaru dan DB dev versi 45:
//   cd frontend && VITE_API_TARGET=http://127.0.0.1:8080 npx vite --port 5178 --strictPort
//   E2E_BASE=http://localhost:5178 node uji-r78.mjs
import crypto from "node:crypto";
import { chromium } from "playwright-core";
import { api, contrastOf, layout, session } from "./sesi.mjs";

const BASE = process.env.E2E_BASE || "http://localhost:5178";
const WIDTHS = [1280, 390, 360];

let checks = 0;
const fails = [];
const expect = (ok, where, msg) => {
  checks++;
  if (!ok) fails.push(`${where}: ${msg}`);
};
const errors = [];

const browser = await chromium.launch({ channel: "msedge", headless: true });
const S = {
  admin: await session(browser, BASE, "admin"),
  direksi: await session(browser, BASE, "direksi"),
  manajer: await session(browser, BASE, "manajer"),
};
const aApi = await api(browser, BASE, S.admin.state);
// Akun Direksi dibuat dan dihapus lewat Direksi (sejak revisi 79 Admin juga bisa).
const dApi = await api(browser, BASE, S.direksi.state);
const stamp = Date.now();
const users = [];
const divisions = [];
const tasks = [];
let viewsBackup = null;
let cm = null;

async function tempUser(label, role, divisionId) {
  const username = `uji.r78.${label}.${stamp}`;
  const temp = crypto.randomBytes(12).toString("base64url");
  const by = role === "direksi" ? dApi : aApi;
  const r = await by.call("POST", "/users", { name: `Uji r78 ${label}`, username, role, division_id: divisionId, password: temp, can_manage_timeline: false, can_manage_notes: false });
  if (r.status !== 201) throw new Error(`buat ${label}: ${r.status} ${JSON.stringify(r.body)}`);
  users.push({ id: r.body.id, username, by });
  const ctx = await browser.newContext();
  const post = async (url, data) => {
    for (let i = 0; ; i++) {
      const res = await ctx.request.post(BASE + url, { headers: { Origin: BASE }, data });
      if (res.status() !== 429 || i === 2) return res;
      await new Promise((ok) => setTimeout(ok, 40000));
    }
  };
  const login = await post("/api/auth/login", { username, password: temp });
  if (login.status() !== 200) throw new Error(`login ${label}: ${login.status()}`);
  const ch = await post("/api/auth/change-password", { current_password: temp, new_password: crypto.randomBytes(15).toString("base64url") });
  if (ch.status() >= 300) throw new Error(`ganti sandi ${label}: ${ch.status()}`);
  const state = await ctx.storageState();
  const user = (await (await ctx.request.get(BASE + "/api/auth/me")).json()).user;
  await ctx.close();
  return { state, user, id: r.body.id, name: `Uji r78 ${label}` };
}

async function open(state, width, url, tag) {
  const ctx = await browser.newContext({ storageState: state, viewport: { width, height: 800 } });
  await ctx.route("**/api/push/key", (r) => r.fulfill({ json: { enabled: false } }));
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(`${tag} ${e} ${p.url()}`));
  p.on("console", (m) => {
    if (m.type() === "error" && !/status of 4\d\d/.test(m.text())) errors.push(`${tag} console: ${m.text()}`);
  });
  await p.goto(BASE + url);
  await p.waitForLoadState("networkidle");
  return { ctx, p };
}

const headings = (p) => p.evaluate(() => [...document.querySelectorAll("main h2")].map((x) => x.textContent.trim()));

try {
  const dirId = S.direksi.user.division_id;
  const mkt = S.manajer.user.division_id;
  const list = (await aApi.call("GET", "/direksi-divisions")).body;
  if (!list?.divisions) throw new Error("GET /direksi-divisions gagal (DB dev sudah versi 45 dan backend sudah restart?)");
  cm = list.divisions.find((d) => d.id === dirId);
  expect(cm?.name === "Creative Marketing", "migrasi", `divisi direksi bernama ${cm?.name}`);
  viewsBackup = [...(cm?.views ?? [])];
  const all = (await aApi.call("GET", "/divisions")).body.divisions;
  const normalActive = all.filter((d) => !d.is_direksi && d.is_active && !d.deleted);
  expect(cm && normalActive.every((d) => cm.views.includes(d.id)), "migrasi", "daftar lihat Creative Marketing tidak memuat semua divisi biasa aktif");

  S.sek = await tempUser("sek", "sekretaris", dirId);
  const dua = await aApi.call("POST", "/direksi-divisions", { name: `Uji r78 Dua ${stamp % 100000}` });
  if (dua.status !== 201) throw new Error(`buat divisi direksi kedua: ${dua.status} ${JSON.stringify(dua.body)}`);
  divisions.push(dua.body.id);
  S.dua = await tempUser("dua", "direksi", dua.body.id);
  const meApi = (who) => api(browser, BASE, S[who].state);

  // 1. /me: Sekretaris membawa daftar lihat Creative Marketing, Direksi kedua kosong, keduanya tanpa can_manage_direksi
  //    untuk Sekretaris.
  {
    const sek = (await (await meApi("sek")).call("GET", "/auth/me")).body.user;
    expect(sek.role === "sekretaris" && sek.division_id === dirId, "sek /me", `${sek.role} ${sek.division_id}`);
    expect(JSON.stringify([...sek.direksi_sees].sort()) === JSON.stringify([...viewsBackup].sort()), "sek /me", "direksi_sees beda");
    expect(sek.can_manage_direksi === false, "sek /me", "can_manage_direksi true");
    const d2 = (await (await meApi("dua")).call("GET", "/auth/me")).body.user;
    expect((d2.direksi_sees ?? []).length === 0, "dua /me", `direksi_sees ${d2.direksi_sees}`);
    expect(d2.can_manage_direksi === true, "dua /me", "can_manage_direksi false");
    const board = await (await meApi("dua")).call("GET", `/board?division=${mkt}`);
    expect(board.status === 403, "dua papan Marketing", `status ${board.status}`);
    const peer = await (await meApi("dua")).call("GET", `/board?division=${dirId}`);
    expect(peer.status === 200, "dua papan Creative Marketing", `status ${peer.status}`);
  }

  // 2. Pengaturan per peran dan lebar.
  for (const width of WIDTHS) {
    {
      const w = `direksi ${width} pengaturan`;
      const { ctx, p } = await open(S.direksi.state, width, "/pengaturan", w);
      const sec = p.getByTestId("divisi-direksi");
      await sec.waitFor({ timeout: 5000 }).catch(() => {});
      const h = await headings(p);
      expect(h.indexOf("Divisi direksi") === h.indexOf("Dashboard divisi") + 1, w, `urutan bagian ${h.join(", ")}`);
      const row = sec.getByTestId(`direksi-${dirId}`);
      expect((await row.getByRole("checkbox").count()) >= normalActive.length, w, "centang divisi kurang");
      expect(await row.getByRole("button", { name: "Simpan daftar" }).isDisabled(), w, "Simpan aktif tanpa perubahan");
      expect(await sec.getByRole("button", { name: "Tambah divisi direksi" }).isVisible(), w, "Tambah tidak tampil");
      const l = await layout(p);
      expect(!l.overflow && l.small.length === 0, w, JSON.stringify(l));
      await ctx.close();
    }
    {
      const w = `sekretaris ${width} pengaturan`;
      const { ctx, p } = await open(S.sek.state, width, "/pengaturan", w);
      const sec = p.getByTestId("divisi-direksi");
      await sec.waitFor({ timeout: 5000 }).catch(() => {});
      expect(await sec.isVisible(), w, "bagian Divisi direksi tidak tampil");
      expect((await sec.getByRole("button", { name: "Tambah divisi direksi" }).count()) === 0, w, "Tambah tampil untuk Sekretaris");
      expect((await sec.getByRole("button", { name: "Simpan daftar" }).count()) === 0, w, "Simpan tampil untuk Sekretaris");
      expect((await sec.getByRole("checkbox").count()) === 0, w, "centang tampil untuk Sekretaris");
      const own = sec.getByTestId(`direksi-${dirId}`);
      expect((await own.textContent()).includes("Daftar ini diubah Admin atau Direksi"), w, "keterangan hanya baca");
      const hint = own.getByText("Daftar ini diubah Admin atau Direksi");
      expect((await contrastOf(hint)) >= 4.5, w, "kontras keterangan");
      const l = await layout(p);
      expect(!l.overflow && l.small.length === 0, w, JSON.stringify(l));
      await ctx.close();
    }
    {
      const w = `manajer ${width} pengaturan`;
      const { ctx, p } = await open(S.manajer.state, width, "/pengaturan", w);
      expect((await p.getByTestId("divisi-direksi").count()) === 0, w, "bagian Divisi direksi tampil untuk Manajer");
      await ctx.close();
    }
  }

  // 3. Direksi: dialog Tambah divisi direksi (keyboard, galat, simpan), lalu centang dan simpan daftar lihatnya sendiri.
  {
    const w = "direksi tambah";
    const { ctx, p } = await open(S.direksi.state, 1280, "/pengaturan", w);
    const sec = p.getByTestId("divisi-direksi");
    await sec.getByRole("button", { name: "Tambah divisi direksi" }).click();
    const dlg = p.getByRole("dialog", { name: "Tambah divisi direksi" });
    await dlg.waitFor({ timeout: 3000 }).catch(() => {});
    await p.keyboard.press("Escape");
    expect((await dlg.count()) === 0 || !(await dlg.isVisible()), w, "Escape tidak menutup dialog");
    await sec.getByRole("button", { name: "Tambah divisi direksi" }).click();
    await dlg.getByRole("button", { name: "Simpan" }).click();
    const err = dlg.getByRole("alert");
    await err.waitFor({ timeout: 3000 }).catch(() => {});
    expect((await err.textContent())?.includes("wajib diisi"), w, "galat nama kosong");
    expect((await contrastOf(err)) >= 4.5, w, "kontras galat");
    const name = `Uji r78 Tiga ${stamp % 100000}`;
    await dlg.getByLabel("Nama divisi direksi").fill(name);
    await dlg.getByRole("button", { name: "Simpan" }).click();
    await sec.getByText(`Divisi direksi ${name} ditambahkan.`).waitFor({ timeout: 5000 }).catch(() => {});
    const made = (await aApi.call("GET", "/direksi-divisions")).body.divisions.find((d) => d.name === name);
    expect(made && made.views.length === 0, w, `divisi baru ${JSON.stringify(made)}`);
    if (made) divisions.push(made.id);

    // Centang ulang daftar sendiri: lepas satu divisi, simpan, pulihkan.
    const row = sec.getByTestId(`direksi-${dirId}`);
    const first = row.getByRole("checkbox").first();
    await first.uncheck();
    await row.getByRole("button", { name: "Simpan daftar" }).click();
    await row.getByText(/Daftar lihat .* disimpan/).waitFor({ timeout: 5000 }).catch(() => {});
    const after = (await aApi.call("GET", "/direksi-divisions")).body.divisions.find((d) => d.id === dirId);
    expect(after.views.length === viewsBackup.length - 1, w, `daftar sesudah lepas ${after.views.length}`);
    await first.check();
    await row.getByRole("button", { name: "Simpan daftar" }).click();
    await p.waitForTimeout(500);
    await ctx.close();
  }

  // 4. Admin mencentang Marketing untuk divisi direksi kedua lewat Pengaturan (ponsel 360), lalu papan Marketing terbuka.
  {
    const w = "admin 360 daftar lihat";
    const { ctx, p } = await open(S.admin.state, 360, "/pengaturan", w);
    const row = p.getByTestId(`direksi-${divisions[0]}`);
    await row.waitFor({ timeout: 5000 }).catch(() => {});
    await row.getByRole("button", { name: /Daftar lihat/ }).click();
    const mktName = all.find((d) => d.id === mkt).name;
    await row.getByLabel(mktName, { exact: true }).check();
    await row.getByRole("button", { name: "Simpan daftar" }).click();
    await row.getByText(/disimpan: 1 divisi/).waitFor({ timeout: 5000 }).catch(() => {});
    const l = await layout(p);
    expect(!l.overflow && l.small.length === 0, w, JSON.stringify(l));
    await ctx.close();
    const board = await (await meApi("dua")).call("GET", `/board?division=${mkt}`);
    expect(board.status === 200, "dua papan Marketing sesudah diatur", `status ${board.status}`);
  }

  // 5. Form Pengguna: Sekretaris hanya divisi direksi, Staf hanya divisi biasa.
  for (const width of [1280, 360]) {
    const w = `admin ${width} form pengguna`;
    const { ctx, p } = await open(S.admin.state, width, "/pengguna", w);
    await p.getByRole("button", { name: "Tambah pengguna" }).first().click();
    const form = p.locator("form").filter({ has: p.getByText("Peran") }).first();
    await form.getByText("Sekretaris", { exact: true }).click();
    const opts = async () => (await form.locator('input[name="user-division"]').evaluateAll((els) => els.map((e) => Number(e.value))));
    const direksiIds = (await aApi.call("GET", "/direksi-divisions")).body.divisions.filter((d) => d.is_active).map((d) => d.id);
    const sekOpts = await opts();
    expect(sekOpts.length > 0 && sekOpts.every((id) => direksiIds.includes(id)), w, `pilihan Sekretaris ${sekOpts}`);
    expect((await form.getByText("Divisi direksi", { exact: true }).count()) === 1, w, "legend Divisi direksi");
    await form.getByText("Staf", { exact: true }).click();
    const stafOpts = await opts();
    expect(stafOpts.length > 0 && stafOpts.every((id) => !direksiIds.includes(id)), w, `pilihan Staf ${stafOpts}`);
    const l = await layout(p);
    expect(!l.overflow && l.small.length === 0, w, JSON.stringify(l));
    await ctx.close();
  }

  // 6. Task dari Sekretaris ke Manajer: label "Dari <nama> (Sekretaris)" di kartu papan Manajer.
  {
    const r = await (await meApi("sek")).call("POST", "/tasks", { title: `Uji r78 arahan ${stamp}`, urgency: "low", pic_ids: [S.manajer.user.id] });
    expect(r.status === 201 || r.status === 200, "sek buat task", `${r.status} ${JSON.stringify(r.body)}`);
    if (r.body?.id) tasks.push(r.body.id);
    for (const width of [1280, 360]) {
      const w = `manajer ${width} label`;
      const { ctx, p } = await open(S.manajer.state, width, "/task", w);
      const card = p.locator(`[data-task-id="${r.body?.id}"], a[href*="${r.body?.id}"]`).first();
      const label = p.getByTestId("direksi-label").filter({ hasText: `Dari ${S.sek.name} (Sekretaris)` }).first();
      await label.waitFor({ timeout: 5000 }).catch(() => {});
      expect(await label.isVisible(), w, `label kartu tidak tampil (kartu ${await card.count()})`);
      if (await label.isVisible()) expect((await contrastOf(label)) >= 4.5, w, "kontras label");
      const l = await layout(p);
      expect(!l.overflow && l.small.length === 0, w, JSON.stringify(l));
      await ctx.close();
    }
  }
} catch (e) {
  fails.push(`galat: ${e.stack ?? e}`);
} finally {
  for (const id of tasks) {
    const t = (await aApi.call("GET", `/tasks/${id}`)).body?.task;
    const del = await aApi.call("DELETE", `/tasks/${id}?version=${t?.version ?? 1}`);
    if (del.status !== 204) fails.push(`hapus task uji ${id}: ${del.status}`);
  }
  if (cm && viewsBackup) {
    const r = await aApi.call("PUT", `/direksi-divisions/${cm.id}/views`, { division_ids: viewsBackup });
    if (r.status !== 200) fails.push(`kembalikan daftar lihat: ${r.status}`);
  }
  for (const u of users) {
    await u.by.call("POST", `/users/${u.id}/deactivate`);
    const r = await u.by.call("POST", `/users/${u.id}/delete`, { confirm: u.username });
    if (r.status !== 204) fails.push(`hapus akun ${u.username}: ${r.status} ${JSON.stringify(r.body)}`);
  }
  const names = new Map(((await aApi.call("GET", "/direksi-divisions")).body?.divisions ?? []).map((d) => [d.id, d.name]));
  for (const id of divisions) {
    await aApi.call("PUT", `/direksi-divisions/${id}/views`, { division_ids: [] });
    await aApi.call("POST", `/divisions/${id}/deactivate`);
    const r = await aApi.call("POST", `/divisions/${id}/delete`, { confirm: names.get(id) });
    if (r.status !== 204) fails.push(`hapus divisi direksi uji ${id}: ${r.status} ${JSON.stringify(r.body)}`);
  }
  await browser.close();
}

for (const e of errors) fails.push(`konsol: ${e}`);
console.log(`Pemeriksaan: ${checks}, gagal: ${fails.length}`);
for (const f of fails) console.log(`  GAGAL ${f}`);
process.exit(fails.length ? 1 : 0);
