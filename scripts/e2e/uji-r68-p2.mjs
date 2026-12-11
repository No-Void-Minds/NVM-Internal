// Uji revisi 68 P2 (permintaan akses lihat) lewat API dan browser di 1280 dan 360 px.
// - Staf Marketing membuka papan divisi uji: keadaan terkunci, pilihan "(perlu izin)" di filter, popup Minta akses,
//   kirim permintaan 1 hari.
// - Manajer divisi uji menyetujui dari lonceng; papan Staf yang masih terbuka berganti ke isi papan beserta banner
//   "Kamu melihat" lewat access_changed tanpa dimuat ulang tangan.
// - Manajer mencabut dari halaman Akses (tab Ke timku, dialog konfirmasi); papan Staf kembali terkunci.
// - Tolak dengan alasan dari lonceng; alasan tampil di lonceng Staf. Batal dari popup.
// - Aktivitas dan Timeline: "Semua divisi" tidak tampil untuk Staf.
// - 360 px: halaman Akses baris ringkas, lembar detail; tanpa gulir horizontal, tap target 44 px.
//
// Prasyarat: DB dev versi 39 (000038 dan 000039 revisi 68) dan server uji yang menjalankan kode ini. Data uji dibuat sendiri (divisi "UJI R68 P2" dan
// akun "uji.r68m.*" dengan kata sandi acak) lalu dihapus lewat fitur revisi 66. Permintaan Staf ke divisi uji ikut
// gugur bersama divisinya.
//
// Cara menjalankan (dari scripts/e2e):
//   E2E_BASE=http://localhost:5175 node uji-r68-p2.mjs
import crypto from "node:crypto";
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
const errors = [];

const S = {};
for (const r of ["direksi", "staf"]) S[r] = await session(browser, BASE, r);
const A = {};
for (const r of Object.keys(S)) A[r] = await api(browser, BASE, S[r].state);

async function page(state, width) {
  const ctx = await browser.newContext({ storageState: state, viewport: { width, height: width < 768 ? 780 : 900 } });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(String(e)));
  return { ctx, p };
}

async function checkLayout(p, where) {
  const l = await layout(p);
  expect(!l.overflow, `${where}: tanpa gulir horizontal`, "meluap");
  expect(l.small.length === 0, `${where}: tap target 44 px`, l.small.join(", "));
}

let divId = 0;
let mgrId = 0;
let mgrCtx = null;
const mgrName = `uji.r68m.${stamp}`;
const cleanup = [];

try {
  const r0 = await A.staf.call("GET", "/akses");
  if (r0.status !== 200) {
    console.error(`GET /akses ${r0.status}: DB dev belum versi 39 atau server uji menjalankan kode lama.`);
    process.exit(2);
  }

  // Divisi uji dengan satu Manajer yang login lewat kata sandi acak, lalu menggantinya (akun baru wajib ganti).
  const divName = `UJI R68 P2 ${stamp}`;
  let r = await A.direksi.call("POST", "/divisions", { name: divName });
  expect(r.status === 201, "buat divisi uji", `${r.status} ${text(r)}`);
  divId = r.body.id;
  await A.direksi.call("POST", `/divisions/${divId}/activate`);
  const temp = crypto.randomBytes(12).toString("base64url");
  r = await A.direksi.call("POST", "/users", {
    name: `Manajer R68 ${stamp}`,
    username: mgrName,
    role: "manager",
    division_id: divId,
    password: temp,
    can_manage_timeline: false,
    can_manage_notes: false,
  });
  expect(r.status === 201, "buat Manajer uji", `${r.status} ${text(r)}`);
  mgrId = r.body.id;
  mgrCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  r = { status: (await mgrCtx.request.post(BASE + "/api/auth/login", { headers: { Origin: BASE }, data: { username: mgrName, password: temp } })).status() };
  expect(r.status === 200, "login Manajer uji", `${r.status}`);
  const res = await mgrCtx.request.post(BASE + "/api/auth/change-password", {
    headers: { Origin: BASE },
    data: { current_password: temp, new_password: crypto.randomBytes(15).toString("base64url") },
  });
  expect(res.status() < 300, "ganti kata sandi Manajer uji", `${res.status()}`);
  const mgrApi = async (method, url, data) => {
    const x = await mgrCtx.request.fetch(BASE + "/api" + url, { method, headers: { Origin: BASE, "Content-Type": "application/json" }, data: data === undefined ? undefined : JSON.stringify(data) });
    let body = null;
    try {
      body = await x.json();
    } catch {
      // 204.
    }
    return { status: x.status(), body };
  };

  // 1. API: Staf ke divisi uji ditolak dengan no_access berisi divisinya.
  r = await A.staf.call("GET", `/board?division=${divId}`);
  expect(r.status === 403 && r.body?.error?.code === "no_access" && r.body?.error?.division?.id === divId, "papan divisi lain 403 no_access", `${r.status} ${text(r)}`);
  r = await A.staf.call("GET", `/akses/divisions/${divId}`);
  expect(r.status === 200 && r.body.approvers.length === 1 && !r.body.fallback, "target akses: satu Manajer", text(r));

  // 2. Browser Staf 1280: terkunci, filter bertanda, popup, kirim 1 hari.
  const st = await page(S.staf.state, 1280);
  await st.p.goto(`${BASE}/task?division=${divId}`);
  const locked = st.p.getByText("Kamu belum punya akses melihat Task");
  await locked.waitFor({ timeout: 15000 });
  expect(await locked.isVisible(), "papan terkunci", "tidak tampil");
  const opt = await st.p.locator("#filter-division option", { hasText: divName }).textContent();
  expect(/\(perlu izin\)/.test(opt ?? ""), "pilihan filter bertanda perlu izin", opt);
  await checkLayout(st.p, "papan terkunci 1280");
  await st.p.getByRole("button", { name: "Minta akses" }).click();
  const dlg = st.p.getByRole("dialog");
  await dlg.getByText("Lama akses").waitFor();
  expect(await dlg.getByRole("checkbox", { name: /^Task/ }).isChecked(), "jenis halaman ini tercentang", "tidak");
  await dlg.getByText("1 hari", { exact: true }).click();
  expect(await dlg.getByText(/Berlaku sampai .*23\.59 WIB/).isVisible(), "ringkasan berlaku sampai", "tidak tampil");
  await dlg.getByRole("button", { name: "Kirim permintaan" }).click();
  await dlg.getByText(/Permintaan terkirim/).waitFor({ timeout: 10000 });
  await dlg.getByRole("button", { name: "Tutup", exact: true }).last().click();

  // 3. Manajer uji menyetujui dari lonceng.
  const mp = await mgrCtx.newPage();
  mp.on("pageerror", (e) => errors.push(String(e)));
  await mp.goto(`${BASE}/task`);
  await mp.getByTestId("notif-bell").click();
  const item = mp.getByTestId("notif-item").filter({ hasText: `Akses Task ${divName}` }).first();
  await item.waitFor({ timeout: 10000 });
  expect(/minta melihat Task timmu sampai/.test((await item.textContent()) ?? ""), "teks lonceng permintaan", await item.textContent());
  await item.getByRole("button", { name: "Setujui" }).click();
  await item.getByText("Sudah disetujui.").waitFor({ timeout: 10000 });

  // 4. Papan Staf yang terbuka berganti sendiri: banner tampil, keadaan terkunci hilang.
  const banner = st.p.getByText(`Kamu melihat Task ${divName} sampai`);
  await banner.waitFor({ timeout: 15000 }).catch(() => {});
  expect(await banner.isVisible(), "access_changed membuka papan tanpa muat ulang", "banner tidak tampil");
  expect(!(await locked.isVisible()), "keadaan terkunci hilang", "masih tampil");
  r = await A.staf.call("GET", `/board?division=${divId}`);
  expect(r.status === 200, "API papan divisi uji 200 sesudah disetujui", `${r.status}`);
  r = await A.staf.call("GET", `/archive?division=${divId}`);
  expect(r.status === 403, "Arsip tetap 403 (izin per jenis)", `${r.status}`);

  // 5. Manajer mencabut dari halaman Akses.
  await mp.goto(`${BASE}/akses`);
  await mp.getByRole("button", { name: /Ke timku/ }).click();
  const row = mp.getByTestId("akses-row").filter({ hasText: S.staf.user.name }).first();
  await row.getByRole("button", { name: "Cabut" }).click();
  await mp.getByRole("dialog", { name: "Cabut akses?" }).getByRole("button", { name: "Cabut akses" }).click();
  await mp.getByText(/dicabut\./).first().waitFor({ timeout: 10000 });
  await checkLayout(mp, "halaman Akses Manajer 1280");
  await locked.waitFor({ timeout: 15000 }).catch(() => {});
  expect(await locked.isVisible(), "papan Staf kembali terkunci sesudah dicabut", "tidak");
  r = await A.staf.call("GET", `/board?division=${divId}`);
  expect(r.status === 403, "API papan 403 sesudah dicabut", `${r.status}`);

  // 6. Tolak dengan alasan dari lonceng; Staf melihat alasannya.
  r = await A.staf.call("POST", "/akses/requests", { division_id: divId, kinds: ["arsip"], until: new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10), note: "" });
  expect(r.status === 201 || r.status === 200, "minta Arsip lewat API", `${r.status} ${text(r)}`);
  await mp.goto(`${BASE}/task`);
  await mp.getByTestId("notif-bell").click();
  const item2 = mp.getByTestId("notif-item").filter({ hasText: `Akses Arsip ${divName}` }).first();
  await item2.getByRole("button", { name: "Tolak" }).click();
  await mp.getByRole("dialog", { name: "Tolak permintaan" }).locator("textarea").fill("Belum perlu untuk minggu ini.");
  await mp.getByRole("dialog", { name: "Tolak permintaan" }).getByRole("button", { name: "Tolak permintaan" }).click();
  await item2.getByText("Sudah ditolak.").waitFor({ timeout: 10000 }).catch(() => {});
  expect(await item2.getByText("Sudah ditolak.").isVisible(), "lonceng Manajer: sudah ditolak", "tidak");
  await st.p.reload();
  await st.p.getByTestId("notif-bell").click();
  const rej = st.p.getByTestId("notif-item").filter({ hasText: `Akses Arsip ${divName}` }).first();
  await rej.waitFor({ timeout: 10000 });
  expect(/Alasan penolakan: Belum perlu untuk minggu ini\./.test((await rej.textContent()) ?? ""), "alasan tolak di lonceng Staf", await rej.textContent());

  // 7. Popup: permintaan menunggu bisa dibatalkan.
  await st.p.keyboard.press("Escape");
  r = await A.staf.call("POST", "/akses/requests", { division_id: divId, kinds: ["task"], until: new Date(Date.now() + 864e5).toISOString().slice(0, 10), note: "uji batal" });
  await st.p.goto(`${BASE}/task?division=${divId}`);
  await st.p.getByRole("button", { name: "Minta akses" }).click();
  await st.p.getByRole("dialog").getByRole("button", { name: "Batalkan permintaan" }).click();
  await st.p.getByRole("dialog").getByRole("checkbox", { name: /^Task/ }).waitFor();
  expect(await st.p.getByRole("dialog").getByRole("checkbox", { name: /^Task$/ }).isEnabled(), "sesudah batal, Task bisa diminta lagi", "masih mati");
  await st.p.getByRole("dialog").getByRole("button", { name: "Batal" }).click();

  // 8. Aktivitas dan Timeline: tanpa "Semua divisi" untuk Staf, divisi lain bertanda.
  await st.p.goto(`${BASE}/aktivitas`);
  await st.p.locator("#aktivitas-divisi").waitFor();
  expect((await st.p.locator("#aktivitas-divisi option", { hasText: "Semua divisi" }).count()) === 0, "Aktivitas tanpa Semua divisi", "ada");
  await st.p.goto(`${BASE}/timeline`);
  await st.p.locator("#timeline-divisi").waitFor({ state: "attached" });
  expect((await st.p.locator("#timeline-divisi option", { hasText: "Semua divisi" }).count()) === 0, "Timeline tanpa Semua divisi", "ada");
  expect(/\(perlu izin\)/.test((await st.p.locator("#timeline-divisi option", { hasText: divName }).textContent()) ?? ""), "Timeline: divisi uji perlu izin", "tidak bertanda");
  await st.ctx.close();

  // 9. Ponsel 360: halaman Akses Staf, baris ringkas, lembar detail.
  const ph = await page(S.staf.state, 360);
  await ph.p.goto(`${BASE}/akses`);
  const prow = ph.p.getByTestId("akses-row").filter({ hasText: divName }).first();
  await prow.waitFor({ timeout: 10000 });
  expect(!(await prow.getByRole("button", { name: "Batalkan" }).isVisible()), "ponsel: aksi tidak di baris", "tampil");
  await checkLayout(ph.p, "halaman Akses 360");
  await prow.locator("button").first().click();
  const sheet = ph.p.getByTestId("akses-detail");
  await sheet.waitFor();
  expect(await sheet.getByText("Berlaku sampai").isVisible(), "lembar detail terbuka", "tidak");
  await checkLayout(ph.p, "lembar detail 360");
  await ph.ctx.close();

  // 10. Pagar: Staf tidak bisa menyetujui permintaannya sendiri; Manajer uji tidak bisa memutus permintaan divisi lain.
  const lists = (await A.staf.call("GET", "/akses")).body;
  const any = lists.mine.find((x) => x.division.id === divId);
  r = await A.staf.call("POST", `/akses/requests/${any.id}/approve`);
  expect(r.status === 403 || r.status === 404, "Staf menyetujui sendiri ditolak", `${r.status}`);
  r = await mgrApi("GET", "/akses");
  expect(r.status === 200 && r.body.incoming.every((x) => x.division.id === divId), "Manajer uji hanya melihat permintaan ke timnya", text(r));
} catch (e) {
  fails.push(`galat: ${e?.stack ?? e}`);
} finally {
  // Bersih-bersih lewat fitur revisi 66: nonaktifkan lalu hapus akun dan divisi uji.
  if (mgrId) {
    await A.direksi.call("POST", `/users/${mgrId}/deactivate`);
    const d = await A.direksi.call("POST", `/users/${mgrId}/delete`, { confirm: mgrName });
    expect(d.status === 204, "hapus akun uji", `${d.status}`);
  }
  if (divId) {
    const list = (await A.direksi.call("GET", "/divisions")).body;
    const name = (Array.isArray(list) ? list : list?.divisions ?? []).find((x) => x.id === divId)?.name;
    await A.direksi.call("POST", `/divisions/${divId}/deactivate`);
    const d = await A.direksi.call("POST", `/divisions/${divId}/delete`, { confirm: name });
    expect(d.status === 204, "hapus divisi uji", `${d.status} ${text(d)}`);
  }
  await mgrCtx?.close();
  for (const a of Object.values(A)) await a.ctx.close();
  await browser.close();
}

expect(errors.length === 0, "tanpa galat halaman", errors.join(" | "));
console.log(`pemeriksaan: ${checks}, gagal: ${fails.length}, login sungguhan: ${realLogins}`);
for (const f of fails) console.log("GAGAL", f);
process.exit(fails.length ? 1 : 0);
