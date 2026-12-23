// Uji browser revisi 64 tahap N3 (docs/notifikasi.md bagian 5 dan 10): Web Push di 1280 dan 360 px, tanpa layanan
// push sungguhan.
//   - Layanan push tiruan HTTPS di proses ini (127.0.0.1:9443, diizinkan backend lewat PUSH_TEST_HOSTS). Isi yang
//     diterima didekripsi dengan kunci langganan uji, jadi enkripsi RFC 8291 dibuktikan bolak-balik.
//   - PushManager.subscribe dan getSubscription diganti lewat addInitScript; service worker /sw.js tetap didaftarkan
//     sungguhan.
//   - Profil: aktifkan dari izin default, "Perangkat ini", push sampai saat jadi PIC, isi tanpa nama pelaku, state
//     memuat, kosong, galat, server mati, izin diblokir, tata letak, kontras, keyboard.
//   - Revisi 69: perangkat ini tidak punya tombol (notifikasi wajib); perangkat lain dihapus dengan Hapus, push ke
//     perangkat itu berhenti sementara perangkat ini tetap menerima.
//   - Keluar akun mencabut langganan di browser (logout dicegat supaya sesi tersimpan Staf tetap sah).
//   - Revisi 67: izin granted tanpa pendaftaran (keadaan sesudah login ulang) terdaftar otomatis dan menerima push.
//   - Revisi 70: isi push PIC dijalankan di service worker: notifikasi tampil seperti dulu (tanpa requireInteraction),
//     baik tab terlihat maupun tersembunyi, dan tidak ada toast panggilan.
//   - Revisi 81: push "Disebut di komentar" tanpa nama penyebut dan isi komentar, membuka kartu dan komentarnya;
//     tidak dikirim bila wb_mention dibisukan.
//
// Backend uji harus dijalankan dengan VAPID_* dan PUSH_TEST_HOSTS=127.0.0.1:9443. Sertifikat tiruan:
//   openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 1 -subj /CN=127.0.0.1 \
//     -keyout $PUSH_MOCK_DIR/key.pem -out $PUSH_MOCK_DIR/cert.pem
// Cara menjalankan (dari scripts/e2e):
//   PUSH_MOCK_DIR=<folder sertifikat> E2E_BASE=http://localhost:5175 node uji-r64-n3.mjs
import crypto from "node:crypto";
import fs from "node:fs";
import https from "node:https";
import path from "node:path";
import { chromium } from "playwright-core";
import { api, contrastOf, layout, realLogins, session, wbHome } from "./sesi.mjs";
import { swClear, swPush } from "./sw-push.mjs";

const BASE = process.env.E2E_BASE || "http://localhost:5173";
const MOCK = "127.0.0.1:9443";
const certDir = process.env.PUSH_MOCK_DIR;
if (!certDir) {
  console.error("PUSH_MOCK_DIR kosong.");
  process.exit(2);
}

let checks = 0;
const fails = [];
const expect = (ok, where, msg) => {
  checks++;
  if (!ok) fails.push(`${where}: ${msg}`);
};

// Layanan push tiruan.
const received = [];
const mock = https.createServer(
  { key: fs.readFileSync(path.join(certDir, "key.pem")), cert: fs.readFileSync(path.join(certDir, "cert.pem")) },
  (req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      received.push({ path: req.url, headers: req.headers, body: Buffer.concat(chunks) });
      res.writeHead(201).end();
    });
  },
);
await new Promise((r) => mock.listen(9443, "127.0.0.1", r));
const waitPush = async (pathPart, ms) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const hit = received.find((r) => r.path.includes(pathPart));
    if (hit) return hit;
    await new Promise((r) => setTimeout(r, 150));
  }
  return null;
};

// Kunci langganan uji dan dekripsi aes128gcm (RFC 8188 dan 8291), seperti yang dilakukan browser.
const ua = crypto.createECDH("prime256v1");
ua.generateKeys();
const authSecret = crypto.randomBytes(16);
const b64u = (b) => Buffer.from(b).toString("base64url");
function decrypt(body) {
  const salt = body.subarray(0, 16);
  const idlen = body[20];
  const asPub = body.subarray(21, 21 + idlen);
  const ct = body.subarray(21 + idlen);
  const shared = ua.computeSecret(asPub);
  const info = Buffer.concat([Buffer.from("WebPush: info\0"), ua.getPublicKey(), asPub]);
  const ikm = Buffer.from(crypto.hkdfSync("sha256", shared, authSecret, info, 32));
  const cek = Buffer.from(crypto.hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(crypto.hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
  const d = crypto.createDecipheriv("aes-128-gcm", cek, nonce);
  d.setAuthTag(ct.subarray(ct.length - 16));
  let plain = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  let end = plain.length;
  while (end > 0 && plain[end - 1] === 0) end--;
  return JSON.parse(plain.subarray(0, end - 1).toString("utf8"));
}

// Pengganti PushManager. Langganan disimpan di localStorage supaya tetap ada setelah muat ulang, seperti aslinya.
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
const staf = await session(browser, BASE, "staf");
const mgr = await session(browser, BASE, "manajer");
const mApi = await api(browser, BASE, mgr.state);
const sApi = await api(browser, BASE, staf.state);
const made = [];
const stamp = Date.now();
const errors = [];
const taskOf = async (id) => (await mApi.call("GET", `/tasks/${id}`)).body?.task;
const newTask = async (label) => {
  const r = await mApi.call("POST", "/tasks", { title: `E2E r64 N3 ${stamp} ${label}`, urgency: "low", pic_ids: [staf.user.id] });
  made.push(r.body.id);
  return r.body.id;
};

async function stafPage(width, { denied = false, ask = false } = {}) {
  const ctx = await browser.newContext({ storageState: staf.state, viewport: { width, height: 900 } });
  if (!denied && !ask) await ctx.grantPermissions(["notifications"], { origin: BASE });
  const device = `e2e-${stamp}-${width}${denied ? "-tolak" : ""}`;
  await ctx.addInitScript(fakePush, {
    endpoint: `https://${MOCK}/push/${device}`,
    p256dh: b64u(ua.getPublicKey()),
    auth: b64u(authSecret),
  });
  // Revisi 69: tanpa penanda Matikan, izin granted langsung mendaftar otomatis. Alur Aktifkan di Profil dimulai dari
  // izin default tiruan yang berubah granted saat dialog izin dijawab.
  if (ask) {
    await ctx.addInitScript(() => {
      Object.defineProperty(Notification, "permission", { get: () => localStorage.getItem("e2e-perm") || "default" });
      Notification.requestPermission = async () => (localStorage.setItem("e2e-perm", "granted"), "granted");
    });
  }
  if (denied) {
    await ctx.addInitScript(() => {
      Object.defineProperty(Notification, "permission", { get: () => "denied" });
    });
  }
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`${width} ${e}`));
  page.on("console", (m) => {
    if (m.type() === "error" && /Content Security Policy|Refused to/.test(m.text())) errors.push(`${width} CSP ${m.text()}`);
  });
  return { ctx, page, device };
}

try {
  for (const width of [1280, 360]) {
    const W = `${width}px`;
    const { ctx, page, device } = await stafPage(width, { ask: true });
    const section = page.getByTestId("push-devices");

    // State memuat dan galat daftar perangkat (rute dicegat), lalu Coba lagi.
    let failList = true;
    await page.route(
      (u) => new URL(u).pathname === "/api/push/subscriptions",
      async (route) => {
        if (route.request().method() === "GET" && failList) {
          await new Promise((r) => setTimeout(r, 600));
          return route.fulfill({ status: 500, contentType: "application/json", body: '{"error":{"code":"internal","message":"Daftar perangkat tidak bisa dimuat."}}' });
        }
        return route.fallback();
      },
    );
    await page.goto(`${BASE}/profil`);
    await section.waitFor({ timeout: 8000 });
    expect(await section.getByRole("status").filter({ hasText: "Memuat perangkat" }).isVisible(), W, "state memuat");
    const retry = section.getByRole("button", { name: "Coba lagi" });
    await retry.waitFor({ timeout: 5000 }).catch(() => {});
    expect(await retry.isVisible(), W, "state galat dengan Coba lagi");
    failList = false;
    await retry.click();
    await section.getByText("Belum ada perangkat yang menerima notifikasi.").waitFor({ timeout: 5000 }).catch(() => {});
    expect(await section.getByText("Belum ada perangkat yang menerima notifikasi.").isVisible(), W, "state kosong");
    await page.unroute((u) => new URL(u).pathname === "/api/push/subscriptions");

    // Aktifkan dengan keyboard.
    const enable = section.getByRole("button", { name: "Aktifkan notifikasi di perangkat ini" });
    expect(await enable.isVisible(), W, "tombol aktifkan");
    const lay = await layout(page);
    expect(!lay.overflow && lay.small.length === 0, W, `tata letak Profil ${JSON.stringify(lay)}`);
    await enable.focus();
    await page.keyboard.press("Enter");
    await section.getByRole("status").filter({ hasText: "Notifikasi aktif di perangkat ini." }).waitFor({ timeout: 8000 }).catch(() => {});
    expect(await section.getByText("Notifikasi aktif di perangkat ini.").isVisible(), W, "status aktif");
    const items = section.getByTestId("push-device");
    expect((await items.count()) === 1 && ((await items.first().textContent()) ?? "").includes("Perangkat ini"), W, "perangkat ini di daftar");
    expect((await enable.count()) === 0, W, "tombol aktifkan masih ada");
    const reg = await page.evaluate(async () => (await navigator.serviceWorker.getRegistration("/"))?.active?.scriptURL ?? null);
    expect(reg?.endsWith("/sw.js"), W, `service worker: ${reg}`);
    const c = await contrastOf(items.first().locator("p.text-ink-muted"));
    expect(c >= 4.5, W, `kontras teks perangkat ${c.toFixed(2)}`);
    const lay2 = await layout(page);
    expect(!lay2.overflow && lay2.small.length === 0, W, `tata letak daftar ${JSON.stringify(lay2)}`);

    // Push sampai ke layanan tiruan saat Staf dijadikan PIC.
    const id = await newTask(`${width} pic`);
    const hit = await waitPush(device, 8000);
    expect(!!hit, W, "push tidak sampai ke layanan tiruan");
    if (hit) {
      expect(hit.headers["content-encoding"] === "aes128gcm" && hit.headers.ttl === "86400" && hit.headers.urgency === "normal", W, `header ${JSON.stringify(hit.headers)}`);
      expect(/^vapid t=.+, k=.+/.test(hit.headers.authorization ?? ""), W, "header VAPID");
      let msg = null;
      try {
        msg = decrypt(hit.body);
      } catch (e) {
        expect(false, W, `dekripsi gagal: ${e}`);
      }
      if (msg) {
        expect(msg.title.startsWith(`${id} E2E r64 N3`) && msg.body === "Kamu jadi PIC task ini" && msg.url === `/task/${id}`, W, `isi push ${JSON.stringify(msg)}`);
        expect(!JSON.stringify(msg).includes(mgr.user.name), W, "isi push memuat nama pelaku");
        expect(msg.kind === undefined, W, `isi push PIC membawa kind ${msg.kind}`);
        for (const hidden of [false, true]) {
          const H = `${W} sw ${hidden ? "tersembunyi" : "terlihat"}`;
          const run = await swPush(page, BASE, { ...msg, tag: `${msg.tag}-${hidden}` }, { hidden });
          expect(run.visibility.every((v) => v === (hidden ? "hidden" : "visible")), H, `keadaan tab ${JSON.stringify(run.visibility)}`);
          expect(run.shown.length === 1 && !run.shown[0].requireInteraction && run.shown[0].title === msg.title, H, `notifikasi ${JSON.stringify(run.shown)}`);
          expect((await page.getByTestId("panggil-toast").count()) === 0, H, "toast panggilan muncul untuk PIC");
          await swClear(run.sw);
        }
      }
    }

    // Muat ulang: aplikasi memperbarui langganan, perangkat tetap dikenali.
    await page.reload();
    await items.first().waitFor({ timeout: 8000 });
    expect(((await items.first().textContent()) ?? "").includes("Perangkat ini"), W, "perangkat ini setelah muat ulang");

    // Revisi 69: perangkat ini tanpa tombol. Perangkat lain (didaftarkan lewat API) dihapus dengan Hapus: barisnya
    // hilang, focus ke judul, push ke perangkat itu berhenti, perangkat ini tetap menerima.
    expect((await items.first().getByRole("button").count()) === 0, W, "perangkat ini masih punya tombol");
    const other = `${device}-lain`;
    const put = await sApi.call("PUT", "/push/subscriptions", {
      endpoint: `https://${MOCK}/push/${other}`,
      keys: { p256dh: b64u(ua.getPublicKey()), auth: b64u(authSecret) },
    });
    expect(put.status === 200, W, `daftar perangkat lain ${put.status}`);
    await page.reload();
    await items.nth(1).waitFor({ timeout: 8000 }).catch(() => {});
    expect((await items.count()) === 2, W, `dua perangkat di daftar: ${await items.count()}`);
    const del = section.getByRole("button", { name: /^Hapus .* dari daftar notifikasi$/ });
    expect((await del.count()) === 1, W, `tombol Hapus hanya untuk perangkat lain: ${await del.count()}`);
    const delBox = await del.boundingBox();
    expect(delBox && delBox.height >= 44, W, `tinggi Hapus ${delBox?.height}`);
    await del.click();
    await section.getByRole("status").filter({ hasText: "dihapus dari daftar notifikasi" }).waitFor({ timeout: 5000 }).catch(() => {});
    expect((await items.count()) === 1, W, "perangkat lain masih di daftar");
    expect(await page.evaluate(() => document.activeElement?.id === "push-title"), W, "focus tidak ke judul bagian");
    received.length = 0;
    await newTask(`${width} hapus`);
    expect(!!(await waitPush(device, 8000)), W, "perangkat ini berhenti menerima setelah perangkat lain dihapus");
    expect(!received.some((r) => r.path.includes(other)), W, "push tetap dikirim ke perangkat yang dihapus");

    // Server tanpa VAPID dan izin diblokir.
    await page.route("**/api/push/key", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: '{"enabled":false}' }),
    );
    await page.reload();
    await section.getByText("Notifikasi perangkat belum diaktifkan di server.").waitFor({ timeout: 5000 }).catch(() => {});
    expect(await section.getByText("Notifikasi perangkat belum diaktifkan di server.").isVisible(), W, "pesan server mati");
    await ctx.close();
    const blocked = await stafPage(width, { denied: true });
    await blocked.page.goto(`${BASE}/profil`);
    const denied = blocked.page.getByTestId("push-denied");
    await denied.waitFor({ timeout: 8000 }).catch(() => {});
    expect(await denied.isVisible(), W, "petunjuk izin diblokir");
    expect((await blocked.page.getByRole("button", { name: "Aktifkan notifikasi di perangkat ini" }).count()) === 0, W, "tombol aktifkan saat diblokir");
    await blocked.ctx.close();

    // Keluar akun mencabut langganan di browser. Logout dicegat (204): logout sungguhan mengakhiri sesi Staf di semua
    // perangkat, termasuk sesi tersimpan uji lain. Penghapusan di server saat logout diuji TestLanggananPush.
    // Revisi 67: izin granted dan server tanpa langganan (keadaan sesudah login ulang) langsung terdaftar otomatis
    // dan menerima push.
    const out = await stafPage(width);
    await out.page.route("**/api/auth/logout", (route) => route.fulfill({ status: 204 }));
    received.length = 0;
    await out.page.goto(`${BASE}/profil`);
    const sec = out.page.getByTestId("push-devices");
    await sec.getByTestId("push-device").first().waitFor({ timeout: 8000 }).catch(() => {});
    expect(((await sec.getByTestId("push-device").first().textContent().catch(() => "")) ?? "").includes("Perangkat ini"), W, "login ulang dengan izin granted tidak terdaftar otomatis");
    expect((await sec.getByRole("button", { name: "Aktifkan notifikasi di perangkat ini" }).count()) === 0, W, "tombol aktifkan tampil padahal terdaftar otomatis");
    const autoId = await newTask(`${width} otomatis`);
    const autoHit = await waitPush(device, 8000);
    expect(!!autoHit, W, "push tidak sampai setelah terdaftar otomatis");
    if (autoHit) expect(decrypt(autoHit.body).url === `/task/${autoId}`, W, "isi push setelah terdaftar otomatis");
    const logoutBtn =
      width === 360
        ? out.page.locator("main").getByRole("button", { name: "Keluar", exact: true })
        : out.page.locator("header").getByRole("button", { name: "Keluar", exact: true });
    await logoutBtn.click();
    await out.page.waitForURL(/\/login/, { timeout: 8000 }).catch(() => {});
    const left = await out.page.evaluate(() => localStorage.getItem("e2e-push-sub"));
    expect(left === null, W, `langganan browser setelah keluar: ${left}`);
    await out.ctx.close();
    for (const d of (await sApi.call("GET", "/push/subscriptions")).body.items) {
      await sApi.call("DELETE", `/push/subscriptions/${d.id}`);
    }
  }
  // Revisi 81: disebut di komentar Whiteboard. Isi push tanpa nama penyebut dan tanpa isi komentar, membuka kartu dan
  // komentarnya; bila jenis wb_mention dibisukan, push tidak dikirim.
  {
    const W = "wb_mention";
    const dev = `n3-sebut-${stamp}`;
    const put = await sApi.call("PUT", "/push/subscriptions", {
      endpoint: `https://${MOCK}/push/${dev}`,
      keys: { p256dh: b64u(ua.getPublicKey()), auth: b64u(authSecret) },
    });
    expect(put.status === 200, W, `daftar perangkat ${put.status}`);
    const title = `E2E r64 N3 sebut ${stamp}`;
    const holder = (await sApi.call("POST", `/whiteboard/boards/${await wbHome(sApi.call)}/cards`, { kind: "board", title, x: 9700, y: 9700, w: 200, h: 120 })).body.card;
    try {
      const board = holder.ref.id;
      const note = (await sApi.call("POST", `/whiteboard/boards/${board}/cards`, { kind: "note", x: 0, y: 0, w: 240, h: 160 })).body.card;
      received.length = 0;
      const c = await mApi.call("POST", `/whiteboard/boards/${board}/cards/${note.id}/comments`, { body: `rahasia N3 untuk <@${staf.user.id}>` });
      expect(c.status === 201, W, `komentar ${c.status}`);
      const comment = (await sApi.call("GET", `/whiteboard/boards/${board}/cards/${note.id}/comments`)).body?.comments?.[0];
      const hit = await waitPush(dev, 8000);
      expect(!!hit, W, "push sebutan tidak sampai");
      if (hit && comment) {
        expect(hit.headers.urgency === "normal", W, `urgency ${hit.headers.urgency}`);
        const msg = decrypt(hit.body);
        expect(
          msg.title === "Disebut di komentar" && msg.body === `Kamu disebut di komentar papan ${title}` && msg.url === `/whiteboard/${board}?kartu=${note.id}&komentar=${comment.id}`,
          W,
          `isi push ${JSON.stringify(msg)}`,
        );
        const raw = JSON.stringify(msg);
        expect(!raw.includes(mgr.user.name) && !raw.includes("rahasia"), W, "isi push memuat nama penyebut atau isi komentar");
      }
      const before = (await sApi.call("GET", "/notifications/settings")).body;
      await sApi.call("PUT", "/notifications/settings", { push_muted_kinds: [...before.push_muted_kinds, "wb_mention"], reminder_enabled: before.reminder_enabled });
      try {
        received.length = 0;
        await mApi.call("POST", `/whiteboard/boards/${board}/cards/${note.id}/comments`, { body: `lagi <@${staf.user.id}>` });
        expect(!(await waitPush(dev, 3000)), W, "push tetap dikirim padahal wb_mention dibisukan");
      } finally {
        await sApi.call("PUT", "/notifications/settings", before);
      }
    } finally {
      await sApi.call("POST", `/whiteboard/boards/${await wbHome(sApi.call)}/cards/delete`, { ids: [holder.id] });
      for (const d of (await sApi.call("GET", "/push/subscriptions")).body.items) {
        await sApi.call("DELETE", `/push/subscriptions/${d.id}`);
      }
      await sApi.call("POST", "/notifications/read-all");
    }
  }
  expect(errors.length === 0, "galat halaman", errors.join(" | "));
} finally {
  for (const f of fails) console.log("GAGAL", f);
  for (const id of made) {
    const t = await taskOf(id);
    if (t) await mApi.call("DELETE", `/tasks/${id}?version=${t.version}`);
  }
  await mApi.call("POST", "/notifications/read-all");
  await mApi.ctx.close();
  await sApi.ctx.close();
  await browser.close();
  mock.close();
}

console.log(`pemeriksaan: ${checks}, gagal: ${fails.length}, login sungguhan: ${realLogins}`);
process.exit(fails.length ? 1 : 0);
