// Uji revisi 68 P3 (realtime per izin) di browser 1280 dan 360 px.
// - Staf Marketing membuka papan "Semua divisi": task baru di divisi uji tidak memicu muat ulang papan, karena event
//   /tasks/ws tidak lagi dikirim ke yang tidak boleh melihatnya.
// - Sesudah izin Task disetujui, papan divisi uji yang terbuka menampilkan task baru tanpa dimuat ulang tangan.
// - Sesudah izin dicabut, task baru di divisi uji kembali tidak memicu muat ulang.
// - 360 px: papan divisi uji dengan banner izin tanpa gulir horizontal dan tap target 44 px.
// Regresi realtime lain: uji-r47, uji-kursor, uji-kunci, uji-restart.
//
// Prasyarat: DB dev versi 39 dan server uji yang menjalankan kode ini. Data uji (divisi "UJI R68 P3", akun
// "uji.r68p3.*", task di divisi itu) dibuat sendiri lalu dihapus.
//
// Cara menjalankan (dari scripts/e2e):
//   E2E_BASE=http://localhost:5175 node uji-r68-p3.mjs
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const S = {};
for (const r of ["direksi", "staf"]) S[r] = await session(browser, BASE, r);
const A = {};
for (const r of Object.keys(S)) A[r] = await api(browser, BASE, S[r].state);

let divId = 0;
let mgrId = 0;
let mgrCtx = null;
const mgrName = `uji.r68p3.${stamp}`;
const tasks = [];

async function mgr(method, url, data) {
  const x = await mgrCtx.request.fetch(BASE + "/api" + url, {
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
}

async function newTask(title) {
  const r = await mgr("POST", "/tasks", { title, urgency: "high", pic_ids: [mgrId] });
  expect(r.status === 201 || r.status === 200, `buat task ${title}`, `${r.status} ${text(r)}`);
  tasks.push(r.body?.id);
  return r.body?.id;
}

// Hitung permintaan GET /api/board halaman itu selama ms milidetik.
async function boardLoads(p, ms) {
  let n = 0;
  const on = (req) => {
    if (req.url().includes("/api/board")) n++;
  };
  p.on("request", on);
  await sleep(ms);
  p.off("request", on);
  return n;
}

try {
  const divName = `UJI R68 P3 ${stamp}`;
  let r = await A.direksi.call("POST", "/divisions", { name: divName });
  expect(r.status === 201, "buat divisi uji", `${r.status} ${text(r)}`);
  divId = r.body.id;
  await A.direksi.call("POST", `/divisions/${divId}/activate`);
  const temp = crypto.randomBytes(12).toString("base64url");
  r = await A.direksi.call("POST", "/users", {
    name: `Manajer R68 P3 ${stamp}`,
    username: mgrName,
    role: "manager",
    division_id: divId,
    password: temp,
    can_manage_timeline: false,
    can_manage_notes: false,
  });
  expect(r.status === 201, "buat Manajer uji", `${r.status} ${text(r)}`);
  mgrId = r.body.id;
  mgrCtx = await browser.newContext();
  const login = await mgrCtx.request.post(BASE + "/api/auth/login", { headers: { Origin: BASE }, data: { username: mgrName, password: temp } });
  expect(login.status() === 200, "login Manajer uji", `${login.status()}`);
  const ch = await mgrCtx.request.post(BASE + "/api/auth/change-password", {
    headers: { Origin: BASE },
    data: { current_password: temp, new_password: crypto.randomBytes(15).toString("base64url") },
  });
  expect(ch.status() < 300, "ganti kata sandi Manajer uji", `${ch.status()}`);

  // 1. Tanpa izin: papan Semua divisi milik Staf tidak dimuat ulang oleh task divisi uji.
  const ctx = await browser.newContext({ storageState: S.staf.state, viewport: { width: 1280, height: 900 } });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(String(e)));
  await p.goto(`${BASE}/task?division=all&scope=all`);
  await p.getByRole("heading", { name: "Papan Task" }).waitFor();
  await sleep(1500);
  const counting = boardLoads(p, 2500);
  await newTask(`R68 P3 tanpa izin ${stamp}`);
  expect((await counting) === 0, "tanpa izin: papan tidak dimuat ulang", "dimuat ulang");

  // 2. Izin disetujui: papan divisi uji menerima task baru langsung.
  r = await A.staf.call("POST", "/akses/requests", { division_id: divId, kinds: ["task"], until: new Date(Date.now() + 864e5).toISOString().slice(0, 10), note: "" });
  expect(r.status === 201, "minta izin Task", `${r.status} ${text(r)}`);
  const reqId = r.body.ids[0];
  r = await mgr("POST", `/akses/requests/${reqId}/approve`);
  expect(r.status === 204, "setujui", `${r.status}`);
  await p.goto(`${BASE}/task?division=${divId}&scope=all`);
  await p.getByText(`Kamu melihat Task ${divName}`).waitFor({ timeout: 10000 });
  await sleep(800);
  const live = `R68 P3 langsung ${stamp}`;
  await newTask(live);
  const card = p.getByText(live).first();
  await card.waitFor({ timeout: 8000 }).catch(() => {});
  expect(await card.isVisible(), "dengan izin: task baru tampil tanpa muat ulang", "tidak tampil");

  // 3. 360 px dengan banner izin.
  const ph = await browser.newContext({ storageState: S.staf.state, viewport: { width: 360, height: 780 } });
  const pp = await ph.newPage();
  pp.on("pageerror", (e) => errors.push(String(e)));
  await pp.goto(`${BASE}/task?division=${divId}&scope=all`);
  await pp.getByText(`Kamu melihat Task ${divName}`).waitFor({ timeout: 10000 });
  const l = await layout(pp);
  expect(!l.overflow, "360: tanpa gulir horizontal", "meluap");
  expect(l.small.length === 0, "360: tap target 44 px", l.small.join(", "));
  await ph.close();

  // 4. Dicabut: kembali ke Semua divisi, task baru divisi uji tidak memicu muat ulang lagi.
  r = await mgr("POST", `/akses/requests/${reqId}/revoke`);
  expect(r.status === 204, "cabut", `${r.status}`);
  await p.getByText("Kamu belum punya akses melihat Task").waitFor({ timeout: 10000 }).catch(() => {});
  await p.goto(`${BASE}/task?division=all&scope=all`);
  await p.getByRole("heading", { name: "Papan Task" }).waitFor();
  await sleep(1500);
  const counting2 = boardLoads(p, 2500);
  await newTask(`R68 P3 sesudah cabut ${stamp}`);
  expect((await counting2) === 0, "sesudah cabut: papan tidak dimuat ulang", "dimuat ulang");
  await ctx.close();
} catch (e) {
  fails.push(`galat: ${e?.stack ?? e}`);
} finally {
  for (const id of tasks.filter(Boolean)) {
    const d = await mgr("GET", `/tasks/${id}`);
    await mgr("DELETE", `/tasks/${id}?version=${d.body?.version ?? 1}`);
  }
  if (mgrId) {
    await A.direksi.call("POST", `/users/${mgrId}/deactivate`);
    const d = await A.direksi.call("POST", `/users/${mgrId}/delete`, { confirm: mgrName });
    expect(d.status === 204, "hapus akun uji", `${d.status}`);
  }
  if (divId) {
    const list = (await A.direksi.call("GET", "/divisions")).body;
    const name = (Array.isArray(list) ? list : (list?.divisions ?? [])).find((x) => x.id === divId)?.name;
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
