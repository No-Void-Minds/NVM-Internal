// Uji revisi 66 (hapus data nonaktif) lewat API dan browser di 1280 dan 360 px.
// - API: akun, divisi, dan label aktif tidak bisa dihapus (400); konfirmasi salah 400; konfirmasi benar 204 (username
//   tanpa membedakan huruf besar); hapus kedua 404; yang dihapus hilang dari daftar; username tidak bisa dipakai
//   lagi, nama divisi dan label boleh; divisi yang dihapus ikut menghapus labelnya; label task lama tampil
//   "(dihapus)"; audit log mencatat ketiganya dan nama akun bertanda "(dihapus)".
// - Browser: menu Hapus hanya untuk yang nonaktif, tombol dialog mati sampai ketikan cocok, pemberitahuan sesudah
//   hapus, baris hilang, tanpa gulir horizontal dan tap target 44 px.
//
// Prasyarat: DB dev versi 37 dan backend yang sudah di-restart. Data uji dibuat sendiri dengan awalan "UJI R66" dan
// "uji.r66." lalu dihapus lewat fitur ini juga. Penolakan akun layanan (403) diuji di Go (TestHapusAkun).
//
// Cara menjalankan (dari scripts/e2e):
//   E2E_BASE=http://localhost:5175 node uji-r66.mjs
import { chromium } from "playwright-core";
import { api, layout, realLogins, session } from "./sesi.mjs";

const BASE = process.env.E2E_BASE || "http://localhost:5173";
const browser = await chromium.launch({ channel: "msedge", headless: true });
let checks = 0;
const fails = [];
const expect = (ok, where, msg) => {
  checks++;
  if (!ok) fails.push(`${where}: ${msg}`);
};
const text = (r) => JSON.stringify(r.body);
const stamp = Date.now() % 1000000;

const S = {};
for (const r of ["direksi", "manajer"]) S[r] = await session(browser, BASE, r);
const A = {};
for (const r of Object.keys(S)) A[r] = await api(browser, BASE, S[r].state);
const errors = [];

const newDivision = async (name) => {
  const r = await A.direksi.call("POST", "/divisions", { name });
  expect(r.status === 201, `buat divisi ${name}`, `${r.status} ${text(r)}`);
  return r.body?.id;
};
const newUser = async (username, division_id) => {
  const r = await A.direksi.call("POST", "/users", {
    name: `Uji R66 ${username.split(".").pop()}`,
    username,
    role: "staff",
    division_id,
    password: "rahasia-uji-66",
    can_manage_timeline: false,
    can_manage_notes: false,
  });
  expect(r.status === 201, `buat akun ${username}`, `${r.status} ${text(r)}`);
  return r.body?.id;
};
const newLabel = async (who, name, division_id) => {
  const r = await A[who].call("POST", "/labels", { name, color: "#E6E1D7", division_id });
  expect(r.status === 201, `buat label ${name}`, `${r.status} ${text(r)}`);
  return r.body?.id;
};

try {
  const mgr = (await A.manajer.call("GET", "/auth/me")).body.user;

  // 1. Akun: aktif ditolak, konfirmasi salah ditolak, username huruf besar diterima, lalu 404 dan hilang.
  const divName = `UJI R66 Divisi ${stamp}`;
  const div = await newDivision(divName);
  const uname = `uji.r66.${stamp}`;
  const uid = await newUser(uname, div);
  const divLabel = await newLabel("direksi", `Uji R66 label divisi ${stamp}`, div);

  let r = await A.direksi.call("POST", `/users/${uid}/delete`, { confirm: uname });
  expect(r.status === 400 && /Nonaktifkan akun ini dulu/.test(text(r)), "hapus akun aktif ditolak", `${r.status} ${text(r)}`);
  await A.direksi.call("POST", `/users/${uid}/deactivate`);
  r = await A.direksi.call("POST", `/users/${uid}/delete`, { confirm: "salah" });
  expect(r.status === 400 && /Ketik username/.test(text(r)), "konfirmasi akun salah", `${r.status} ${text(r)}`);
  r = await A.direksi.call("POST", `/users/${uid}/delete`, { confirm: ` ${uname.toUpperCase()} ` });
  expect(r.status === 204, "hapus akun", `${r.status} ${text(r)}`);
  r = await A.direksi.call("POST", `/users/${uid}/delete`, { confirm: uname });
  expect(r.status === 404, "hapus akun kedua 404", `${r.status}`);
  expect(!(await A.direksi.call("GET", "/users")).body.users.some((u) => u.id === uid), "akun hilang dari Pengguna", "masih ada");
  r = await A.direksi.call("POST", "/users", { name: "Uji R66 ulang", username: uname, role: "staff", division_id: div, password: "rahasia-uji-66" });
  expect(r.status >= 400 && r.status < 500, "username akun terhapus tidak bisa dipakai lagi", `${r.status} ${text(r)}`);

  // 2. Divisi: akun yang sudah dihapus tidak menghalangi; labelnya ikut terhapus; namanya boleh dipakai lagi.
  r = await A.direksi.call("POST", `/divisions/${div}/delete`, { confirm: divName });
  expect(r.status === 400, "hapus divisi aktif ditolak", `${r.status} ${text(r)}`);
  await A.direksi.call("POST", `/divisions/${div}/deactivate`);
  r = await A.direksi.call("POST", `/divisions/${div}/delete`, { confirm: divName.toLowerCase() });
  expect(r.status === 400, "konfirmasi divisi membedakan huruf", `${r.status} ${text(r)}`);
  r = await A.direksi.call("POST", `/divisions/${div}/delete`, { confirm: divName });
  expect(r.status === 204, "hapus divisi", `${r.status} ${text(r)}`);
  r = await A.direksi.call("POST", `/divisions/${div}/delete`, { confirm: divName });
  expect(r.status === 404, "hapus divisi kedua 404", `${r.status}`);
  const gone = (await A.direksi.call("GET", "/divisions")).body.divisions.find((d) => d.id === div);
  expect(gone?.deleted === true && /\(dihapus\)$/.test(gone.name) && !gone.can_delete, "divisi bertanda deleted", JSON.stringify(gone));
  expect(!(await A.direksi.call("GET", "/labels")).body.labels.some((l) => l.id === divLabel), "label divisi ikut terhapus", "masih ada");
  const again = await newDivision(divName);
  await A.direksi.call("POST", `/divisions/${again}/deactivate`);
  r = await A.direksi.call("POST", `/divisions/${again}/delete`, { confirm: divName });
  expect(r.status === 204, "hapus divisi bernama sama", `${r.status} ${text(r)}`);

  // 3. Label oleh Manajer: task lama tetap menampilkannya dengan tanda (dihapus).
  const labName = `Uji R66 label ${stamp}`;
  const lab = await newLabel("manajer", labName, mgr.division_id);
  r = await A.manajer.call("POST", "/tasks", { title: `E2E r66 label ${stamp}`, urgency: "medium", pic_ids: [mgr.id], label_ids: [lab] });
  expect(r.status === 201, "buat task berlabel", `${r.status} ${text(r)}`);
  const taskId = r.body?.id;
  r = await A.manajer.call("POST", `/labels/${lab}/delete`, { confirm: labName });
  expect(r.status === 400, "hapus label aktif ditolak", `${r.status} ${text(r)}`);
  await A.manajer.call("POST", `/labels/${lab}/deactivate`);
  r = await A.manajer.call("POST", `/labels/${lab}/delete`, { confirm: labName });
  expect(r.status === 204, "hapus label", `${r.status} ${text(r)}`);
  expect(!(await A.manajer.call("GET", "/labels")).body.labels.some((l) => l.id === lab), "label hilang dari daftar", "masih ada");
  r = await A.manajer.call("GET", `/tasks/${taskId}`);
  const tl = (r.body?.task ?? r.body)?.labels?.find((l) => l.id === lab);
  expect(tl?.deleted === true && tl.name === `${labName} (dihapus)`, "label task lama bertanda (dihapus)", JSON.stringify(tl));
  const lab2 = await newLabel("manajer", labName, mgr.division_id);
  await A.manajer.call("POST", `/labels/${lab2}/deactivate`);
  await A.manajer.call("POST", `/labels/${lab2}/delete`, { confirm: labName });

  // 4. Audit log.
  const audit = (await A.direksi.call("GET", "/audit-logs")).body.entries;
  const ud = audit.find((e) => e.action === "user_deleted" && e.target?.id === String(uid));
  expect(ud && /\(dihapus\)$/.test(ud.target.name ?? ""), "audit hapus akun dengan nama (dihapus)", JSON.stringify(ud?.target));
  expect(audit.some((e) => e.action === "division_deleted" && e.target?.id === String(div)), "audit hapus divisi", "tidak ada");
  expect(audit.some((e) => e.action === "label_deleted" && e.target?.id === String(divLabel)), "audit label ikut divisi", "tidak ada");

  // 5. Browser.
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
    const menuItems = async (trigger) => {
      await p.getByRole("button", { name: trigger, exact: true }).filter({ visible: true }).first().click();
      const menu = p.locator('[aria-expanded="true"] ~ [role="menu"]').filter({ visible: true });
      return (await menu.getByRole("menuitem").allTextContents()).map((t) => t.trim());
    };
    // Dialog: tombol mati sampai ketikan cocok, lalu hapus dan tunggu dialog tertutup.
    const confirmDelete = async (noun, name, typed) => {
      const dlg = p.getByRole("dialog", { name: `Hapus ${noun} ${name}?` });
      await dlg.waitFor({ timeout: 5000 });
      await p.waitForTimeout(400);
      const btn = dlg.getByRole("button", { name: `Hapus ${noun}`, exact: true });
      expect(await btn.isDisabled(), `${W} tombol hapus ${noun} mati di awal`, "aktif");
      await dlg.getByRole("textbox").fill("bukan itu");
      expect(await btn.isDisabled(), `${W} tombol hapus ${noun} mati untuk ketikan salah`, "aktif");
      await dlg.getByRole("textbox").fill(typed);
      expect(await btn.isEnabled(), `${W} tombol hapus ${noun} aktif saat cocok`, "mati");
      await lay(`dialog hapus ${noun}`);
      await btn.click();
      await dlg.waitFor({ state: "hidden", timeout: 5000 });
    };

    // Akun: menu Hapus hanya untuk yang nonaktif.
    const u = `uji.r66.${stamp}.${width}`;
    const id = await newUser(u, mgr.division_id);
    const uName = `Uji R66 ${width}`;
    await A.direksi.call("POST", `/users/${id}/deactivate`);
    await p.goto(BASE + "/pengguna");
    await p.locator("#user-search").fill(mgr.username);
    await p.waitForTimeout(200);
    const activeItems = await menuItems(`Aksi untuk ${mgr.name}`);
    expect(!activeItems.includes("Hapus akun"), `${W} akun aktif tanpa Hapus`, activeItems.join(", "));
    await p.keyboard.press("Escape");
    await p.locator("#user-search").fill(u);
    await p.waitForTimeout(200);
    const items = await menuItems(`Aksi untuk ${uName}`);
    expect(items.includes("Hapus akun"), `${W} akun nonaktif punya Hapus`, items.join(", "));
    await p.getByRole("menuitem", { name: "Hapus akun" }).filter({ visible: true }).click();
    await confirmDelete("akun", uName, u.toUpperCase());
    expect(await p.getByText(`Akun ${uName} dihapus.`).isVisible(), `${W} pemberitahuan hapus akun`, "tidak tampil");
    const rows = await p.locator("[data-group]").filter({ visible: true }).locator("li, tr").filter({ hasText: u }).count();
    expect(rows === 0, `${W} baris akun hilang`, `${rows} baris`);
    await lay("Pengguna sesudah hapus");

    // Divisi dan label di Pengaturan.
    const dName = `UJI R66 ${width} ${stamp}`;
    const d = await newDivision(dName);
    await A.direksi.call("POST", `/divisions/${d}/deactivate`);
    const lName = `Uji R66 ${width} ${stamp}`;
    const l = await newLabel("direksi", lName, null);
    await A.direksi.call("POST", `/labels/${l}/deactivate`);
    await p.goto(BASE + "/pengaturan");
    const dItems = await menuItems(`Aksi untuk divisi ${dName}`);
    expect(dItems.includes("Hapus divisi"), `${W} divisi nonaktif punya Hapus`, dItems.join(", "));
    await p.getByRole("menuitem", { name: "Hapus divisi" }).filter({ visible: true }).click();
    await confirmDelete("divisi", dName, dName);
    expect(await p.getByText(`Divisi ${dName} dihapus beserta labelnya.`).isVisible(), `${W} pemberitahuan hapus divisi`, "tidak tampil");
    expect((await p.getByRole("button", { name: `Aksi untuk divisi ${dName}` }).count()) === 0, `${W} baris divisi hilang`, "masih ada");
    const lItems = await menuItems(`Aksi untuk label ${lName}`);
    expect(lItems.includes("Hapus label"), `${W} label nonaktif punya Hapus`, lItems.join(", "));
    await p.getByRole("menuitem", { name: "Hapus label" }).filter({ visible: true }).click();
    await confirmDelete("label", lName, lName);
    expect(await p.getByText(`Label ${lName} dihapus.`).isVisible(), `${W} pemberitahuan hapus label`, "tidak tampil");
    await lay("Pengaturan sesudah hapus");

    // Audit log menampilkan kalimat hapus dengan nama bertanda.
    await p.goto(BASE + "/audit-log");
    // Tabel (layar lebar) dan kartu (ponsel) sama-sama ada di DOM; yang dicek yang terlihat.
    const said = p.getByText(`Menghapus akun ${uName} (dihapus)`).filter({ visible: true }).first();
    await said.waitFor({ timeout: 10000 }).catch(() => {});
    expect(await said.isVisible(), `${W} audit log kalimat hapus akun`, "tidak tampil");
    await lay("Audit log");
    await ctx.close();
  }

  expect(errors.length === 0, "galat halaman", errors.join(" | ").slice(0, 300));
} finally {
  for (const f of fails) console.log("GAGAL", f);
  for (const a of Object.values(A)) await a.ctx.close();
  await browser.close();
}

console.log(`pemeriksaan: ${checks}, gagal: ${fails.length}, login sungguhan: ${realLogins}`);
process.exit(fails.length ? 1 : 0);
