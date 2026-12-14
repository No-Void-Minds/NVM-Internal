// Uji revisi 69 gerbang notifikasi wajib (docs/notifikasi.md bagian 13), sebagai Staf, dengan PushManager dan izin
// Notification tiruan. Melengkapi uji-r64-ajakan (muncul, Aktifkan, izin ditolak, terdaftar otomatis, VAPID mati,
// akun layanan):
//   - fokus terkunci di gerbang (Tab dan Shift+Tab tidak keluar), judul dan aria-labelledby, Escape tidak menutup,
//     konten di belakang inert; 320, 768, dan 1280 px tanpa gulir horizontal dengan tap target 44 px; reduced motion;
//   - panduan buka blokir browser yang terdeteksi: Edge, Chrome, Firefox, Brave (termasuk layanan push Google);
//   - tanpa PushManager: panduan, Lanjut, banner permanen tanpa tombol tutup yang tetap ada setelah muat ulang,
//     tab baru menampilkan panduan lagi;
//   - server push 500 atau jaringan putus: tanpa gerbang, banner peringatan, coba lagi otomatis tiap menit (jam
//     dipercepat) sampai gerbang Aktifkan muncul; PUT langganan 500 saat izin granted juga tidak mengunci;
//   - layanan push yang ditolak server (400): dianggap tidak didukung, boleh masuk;
//   - banner tidak tampil di kanvas Whiteboard;
//   - kontras teks gerbang dan banner.
// Backend uji harus punya VAPID_* (GET /push/key enabled). Push tidak dikirim di sini.
// Cara menjalankan (dari scripts/e2e): E2E_BASE=http://localhost:5175 node uji-r69-gerbang.mjs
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
const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const FIREFOX = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0";

function fake({ initial, endpoint, p256dh, auth, noPush, brave }) {
  localStorage.setItem("nvm-e2e-gerbang", "1");
  if (brave) Object.defineProperty(navigator, "brave", { value: { isBrave: async () => true } });
  if (noPush) {
    delete window.PushManager;
    return;
  }
  Object.defineProperty(Notification, "permission", { get: () => localStorage.getItem("e2e-perm") || initial });
  Notification.requestPermission = async () => (localStorage.setItem("e2e-perm", "granted"), "granted");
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
    const key = btoa(String.fromCharCode(...new Uint8Array(opts.applicationServerKey)));
    localStorage.setItem("e2e-push-sub", key);
    return make(key);
  };
}

async function open(width, { initial = "default", noPush = false, brave = false, userAgent, reducedMotion, height = 800 } = {}) {
  const ctx = await browser.newContext({ storageState: staf.state, viewport: { width, height }, ...(userAgent ? { userAgent } : {}), ...(reducedMotion ? { reducedMotion } : {}) });
  await ctx.addInitScript(fake, { initial, endpoint: `https://127.0.0.1:9443/push/gerbang-${width}-${Date.now()}`, ...keys, noPush, brave });
  const page = await ctx.newPage();
  return { ctx, page };
}

const gate = (page) => page.locator("dialog[open][data-testid=push-gate]");
async function gateShown(page) {
  await gate(page).waitFor({ timeout: 8000 }).catch(() => {});
  return (await gate(page).count()) === 1;
}
async function settled(page) {
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1200);
}
const devices = async () => (await sApi.call("GET", "/push/subscriptions")).body?.items ?? [];
async function clearDevices() {
  for (const d of await devices()) await sApi.call("DELETE", `/push/subscriptions/${d.id}`);
}

try {
  await clearDevices();

  // 1. Aksesibilitas dan tata letak di 320, 768, 1280.
  for (const width of [320, 768, 1280]) {
    const W = `${width}px`;
    const { ctx, page } = await open(width);
    await page.goto(`${BASE}/timeline`);
    expect(await gateShown(page), W, "gerbang muncul");
    const g = gate(page);
    const label = await g.getAttribute("aria-labelledby");
    expect(!!label && (await page.locator(`[id="${label}"]`).textContent())?.includes("Aktifkan notifikasi"), W, "judul lewat aria-labelledby");
    // Konten di belakang dialog modal inert: elemennya tidak bisa difokus.
    const inert = await page.evaluate(() => {
      const a = document.querySelector("header a, header button");
      a?.focus();
      return document.activeElement !== a;
    });
    expect(inert, W, "konten di belakang gerbang masih bisa difokus");
    for (const key of ["Tab", "Shift+Tab"]) {
      let inside = true;
      for (let i = 0; i < 6; i++) {
        await page.keyboard.press(key);
        inside &&= await page.evaluate(() => !!document.activeElement?.closest("dialog[open]") || document.activeElement === document.body);
      }
      expect(inside, W, `${key} keluar dari gerbang`);
    }
    await page.keyboard.press("Escape");
    expect((await gate(page).count()) === 1, W, "Escape menutup gerbang");
    const lay = await layout(page);
    expect(!lay.overflow && lay.small.length === 0, W, `tata letak ${JSON.stringify(lay)}`);
    for (const [name, loc] of [
      ["judul", g.getByRole("heading", { name: "Aktifkan notifikasi untuk memakai NVM" })],
      ["isi", g.getByText("Panggilan tim, PIC baru")],
      ["petunjuk", g.getByText("Browser akan bertanya. Pilih Izinkan.")],
      ["merek", g.getByText("NVM Internal")],
    ]) {
      const c = await contrastOf(loc);
      expect(c >= 4.5, W, `kontras ${name} ${c.toFixed(2)}`);
    }
    await ctx.close();
  }

  // 2. Reduced motion: gerbang tanpa animasi.
  {
    const { ctx, page } = await open(1280, { reducedMotion: "reduce" });
    await page.goto(`${BASE}/timeline`);
    expect(await gateShown(page), "reduced motion", "gerbang muncul");
    // Aturan global style.css memendekkan animasi dan transisi jadi 0,01 ms; yang diuji adalah tidak ada gerakan yang
    // terlihat, bukan tidak ada objek animasi sama sekali.
    const slow = await page.evaluate(() =>
      document
        .querySelector("dialog[open][data-testid=push-gate]")
        .getAnimations({ subtree: true })
        .map((a) => Number(a.effect?.getTiming().duration) || 0)
        .filter((d) => d > 1),
    );
    expect(slow.length === 0, "reduced motion", `animasi bergerak: ${slow.join(", ")} ms`);
    await ctx.close();
  }

  // 3. Panduan buka blokir per browser.
  for (const [name, opts, mustHave] of [
    ["Edge", {}, "Izin untuk situs ini"],
    ["Chrome", { userAgent: CHROME }, "Setelan situs"],
    ["Firefox", { userAgent: FIREFOX }, "Kirim notifikasi"],
    ["Brave", { brave: true }, "brave://settings/privacy"],
  ]) {
    const { ctx, page } = await open(360, { initial: "denied", ...opts });
    await page.goto(`${BASE}/timeline`);
    expect(await gateShown(page), name, "gerbang diblokir muncul");
    const g = gate(page);
    expect(await g.getByRole("heading", { name: "Izin notifikasi diblokir" }).isVisible(), name, "judul diblokir");
    const main = g.locator("section").first();
    expect((await main.getByRole("heading").textContent())?.trim() === name, name, `panduan utama ${await main.getByRole("heading").textContent()}`);
    expect((await main.textContent())?.includes(mustHave), name, `langkah ${name}`);
    expect(await g.getByRole("button", { name: "Cek lagi" }).isVisible(), name, "Cek lagi");
    await g.getByText("Panduan browser lain").click();
    expect((await g.locator("details[open] section").count()) === 3, name, "panduan browser lain");
    const lay = await layout(page);
    expect(!lay.overflow && lay.small.length === 0, name, `tata letak panduan ${JSON.stringify(lay)}`);
    const c = await contrastOf(main.locator("li").first());
    expect(c >= 4.5, name, `kontras langkah ${c.toFixed(2)}`);
    await ctx.close();
  }

  // 4. Tanpa PushManager: panduan, Lanjut, banner permanen; tab baru menampilkan panduan lagi.
  {
    const { ctx, page } = await open(360, { noPush: true });
    await page.goto(`${BASE}/timeline`);
    expect(await gateShown(page), "tanpa push", "gerbang panduan muncul");
    expect(await gate(page).getByRole("heading", { name: "Browser ini tidak mendukung notifikasi" }).isVisible(), "tanpa push", "judul tidak didukung");
    expect((await gate(page).getByRole("button", { name: /^Aktifkan/ }).count()) === 0, "tanpa push", "tombol Aktifkan ada");
    await gate(page).getByRole("button", { name: "Lanjut ke NVM tanpa notifikasi" }).click();
    await settled(page);
    expect((await gate(page).count()) === 0, "tanpa push", "Lanjut tidak menutup gerbang");
    const bar = page.getByTestId("push-banner");
    expect(await bar.getByText("Browser ini tidak menerima notifikasi NVM").isVisible(), "tanpa push", "banner tidak tampil");
    expect((await bar.getByRole("button").count()) === 0, "tanpa push", "banner punya tombol");
    const c = await contrastOf(bar.locator("p"));
    expect(c >= 4.5, "tanpa push", `kontras banner ${c.toFixed(2)}`);
    const lay = await layout(page);
    expect(!lay.overflow && lay.small.length === 0, "tanpa push", `tata letak banner ${JSON.stringify(lay)}`);
    await page.reload();
    await settled(page);
    expect((await gate(page).count()) === 0 && (await bar.isVisible()), "tanpa push", "setelah muat ulang: banner tetap, tanpa gerbang");
    await page.goto(`${BASE}/whiteboard`);
    await settled(page);
    expect((await page.getByTestId("push-banner").count()) === 0, "tanpa push", "banner tampil di kanvas Whiteboard");
    const second = await ctx.newPage();
    await second.goto(`${BASE}/timeline`);
    expect(await gateShown(second), "tanpa push", "tab baru tidak menampilkan panduan lagi");
    await ctx.close();
  }

  // 5. Server push galat: tanpa gerbang, banner, coba lagi otomatis tiap menit.
  for (const [label, failRoute] of [
    ["500", (r) => r.fulfill({ status: 500, contentType: "application/json", body: '{"error":{"code":"internal","message":"Galat."}}' })],
    ["jaringan", (r) => r.abort("connectionrefused")],
  ]) {
    const { ctx, page } = await open(1280);
    await page.clock.install();
    let broken = true;
    await page.route("**/api/push/key", (r) => (broken ? failRoute(r) : r.fallback()));
    await page.goto(`${BASE}/timeline`);
    await settled(page);
    expect((await gate(page).count()) === 0, `server ${label}`, "gerbang mengunci saat server galat");
    const bar = page.getByTestId("push-banner");
    expect(await bar.getByText("server sedang bermasalah").isVisible(), `server ${label}`, "banner peringatan");
    expect(await bar.getByRole("button", { name: "Coba sekarang" }).isVisible(), `server ${label}`, "tombol Coba sekarang");
    const c = await contrastOf(bar.locator("p"));
    expect(c >= 4.5, `server ${label}`, `kontras banner ${c.toFixed(2)}`);
    broken = false;
    await page.clock.runFor(61000);
    expect(await gateShown(page), `server ${label}`, "coba lagi otomatis tidak memunculkan gerbang sesudah server pulih");
    expect((await page.getByTestId("push-banner").count()) === 0, `server ${label}`, "banner tetap ada sesudah pulih");
    await ctx.close();
  }

  // 6. PUT langganan 500 saat izin granted: tidak mengunci; 400 dari server: dianggap tidak didukung.
  for (const [code, expectGate] of [
    [500, false],
    [400, true],
  ]) {
    const { ctx, page } = await open(1280, { initial: "granted" });
    await page.route("**/api/push/subscriptions", (r) =>
      r.request().method() === "PUT"
        ? r.fulfill({ status: code, contentType: "application/json", body: JSON.stringify({ error: { code: "x", message: "Layanan notifikasi browser ini tidak dikenal." } }) })
        : r.fallback(),
    );
    await page.goto(`${BASE}/timeline`);
    await settled(page);
    if (expectGate) {
      expect(await gateShown(page), `PUT ${code}`, "panduan tidak muncul");
      expect(await gate(page).getByText("Layanan notifikasi browser ini tidak dikenal.").isVisible(), `PUT ${code}`, "pesan server di panduan");
      expect(await gate(page).getByRole("button", { name: "Lanjut ke NVM tanpa notifikasi" }).isVisible(), `PUT ${code}`, "boleh lanjut");
    } else {
      expect((await gate(page).count()) === 0, `PUT ${code}`, "gerbang mengunci saat server galat");
      expect(await page.getByTestId("push-banner").isVisible(), `PUT ${code}`, "banner peringatan");
    }
    await ctx.close();
  }
} finally {
  for (const f of fails) console.log("GAGAL", f);
  await clearDevices();
  await sApi.ctx.close();
  await browser.close();
}

console.log(`pemeriksaan: ${checks}, gagal: ${fails.length}, login sungguhan: ${realLogins}`);
process.exit(fails.length ? 1 : 0);
