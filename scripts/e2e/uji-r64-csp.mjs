// Uji CSP revisi 64 N5 (docs/notifikasi.md bagian 5 "Dampak ke CSP"): build produksi disajikan dengan header persis
// dari frontend/nginx-security-headers.conf, karena dev Vite tidak memasang CSP. Alur yang menyentuh semua bagian
// revisi 64 dijalankan di 1280 dan 360 px, lalu setiap pelanggaran CSP (event securitypolicyviolation dan pesan
// "Refused to" di konsol) dihitung gagal:
//   - lonceng: WebSocket /api/tasks/ws, panel, tandai semua dibaca;
//   - detail task: bagian permintaan dan dialog "Minta dicek";
//   - Profil: pendaftaran service worker /sw.js sungguhan, perangkat ini, hapus perangkat lain (PushManager tiruan),
//     simpan pengaturan notifikasi.
// Revisi 69: build produksi memasang gerbang notifikasi wajib, jadi tab mulai dari izin default tiruan dan perangkat
// diaktifkan lewat gerbang di bawah CSP.
// Revisi 65 M1 menambah: manifest PWA (manifest-src), ikon, service worker yang terdaftar saat muat tanpa membuka
// Profil, dan halaman cadangan offline dari cache SW (gayanya harus berkas, bukan inline).
//
// Server statis kecil di proses ini meniru nginx.conf: berkas dari DIST, SPA ke index.html, /sw.js no-cache, dan
// /api (termasuk upgrade WebSocket) diteruskan ke backend uji dengan Host asli supaya cek sameOrigin sama.
// Cara menjalankan (dari scripts/e2e), sesudah `npx vite build --outDir <DIST>` di frontend:
//   E2E_DIST=<DIST> E2E_API=127.0.0.1:8082 node uji-r64-csp.mjs
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { chromium } from "playwright-core";
import { api, layout, realLogins, session } from "./sesi.mjs";

const DIST = process.env.E2E_DIST;
const [apiHost, apiPort] = (process.env.E2E_API || "127.0.0.1:8082").split(":");
const PORT = 5176;
const BASE = `http://localhost:${PORT}`;
if (!DIST || !fs.existsSync(path.join(DIST, "sw.js"))) {
  console.error("E2E_DIST kosong atau build tanpa sw.js.");
  process.exit(2);
}

let checks = 0;
const fails = [];
const expect = (ok, where, msg) => {
  checks++;
  if (!ok) fails.push(`${where}: ${msg}`);
};

// Header keamanan dibaca dari berkas yang dipakai nginx, bukan disalin, supaya uji ini ikut berubah bersamanya.
const confPath = path.join(import.meta.dirname, "../../frontend/nginx-security-headers.conf");
const security = [...fs.readFileSync(confPath, "utf8").matchAll(/^add_header\s+(\S+)\s+"([^"]*)"/gm)].map((m) => [m[1], m[2]]);
expect(security.some(([k]) => k === "Content-Security-Policy"), "header", "CSP tidak terbaca dari nginx-security-headers.conf");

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
  let file = path.join(DIST, path.normalize(url.pathname));
  if (!file.startsWith(path.resolve(DIST)) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    if (url.pathname === "/sw.js" || url.pathname.startsWith("/assets/")) return res.writeHead(404).end();
    file = path.join(DIST, "index.html");
  }
  const headers = Object.fromEntries(security);
  headers["Content-Type"] = types[path.extname(file)] ?? "application/octet-stream";
  headers["Cache-Control"] = url.pathname.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache";
  res.writeHead(200, headers);
  fs.createReadStream(file).pipe(res);
});
// Upgrade WebSocket diteruskan mentah ke backend.
server.on("upgrade", (req, socket, head) => {
  const up = net.connect(Number(apiPort), apiHost, () => {
    up.write(`${req.method} ${req.url} HTTP/1.1\r\n`);
    for (let i = 0; i < req.rawHeaders.length; i += 2) up.write(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}\r\n`);
    up.write("\r\n");
    up.write(head);
    up.pipe(socket);
    socket.pipe(up);
  });
  up.on("error", () => socket.destroy());
  socket.on("error", () => up.destroy());
});
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));

function fakePush({ endpoint, p256dh, auth }) {
  const make = (key) => ({
    endpoint,
    options: { applicationServerKey: Uint8Array.from(atob(key), (c) => c.charCodeAt(0)).buffer },
    toJSON: () => ({ endpoint, expirationTime: null, keys: { p256dh, auth } }),
    unsubscribe: async () => {
      localStorage.removeItem("e2e-push-sub");
      return true;
    },
  });
  PushManager.prototype.getSubscription = async function () {
    const key = localStorage.getItem("e2e-push-sub");
    return key ? make(key) : null;
  };
  PushManager.prototype.subscribe = async function (opts) {
    const key = btoa(String.fromCharCode(...new Uint8Array(opts.applicationServerKey)));
    localStorage.setItem("e2e-push-sub", key);
    return make(key);
  };
}

const browser = await chromium.launch({ channel: "msedge", headless: true });
// Sesi tersimpan diperiksa lewat server dev (bawaan 5175); cookie tidak terikat port, jadi berlaku juga di 5176.
const SESSION_BASE = process.env.E2E_BASE || "http://localhost:5175";
const staf = await session(browser, SESSION_BASE, "staf");
const mgr = await session(browser, SESSION_BASE, "manajer");
const mApi = await api(browser, BASE, mgr.state);
const sApi = await api(browser, BASE, staf.state);
const made = [];
const stamp = Date.now();

try {
  // Kunci p256dh tiruan harus titik P-256 sah supaya PUT diterima; dibuat di Node.
  const { createECDH, randomBytes } = await import("node:crypto");
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const keys = { p256dh: ecdh.getPublicKey().toString("base64url"), auth: randomBytes(16).toString("base64url") };

  for (const width of [1280, 360]) {
    const W = `${width}px`;
    const created = await mApi.call("POST", "/tasks", { title: `E2E r64 CSP ${stamp} ${width}`, urgency: "low", pic_ids: [staf.user.id] });
    expect(created.status === 201, W, `buat task lewat proxy: ${created.status}`);
    const id = created.body.id;
    made.push(id);

    // Tiap lebar memakai endpoint sendiri; perangkat dari lebar sebelumnya dibuang supaya "Perangkat ini" tetap satu.
    for (const d of (await sApi.call("GET", "/push/subscriptions")).body?.items ?? []) {
      await sApi.call("DELETE", `/push/subscriptions/${d.id}`);
    }
    const ctx = await browser.newContext({ storageState: staf.state, viewport: { width, height: 900 } });
    await ctx.addInitScript(fakePush, { endpoint: `https://127.0.0.1:9443/push/csp-${stamp}-${width}`, ...keys });
    await ctx.addInitScript(() => {
      Object.defineProperty(Notification, "permission", { get: () => localStorage.getItem("e2e-perm") || "default" });
      Notification.requestPermission = async () => (localStorage.setItem("e2e-perm", "granted"), "granted");
    });
    await ctx.addInitScript(() => {
      window.__csp = [];
      document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
    });
    const page = await ctx.newPage();
    const violations = [];
    page.on("console", (m) => {
      if (/Content Security Policy|Refused to/.test(m.text())) violations.push(m.text());
    });
    page.on("pageerror", (e) => violations.push(`pageerror ${e}`));
    const collect = async () => violations.push(...(await page.evaluate(() => window.__csp.splice(0))));

    // Header CSP benar-benar terpasang di dokumen.
    const res = await page.goto(`${BASE}/timeline`);
    expect((res?.headers()["content-security-policy"] ?? "").includes("script-src 'self'"), W, "dokumen tanpa header CSP");
    // Kontrol positif: script inline harus tertangkap, kalau tidak nol pelanggaran di bawah tidak berarti apa-apa.
    const caught = await page.evaluate(async () => {
      const s = document.createElement("script");
      s.textContent = "window.__inline = 1";
      document.head.append(s);
      await new Promise((r) => setTimeout(r, 200));
      return !window.__inline && window.__csp.splice(0).some((v) => v.startsWith("script-src"));
    });
    expect(caught, W, "pendeteksi pelanggaran CSP tidak menangkap script inline");
    violations.length = 0;

    // Revisi 69: gerbang notifikasi di build produksi; Aktifkan mendaftarkan perangkat lewat SW sungguhan.
    const pushOn = (await sApi.call("GET", "/push/key")).body?.enabled === true;
    if (pushOn) {
      const gate = page.locator("dialog[open][data-testid=push-gate]");
      await gate.waitFor({ timeout: 10000 }).catch(() => {});
      expect((await gate.count()) === 1, W, "gerbang notifikasi tidak muncul di build produksi");
      await gate.getByRole("button", { name: "Aktifkan notifikasi" }).click().catch(() => {});
      await gate.waitFor({ state: "detached", timeout: 10000 }).catch(() => {});
      expect((await gate.count()) === 0, W, "gerbang tetap ada setelah Aktifkan di bawah CSP");
      const lay0 = await layout(page);
      expect(!lay0.overflow, W, `tata letak sesudah gerbang ${JSON.stringify(lay0)}`);
    }
    await collect();

    // PWA: manifest diambil browser lewat manifest-src, ikon lewat img-src, SW terdaftar saat muat.
    const cdp = await ctx.newCDPSession(page);
    const man = await cdp.send("Page.getAppManifest");
    expect(man.url === `${BASE}/manifest.webmanifest` && man.errors.length === 0 && man.data?.includes('"short_name": "NVM"'), W, `manifest di bawah CSP: ${man.url} ${JSON.stringify(man.errors)}`);
    const icons = await page.evaluate(async () =>
      Promise.all(["192", "512", "maskable-192", "maskable-512"].map((n) => new Promise((r) => {
        const img = new Image();
        img.onload = () => r(img.naturalWidth);
        img.onerror = () => r(0);
        img.src = `/ikon/ikon-${n}.png`;
      }))),
    );
    expect(icons.join() === "192,512,192,512", W, `ikon di bawah CSP: ${icons}`);
    const swLoad = await page.evaluate(async () => (await navigator.serviceWorker.ready).active?.scriptURL ?? null);
    expect(swLoad === `${BASE}/sw.js`, W, `SW terdaftar saat muat: ${swLoad}`);
    await collect();

    // Lonceng dan WebSocket.
    const bell = page.getByTestId("notif-bell");
    await bell.waitFor({ timeout: 8000 });
    await page.getByTestId("notif-badge").waitFor({ timeout: 8000 }).catch(() => {});
    expect((await page.getByTestId("notif-badge").count()) === 1, W, "badge belum dibaca (WebSocket atau REST lewat CSP)");
    await bell.click();
    await page.getByTestId("notif-panel").getByTestId("notif-item").first().waitFor({ timeout: 5000 }).catch(() => {});
    expect((await page.getByTestId("notif-item").count()) > 0, W, "item lonceng");
    await page.keyboard.press("Escape");
    await collect();

    // Detail task: bagian permintaan dan dialognya.
    await page.goto(`${BASE}/task/${id}`);
    const reqSection = page.getByTestId("task-requests");
    await reqSection.waitFor({ timeout: 8000 });
    await reqSection.getByRole("button", { name: "Minta dicek" }).click();
    const dialog = page.getByRole("dialog", { name: "Minta task ini dicek" });
    await dialog.waitFor();
    await dialog.getByLabel("Alasan").fill("Uji CSP");
    await dialog.getByRole("button", { name: "Kirim permintaan" }).click();
    await reqSection.getByTestId("task-request").first().waitFor({ timeout: 5000 }).catch(() => {});
    expect((await reqSection.getByTestId("task-request").count()) === 1, W, "permintaan terkirim lewat CSP");
    await collect();

    // Profil: service worker sungguhan, aktifkan, pengaturan, matikan. Butuh backend dengan VAPID; tanpa itu bagian
    // perangkat tidak tampil, jadi dilewati dan dicetak supaya jumlah pemeriksaan yang turun terlihat.
    if (!pushOn) console.log(`LEWATI ${W} Profil push: backend uji tanpa VAPID`);
    else {
    await page.goto(`${BASE}/profil`);
    const push = page.getByTestId("push-devices");
    await push.getByTestId("push-device").first().waitFor({ timeout: 8000 }).catch(() => {});
    const sw = await page.evaluate(async () => (await navigator.serviceWorker.getRegistration("/"))?.active?.scriptURL ?? null);
    expect(sw === `${BASE}/sw.js`, W, `service worker di bawah CSP: ${sw}`);
    expect((await push.getByTestId("push-device").count()) === 1, W, "perangkat terdaftar");
    expect(((await push.getByTestId("push-device").first().textContent()) ?? "").includes("Perangkat ini"), W, "Perangkat ini di Profil");
    const settings = page.getByTestId("notif-settings");
    await settings.getByRole("button", { name: "Simpan pengaturan notifikasi" }).click();
    await settings.getByRole("status").filter({ hasText: "Pengaturan notifikasi disimpan." }).waitFor({ timeout: 5000 }).catch(() => {});
    expect(await settings.getByText("Pengaturan notifikasi disimpan.").isVisible(), W, "simpan pengaturan lewat CSP");
    // Hapus perangkat lain (revisi 69, pengganti Matikan) di bawah CSP.
    await sApi.call("PUT", "/push/subscriptions", { endpoint: `https://127.0.0.1:9443/push/csp-${stamp}-${width}-lain`, keys });
    await page.reload();
    await push.getByTestId("push-device").nth(1).waitFor({ timeout: 8000 }).catch(() => {});
    await push.getByRole("button", { name: /^Hapus .* dari daftar notifikasi$/ }).click();
    await push.getByRole("status").filter({ hasText: "dihapus dari daftar notifikasi" }).waitFor({ timeout: 5000 }).catch(() => {});
    expect((await push.getByTestId("push-device").count()) === 1, W, "perangkat lain terhapus lewat CSP");
    const lay = await layout(page);
    expect(!lay.overflow && lay.small.length === 0, W, `tata letak Profil build produksi ${JSON.stringify(lay)}`);
    await collect();
    }

    // Halaman cadangan offline disajikan SW dari cache, lengkap dengan header CSP saat disimpan.
    await page.reload();
    await page.evaluate(async () => navigator.serviceWorker.ready);
    await ctx.setOffline(true);
    await page.goto(`${BASE}/arsip`).catch(() => {});
    const retry = page.getByRole("link", { name: "Coba lagi" });
    await retry.waitFor({ timeout: 5000 }).catch(() => {});
    const box = await retry.boundingBox().catch(() => null);
    expect((box?.height ?? 0) >= 44, W, `halaman offline bergaya di bawah CSP: ${JSON.stringify(box)}`);
    await ctx.setOffline(false);
    await collect();

    expect(violations.length === 0, W, `pelanggaran CSP: ${violations.join(" | ")}`);
    await ctx.close();
  }
} finally {
  for (const f of fails) console.log("GAGAL", f);
  for (const id of made) {
    const t = (await mApi.call("GET", `/tasks/${id}`)).body?.task;
    if (t) await mApi.call("DELETE", `/tasks/${id}?version=${t.version}`);
  }
  for (const d of (await sApi.call("GET", "/push/subscriptions")).body?.items ?? []) {
    await sApi.call("DELETE", `/push/subscriptions/${d.id}`);
  }
  await sApi.call("POST", "/notifications/read-all");
  await mApi.call("POST", "/notifications/read-all");
  await mApi.ctx.close();
  await sApi.ctx.close();
  await browser.close();
  server.close();
}

console.log(`pemeriksaan: ${checks}, gagal: ${fails.length}, login sungguhan: ${realLogins}`);
process.exit(fails.length ? 1 : 0);
