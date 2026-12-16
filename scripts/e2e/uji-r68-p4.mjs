// Uji revisi 68 P4 (PIC dari divisi lain) di browser 1280 dan 360 px, tema terang dan gelap.
// - Staf Marketing membuat task dengan PIC dari divisi uji: PIC menunggu, tidak melihat task, tidak mendapat pic_task.
//   Detail pembuat menampilkan "menunggu persetujuan <divisi>".
// - Manajer divisi uji mendapat borrow_request (judul task terbaca) dan menyetujui dari halaman Akses.
// - Sesudah disetujui: PIC melihat task, kartu di papannya pink dengan label "Dari tim Marketing" (kontras dihitung di
//   dua tema), Manajer melihat task hanya baca dan bisa menyembunyikannya lewat saklar "Dipinjam tim lain".
// - Ditolak: pembuat mendapat alasan, detail "Belum ada PIC. Pilih PIC baru.", task tidak bisa dimulai.
// - 360 px: halaman Akses Manajer dan papan PIC tanpa gulir horizontal, tap target 44 px.
// Regresi: uji13 createtask, subtaskform, centang, completed; uji-r58, uji-r62, uji-r64-n2.
//
// Prasyarat: DB dev versi 39 dan server uji yang menjalankan kode ini. Data uji (divisi "UJI R68 P4", akun
// "uji.r68p4.*", task-nya) dibuat sendiri lalu dihapus.
//
// Cara menjalankan (dari scripts/e2e):
//   E2E_BASE=http://localhost:5175 node uji-r68-p4.mjs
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
const text = (r) => JSON.stringify(r.body);
const stamp = Date.now() % 1000000;
const errors = [];

const S = {};
for (const r of ["admin", "staf"]) S[r] = await session(browser, BASE, r);
const A = {};
for (const r of Object.keys(S)) A[r] = await api(browser, BASE, S[r].state);

let divId = 0;
let divName = "";
const users = [];
const tasks = [];

// Akun uji dengan sandi acak: dibuat Admin (revisi 73; dulu Direksi), login, lalu ganti sandi supaya lolos gerbang password.
async function makeUser(role, label) {
  const username = `uji.r68p4.${label}.${stamp}`;
  const temp = crypto.randomBytes(12).toString("base64url");
  const r = await A.admin.call("POST", "/users", {
    name: `${role === "manager" ? "Manajer" : "Staf"} R68 P4 ${stamp}`,
    username,
    role,
    division_id: divId,
    password: temp,
    can_manage_timeline: false,
    can_manage_notes: false,
  });
  expect(r.status === 201, `buat ${label}`, `${r.status} ${text(r)}`);
  const ctx = await browser.newContext();
  const login = await ctx.request.post(BASE + "/api/auth/login", { headers: { Origin: BASE }, data: { username, password: temp } });
  // 429: pembatas login per IP (10 per 30 detik) dari putaran uji sebelumnya; tunggu lalu jalankan lagi.
  if (login.status() !== 200) throw new Error(`login ${label}: ${login.status()}`);
  const ch = await ctx.request.post(BASE + "/api/auth/change-password", {
    headers: { Origin: BASE },
    data: { current_password: temp, new_password: crypto.randomBytes(15).toString("base64url") },
  });
  expect(ch.status() < 300, `ganti sandi ${label}`, `${ch.status()}`);
  const u = { id: r.body.id, username, ctx };
  u.call = async (method, url, data) => {
    const x = await ctx.request.fetch(BASE + "/api" + url, {
      method,
      headers: { Origin: BASE, "Content-Type": "application/json" },
      data: data === undefined ? undefined : JSON.stringify(data),
    });
    let body = null;
    try {
      body = await x.json();
    } catch {
      // 204.
    }
    return { status: x.status(), body };
  };
  users.push(u);
  return u;
}

async function page(ctxOwner, width, theme) {
  const ctx = await browser.newContext({ storageState: await ctxOwner.storageState(), viewport: { width, height: 900 } });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(String(e)));
  if (theme) await p.addInitScript((t) => localStorage.setItem("nvm-tema", t), theme);
  return { ctx, p };
}

const notifs = async (who, kind, task) =>
  ((await who.call("GET", "/notifications?limit=50")).body?.items ?? []).filter((n) => n.kind === kind && n.task_id === task);

try {
  divName = `UJI R68 P4 ${stamp}`;
  let r = await A.admin.call("POST", "/divisions", { name: divName });
  expect(r.status === 201, "buat divisi uji", `${r.status} ${text(r)}`);
  divId = r.body.id;
  await A.admin.call("POST", `/divisions/${divId}/activate`);
  const mgr = await makeUser("manager", "mgr");
  const pic = await makeUser("staff", "pic");

  // 1. Task Marketing dengan PIC dari divisi uji: menunggu.
  const title = `R68 P4 pinjam ${stamp}`;
  r = await A.staf.call("POST", "/tasks", { title, urgency: "high", pic_ids: [pic.id] });
  expect(r.status === 201, "buat task dengan PIC divisi lain", `${r.status} ${text(r)}`);
  const id = r.body?.id;
  tasks.push(id);
  let d = await A.staf.call("GET", `/tasks/${id}`);
  expect(d.body?.task?.assignees?.length === 0 && d.body?.task?.borrows?.[0]?.division?.name === divName, "detail: PIC menunggu", text(d));
  expect((await pic.call("GET", `/tasks/${id}`)).status === 404, "PIC menunggu tidak melihat task", "terlihat");
  expect((await notifs(pic, "pic_task", id)).length === 0, "PIC menunggu tanpa pic_task", "ada");
  const req = await notifs(mgr, "borrow_request", id);
  expect(req.length === 1 && req[0].task_title === title && req[0].borrow?.can_decide, "Manajer: borrow_request berjudul", text({ body: req }));
  r = await A.admin.call("POST", `/tasks/${id}/move`, { to: "on_progress", version: d.body.task.version });
  expect(r.status === 400 && /Belum ada PIC aktif/.test(r.body?.error?.message ?? ""), "tanpa PIC aktif tidak bisa dimulai", `${r.status} ${text(r)}`);

  // Detail pembuat di browser.
  {
    const { ctx, p } = await page({ storageState: async () => S.staf.state }, 1280);
    await p.goto(`${BASE}/task/${id}`);
    const pend = p.getByTestId("borrow-pending").first();
    await pend.waitFor({ timeout: 10000 }).catch(() => {});
    expect((await pend.textContent())?.includes(`menunggu persetujuan ${divName}`), "detail pembuat: tanda menunggu", await pend.textContent().catch(() => "tidak ada"));
    await ctx.close();
  }

  // 2. Manajer menyetujui dari halaman Akses (1280).
  {
    const { ctx, p } = await page(mgr.ctx, 1280);
    await p.goto(`${BASE}/akses`);
    const row = p.getByTestId("borrow-row").filter({ hasText: title });
    await row.waitFor({ timeout: 10000 });
    await row.getByRole("button", { name: "Setujui" }).click();
    const ok = await row.getByText("Disetujui").waitFor({ timeout: 8000 }).then(() => true, () => false);
    expect(ok, "Akses: baris jadi Disetujui", "tidak");
    await ctx.close();
  }
  expect((await pic.call("GET", `/tasks/${id}`)).status === 200, "PIC disetujui melihat task", "tidak");
  expect((await notifs(pic, "pic_task", id)).length === 1, "PIC disetujui mendapat pic_task", "tidak");
  expect((await notifs(A.staf, "borrow_approved", id)).length === 1, "pembuat mendapat borrow_approved", "tidak");
  d = await mgr.call("GET", `/tasks/${id}`);
  expect(d.status === 200 && d.body?.task?.can?.move_to?.length === 0 && !d.body?.task?.can?.edit, "Manajer divisi PIC: hanya baca", text(d));

  // 3. Kartu pink di papan PIC, dua tema, dan 360 px.
  for (const theme of ["terang", "gelap"]) {
    const { ctx, p } = await page(pic.ctx, 1280, theme);
    await p.goto(`${BASE}/task?scope=all`);
    const card = p.locator("article[data-borrowed]").filter({ hasText: title });
    await card.waitFor({ timeout: 10000 }).catch(() => {});
    const label = card.getByTestId("borrowed-label");
    expect((await label.textContent().catch(() => ""))?.trim() === "Dari tim Marketing", `${theme}: label Dari tim`, await label.textContent().catch(() => "tidak ada"));
    const c = await contrastOf(label);
    expect(c >= 4.5, `${theme}: kontras label ${c.toFixed(2)}`, "di bawah 4,5");
    // Teks sr-only ikut nama tombol judul, jadi pembaca layar mendengar timnya.
    const name = await card.locator("h3 button").evaluate((b) => b.textContent.replace(/\s+/g, " ").trim());
    expect(name === `${title}, dari tim Marketing`, `${theme}: nama tombol kartu menyebut tim`, name);
    await ctx.close();
  }
  {
    const { ctx, p } = await page(pic.ctx, 360);
    await p.goto(`${BASE}/task?scope=all`);
    await p.locator("article[data-borrowed]").first().waitFor({ timeout: 10000 }).catch(() => {});
    const l = await layout(p);
    expect(!l.overflow, "360 papan PIC: tanpa gulir horizontal", "meluap");
    expect(l.small.length === 0, "360 papan PIC: tap target 44 px", l.small.join(", "));
    await ctx.close();
  }

  // 4. Manajer: kartu pinjaman di papan divisinya, saklar Dipinjam tim lain menyembunyikannya.
  {
    const { ctx, p } = await page(mgr.ctx, 1280);
    await p.goto(`${BASE}/task`);
    const card = p.locator("article[data-borrowed]").filter({ hasText: title });
    await card.waitFor({ timeout: 10000 }).catch(() => {});
    expect(await card.isVisible(), "Manajer: kartu pinjaman tampil", "tidak");
    await p.getByTestId("filter-borrowed").uncheck();
    await p.waitForURL(/borrowed=hide/);
    expect(!(await card.isVisible()), "saklar mati: kartu pinjaman tersembunyi", "masih tampil");
    await ctx.close();
  }

  // 5. Ditolak dengan alasan.
  const title2 = `R68 P4 tolak ${stamp}`;
  r = await A.staf.call("POST", "/tasks", { title: title2, urgency: "low", pic_ids: [pic.id] });
  const id2 = r.body?.id;
  tasks.push(id2);
  const bid = (await notifs(mgr, "borrow_request", id2))[0]?.borrow?.id;
  expect((await mgr.call("POST", `/akses/borrows/${bid}/reject`, { note: "" })).status === 400, "tolak tanpa alasan", "lolos");
  expect((await pic.call("POST", `/akses/borrows/${bid}/approve`)).status === 404, "bukan penyetuju", "lolos");
  r = await mgr.call("POST", `/akses/borrows/${bid}/reject`, { note: "Minggu ini penuh" });
  expect(r.status === 204, "tolak dengan alasan", `${r.status} ${text(r)}`);
  const rej = await notifs(A.staf, "borrow_rejected", id2);
  expect(rej[0]?.borrow?.reject_note === "Minggu ini penuh", "pembuat menerima alasan", text({ body: rej }));
  {
    const { ctx, p } = await page({ storageState: async () => S.staf.state }, 1280);
    await p.goto(`${BASE}/task/${id2}`);
    await p.getByText("Belum ada PIC. Pilih PIC baru.").waitFor({ timeout: 10000 }).catch(() => {});
    expect(await p.getByText("Belum ada PIC. Pilih PIC baru.").isVisible(), "detail: Belum ada PIC", "tidak tampil");
    await ctx.close();
  }

  // 6. 360 px: halaman Akses Manajer.
  {
    const { ctx, p } = await page(mgr.ctx, 360);
    await p.goto(`${BASE}/akses`);
    await p.getByRole("button", { name: /Ke timku/ }).click();
    await p.getByTestId("borrow-row").first().waitFor({ timeout: 10000 });
    const l = await layout(p);
    expect(!l.overflow, "360 Akses: tanpa gulir horizontal", "meluap");
    expect(l.small.length === 0, "360 Akses: tap target 44 px", l.small.join(", "));
    await ctx.close();
  }
} catch (e) {
  fails.push(`galat: ${e?.stack ?? e}`);
} finally {
  for (const id of tasks.filter(Boolean)) {
    const d = await A.staf.call("GET", `/tasks/${id}`);
    const del = await A.staf.call("DELETE", `/tasks/${id}?version=${d.body?.task?.version ?? 1}`);
    expect(del.status === 204, `hapus ${id}`, `${del.status} ${text(del)}`);
  }
  for (const u of users) {
    await A.admin.call("POST", `/users/${u.id}/deactivate`);
    const d = await A.admin.call("POST", `/users/${u.id}/delete`, { confirm: u.username });
    expect(d.status === 204, `hapus akun ${u.username}`, `${d.status}`);
    await u.ctx.close();
  }
  if (divId) {
    await A.admin.call("POST", `/divisions/${divId}/deactivate`);
    const d = await A.admin.call("POST", `/divisions/${divId}/delete`, { confirm: divName });
    expect(d.status === 204, "hapus divisi uji", `${d.status} ${text(d)}`);
  }
  for (const a of Object.values(A)) await a.ctx.close();
  await browser.close();
}

expect(errors.length === 0, "tanpa galat halaman", errors.join(" | "));
console.log(`pemeriksaan: ${checks}, gagal: ${fails.length}, login sungguhan: ${realLogins}`);
for (const f of fails) console.log("GAGAL", f);
process.exit(fails.length ? 1 : 0);
