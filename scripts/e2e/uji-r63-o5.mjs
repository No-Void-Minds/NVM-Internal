// Uji browser revisi 63 tahap O5 di 1280 dan 360 px: halaman Pengguna, Divisi (Pengaturan), dan Audit log.
// - API: filter divisi Audit log (divisi pelaku saat ini, "none" untuk tanpa divisi, 400 untuk nilai asing); divisi
//   yang masih berisi akun aktif tidak bisa dinonaktifkan (400 dengan jumlah akunnya); Manajer memberi akses
//   Timeline ke Staf divisi lain (jawaban 7).
// - Browser: Pengguna dikelompokkan per divisi dengan jumlah anggota, "Tanpa divisi" paling akhir, kepala kelompok
//   menempel saat digulir, pencarian dan filter peran memotong jumlahnya, tabel di 1280 dan kartu di 360; form akun
//   layanan tanpa pilihan divisi; pilihan Direksi hanya untuk Direksi; Manajer mencentang akses Timeline Staf divisi
//   lain lewat form; dialog nonaktifkan divisi berisi akun aktif menampilkan alasan tanpa tombol Nonaktifkan; filter
//   divisi Audit log; kontras teks jumlah anggota; tanpa gulir horizontal dan tap target 44 px.
//
// Prasyarat di dev: DB versi 35 dan data uji `node data-uji-o5.mjs` (5 divisi "UJI O5", 50 akun "uji.o5.NN"), serta
// satu akun layanan (cocom dari uji-r60). Akses Timeline yang diubah dikembalikan di akhir.
//
// Cara menjalankan (dari scripts/e2e, sesi dari .auth seperti uji-r63-o4.mjs):
//   E2E_BASE=http://localhost:5175 node uji-r63-o5.mjs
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
const text = (r) => JSON.stringify(r.body);

const S = {};
for (const r of ["direksi", "manajer"]) S[r] = await session(browser, BASE, r);
const A = {};
for (const r of Object.keys(S)) A[r] = await api(browser, BASE, S[r].state);
const errors = [];
const restore = [];

try {
  const users = (await A.direksi.call("GET", "/users")).body.users;
  const divisions = (await A.direksi.call("GET", "/divisions")).body.divisions;
  const uji = divisions.filter((d) => d.name.startsWith("UJI O5 "));
  expect(uji.length === 5 && users.filter((u) => u.username.startsWith("uji.o5.")).length === 50, "data uji O5", `${uji.length} divisi; jalankan node data-uji-o5.mjs`);
  const KEU = uji.find((d) => d.name === "UJI O5 Keuangan");
  const PNJ = uji.find((d) => d.name === "UJI O5 Penjualan");
  const divOf = new Map(users.map((u) => [String(u.id), u.division_id]));
  const mgr = (await A.manajer.call("GET", "/auth/me")).body.user;

  // 1. Filter divisi Audit log.
  let r = await A.direksi.call("GET", `/audit-logs?division=${mgr.division_id}`);
  expect(r.status === 200 && r.body.entries.length > 0 && r.body.entries.every((e) => e.actor && divOf.get(e.actor.id) === mgr.division_id), "audit divisi Manajer", `${r.status} ${r.body.entries?.length}`);
  r = await A.direksi.call("GET", "/audit-logs?division=none");
  expect(r.status === 200 && r.body.entries.length > 0 && r.body.entries.every((e) => !e.actor || divOf.get(e.actor.id) == null), "audit tanpa divisi", `${r.status}`);
  r = await A.manajer.call("GET", "/audit-logs?division=abc");
  expect(r.status === 400 && /Filter divisi tidak dikenal/.test(text(r)), "audit divisi asing 400", `${r.status} ${text(r)}`);

  // 2. Divisi dengan akun aktif tidak bisa dinonaktifkan.
  r = await A.direksi.call("POST", `/divisions/${KEU.id}/deactivate`);
  expect(r.status === 400 && /masih punya 9 akun aktif/.test(text(r)), "nonaktifkan divisi berisi akun", `${r.status} ${text(r)}`);
  expect((await A.direksi.call("GET", "/divisions")).body.divisions.find((d) => d.id === KEU.id).is_active, "divisi tetap aktif", "jadi nonaktif");

  // 3. Jawaban 7: Manajer memberi akses Timeline ke Staf divisi lain (lewat API di sini, lewat form di bagian 5).
  const stafP = users.find((u) => u.division_id === PNJ.id && u.role === "staff" && !u.can_manage_timeline && u.status === "aktif");
  const put = (who, u, timeline) =>
    A[who].call("PUT", `/users/${u.id}`, { name: u.name, role: u.role, division_id: u.division_id, can_manage_timeline: timeline, can_manage_notes: u.can_manage_notes });
  restore.push(() => put("direksi", stafP, false));
  r = await put("manajer", stafP, true);
  const after = (await A.direksi.call("GET", "/users")).body.users.find((u) => u.id === stafP.id);
  expect(r.status === 200 || r.status === 204, "Manajer memberi akses Staf divisi lain", `${r.status} ${text(r)}`);
  expect(after.can_manage_timeline, "akses Timeline tersimpan", "tidak");
  await put("direksi", stafP, false);

  // Akun layanan: pakai yang ada, atau jadikan satu Staf uji SDM akun layanan sementara.
  let service = users.find((u) => u.is_service && u.status === "aktif");
  if (!service) {
    const sdm = uji.find((d) => d.name === "UJI O5 SDM");
    const pick = users.find((u) => u.division_id === sdm.id && u.role === "staff" && u.status === "aktif" && !u.can_manage_timeline);
    r = await A.direksi.call("POST", `/users/${pick.id}/service`, { on: true });
    expect(r.status < 300, "akun layanan sementara", `${r.status} ${text(r)}`);
    restore.push(() => A.direksi.call("POST", `/users/${pick.id}/service`, { on: false, role: "staff", division_id: sdm.id }));
    service = pick;
  }

  for (const width of [1280, 360]) {
    const W = `${width}`;
    const ctx = await browser.newContext({ storageState: S.direksi.state, viewport: { width, height: 800 } });
    const p = await ctx.newPage();
    p.on("pageerror", (e) => errors.push(`${W} ${e.message}`));
    p.on("console", (m) => m.type() === "error" && errors.push(`${W} ${m.text()}`));
    const lay = async (where) => {
      const l = await layout(p);
      expect(!l.overflow, `${W} ${where} tanpa gulir horizontal`, "gulir");
      expect(l.small.length === 0, `${W} ${where} tap target`, l.small.join(", "));
    };
    const heads = () => p.getByTestId("user-group-head").filter({ visible: true });

    // 4. Pengguna: kelompok, jumlah, urutan, menempel.
    await p.goto(BASE + "/pengguna");
    await heads().first().waitFor({ timeout: 10000 });
    const names = await heads().allTextContents();
    const norm = names.map((t) => t.replace(/\s+/g, " ").trim());
    expect(norm.some((t) => /^UJI O5 Keuangan 10 anggota$/.test(t)), `${W} kepala Keuangan dengan jumlah`, norm.join(" | "));
    expect(/^Tanpa divisi \d+ anggota$/.test(norm.at(-1)), `${W} Tanpa divisi paling akhir`, norm.at(-1));
    expect(width === 1280 ? await p.locator("table").isVisible() : !(await p.locator("table").isVisible()), `${W} tabel di layar lebar, kartu di ponsel`, "salah");
    const count = heads().first().locator("span").last();
    const c = await contrastOf(count);
    expect(c >= 4.5, `${W} kontras jumlah anggota`, c.toFixed(2));
    if (width === 1280) console.log(`kontras jumlah anggota: ${c.toFixed(2)}:1`);
    await lay("Pengguna");

    // Gulir sampai baris ke-6 kelompok Gudang di atas layar: kepala kelompoknya harus tetap di top 0.
    const gudang = p.locator("[data-group]", { has: p.getByText("UJI O5 Gudang", { exact: true }) }).filter({ visible: true });
    await gudang.locator("li, tr").nth(6).evaluate((el) => el.scrollIntoView({ block: "start" }));
    await p.waitForTimeout(150);
    const top = await gudang.getByTestId("user-group-head").evaluate((el) => el.getBoundingClientRect().top);
    const scrolled = await p.evaluate(() => window.scrollY);
    expect(scrolled > 0 && Math.abs(top) < 2, `${W} kepala kelompok menempel`, `kepala ${top}, scrollY ${scrolled}`);
    await p.evaluate(() => window.scrollTo(0, 0));

    await p.locator("#user-search").fill("uji.o5.1");
    await p.waitForTimeout(200);
    const found = await p.locator('[data-group]').filter({ visible: true }).locator("li, tr").filter({ hasText: "uji.o5.1" }).count();
    expect(found === 10, `${W} cari username`, `${found} baris, mau 10 (uji.o5.10 sampai 19)`);
    await p.locator("#user-search").fill("");
    if (width < 768) await p.getByRole("button", { name: /^Filter/ }).click();
    await p.locator("#filter-role").selectOption("staff");
    await p.waitForTimeout(200);
    const keu = (await heads().allTextContents()).map((t) => t.replace(/\s+/g, " ").trim()).find((t) => t.startsWith("UJI O5 Keuangan"));
    expect(keu === "UJI O5 Keuangan 8 dari 10 anggota", `${W} filter peran memotong jumlah`, keu);
    await p.locator("#filter-role").selectOption("");
    await lay("Pengguna difilter");

    // 5. Form: akun layanan tanpa divisi; pilihan Direksi untuk Direksi.
    const menu = async (name) => {
      await p.getByRole("button", { name: `Aksi untuk ${name}`, exact: true }).filter({ visible: true }).first().click();
      // Menu yang baru ditutup bisa masih memudar di belakang dialog, jadi yang dihitung pemicu yang terbuka.
      const open = await p.locator('[aria-haspopup="menu"][aria-expanded="true"]').count();
      expect(open === 1, `${W} satu menu baris terbuka (${name})`, `${open} menu`);
      await p.locator('[aria-expanded="true"] + [role="menu"], [aria-expanded="true"] ~ [role="menu"]').getByRole("menuitem", { name: "Ubah" }).click();
      await p.getByRole("dialog", { name: "Ubah pengguna" }).waitFor({ timeout: 5000 });
    };
    await menu(service.name);
    const dlg = p.getByRole("dialog", { name: "Ubah pengguna" });
    expect((await dlg.getByRole("group", { name: "Divisi" }).count()) === 0, `${W} akun layanan tanpa pilihan divisi`, "tampil");
    // Revisi 73 (keputusan c10): akun layanan dikunci di Commerce.
    expect(await dlg.getByText("Akun AI tercatat di Commerce.").isVisible(), `${W} keterangan akun layanan`, "tidak tampil");
    expect((await dlg.getByRole("radio").count()) === 1, `${W} peran akun layanan hanya Manajer`, `${await dlg.getByRole("radio").count()} pilihan`);
    await lay("form akun layanan");
    await p.keyboard.press("Escape");
    await menu(stafP.name);
    expect((await dlg.getByRole("radio", { name: "Direksi" }).count()) === 1, `${W} pilihan Direksi untuk Direksi`, "tidak ada");
    await p.keyboard.press("Escape");

    // 6. Divisi berisi akun aktif: alasan, tanpa tombol Nonaktifkan.
    await p.goto(BASE + "/pengaturan");
    await p.getByRole("button", { name: "Aksi untuk divisi UJI O5 Keuangan" }).click();
    await p.getByRole("menuitem", { name: "Nonaktifkan" }).click();
    const dd = p.getByRole("dialog", { name: /Nonaktifkan divisi UJI O5 Keuangan/ });
    await dd.waitFor({ timeout: 5000 });
    // Tunggu animasi masuk dialog (skala) selesai sebelum mengukur tombol.
    await p.waitForTimeout(400);
    expect(/masih punya 9 akun aktif/.test(await dd.getByTestId("division-blocked").textContent()), `${W} alasan divisi tidak bisa dinonaktifkan`, "tidak tampil");
    expect((await dd.getByRole("button", { name: "Nonaktifkan" }).count()) === 0, `${W} tanpa tombol Nonaktifkan`, "tampil");
    expect(await dd.getByRole("link", { name: "Buka halaman Pengguna" }).isVisible(), `${W} tautan ke Pengguna`, "tidak tampil");
    await lay("dialog divisi");
    await p.keyboard.press("Escape");

    // 7. Audit log: filter divisi.
    await p.goto(BASE + "/audit-log");
    if (width < 768) await p.getByRole("button", { name: /^Filter/ }).click();
    await p.locator("#audit-division").selectOption("none");
    await p.waitForLoadState("networkidle");
    await p.waitForTimeout(300);
    const rows = await p.locator(width >= 1024 ? "tbody tr" : "main ul > li").count();
    expect(rows > 0, `${W} audit tanpa divisi berisi catatan`, `${rows}`);
    await lay("Audit log");
    await ctx.close();
  }

  // 8. Manajer mencentang akses Timeline Staf divisi lain lewat form (jawaban 7).
  const ctx = await browser.newContext({ storageState: S.manajer.state, viewport: { width: 1280, height: 800 } });
  const p = await ctx.newPage();
  await p.goto(BASE + "/pengguna");
  await p.locator("#user-search").fill(stafP.username);
  await p.getByRole("button", { name: `Aksi untuk ${stafP.name}` }).filter({ visible: true }).click();
  await p.getByRole("menuitem", { name: "Ubah" }).filter({ visible: true }).click();
  const dlg = p.getByRole("dialog", { name: "Ubah pengguna" });
  expect((await dlg.getByRole("radio", { name: "Direksi" }).count()) === 0, "Manajer tanpa pilihan Direksi", "tampil");
  await dlg.getByLabel(/Kelola Timeline/).check();
  await p.getByRole("button", { name: "Simpan perubahan" }).click();
  await dlg.waitFor({ state: "hidden", timeout: 5000 });
  const saved = (await A.direksi.call("GET", "/users")).body.users.find((u) => u.id === stafP.id);
  expect(saved.can_manage_timeline, "form Manajer menyimpan akses Staf divisi lain", "tidak tersimpan");
  await ctx.close();

  expect(errors.length === 0, "galat halaman", errors.join(" | ").slice(0, 300));
} finally {
  for (const f of restore) await f();
  for (const f of fails) console.log("GAGAL", f);
  for (const a of Object.values(A)) await a.ctx.close();
  await browser.close();
}

console.log(`pemeriksaan: ${checks}, gagal: ${fails.length}, login sungguhan: ${realLogins}`);
process.exit(fails.length ? 1 : 0);
