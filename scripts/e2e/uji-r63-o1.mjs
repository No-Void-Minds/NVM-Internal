// Uji browser revisi 63 tahap O1 di 1280 dan 360 px: peran Direksi dan SPV, aturan level nomor 7, /auth/me baru,
// dan label peran. Memeriksa: /auth/me tiap peran (assignable_roles, modify_all; module_role sudah dibuang di O4); halaman Pengguna
// menampilkan Direksi dan "Tanpa divisi", baris akun sendiri dan akun setara atau di atas tanpa menu; pilihan peran
// di form mengikuti assignable_roles dan divisi disembunyikan untuk Admin (Direksi memilih divisi direksi, revisi 78); API menolak 403 dengan pesan
// level; Manajer membuat SPV; dialog "Matikan akun layanan" meminta peran dan divisi; tata letak tanpa gulir
// horizontal dan tap target 44 px; kontras teks jumlah di kepala kelompok "Tanpa divisi" (O5).
//
// Prasyarat di dev: DB sudah migrasi 000032 dan satu akun dijadikan Direksi dengan
// `go run ./cmd/jadikan-direksi <username>` (dari backend). Akun uji "uji.spv" dibuat Manajer bila belum ada, kata
// sandinya acak dan tidak dicetak, lalu dinonaktifkan lagi di akhir.
//
// Cara menjalankan (dari scripts/e2e; sesi dari .auth atau variabel DEV_* seperti uji13.mjs, ditambah
// DEV_DIREKSI_USERNAME, DEV_DIREKSI_PASSWORD, DEV_ADMIN_USERNAME, DEV_ADMIN_PASSWORD):
//   E2E_BASE=http://localhost:5174 node uji-r63-o1.mjs
import crypto from "node:crypto";
import { chromium } from "playwright-core";
import { api, contrastOf, layout, realLogins, session } from "./sesi.mjs";

const BASE = process.env.E2E_BASE || "http://localhost:5173";
const browser = await chromium.launch({ channel: "msedge", headless: true });
let checks = 0;
const fails = [];
const expect = (ok, where, msg) => {
  checks++;
  if (!ok) fails.push(`${where}: ${msg}`);
};
const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
const LEVEL = /levelnya di bawah/;
const ROLE_DENIED = /setara atau di atas/;

const S = {};
for (const r of ["direksi", "admin", "manajer", "staf"]) S[r] = await session(browser, BASE, r);
const A = {};
for (const r of Object.keys(S)) A[r] = await api(browser, BASE, S[r].state);
const USERNAME = "uji.spv";
let spvID = 0;
const errors = [];

try {
  // 1. /auth/me per peran.
  const me = {};
  for (const r of Object.keys(A)) me[r] = (await A[r].call("GET", "/auth/me")).body.user;
  const d = me.direksi;
  // Revisi 73: Direksi di divisi Direksi dan hanya mengubah divisinya sendiri.
  expect(d.role === "direksi" && d.division_name === "Creative Marketing" && !("module_role" in d) && d.modify_all === false, "me Direksi", JSON.stringify(d));
  expect(same(d.assignable_roles, ["direksi", "sekretaris", "admin", "manager", "spv", "staff"]), "Direksi memberi semua peran", d.assignable_roles);
  expect(me.admin.division_id === null && same(me.admin.assignable_roles, ["direksi", "sekretaris", "admin", "manager", "spv", "staff"]), "me Admin", JSON.stringify(me.admin));
  expect(same(me.manajer.assignable_roles, ["spv", "staff"]) && me.manajer.division_id !== null, "me Manajer", JSON.stringify(me.manajer));
  expect(me.staf.assignable_roles.length === 0, "me Staf", JSON.stringify(me.staf));
  const DIV = me.manajer.division_id;

  // 2. API: aturan level dan pemberian peran.
  const users = (await A.manajer.call("GET", "/users")).body.users;
  const otherManager = users.find((u) => u.role === "manager" && !u.is_service && u.id !== me.manajer.id && u.status !== "nonaktif");
  for (const [name, who, method, url, data, re] of [
    // Revisi 79: Admin mengelola semua akun, jadi yang ditolak hanya akunnya sendiri; aturan level dicek lewat Manajer.
    ["Admin menonaktifkan dirinya", "admin", "POST", `/users/${me.admin.id}/deactivate`, undefined, /kunmu sendiri/i],
    ["Manajer menonaktifkan Direksi", "manajer", "POST", `/users/${d.id}/deactivate`, undefined, LEVEL],
    ["Manajer membuat Direksi", "manajer", "POST", "/users", { name: "X", username: "uji.x.direksi", role: "direksi", division_id: null, password: "rahasia-1" }, ROLE_DENIED],
    ["Manajer reset Admin", "manajer", "POST", `/users/${me.admin.id}/reset-password`, { password: "rahasia-1" }, LEVEL],
    ["Manajer membuat Manajer", "manajer", "POST", "/users", { name: "X", username: "uji.x.manajer", role: "manager", division_id: DIV, password: "rahasia-1" }, ROLE_DENIED],
    ["Direksi menonaktifkan dirinya", "direksi", "POST", `/users/${d.id}/deactivate`, undefined, /kunmu sendiri/i],
    ...(otherManager ? [["Manajer cabut sesi Manajer lain", "manajer", "POST", `/users/${otherManager.id}/revoke-sessions`, undefined, LEVEL]] : []),
  ]) {
    const r = await A[who].call(method, url, data);
    expect(r.status === 403 && re.test(JSON.stringify(r.body)), name, `${r.status} ${JSON.stringify(r.body)}`);
  }
  expect((await A.staf.call("GET", "/users")).status === 403, "Staf membuka daftar pengguna", "bukan 403");
  expect((await A.direksi.call("GET", "/auth/me")).status === 200, "sesi Direksi utuh", "hilang");

  // 3. Manajer membuat atau menyiapkan akun SPV uji.
  const temp = crypto.randomBytes(12).toString("base64url");
  const row = users.find((u) => u.username === USERNAME);
  if (!row) {
    const r = await A.manajer.call("POST", "/users", { name: "SPV Uji", username: USERNAME, role: "spv", division_id: DIV, password: temp, can_manage_timeline: false, can_manage_notes: false });
    expect(r.status === 201, "Manajer membuat SPV", `${r.status} ${JSON.stringify(r.body)}`);
    spvID = r.body?.id ?? 0;
  } else {
    spvID = row.id;
    if (row.is_service) await A.direksi.call("POST", `/users/${spvID}/service`, { on: false, role: "spv", division_id: DIV });
    if (row.status === "nonaktif") await A.manajer.call("POST", `/users/${spvID}/activate`);
    const r = await A.manajer.call("PUT", `/users/${spvID}`, { name: "SPV Uji", role: "spv", division_id: DIV });
    expect(r.status === 204, "Manajer menyiapkan SPV", `${r.status} ${JSON.stringify(r.body)}`);
  }

  for (const W of [1280, 360]) {
    const ctxOf = async (r) => browser.newContext({ storageState: S[r].state, viewport: { width: W, height: 800 } });
    // Di 360 px daftar pengguna berupa kartu, di 1280 tabel.
    const rowOf = (p, text) => (W >= 1024 ? p.locator("tr", { hasText: text }) : p.locator("li", { hasText: text }));

    // 4. Direksi: label peran, Tanpa divisi, baris sendiri tanpa menu, form dengan lima peran.
    const dc = await ctxOf("direksi");
    const p = await dc.newPage();
    p.on("pageerror", (e) => errors.push(`${W} ${e}`));
    await p.goto(BASE + "/pengguna");
    const own = rowOf(p, d.username).first();
    await own.waitFor({ timeout: 10000 });
    const ownText = await own.textContent();
    // Sejak O5 "Tanpa divisi" menjadi kepala kelompok, bukan isi baris. Revisi 73: Direksi di kelompok divisi Direksi,
    // "Tanpa divisi" tinggal untuk Admin.
    const group = p.locator('[data-group="none"]').filter({ visible: true }).first();
    expect(ownText.includes("Direksi") && (await group.getByText(d.username).count()) === 0, `${W} baris Direksi di luar Tanpa divisi`, ownText);
    expect((await group.getByText(me.admin.username).count()) > 0, `${W} Admin di kelompok Tanpa divisi`, "tidak ada");
    expect((await own.getByRole("button", { name: /Aksi/ }).count()) === 0, `${W} baris sendiri tanpa menu`, "menu tampil");
    const muted = group.getByTestId("user-group-head").locator("span").last();
    const ratio = await contrastOf(muted);
    expect(ratio >= 4.5, `${W} kontras Tanpa divisi`, `${ratio.toFixed(2)}:1`);
    expect((await rowOf(p, me.admin.username).first().getByRole("button", { name: /Aksi/ }).count()) === 1, `${W} Direksi mengelola Admin`, "menu tidak tampil");
    let l = await layout(p);
    expect(!l.overflow && l.small.length === 0, `${W} tata letak Pengguna`, JSON.stringify(l));

    await p.getByRole("button", { name: "Tambah pengguna" }).click();
    const radios = p.locator("input[name=user-role]");
    await radios.first().waitFor({ state: "attached", timeout: 5000 });
    const values = await radios.evaluateAll((els) => els.map((e) => e.value));
    expect(same(values, ["direksi", "sekretaris", "admin", "manager", "spv", "staff"]), `${W} pilihan peran Direksi`, values);
    await p.locator("label", { has: p.locator("input[value=direksi]") }).click();
    // Revisi 78 (e3): Direksi memilih salah satu divisi direksi, jadi pilihan divisi tampil dengan judul "Divisi direksi".
    expect((await p.locator("input[name=user-division]").count()) > 0 && (await p.getByText("Divisi direksi", { exact: true }).isVisible()), `${W} Direksi memilih divisi direksi`, "pilihan divisi direksi tidak tampil");
    await p.locator("label", { has: p.locator("input[value=spv]") }).click();
    expect((await p.locator("input[name=user-division]").count()) > 0, `${W} SPV memilih divisi`, "pilihan divisi tidak tampil");
    l = await layout(p);
    expect(!l.overflow && l.small.length === 0, `${W} tata letak form`, JSON.stringify(l));
    await p.keyboard.press("Escape");
    await p.goto(BASE + "/status");
    await p.waitForLoadState("networkidle");
    // Revisi 73 (keputusan c6): Status hanya untuk Admin manusia.
    expect((await p.getByText("Halaman tidak ditemukan").count()) > 0, `${W} Status tertutup untuk Direksi`, p.url());
    await dc.close();

    // 5. Admin (revisi 79): semua peran, menu tampil di baris Direksi.
    const ac = await ctxOf("admin");
    const pa = await ac.newPage();
    pa.on("pageerror", (e) => errors.push(`${W} ${e}`));
    await pa.goto(BASE + "/pengguna");
    await rowOf(pa, d.username).first().waitFor({ timeout: 10000 });
    expect((await rowOf(pa, d.username).first().getByRole("button", { name: /Aksi/ }).count()) === 1, `${W} Admin punya menu Direksi`, "menu tidak tampil");
    await pa.getByRole("button", { name: "Tambah pengguna" }).click();
    await pa.locator("input[name=user-role]").first().waitFor({ state: "attached", timeout: 5000 });
    const av = await pa.locator("input[name=user-role]").evaluateAll((els) => els.map((e) => e.value));
    expect(same(av, ["direksi", "sekretaris", "admin", "manager", "spv", "staff"]), `${W} pilihan peran Admin`, av);
    await ac.close();

    // 6. Manajer: Manajer lain tanpa menu; SPV uji tampil berlabel SPV; dialog Matikan akun layanan.
    const mc = await ctxOf("manajer");
    const pm = await mc.newPage();
    pm.on("pageerror", (e) => errors.push(`${W} ${e}`));
    const on = await A.manajer.call("POST", `/users/${spvID}/service`, { on: true });
    expect(on.status === 204, `${W} Manajer menyalakan penanda SPV`, `${on.status} ${JSON.stringify(on.body)}`);
    await pm.goto(BASE + "/pengguna");
    const spvRow = rowOf(pm, USERNAME).first();
    await spvRow.waitFor({ timeout: 10000 });
    if (otherManager) {
      expect((await rowOf(pm, otherManager.username).first().getByRole("button", { name: /Aksi/ }).count()) === 0, `${W} Manajer tanpa menu Manajer lain`, "menu tampil");
    }
    await spvRow.getByRole("button", { name: /Aksi/ }).click();
    await pm.getByRole("menuitem", { name: "Matikan akun layanan" }).click();
    const dialog = pm.getByRole("dialog");
    await dialog.waitFor({ timeout: 5000 });
    const opts = await pm.locator("#service-off-role option:not([disabled])").evaluateAll((els) => els.map((e) => e.value));
    expect(same(opts, ["spv", "staff"]), `${W} pilihan peran saat mematikan`, opts);
    await dialog.getByRole("button", { name: "Matikan akun layanan" }).click();
    expect(await dialog.getByRole("alert").isVisible(), `${W} galat tanpa peran`, "tidak tampil");
    await pm.selectOption("#service-off-role", "spv");
    await pm.locator("#service-off-division").selectOption(String(DIV));
    l = await layout(pm);
    expect(!l.overflow && l.small.length === 0, `${W} tata letak dialog`, JSON.stringify(l));
    await dialog.getByRole("button", { name: "Matikan akun layanan" }).click();
    await dialog.waitFor({ state: "hidden", timeout: 5000 });
    await pm.waitForTimeout(500);
    const after = (await A.manajer.call("GET", "/users")).body.users.find((u) => u.id === spvID);
    expect(after && !after.is_service && after.role === "spv" && after.division_id === DIV, `${W} sesudah dimatikan`, JSON.stringify(after));
    expect((await spvRow.textContent()).includes("SPV"), `${W} label SPV`, await spvRow.textContent());
    await mc.close();

    // 7. Staf tidak melihat halaman Pengguna.
    const sc = await ctxOf("staf");
    const ps = await sc.newPage();
    await ps.goto(BASE + "/pengguna");
    await ps.waitForLoadState("networkidle");
    expect(!new URL(ps.url()).pathname.startsWith("/pengguna"), `${W} Staf dialihkan`, ps.url());
    await sc.close();
  }
  expect(errors.length === 0, "galat halaman", errors.join(" | "));
} finally {
  for (const f of fails) console.log("GAGAL", f);
  if (spvID) await A.manajer.call("POST", `/users/${spvID}/deactivate`);
  for (const a of Object.values(A)) await a.ctx.close();
  await browser.close();
}

console.log(`pemeriksaan: ${checks}, gagal: ${fails.length}, login sungguhan: ${realLogins}`);
process.exit(fails.length ? 1 : 0);
