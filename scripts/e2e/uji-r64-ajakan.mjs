// Uji browser ajakan notifikasi perangkat (revisi 64, sesudah N5) di 1280 dan 360 px, sebagai Staf:
//   - muncul di atas konten saat izin "default", server punya VAPID, dan perangkat belum terdaftar;
//   - Nanti dan tombol tutup menyembunyikan 7 hari per perangkat, tetap tersembunyi setelah muat ulang;
//   - Aktifkan (PushManager tiruan, service worker /sw.js sungguhan) mendaftarkan perangkat lalu ajakan hilang;
//   - izin yang ditolak saat Aktifkan menampilkan pesan dan tautan ke Profil;
//   - tidak muncul untuk izin "denied" (Profil menampilkan cara membuka blokir), server tanpa VAPID (GET /push/key
//     dicegat {"enabled":false}, tanpa galat console), akun layanan (GET /auth/me dicegat is_service), di Profil, dan di Whiteboard;
//   - tata letak, tap target, kontras, keyboard;
//   - revisi 67: izin granted tanpa pendaftaran (keadaan sesudah logout lalu login) terdaftar otomatis tanpa ajakan,
//     memakai langganan PushManager yang masih ada bila cocok; penanda Matikan mencegahnya; subscribe yang gagal
//     memunculkan ajakan "Aktifkan lagi" yang mendaftarkan perangkat dan menghapus penanda.
// Izin Notification ditiru lewat addInitScript, karena Playwright hanya bisa memberi "granted" atau tidak sama sekali.
// Backend uji harus punya VAPID_* dan PUSH_TEST_HOSTS=127.0.0.1:9443 (endpoint tiruan); push tidak dikirim di sini.
// Cara menjalankan (dari scripts/e2e): E2E_BASE=http://localhost:5175 node uji-r64-ajakan.mjs
import crypto from "node:crypto";
import { chromium } from "playwright-core";
import { api, contrastOf, layout, realLogins, session } from "./sesi.mjs";

const BASE = process.env.E2E_BASE || "http://localhost:5173";
let checks = 0;
const fails = [];
const expect = (ok, where, msg) => {
  checks++;
  if (!ok) fails.push(`${where}: ${msg}`);
};

const browser = await chromium.launch({ channel: "msedge", headless: true });
const staf = await session(browser, BASE, "staf");
const sApi = await api(browser, BASE, staf.state);
const ecdh = crypto.createECDH("prime256v1");
ecdh.generateKeys();
const keys = { p256dh: ecdh.getPublicKey().toString("base64url"), auth: crypto.randomBytes(16).toString("base64url") };

// Izin awal dan jawaban dialog izin; keduanya diingat di localStorage supaya bertahan setelah muat ulang.
function fakeBrowser({ initial, answer, endpoint, p256dh, auth, seed }) {
  // seed dipasang sekali per tab (sessionStorage bertahan setelah muat ulang), seperti keadaan browser sebelum login.
  if (!sessionStorage.getItem("e2e-seeded")) {
    for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
    sessionStorage.setItem("e2e-seeded", "1");
  }
  Object.defineProperty(Notification, "permission", { get: () => localStorage.getItem("e2e-perm") || initial });
  Notification.requestPermission = async () => {
    localStorage.setItem("e2e-perm", answer);
    return answer;
  };
  const make = (key) => ({
    endpoint,
    options: { applicationServerKey: Uint8Array.from(atob(key), (c) => c.charCodeAt(0)).buffer },
    toJSON: () => ({ endpoint, expirationTime: null, keys: { p256dh, auth } }),
    unsubscribe: async () => (localStorage.removeItem("e2e-push-sub"), true),
  });
  PushManager.prototype.getSubscription = async function () {
    const key = localStorage.getItem("e2e-push-sub");
    return key ? make(key) : null;
  };
  PushManager.prototype.subscribe = async function (opts) {
    localStorage.setItem("e2e-sub-calls", String(Number(localStorage.getItem("e2e-sub-calls") ?? 0) + 1));
    if (localStorage.getItem("e2e-sub-fail") === "1") throw new DOMException("Layanan push tiruan menolak.", "AbortError");
    const key = btoa(String.fromCharCode(...new Uint8Array(opts.applicationServerKey)));
    localStorage.setItem("e2e-push-sub", key);
    return make(key);
  };
}

async function open(width, { initial = "default", answer = "granted", noVapid = false, service = false, seed = {} } = {}) {
  const ctx = await browser.newContext({ storageState: staf.state, viewport: { width, height: 800 } });
  await ctx.addInitScript(fakeBrowser, { initial, answer, endpoint: `https://127.0.0.1:9443/push/ajakan-${width}-${Date.now()}`, ...keys, seed });
  if (noVapid) await ctx.route("**/api/push/key", (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"enabled":false}' }));
  if (service)
    await ctx.route("**/api/auth/me", async (r) => {
      const res = await r.fetch();
      const body = await res.json();
      (body.user ?? body).is_service = true;
      await r.fulfill({ response: res, json: body });
    });
  const page = await ctx.newPage();
  return { ctx, page };
}

const prompt = (page) => page.getByTestId("push-prompt");
async function shown(page) {
  await prompt(page).waitFor({ timeout: 6000 }).catch(() => {});
  return (await prompt(page).count()) === 1;
}
// Untuk kasus "tidak muncul": tunggu jaringan tenang lalu beri waktu pemeriksaan async selesai.
async function absent(page) {
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1500);
  return (await prompt(page).count()) === 0;
}
const deviceCount = async () => ((await sApi.call("GET", "/push/subscriptions")).body?.items ?? []).length;
// Pendaftaran otomatis berjalan di latar setelah halaman dimuat; ditunggu sampai server melihatnya.
async function registered(ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if ((await deviceCount()) > 0) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}
async function clearDevices() {
  for (const d of (await sApi.call("GET", "/push/subscriptions")).body?.items ?? []) await sApi.call("DELETE", `/push/subscriptions/${d.id}`);
}

try {
  await clearDevices();
  for (const width of [1280, 360]) {
    const W = `${width}px`;

    // Muncul, tata letak, kontras, keyboard, lalu Nanti.
    {
      const { ctx, page } = await open(width);
      await page.goto(`${BASE}/timeline`);
      expect(await shown(page), W, "ajakan muncul untuk izin default");
      const p = prompt(page);
      expect((await p.getAttribute("role")) === "region", W, "ajakan berupa region");
      expect(await p.getByText("Dapatkan notifikasi task di perangkat ini?").isVisible(), W, "teks ajakan");
      const box = await p.boundingBox();
      const main = await page.locator("#konten").boundingBox();
      expect(box && main && box.y + box.height <= main.y + 1, W, "ajakan di atas konten, tidak menutupinya");
      expect(box && box.height <= (width < 768 ? 112 : 64), W, `tinggi ajakan ${box?.height}`);
      const lay = await layout(page);
      expect(!lay.overflow && lay.small.length === 0, W, `tata letak ${JSON.stringify(lay)}`);
      for (const [name, loc] of [
        ["teks", p.getByText("Dapatkan notifikasi")],
        ["Aktifkan", p.getByRole("button", { name: "Aktifkan" })],
        ["Nanti", p.getByRole("button", { name: "Nanti" })],
      ]) {
        const c = await contrastOf(loc);
        expect(c >= 4.5, W, `kontras ${name} ${c}`);
      }
      // Keyboard: Aktifkan, Nanti, dan Tutup bisa difokus berurutan dan focus terlihat.
      await p.getByRole("button", { name: "Aktifkan" }).focus();
      await page.keyboard.press("Tab");
      expect(await p.getByRole("button", { name: "Nanti" }).evaluate((b) => b === document.activeElement), W, "Tab ke Nanti");
      await page.keyboard.press("Tab");
      const close = p.getByRole("button", { name: "Tutup ajakan notifikasi" });
      expect(await close.evaluate((b) => b === document.activeElement), W, "Tab ke Tutup");
      expect(await close.evaluate((b) => getComputedStyle(b).outlineStyle !== "none"), W, "focus terlihat di Tutup");
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Enter");
      expect(await absent(page), W, "Nanti (Enter) menyembunyikan");
      expect(await page.evaluate(() => document.activeElement?.id === "konten"), W, "focus pindah ke konten");
      const until = await page.evaluate(() => Number(localStorage.getItem("nvm-push-ajakan")));
      const days = (until - Date.now()) / 86400000;
      expect(days > 6.9 && days <= 7, W, `ditunda 7 hari (${days.toFixed(2)})`);
      await page.reload();
      expect(await absent(page), W, "tetap tersembunyi setelah muat ulang");
      await page.goto(`${BASE}/task`);
      expect(await absent(page), W, "tetap tersembunyi di halaman lain");
      await ctx.close();
    }

    // Tombol tutup sama dengan Nanti; Profil dan Whiteboard tanpa ajakan.
    {
      const { ctx, page } = await open(width);
      await page.goto(`${BASE}/profil`);
      expect(await absent(page), W, "tidak muncul di Profil");
      await page.goto(`${BASE}/whiteboard`);
      expect(await absent(page), W, "tidak muncul di Whiteboard");
      await page.goto(`${BASE}/task`);
      expect(await shown(page), W, "muncul lagi di Task");
      await prompt(page).getByRole("button", { name: "Tutup ajakan notifikasi" }).click();
      expect(await absent(page), W, "Tutup menyembunyikan");
      await page.reload();
      expect(await absent(page), W, "Tutup: tetap tersembunyi setelah muat ulang");
      await ctx.close();
    }

    // Aktifkan mendaftarkan perangkat lalu ajakan hilang.
    {
      const { ctx, page } = await open(width);
      await page.goto(`${BASE}/timeline`);
      expect(await shown(page), W, "ajakan muncul sebelum Aktifkan");
      await prompt(page).getByRole("button", { name: "Aktifkan" }).click();
      await prompt(page).waitFor({ state: "detached", timeout: 8000 }).catch(() => {});
      expect((await prompt(page).count()) === 0, W, "ajakan hilang setelah Aktifkan");
      expect(await page.getByRole("status").filter({ hasText: "Notifikasi aktif di perangkat ini." }).count() === 1, W, "pengumuman aktif");
      const devices = (await sApi.call("GET", "/push/subscriptions")).body?.items ?? [];
      expect(devices.length === 1, W, `perangkat terdaftar: ${devices.length}`);
      const sw = await page.evaluate(async () => (await navigator.serviceWorker.getRegistration("/"))?.active?.scriptURL ?? null);
      expect(sw === `${BASE}/sw.js`, W, `service worker ${sw}`);
      await page.reload();
      expect(await absent(page), W, "tidak muncul lagi setelah aktif");
      await page.goto(`${BASE}/profil`);
      await page.getByTestId("push-device").first().waitFor({ timeout: 8000 }).catch(() => {});
      expect(await page.getByTestId("push-devices").getByText("Perangkat ini").isVisible(), W, "Profil menandai Perangkat ini");
      await ctx.close();
      await clearDevices();
    }

    // Dialog izin ditolak saat Aktifkan: pesan dan tautan ke Profil.
    {
      const { ctx, page } = await open(width, { answer: "denied" });
      await page.goto(`${BASE}/timeline`);
      expect(await shown(page), W, "ajakan muncul (akan ditolak)");
      await prompt(page).getByRole("button", { name: "Aktifkan" }).click();
      const alert = prompt(page).getByRole("alert");
      await alert.waitFor({ timeout: 5000 }).catch(() => {});
      expect((await alert.textContent())?.includes("Izin notifikasi diblokir di browser. Cara membukanya ada di Profil."), W, "pesan izin diblokir");
      const c = await contrastOf(alert);
      expect(c >= 4.5, W, `kontras pesan ${c}`);
      await prompt(page).getByRole("link", { name: "Buka Profil" }).click();
      await page.waitForURL(/\/profil$/);
      expect(await absent(page), W, "ajakan hilang di Profil");
      expect(await page.getByTestId("push-denied").isVisible(), W, "Profil menampilkan cara membuka blokir");
      expect((await sApi.call("GET", "/push/subscriptions")).body?.items?.length === 0, W, "tidak ada perangkat terdaftar");
      await ctx.close();
    }

    // Revisi 67: izin granted, server dan browser tanpa langganan (sesudah logout lalu login): terdaftar otomatis.
    {
      await clearDevices();
      const { ctx, page } = await open(width, { initial: "granted" });
      await page.goto(`${BASE}/timeline`);
      expect(await registered(), W, "login ulang dengan izin granted tidak terdaftar otomatis");
      expect(await absent(page), W, "ajakan muncul padahal terdaftar otomatis");
      expect((await page.evaluate(() => localStorage.getItem("e2e-sub-calls"))) === "1", W, "subscribe baru dipanggil sekali");
      await page.goto(`${BASE}/profil`);
      await page.getByTestId("push-device").first().waitFor({ timeout: 8000 }).catch(() => {});
      expect(await page.getByTestId("push-devices").getByText("Perangkat ini").isVisible(), W, "Profil menandai Perangkat ini setelah otomatis");
      await ctx.close();
    }

    // Langganan PushManager yang masih ada dengan kunci server yang sama dipakai ulang, tanpa subscribe baru.
    {
      await clearDevices();
      const serverKey = (await sApi.call("GET", "/push/key")).body.key;
      const b64 = Buffer.from(serverKey, "base64url").toString("base64");
      const { ctx, page } = await open(width, { initial: "granted", seed: { "e2e-push-sub": b64 } });
      await page.goto(`${BASE}/timeline`);
      expect(await registered(), W, "langganan lama tidak didaftarkan otomatis");
      expect((await page.evaluate(() => localStorage.getItem("e2e-sub-calls"))) === null, W, "subscribe baru dipanggil padahal langganan lama ada");
      await ctx.close();
    }

    // Penanda Matikan di browser ini: tidak didaftarkan ulang dan tanpa ajakan.
    {
      await clearDevices();
      const { ctx, page } = await open(width, { initial: "granted", seed: { "nvm-push-mati": "1" } });
      await page.goto(`${BASE}/timeline`);
      expect(await absent(page), W, "ajakan muncul setelah Matikan");
      await page.reload();
      expect(await absent(page), W, "ajakan muncul setelah Matikan dan muat ulang");
      expect((await deviceCount()) === 0, W, "terdaftar ulang padahal sudah Matikan");
      await ctx.close();
    }

    // Subscribe gagal: ajakan "Aktifkan lagi"; mengekliknya mendaftarkan perangkat dan menghapus penanda Matikan.
    {
      await clearDevices();
      const { ctx, page } = await open(width, { initial: "granted", seed: { "e2e-sub-fail": "1" } });
      await page.goto(`${BASE}/timeline`);
      expect(await shown(page), W, "ajakan Aktifkan lagi tidak muncul setelah gagal otomatis");
      const p = prompt(page);
      expect(await p.getByText("Notifikasi task di perangkat ini berhenti setelah login ulang").isVisible(), W, "teks ajakan Aktifkan lagi");
      const again = p.getByRole("button", { name: "Aktifkan lagi" });
      expect(await again.isVisible(), W, "tombol Aktifkan lagi");
      const c = await contrastOf(p.getByText("Notifikasi task di perangkat ini berhenti"));
      expect(c >= 4.5, W, `kontras teks Aktifkan lagi ${c}`);
      const lay = await layout(page);
      expect(!lay.overflow && lay.small.length === 0, W, `tata letak Aktifkan lagi ${JSON.stringify(lay)}`);
      await page.evaluate(() => localStorage.removeItem("e2e-sub-fail"));
      await again.click();
      await p.waitFor({ state: "detached", timeout: 8000 }).catch(() => {});
      expect((await p.count()) === 0, W, "ajakan hilang setelah Aktifkan lagi");
      expect((await deviceCount()) === 1, W, "Aktifkan lagi tidak mendaftarkan perangkat");
      expect((await page.evaluate(() => localStorage.getItem("nvm-push-mati"))) === null, W, "penanda Matikan masih ada setelah aktifkan manual");
      await ctx.close();
      await clearDevices();
    }

    // Tidak muncul: izin denied, server tanpa VAPID, akun layanan.
    for (const [label, opts] of [
      ["izin denied", { initial: "denied" }],
      ["server tanpa VAPID", { noVapid: true }],
      ["akun layanan", { service: true }],
    ]) {
      const { ctx, page } = await open(width, opts);
      const consoleErrors = [];
      page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
      await page.goto(`${BASE}/timeline`);
      expect(await absent(page), W, `tidak muncul: ${label}`);
      // Server tanpa VAPID menjawab 200 {"enabled":false}: tidak ada galat console di setiap muat halaman.
      expect(consoleErrors.length === 0, W, `galat console (${label}): ${consoleErrors.join(" | ")}`);
      await ctx.close();
    }
  }
} finally {
  for (const f of fails) console.log("GAGAL", f);
  await clearDevices();
  await sApi.ctx.close();
  await browser.close();
}

console.log(`pemeriksaan: ${checks}, gagal: ${fails.length}, login sungguhan: ${realLogins}`);
process.exit(fails.length ? 1 : 0);
