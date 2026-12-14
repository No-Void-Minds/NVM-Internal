// Uji browser notifikasi perangkat setelah login (revisi 64 sesudah N5, revisi 67, disesuaikan revisi 69: ajakan
// yang bisa ditunda diganti gerbang wajib) di 1280 dan 360 px, sebagai Staf:
//   - gerbang layar penuh muncul saat izin "default", server punya VAPID, dan perangkat belum terdaftar, juga di Profil
//     dan Whiteboard (revisi 69: tanpa pengecualian rute), tanpa tombol Nanti atau Tutup;
//   - Aktifkan (PushManager tiruan, service worker /sw.js sungguhan) mendaftarkan perangkat lalu gerbang hilang dan
//     tidak muncul lagi setelah muat ulang;
//   - izin yang ditolak saat Aktifkan berganti ke gerbang "Izin notifikasi diblokir" dengan panduan dan Cek lagi;
//   - tidak muncul untuk server tanpa VAPID (GET /push/key dicegat {"enabled":false}, tanpa galat console) dan akun
//     layanan; izin "denied" sejak awal langsung gerbang diblokir;
//   - tata letak, tap target, kontras, keyboard;
//   - revisi 67: izin granted tanpa pendaftaran (keadaan sesudah logout lalu login) terdaftar otomatis tanpa gerbang,
//     memakai langganan PushManager yang masih ada bila cocok; revisi 69: penanda lama nvm-push-mati diabaikan;
//     subscribe yang gagal memunculkan gerbang "Notifikasi belum bisa diaktifkan" dengan Coba lagi yang mendaftarkan.
// Izin Notification ditiru lewat addInitScript, karena Playwright hanya bisa memberi "granted" atau tidak sama sekali.
// Backend uji harus punya VAPID_* dan PUSH_TEST_HOSTS=127.0.0.1:9443 (endpoint tiruan); push tidak dikirim di sini.
// Kondisi gerbang lainnya (tanpa dukungan, iOS, server galat, fokus, 320 px) ada di uji-r69-gerbang.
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
  // Revisi 69: di build dev browser otomasi melewati gerbang kecuali penanda ini dipasang (PushGate.vue).
  localStorage.setItem("nvm-e2e-gerbang", "1");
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

const prompt = (page) => page.getByTestId("push-gate");
async function shown(page) {
  await page.locator("dialog[open][data-testid=push-gate]").waitFor({ timeout: 8000 }).catch(() => {});
  return (await page.locator("dialog[open][data-testid=push-gate]").count()) === 1;
}
// Untuk kasus "tidak muncul": tunggu jaringan tenang lalu beri waktu pemeriksaan async selesai.
async function absent(page) {
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1500);
  return (await page.locator("dialog[open][data-testid=push-gate]").count()) === 0;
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

    // Muncul, tata letak, kontras, keyboard; tidak ada Nanti, Tutup, atau Escape.
    {
      const { ctx, page } = await open(width);
      await page.goto(`${BASE}/timeline`);
      expect(await shown(page), W, "gerbang muncul untuk izin default");
      const p = prompt(page);
      expect(await p.getByRole("heading", { name: "Aktifkan notifikasi untuk memakai NVM" }).isVisible(), W, "judul gerbang");
      const box = await p.boundingBox();
      expect(box && box.width >= width - 1 && box.height >= 799, W, `gerbang layar penuh ${JSON.stringify(box)}`);
      const lay = await layout(page);
      expect(!lay.overflow && lay.small.length === 0, W, `tata letak ${JSON.stringify(lay)}`);
      for (const [name, loc] of [
        ["teks", p.getByText("Panggilan tim, PIC baru")],
        ["Aktifkan", p.getByRole("button", { name: "Aktifkan notifikasi" })],
      ]) {
        const c = await contrastOf(loc);
        expect(c >= 4.5, W, `kontras ${name} ${c}`);
      }
      expect((await p.getByRole("button", { name: /Nanti|Tutup/ }).count()) === 0, W, "tidak ada tombol Nanti atau Tutup");
      await page.keyboard.press("Escape");
      expect(await shown(page), W, "Escape tidak menutup gerbang");
      await p.getByRole("button", { name: "Aktifkan notifikasi" }).focus();
      expect(
        await p.getByRole("button", { name: "Aktifkan notifikasi" }).evaluate((b) => getComputedStyle(b).outlineStyle !== "none"),
        W,
        "focus terlihat di Aktifkan",
      );
      await page.reload();
      expect(await shown(page), W, "gerbang tetap ada setelah muat ulang");
      await ctx.close();
    }

    // Revisi 69: Profil dan Whiteboard juga digerbang.
    {
      const { ctx, page } = await open(width);
      await page.goto(`${BASE}/profil`);
      expect(await shown(page), W, "gerbang di Profil");
      await page.goto(`${BASE}/whiteboard`);
      expect(await shown(page), W, "gerbang di Whiteboard");
      await ctx.close();
    }

    // Aktifkan mendaftarkan perangkat lalu gerbang hilang.
    {
      const { ctx, page } = await open(width);
      await page.goto(`${BASE}/timeline`);
      expect(await shown(page), W, "gerbang muncul sebelum Aktifkan");
      await prompt(page).getByRole("button", { name: "Aktifkan notifikasi" }).click();
      expect(await absent(page), W, "gerbang hilang setelah Aktifkan");
      expect(await page.evaluate(() => document.activeElement?.id === "konten"), W, "focus pindah ke konten");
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

    // Dialog izin ditolak saat Aktifkan: gerbang berganti ke panduan buka blokir dengan Cek lagi.
    {
      const { ctx, page } = await open(width, { answer: "denied" });
      await page.goto(`${BASE}/timeline`);
      expect(await shown(page), W, "gerbang muncul (akan ditolak)");
      await prompt(page).getByRole("button", { name: "Aktifkan notifikasi" }).click();
      const h = prompt(page).getByRole("heading", { name: "Izin notifikasi diblokir" });
      await h.waitFor({ timeout: 5000 }).catch(() => {});
      expect(await h.isVisible(), W, "judul izin diblokir");
      expect(await prompt(page).getByRole("button", { name: "Cek lagi" }).isVisible(), W, "tombol Cek lagi");
      const c = await contrastOf(prompt(page).getByText("Browser ini memblokir notifikasi"));
      expect(c >= 4.5, W, `kontras pesan ${c}`);
      expect((await sApi.call("GET", "/push/subscriptions")).body?.items?.length === 0, W, "tidak ada perangkat terdaftar");
      // Izin dibuka di pengaturan browser lalu Cek lagi: kembali ke Aktifkan.
      await page.evaluate(() => localStorage.setItem("e2e-perm", "default"));
      await prompt(page).getByRole("button", { name: "Cek lagi" }).click();
      const ask = prompt(page).getByRole("button", { name: "Aktifkan notifikasi" });
      await ask.waitFor({ timeout: 5000 }).catch(() => {});
      expect(await ask.isVisible(), W, "Cek lagi sesudah blokir dibuka menampilkan Aktifkan");
      await ctx.close();
    }

    // Revisi 67: izin granted, server dan browser tanpa langganan (sesudah logout lalu login): terdaftar otomatis.
    {
      await clearDevices();
      const { ctx, page } = await open(width, { initial: "granted" });
      await page.goto(`${BASE}/timeline`);
      expect(await registered(), W, "login ulang dengan izin granted tidak terdaftar otomatis");
      expect(await absent(page), W, "gerbang muncul padahal terdaftar otomatis");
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

    // Revisi 69: penanda Matikan lama (revisi 67) diabaikan; perangkat didaftarkan ulang otomatis tanpa gerbang.
    {
      await clearDevices();
      const { ctx, page } = await open(width, { initial: "granted", seed: { "nvm-push-mati": "1" } });
      await page.goto(`${BASE}/timeline`);
      expect(await registered(), W, "penanda lama nvm-push-mati masih mencegah pendaftaran");
      expect(await absent(page), W, "gerbang muncul padahal terdaftar otomatis (penanda lama)");
      await ctx.close();
    }

    // Subscribe gagal walau izin granted: gerbang dengan panduan dan Coba lagi yang mendaftarkan perangkat.
    {
      await clearDevices();
      const { ctx, page } = await open(width, { initial: "granted", seed: { "e2e-sub-fail": "1" } });
      await page.goto(`${BASE}/timeline`);
      expect(await shown(page), W, "gerbang tidak muncul setelah gagal otomatis");
      const p = prompt(page);
      expect(await p.getByRole("heading", { name: "Notifikasi belum bisa diaktifkan" }).isVisible(), W, "judul gagal");
      const again = p.getByRole("button", { name: "Coba lagi" });
      expect(await again.isVisible(), W, "tombol Coba lagi");
      const c = await contrastOf(p.getByText("Browser ini menolak mendaftarkan perangkat"));
      expect(c >= 4.5, W, `kontras teks gagal ${c}`);
      const lay = await layout(page);
      expect(!lay.overflow && lay.small.length === 0, W, `tata letak gagal ${JSON.stringify(lay)}`);
      await page.evaluate(() => localStorage.removeItem("e2e-sub-fail"));
      await again.click();
      expect(await absent(page), W, "gerbang hilang setelah Coba lagi");
      expect((await deviceCount()) === 1, W, "Coba lagi tidak mendaftarkan perangkat");
      await ctx.close();
      await clearDevices();
    }

    // Izin denied sejak awal: langsung gerbang diblokir (revisi 69; dulu ajakan tidak muncul).
    {
      const { ctx, page } = await open(width, { initial: "denied" });
      await page.goto(`${BASE}/timeline`);
      expect(await shown(page), W, "gerbang untuk izin denied");
      expect(await prompt(page).getByRole("heading", { name: "Izin notifikasi diblokir" }).isVisible(), W, "judul diblokir sejak awal");
      await ctx.close();
    }

    // Tidak muncul: server tanpa VAPID, akun layanan.
    for (const [label, opts] of [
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
