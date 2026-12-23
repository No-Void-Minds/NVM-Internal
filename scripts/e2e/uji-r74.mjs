// Uji revisi 74 di build produksi dengan header nginx (CSP dari frontend/nginx-security-headers.conf), 1280 dan 360 px:
// - Banner versi baru: versi sama tanpa banner; /version.json beda memunculkan banner (role status, tombol 44 px, di
//   atas bar bawah ponsel, kontras); Tutup lalu muncul lagi di pengecekan berikutnya (pindah halaman, visibilitychange,
//   tiap 10 menit lewat jam tiruan); Muat ulang memuat versi baru; 500 dan offline diam tanpa galat; gerbang
//   notifikasi (dialog modal) tetap di atas banner.
// - Tautan ke Launcher per akun (Admin, Direksi, Manajer, Staf, Staf Commerce sementara, akun layanan sementara) di top
//   bar 1280 dan menu Lainnya 360, sama dengan verify?app=dashboard (204 atau 403), verify biasa tetap 204. Sejak
//   revisi 77 tombol Dashboard tampil untuk semua akun manusia dengan tautan divisinya (uji-r77.mjs); di sini hanya
//   dihitung tombol yang menuju Launcher, dan /me memakai can_open_launcher.
// - ?kembali= ke dashboard: akun tanpa akses berhenti di Timeline dengan pemberitahuan, Admin diteruskan, studio tetap.
// - Sel Aktivitas dengan chip tautan di 320, 360, 390, 412 px: jalur kanan minimal 44x44 mengenai tombol sel, chip
//   tetap bisa diklik.
// - Detail task: ubah label dan pindah status tanpa skeleton, fokus tetap di detail.
// Server statis kecil meniru nginx.conf, termasuk location = /version.json no-store. Cara menjalankan (dari scripts/e2e),
// sesudah build di frontend dengan
//   VITE_DASHBOARD_URL=https://dash.novoidminds.xyz VITE_ALLOWED_RETURN_HOSTS=dash.novoidminds.xyz,studio.novoidminds.xyz \
//     npx vite build --outDir <DIST>
//   E2E_DIST=<DIST> E2E_API=127.0.0.1:8082 node uji-r74.mjs
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright-core";
import { api, contrastOf, layout, session } from "./sesi.mjs";

const DIST = process.env.E2E_DIST;
const [apiHost, apiPort] = (process.env.E2E_API || "127.0.0.1:8082").split(":");
const PORT = 5177;
const BASE = `http://localhost:${PORT}`;
const DASH = "https://dash.novoidminds.xyz/";
const STUDIO = "https://studio.novoidminds.xyz/";
if (!DIST || !fs.existsSync(path.join(DIST, "version.json"))) {
  console.error("E2E_DIST kosong atau build tanpa version.json.");
  process.exit(2);
}

let checks = 0;
const fails = [];
const expect = (ok, where, msg) => {
  checks++;
  if (!ok) fails.push(`${where}: ${msg}`);
};
const errors = [];

const confPath = path.join(import.meta.dirname, "../../frontend/nginx-security-headers.conf");
const security = [...fs.readFileSync(confPath, "utf8").matchAll(/^add_header\s+(\S+)\s+"([^"]*)"/gm)].map((m) => [m[1], m[2]]);
const BUILT = JSON.parse(fs.readFileSync(path.join(DIST, "version.json"), "utf8")).version;
const indexHtml = fs.readFileSync(path.join(DIST, "index.html"), "utf8");
expect(indexHtml.includes(`<meta name="nvm-version" content="${BUILT}"`), "build", "meta nvm-version tidak sama dengan version.json");

// Keadaan server yang diubah uji: versi di index.html, versi di /version.json, dan mode jawabannya.
const srv = { html: BUILT, json: BUILT, mode: "ok", versionHits: 0, versionCache: [] };
const types = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".png": "image/png", ".ico": "image/x-icon", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".ttf": "font/ttf", ".json": "application/json", ".webmanifest": "application/manifest+json" };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, BASE);
  if (url.pathname.startsWith("/api/")) {
    const up = http.request({ host: apiHost, port: apiPort, method: req.method, path: req.url, headers: req.headers }, (r) => {
      res.writeHead(r.statusCode, r.headers);
      r.pipe(res);
    });
    up.on("error", () => res.writeHead(502).end());
    req.pipe(up);
    return;
  }
  const headers = Object.fromEntries(security);
  if (url.pathname === "/version.json") {
    srv.versionHits++;
    if (srv.mode === "500") return res.writeHead(500, headers).end("galat");
    headers["Content-Type"] = "application/json";
    headers["Cache-Control"] = "no-store";
    return res.writeHead(200, headers).end(JSON.stringify({ version: srv.json }));
  }
  let file = path.join(DIST, path.normalize(url.pathname));
  if (!file.startsWith(path.resolve(DIST)) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    if (url.pathname === "/sw.js" || url.pathname.startsWith("/assets/")) return res.writeHead(404).end();
    file = path.join(DIST, "index.html");
  }
  headers["Content-Type"] = types[path.extname(file)] ?? "application/octet-stream";
  headers["Cache-Control"] = url.pathname.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache";
  res.writeHead(200, headers);
  if (file.endsWith("index.html")) return res.end(indexHtml.replace(`content="${BUILT}"`, `content="${srv.html}"`));
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));

const browser = await chromium.launch({ channel: "msedge", headless: true });
const S = {
  admin: await session(browser, BASE, "admin"),
  direksi: await session(browser, BASE, "direksi"),
  manajer: await session(browser, BASE, "manajer"),
  staf: await session(browser, BASE, "staf"),
};
const aApi = await api(browser, BASE, S.admin.state);
const mApi = await api(browser, BASE, S.manajer.state);
const sApi = await api(browser, BASE, S.staf.state);
const stamp = Date.now();
const temps = [];
let taskId = null;
let activityBackup = null;

// Akun sementara: login, ganti password sementara, lalu storageState-nya dipakai seperti sesi tersimpan.
async function tempUser(label, divisionId, service) {
  const username = `uji.r74.${label}.${stamp}`;
  const temp = crypto.randomBytes(12).toString("base64url");
  const r = await aApi.call("POST", "/users", { name: `Uji r74 ${label}`, username, role: "staff", division_id: divisionId, password: temp, can_manage_timeline: false, can_manage_notes: false });
  if (r.status !== 201) throw new Error(`buat ${label}: ${r.status} ${JSON.stringify(r.body)}`);
  temps.push(r.body.id);
  const ctx = await browser.newContext();
  // 429: pembatas login per IP (10 per 30 detik) dari putaran uji sebelumnya; ditunggu satu jendela lalu diulang.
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
  if (service) {
    const on = await aApi.call("POST", `/users/${r.body.id}/service`, { on: true });
    if (on.status >= 300) throw new Error(`akun layanan ${label}: ${on.status} ${JSON.stringify(on.body)}`);
  }
  const state = await ctx.storageState();
  const user = (await (await ctx.request.get(BASE + "/api/auth/me")).json()).user;
  await ctx.close();
  return { state, user };
}

// Gerbang notifikasi build produksi dimatikan lewat /api/push/key enabled false, kecuali uji gerbang itu sendiri.
async function open(state, width, url, tag, { gate = false, clock = false } = {}) {
  const ctx = await browser.newContext({ storageState: state, viewport: { width, height: 800 } });
  if (!gate) await ctx.route("**/api/push/key", (r) => r.fulfill({ json: { enabled: false } }));
  await ctx.route("https://dash.novoidminds.xyz/**", (r) => r.fulfill({ contentType: "text/html", body: "<title>dash</title>dash" }));
  await ctx.route("https://studio.novoidminds.xyz/**", (r) => r.fulfill({ contentType: "text/html", body: "<title>studio</title>studio" }));
  const p = await ctx.newPage();
  if (clock) await p.clock.install();
  p.on("pageerror", (e) => errors.push(`${tag} ${e} ${p.url()} ${e.stack?.slice(0, 300)}`));
  p.on("console", (m) => {
    const t = m.text();
    if (m.type() !== "error" || /status of 4\d\d/.test(t)) return;
    // Jawaban 500 tiruan /version.json dicatat browser sebagai galat muat; yang dihitung hanya galat lain.
    if (srv.mode === "500" && /status of 500/.test(t)) return;
    if (/ERR_INTERNET_DISCONNECTED|Failed to fetch/.test(t)) return;
    errors.push(`${tag} console: ${t}`);
  });
  p.on("securitypolicyviolation", () => {});
  await p.addInitScript(() => document.addEventListener("securitypolicyviolation", (e) => console.error(`CSP ${e.violatedDirective}`)));
  await p.goto(BASE + url);
  await p.waitForLoadState("networkidle");
  return { ctx, p };
}
const banner = (p) => p.getByTestId("versi-baru");
const poke = (p) => p.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
const settle = (p) => p.waitForTimeout(400);

try {
  const divs = (await aApi.call("GET", "/divisions")).body;
  const list = Array.isArray(divs) ? divs : divs?.divisions ?? [];
  const commerce = list.find((d) => /^commerce$/i.test(d.raw_name ?? d.name));
  if (!commerce) throw new Error("divisi Commerce tidak ada di data dev");
  S.commerce = await tempUser("commerce", commerce.id, false);
  S.layanan = await tempUser("layanan", S.manajer.user.division_id, true);
  expect(S.layanan.user.is_service && S.layanan.user.division_id === commerce.id, "akun layanan", "tidak pindah ke Commerce");

  // 1. Tombol Dashboard dan verify per akun.
  const want = { admin: true, direksi: false, manajer: false, staf: false, commerce: true, layanan: false };
  for (const [who, allowed] of Object.entries(want)) {
    expect(S[who].user.can_open_launcher === allowed, `${who} /me`, `can_open_launcher ${S[who].user.can_open_launcher}`);
    const ctx = await browser.newContext({ storageState: S[who].state });
    const v = await ctx.request.get(BASE + "/api/auth/verify?app=dashboard", { maxRedirects: 0 });
    expect(v.status() === (allowed ? 204 : 403), `${who} verify dashboard`, `${v.status()}`);
    if (!allowed) expect((await v.json()).error?.message === "Dashboard hanya untuk divisi Commerce dan Admin.", `${who} verify dashboard`, "pesan 403");
    expect(v.headers()["cache-control"]?.includes("no-store"), `${who} verify dashboard`, "tanpa no-store");
    const plain = await ctx.request.get(BASE + "/api/auth/verify", { maxRedirects: 0 });
    expect(plain.status() === 204, `${who} verify biasa`, `${plain.status()}`);
    await ctx.close();
    for (const width of [1280, 360]) {
      const w = `${who} ${width}`;
      const { ctx: c, p } = await open(S[who].state, width, "/timeline", w);
      if (width !== 1280) await p.locator("nav.bar-bawah").getByRole("button", { name: "Lainnya" }).click();
      const count = await p.locator(`a[href^="${DASH.slice(0, -1)}"]`).filter({ visible: true }).count();
      expect(count === (allowed ? 1 : 0), w, `tombol Dashboard ke Launcher ${count}`);
      await c.close();
    }
  }

  // 2. ?kembali= ke dashboard dan studio.
  for (const width of [1280, 360]) {
    const w = `staf ${width} kembali`;
    const { ctx, p } = await open(S.staf.state, width, `/?kembali=${encodeURIComponent(DASH)}`, w);
    const u = new URL(p.url());
    expect(u.host === `localhost:${PORT}` && u.pathname === "/timeline" && u.searchParams.get("dashboard") === "ditolak", w, `berhenti di ${p.url()}`);
    const note = p.getByTestId("dashboard-ditolak");
    expect(await note.isVisible(), w, "pemberitahuan tidak tampil");
    expect((await note.textContent()).includes("Dashboard hanya untuk divisi Commerce dan Admin."), w, "teks pemberitahuan");
    expect((await p.locator('[role="status"]:has([data-testid="dashboard-ditolak"])').count()) === 1, w, "tanpa role status");
    expect((await contrastOf(note.locator("p"))) >= 4.5, w, "kontras pemberitahuan");
    const l = await layout(p);
    expect(!l.overflow && l.small.length === 0, w, JSON.stringify(l));
    await p.getByRole("button", { name: "Tutup pemberitahuan Dashboard" }).focus();
    await p.keyboard.press("Enter");
    await settle(p);
    expect((await note.count()) === 0 && !p.url().includes("dashboard="), w, `ditutup: ${p.url()}`);
    await p.goto(`${BASE}/?kembali=${encodeURIComponent(STUDIO)}`);
    await p.waitForURL((u) => u.host === "studio.novoidminds.xyz", { timeout: 5000 }).catch(() => {});
    expect(p.url().startsWith(STUDIO), w, `studio tidak diteruskan: ${p.url()}`);
    await ctx.close();
  }
  {
    const { ctx, p } = await open(S.admin.state, 1280, "/timeline", "admin kembali");
    await p.goto(`${BASE}/?kembali=${encodeURIComponent(DASH)}`);
    await p.waitForURL((u) => u.host === "dash.novoidminds.xyz", { timeout: 5000 }).catch(() => {});
    expect(p.url().startsWith(DASH), "admin kembali", `tidak diteruskan: ${p.url()}`);
    await ctx.close();
  }

  // 3. Banner versi baru.
  for (const width of [1280, 360]) {
    const w = `banner ${width}`;
    srv.html = BUILT;
    srv.json = BUILT;
    srv.mode = "ok";
    const { ctx, p } = await open(S.staf.state, width, "/timeline", w);
    await poke(p);
    await p.goto(BASE + "/arsip");
    await p.waitForLoadState("networkidle");
    await settle(p);
    expect((await banner(p).count()) === 0, w, "banner muncul padahal versi sama");
    const hits = srv.versionHits;
    srv.json = `beda-${stamp}`;
    await poke(p);
    await banner(p).waitFor({ timeout: 3000 }).catch(() => {});
    expect(srv.versionHits > hits, w, "visibilitychange tidak mengecek versi");
    expect(await banner(p).isVisible(), w, "banner tidak muncul saat versi beda");
    expect((await banner(p).textContent()).includes("Versi baru NVM Internal tersedia."), w, "teks banner");
    expect((await p.locator('[role="status"]:has([data-testid="versi-baru"])').count()) === 1, w, "tanpa role status");
    const reload = p.getByRole("button", { name: "Muat ulang" });
    const rb = await reload.boundingBox();
    expect(rb && rb.height >= 44, w, `tombol Muat ulang ${rb?.height}`);
    expect((await contrastOf(banner(p).locator("p"))) >= 4.5, w, "kontras teks banner");
    expect((await contrastOf(reload)) >= 4.5, w, "kontras tombol Muat ulang");
    const l = await layout(p);
    expect(!l.overflow && l.small.length === 0, w, JSON.stringify(l));
    if (width < 768) {
      const [b, bar] = await Promise.all([banner(p).boundingBox(), p.locator("nav.bar-bawah").boundingBox()]);
      expect(b && bar && b.y + b.height <= bar.y, w, `banner tidak di atas bar bawah ${JSON.stringify({ b, bar })}`);
    }
    // Toast panggilan revisi 70 (pesan service worker tiruan) ditumpuk di kolom yang sama, tidak saling menutupi.
    await p.evaluate(() =>
      navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { type: "panggilan", id: 7401, title: "Kamu dipanggil Uji", body: "Rapat r74" } })),
    );
    const toast = p.getByTestId("panggil-toast");
    await toast.waitFor({ timeout: 3000 }).catch(() => {});
    const [tb, bb, barBox] = await Promise.all([toast.boundingBox(), banner(p).boundingBox(), p.locator("nav.bar-bawah").boundingBox()]);
    const apart = tb && bb && (tb.y >= bb.y + bb.height || bb.y >= tb.y + tb.height);
    expect(!!tb && apart, w, `banner dan toast bertumpuk ${JSON.stringify({ tb, bb })}`);
    if (width < 768) expect(!!tb && !!barBox && tb.y + tb.height <= barBox.y, w, "toast tidak di atas bar bawah");
    await p.getByRole("button", { name: "Tutup Kamu dipanggil Uji" }).click();
    // Tutup lewat keyboard, lalu muncul lagi saat pindah halaman.
    await p.getByRole("button", { name: "Tutup pemberitahuan versi baru" }).focus();
    await p.keyboard.press("Enter");
    expect((await banner(p).count()) === 0, w, "banner tidak tertutup");
    const nav = width < 768 ? p.locator("nav.bar-bawah").getByRole("link", { name: /Task/ }) : p.locator('nav[aria-label="Navigasi utama"]:visible').getByRole("link", { name: "Task", exact: true });
    await nav.first().click();
    await banner(p).waitFor({ timeout: 3000 }).catch(() => {});
    expect(await banner(p).isVisible(), w, "banner tidak muncul lagi setelah pindah halaman");
    // Muat ulang memuat versi baru, lalu banner hilang karena versinya sudah sama.
    srv.html = srv.json;
    await Promise.all([p.waitForEvent("load"), reload.click()]);
    await p.waitForLoadState("networkidle");
    const meta = await p.locator('meta[name="nvm-version"]').getAttribute("content");
    expect(meta === srv.json, w, `versi setelah muat ulang ${meta}`);
    await poke(p);
    await settle(p);
    expect((await banner(p).count()) === 0, w, "banner masih ada setelah versi baru dimuat");
    // 500 dan offline: diam.
    srv.html = BUILT;
    srv.json = BUILT;
    await p.reload();
    await p.waitForLoadState("networkidle");
    srv.json = `lain-${stamp}`;
    srv.mode = "500";
    await poke(p);
    await settle(p);
    expect((await banner(p).count()) === 0 && (await p.locator('[role="alert"]').filter({ visible: true }).count()) === 0, w, "500 memunculkan banner atau galat");
    srv.mode = "ok";
    await ctx.setOffline(true);
    await poke(p);
    await settle(p);
    expect((await banner(p).count()) === 0 && (await p.locator('[role="alert"]').filter({ visible: true }).count()) === 0, w, "offline memunculkan banner atau galat");
    await ctx.setOffline(false);
    await ctx.close();
  }
  // Tiap 10 menit, dengan jam tiruan.
  {
    srv.html = BUILT;
    srv.json = BUILT;
    const { ctx, p } = await open(S.staf.state, 1280, "/timeline", "banner 10 menit", { clock: true });
    srv.json = `menit-${stamp}`;
    await p.clock.fastForward("09:00");
    await settle(p);
    expect((await banner(p).count()) === 0, "banner 10 menit", "muncul sebelum 10 menit");
    await p.clock.fastForward("01:05");
    await banner(p).waitFor({ timeout: 3000 }).catch(() => {});
    expect(await banner(p).isVisible(), "banner 10 menit", "tidak muncul setelah 10 menit");
    await ctx.close();
  }
  // Gerbang notifikasi revisi 69 (dialog modal, top layer) tetap di atas banner.
  for (const width of [1280, 360]) {
    const w = `gerbang ${width}`;
    srv.html = BUILT;
    srv.json = `gerbang-${stamp}`;
    const { ctx, p } = await open(S.staf.state, width, "/timeline", w, { gate: true });
    const gate = p.getByTestId("push-gate");
    await gate.waitFor({ timeout: 5000 }).catch(() => {});
    if (!(await gate.isVisible())) {
      expect(false, w, "gerbang tidak tampil, cek /api/push/key di backend uji");
    } else {
      await p.goto(BASE + "/arsip").catch(() => {});
      await poke(p);
      await settle(p);
      const hit = await p.evaluate(() => {
        const b = document.querySelector('[data-testid="versi-baru"]');
        if (!b) return "tanpa banner";
        const r = b.getBoundingClientRect();
        const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return el?.closest('[data-testid="push-gate"]') ? "gerbang" : el?.outerHTML.slice(0, 80);
      });
      expect(hit === "gerbang" || hit === "tanpa banner", w, `banner di atas gerbang: ${hit}`);
    }
    await ctx.close();
  }
  srv.json = BUILT;

  // 4. Sel Aktivitas dengan chip tautan.
  const mine = (await sApi.call("GET", "/activities/me")).body;
  const today = mine.today;
  const slot = 1;
  const old = (mine.cells ?? []).find((c) => c.slot === slot);
  activityBackup = { date: today, slot, activity: old?.activity ?? "", output: old?.output ?? "" };
  const links = ["https://drive.google.com/file/d/r74a/view", "https://docs.google.com/document/d/r74b/edit", "https://docs.google.com/spreadsheets/d/r74c/edit"];
  let r = await sApi.call("PUT", "/activities", { date: today, slot, activity: `Uji r74 ${stamp}`, output: links.join("\n") });
  expect(r.status === 200, "simpan aktivitas", `${r.status} ${JSON.stringify(r.body)}`);
  for (const width of [320, 360, 390, 412]) {
    const w = `aktivitas ${width}`;
    const { ctx, p } = await open(S.staf.state, width, "/aktivitas", w);
    // Ponsel: baris orang dilipat, kecuali hanya satu orang yang tampil (revisi 65); dibuka hanya bila masih tertutup.
    const row = p.locator(`button[aria-controls="jam-${today}-${S.staf.user.id}"]`);
    if ((await row.getAttribute("aria-expanded")) === "false") await row.click();
    const chip = p.locator(`a[href="${links[0]}"]`).first();
    await chip.waitFor({ timeout: 5000 }).catch(() => {});
    if (!(await chip.isVisible())) {
      expect(false, w, "chip tautan tidak tampil");
      await ctx.close();
      continue;
    }
    // Sel bisa setinggi 200 px; tanpa ke tengah, titik tengahnya jatuh di bawah navigasi bawah yang fixed di 320 px.
    await chip.evaluate((a) => a.scrollIntoView({ block: "center" }));
    const res = await chip.evaluate((a) => {
      const isCell = (el) => [...el.children].some((c) => c.tagName === "BUTTON" && c.classList.contains("absolute"));
      let cell = a.parentElement;
      while (cell && !isCell(cell)) cell = cell.parentElement;
      const btn = [...cell.children].find((c) => c.tagName === "BUTTON");
      const r = cell.getBoundingClientRect();
      // Kotak 44x44 di jalur kanan, tegak di tengah sel: setiap titik sampel harus mengenai tombol sel.
      const x0 = r.right - 48;
      const y0 = r.top + r.height / 2 - 22;
      let miss = 0;
      for (let x = x0; x <= x0 + 44; x += 4)
        for (let y = y0; y <= y0 + 44; y += 4) if (document.elementFromPoint(x, y) !== btn) miss++;
      const c = a.getBoundingClientRect();
      const top = document.elementFromPoint(c.x + c.width / 2, c.y + c.height / 2);
      return { miss, h: r.height, chip: !!top?.closest(`a[href="${a.getAttribute("href")}"]`), over: document.documentElement.scrollWidth > innerWidth };
    });
    expect(res.miss === 0 && res.h >= 44, w, `area ketuk edit ${JSON.stringify(res)}`);
    expect(res.chip, w, "chip tertutup tombol sel");
    expect(!res.over, w, "gulir horizontal");
    // Ketuk jalur kanan membuka dialog, bukan tautan.
    const box = await chip.evaluate((a) => {
      let cell = a.parentElement;
      while (cell && ![...cell.children].some((c) => c.tagName === "BUTTON" && c.classList.contains("absolute"))) cell = cell.parentElement;
      const r = cell.getBoundingClientRect();
      return { x: r.right - 26, y: r.top + r.height / 2 };
    });
    await p.mouse.click(box.x, box.y);
    const dlg = p.getByRole("dialog");
    await dlg.first().waitFor({ timeout: 3000 }).catch(() => {});
    expect((await dlg.count()) > 0 && p.url().startsWith(BASE), w, `ketuk jalur kanan tidak membuka dialog (${p.url()})`);
    await ctx.close();
  }

  // 5. Detail task: label dan pindah status tanpa skeleton, fokus tetap.
  const labels = (await mApi.call("GET", "/labels")).body;
  const labelList = Array.isArray(labels) ? labels : labels?.labels ?? [];
  const usable = labelList.find((l) => l.is_active && (l.division_id === null || l.division_id === S.manajer.user.division_id));
  r = await mApi.call("POST", "/tasks", { title: `E2E r74 fokus ${stamp}`, urgency: "low", pic_ids: [S.manajer.user.id] });
  expect(r.status === 201, "buat task", `${r.status} ${JSON.stringify(r.body)}`);
  taskId = r.body?.id;
  for (const width of [1280, 360]) {
    const w = `detail ${width}`;
    const { ctx, p } = await open(S.manajer.state, width, `/task/${taskId}`, w);
    await p.evaluate(() => {
      window.__skeleton = 0;
      new MutationObserver(() => {
        if ([...document.querySelectorAll('[role="status"] .sr-only')].some((s) => s.textContent.includes("Memuat task"))) window.__skeleton++;
      }).observe(document.body, { childList: true, subtree: true });
    });
    if (usable) {
      await p.getByRole("button", { name: "Ubah label" }).click();
      await p.getByRole("checkbox", { name: usable.name }).click();
      await p.getByRole("button", { name: "Simpan label" }).click();
      await p.getByRole("button", { name: "Ubah label" }).waitFor({ timeout: 5000 }).catch(() => {});
      const focus = await p.evaluate(() => document.activeElement?.textContent?.trim());
      expect(focus === "Ubah label", w, `fokus setelah simpan label: ${focus}`);
    } else expect(false, w, "tidak ada label aktif untuk diuji");
    const move = p.locator("[data-move]:not([disabled])").first();
    const before = (await move.textContent())?.trim();
    await move.click();
    await p.waitForFunction((b) => ![...document.querySelectorAll("[data-move]")].some((m) => m.textContent.trim() === b), before, { timeout: 5000 }).catch(() => {});
    await settle(p);
    const after = await p.evaluate(() => ({ move: document.activeElement?.hasAttribute("data-move"), tag: document.activeElement?.tagName, text: document.activeElement?.textContent?.trim() }));
    expect(after.tag === "BUTTON" && after.text !== before, w, `fokus setelah pindah status ${JSON.stringify(after)}`);
    expect((await p.evaluate(() => window.__skeleton)) === 0, w, "detail berkedip ke skeleton");
    // Kembalikan status supaya putaran lebar berikutnya menekan tombol yang sama.
    const t = (await mApi.call("GET", `/tasks/${taskId}`)).body;
    if (width === 1280) await mApi.call("POST", `/tasks/${taskId}/move`, { version: t.version, to: "to_do" });
    await ctx.close();
  }
} catch (e) {
  fails.push(`galat: ${e.stack ?? e}`);
} finally {
  if (taskId) {
    const t = (await mApi.call("GET", `/tasks/${taskId}`)).body;
    if (t?.version) await mApi.call("DELETE", `/tasks/${taskId}?version=${t.version}`);
  }
  if (activityBackup) await sApi.call("PUT", "/activities", activityBackup);
  for (const id of temps) await aApi.call("POST", `/users/${id}/deactivate`);
  await browser.close();
  server.close();
}

for (const e of errors) fails.push(`konsol: ${e}`);
console.log(`Pemeriksaan: ${checks}, gagal: ${fails.length}`);
for (const f of fails) console.log(`  GAGAL ${f}`);
process.exit(fails.length ? 1 : 0);
