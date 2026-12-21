// Uji revisi 69 Panggil tim (docs/notifikasi.md bagian 13), di 1280, 1920, dan 360 px.
// - API: sasaran divisi sendiri tanpa diri sendiri dan akun layanan; panggil per orang dan Semua; batas 1 menit per
//   orang dan 5 menit untuk Semua (429 dengan Retry-After); divisi lain, nonaktif, diri sendiri, pesan 201 karakter
//   ditolak; cocom tidak bisa memanggil atau dipanggil; Direksi memilih divisi; jenis panggilan tidak bisa dimatikan
//   di pengaturan; audit call_sent.
// - Lonceng penerima: "Kamu dipanggil <nama>" dengan pesannya. Push tiruan (bila PUSH_MOCK_DIR diisi): judul memuat
//   nama pemanggil, badan berisi pesan, Urgency high, kind panggilan.
// - Revisi 70, isi push tiruan dijalankan di service worker B: notifikasi selalu tampil dengan requireInteraction,
//   baik tab terlihat maupun tersembunyi; toast "Kamu dipanggil" (role alert, bisa ditutup) hanya saat tab terlihat;
//   klik notifikasi tidak memindahkan halaman yang terbuka. Di 1280 dan 360.
// - Browser: tombol Panggil di bar papan (1280), kartu di bawah To Do (1920), menu Lainnya membuka lembar (360);
//   state memuat, kosong, galat; pesan 429 di UI; tata letak, tap target, kontras, keyboard; akun layanan tanpa Panggil.
// - Revisi 75, isi Panggil yang sama di bar, kolom kiri, dan lembar: tanpa kalimat penjelasan dan jumlah ganda, cari
//   di atas daftar, "Semua anggota divisi" baris pertama, chip pilihan dengan tombol hapus 44 px yang bisa dipakai
//   lewat keyboard, galat 429 tepat di atas tombol, konfirmasi "Terkirim ke <n> orang, <jam>" lalu pilihan dan pesan
//   kosong, membuka Panggil di kolom kiri menutup To Do.
//
// Data uji (divisi "UJI R69 PANGGIL", akun "uji.r69p.*") dibuat sendiri lalu dihapus, jadi batas kirim tidak bentrok
// dengan run sebelumnya. Backend uji butuh DB dev versi 40; push tiruan butuh VAPID_* dan
// PUSH_TEST_HOSTS=127.0.0.1:9443 seperti uji-r64-n3.
// Cara menjalankan (dari scripts/e2e): PUSH_MOCK_DIR=<folder sertifikat> E2E_BASE=http://localhost:5175 node uji-r69-panggil.mjs
import crypto from "node:crypto";
import fs from "node:fs";
import https from "node:https";
import path from "node:path";
import { chromium } from "playwright-core";
import { api, contrastOf, layout, realLogins, session } from "./sesi.mjs";
import { swClear, swClick, swPush } from "./sw-push.mjs";

const BASE = process.env.E2E_BASE || "http://localhost:5173";
const MOCK = "127.0.0.1:9443";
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

// Layanan push tiruan dan dekripsi aes128gcm, sama dengan uji-r64-n3.
const received = [];
let mock = null;
if (process.env.PUSH_MOCK_DIR) {
  const dir = process.env.PUSH_MOCK_DIR;
  mock = https.createServer({ key: fs.readFileSync(path.join(dir, "key.pem")), cert: fs.readFileSync(path.join(dir, "cert.pem")) }, (req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      received.push({ path: req.url, headers: req.headers, body: Buffer.concat(chunks) });
      res.writeHead(201).end();
    });
  });
  await new Promise((r) => mock.listen(9443, "127.0.0.1", r));
}
const waitPush = async (part, ms) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const hit = received.find((r) => r.path.includes(part));
    if (hit) return hit;
    await new Promise((r) => setTimeout(r, 150));
  }
  return null;
};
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
  const plain = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  let end = plain.length;
  while (end > 0 && plain[end - 1] === 0) end--;
  return JSON.parse(plain.subarray(0, end - 1).toString("utf8"));
}

const S = {};
for (const r of ["direksi", "admin", "staf"]) S[r] = await session(browser, BASE, r);
const A = {};
for (const r of Object.keys(S)) A[r] = await api(browser, BASE, S[r].state);

let divId = 0;
let oldViews = null;
const divName = `UJI R69 PANGGIL ${stamp}`;
const users = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Akun uji dengan sandi acak: dibuat Direksi, login, lalu ganti sandi. 429 dari limiter login: tunggu lalu ulangi.
async function makeUser(role, label, name) {
  const username = `uji.r69p.${label}.${stamp}`;
  const temp = crypto.randomBytes(12).toString("base64url");
  const r = await A.direksi.call("POST", "/users", { name, username, role, division_id: divId, password: temp });
  expect(r.status === 201, `buat ${label}`, `${r.status} ${text(r)}`);
  const ctx = await browser.newContext();
  const post = async (url, data) => {
    for (let i = 0; i < 3; i++) {
      const res = await ctx.request.post(BASE + url, { headers: { Origin: BASE }, data });
      if (res.status() !== 429) return res;
      await wait(35000);
    }
    throw new Error(`${url} ${label}: limiter`);
  };
  const login = await post("/api/auth/login", { username, password: temp });
  if (login.status() !== 200) throw new Error(`login ${label}: ${login.status()}`);
  const ch = await post("/api/auth/change-password", { current_password: temp, new_password: crypto.randomBytes(15).toString("base64url") });
  expect(ch.status() < 300, `ganti sandi ${label}`, `${ch.status()}`);
  const u = { id: r.body.id, username, name, ctx };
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
    return { status: x.status(), body, headers: x.headers() };
  };
  users.push(u);
  return u;
}

async function pageOf(owner, width, height = 900) {
  const state = owner.ctx ? await owner.ctx.storageState() : owner.state;
  const phone = width < 768;
  const ctx = await browser.newContext({ storageState: state, viewport: { width, height }, ...(phone ? { isMobile: true, hasTouch: true } : {}) });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(`${width} ${e}`));
  return { ctx, p };
}

const calls = async (who) => ((await who.call("GET", "/notifications?limit=50")).body?.items ?? []).filter((n) => n.kind === "panggilan");

try {
  let r = await A.direksi.call("POST", "/divisions", { name: divName });
  expect(r.status === 201, "buat divisi uji", `${r.status} ${text(r)}`);
  divId = r.body.id;
  await A.direksi.call("POST", `/divisions/${divId}/activate`);
  // Revisi 78: divisi baru tidak otomatis masuk daftar lihat divisi direksi, padahal Panggil Direksi dibatasi ke daftar itu.
  const dirDiv = (await A.direksi.call("GET", "/auth/me")).body.user.division_id;
  const before = ((await A.direksi.call("GET", "/direksi-divisions")).body.divisions ?? []).find((d) => d.id === dirDiv);
  oldViews = { id: dirDiv, ids: before?.views ?? [] };
  r = await A.direksi.call("PUT", `/direksi-divisions/${dirDiv}/views`, { division_ids: [...oldViews.ids, divId] });
  expect(r.status === 200, "divisi uji masuk daftar lihat Direksi", `${r.status} ${text(r)}`);
  const caller = await makeUser("staff", "a", `Panggil A ${stamp}`);
  const b = await makeUser("staff", "b", `Panggil B ${stamp}`);
  const c = await makeUser("spv", "c", `Panggil C ${stamp}`);
  const m = await makeUser("manager", "m", `Panggil M ${stamp}`);
  const cocom = await makeUser("staff", "cocom", `Panggil Cocom ${stamp}`);
  r = await A.admin.call("POST", `/users/${cocom.id}/service`, { on: true });
  expect(r.status === 204 || r.status === 200, "cocom jadi akun layanan", `${r.status} ${text(r)}`);

  // 1. API: sasaran dan aturan.
  r = await caller.call("GET", "/panggil/targets");
  const ids = (r.body?.people ?? []).map((p) => p.id).sort();
  expect(r.status === 200 && !r.body.pick_division && r.body.division_id === divId, "sasaran Staf: divisi sendiri", text(r));
  expect(JSON.stringify(ids) === JSON.stringify([b.id, c.id, m.id].sort()), "sasaran tanpa diri sendiri dan cocom", text(r));
  for (const [label, body, code] of [
    ["diri sendiri", { user_ids: [caller.id], everyone: false, message: "" }, 400],
    ["akun layanan", { user_ids: [cocom.id], everyone: false, message: "" }, 400],
    ["divisi lain", { user_ids: [S.staf.user.id], everyone: false, message: "" }, 400],
    ["tanpa sasaran", { user_ids: [], everyone: false, message: "" }, 400],
    ["pesan 201", { user_ids: [b.id], everyone: false, message: "x".repeat(201) }, 400],
    ["memilih divisi lain", { division_id: S.staf.user.division_id, user_ids: [S.staf.user.id], everyone: false, message: "" }, 403],
  ]) {
    const x = await caller.call("POST", "/panggil", body);
    expect(x.status === code, `tolak ${label}`, `${x.status} ${text(x)}`);
  }
  expect((await cocom.call("GET", "/panggil/targets")).status === 403, "cocom tidak bisa membuka sasaran", "bukan 403");
  expect((await cocom.call("POST", "/panggil", { user_ids: [b.id], everyone: false, message: "" })).status === 403, "cocom tidak bisa memanggil", "bukan 403");
  r = await caller.call("PUT", "/notifications/settings", { push_muted_kinds: ["panggilan"], reminder_enabled: true });
  expect(r.status === 400, "panggilan tidak bisa dimatikan di pengaturan", `${r.status} ${text(r)}`);

  // Perangkat tiruan B untuk push.
  const device = `r69-panggil-${stamp}`;
  if (mock) {
    r = await b.call("PUT", "/push/subscriptions", { endpoint: `https://${MOCK}/push/${device}`, keys: { p256dh: b64u(ua.getPublicKey()), auth: b64u(authSecret) } });
    expect(r.status === 200, "perangkat tiruan B", `${r.status} ${text(r)}`);
  } else console.log("LEWATI push tiruan: PUSH_MOCK_DIR kosong");

  // 2. Panggil per orang lewat API, lonceng dan push.
  r = await caller.call("POST", "/panggil", { user_ids: [b.id], everyone: false, message: "Rapat di ruang 2" });
  expect(r.status === 201 && r.body?.sent === 1 && r.body.names?.[0] === b.name, "panggil B", `${r.status} ${text(r)}`);
  const nb = await calls(b);
  expect(nb.length === 1 && nb[0].actor_name === caller.name && nb[0].call_message === "Rapat di ruang 2", "lonceng B", JSON.stringify(nb));
  let msgCall = null;
  if (mock) {
    const hit = await waitPush(device, 8000);
    expect(!!hit, "push panggilan sampai", "tidak sampai");
    if (hit) {
      expect(hit.headers.urgency === "high", "push panggilan urgency high", hit.headers.urgency);
      const msg = decrypt(hit.body);
      expect(msg.title === `Kamu dipanggil ${caller.name}` && msg.body === "Rapat di ruang 2" && msg.url === "/" && msg.kind === "panggilan", "isi push panggilan", JSON.stringify(msg));
      msgCall = msg;
    }
  }
  r = await caller.call("POST", "/panggil", { user_ids: [b.id, c.id], everyone: false, message: "" });
  const retryAfter = Number(r.headers?.["retry-after"]);
  expect(r.status === 429 && retryAfter >= 1 && retryAfter <= 60 && r.body?.error?.message?.includes(b.name), "batas 1 menit per orang", `${r.status} ${retryAfter} ${text(r)}`);
  expect((await calls(c)).length === 0, "permintaan yang kena batas tidak mengirim apa pun", "C dipanggil");

  // 3. Semua anggota lewat API, lalu batas 5 menit.
  r = await m.call("POST", "/panggil", { user_ids: [], everyone: true, message: "" });
  expect(r.status === 201 && r.body?.sent === 3, "Manajer memanggil semua (A, B, C)", `${r.status} ${text(r)}`);
  r = await m.call("POST", "/panggil", { user_ids: [], everyone: true, message: "" });
  expect(r.status === 429 && Number(r.headers?.["retry-after"]) > 60 && /semua anggota divisi/.test(r.body?.error?.message ?? ""), "batas 5 menit untuk Semua", `${r.status} ${text(r)}`);
  const na = await calls(caller);
  expect(na.length === 1 && na[0].call_message === "", "lonceng tanpa pesan", JSON.stringify(na));

  // 4. Direksi memilih divisi, Admin juga bisa.
  r = await A.direksi.call("GET", "/panggil/targets");
  expect(r.status === 200 && r.body.pick_division && r.body.people.length === 0, "Direksi tanpa divisi: pilih dulu", text(r));
  r = await A.direksi.call("GET", `/panggil/targets?division=${divId}`);
  expect(r.status === 200 && r.body.people.length === 4, "Direksi melihat anggota divisi uji", text(r));
  r = await A.direksi.call("POST", "/panggil", { division_id: divId, user_ids: [c.id], everyone: false, message: "Dari Direksi" });
  expect(r.status === 201 && r.body.sent === 1, "Direksi memanggil C", `${r.status} ${text(r)}`);
  r = await A.admin.call("POST", "/panggil", { division_id: divId, user_ids: [m.id], everyone: false, message: "" });
  expect(r.status === 201 && r.body.sent === 1, "Admin memanggil M", `${r.status} ${text(r)}`);

  // 5. Audit.
  r = await A.direksi.call("GET", "/audit-logs?category=panggilan");
  const mine = (r.body?.entries ?? []).filter((e) => e.target?.id === String(divId));
  expect(r.status === 200 && mine.length === 4, "audit call_sent per panggilan", `${r.status} ${mine.length}`);

  // 5b. Revisi 70: isi push panggilan di service worker B, tab terlihat lalu tersembunyi.
  if (msgCall) {
    for (const width of [1280, 360]) {
      const W = `sw ${width}`;
      const { ctx, p } = await pageOf(b, width, 800);
      await p.goto(`${BASE}/task`);
      await p.waitForLoadState("networkidle");
      const toast = p.getByTestId("panggil-toast");
      const lihat = await swPush(p, BASE, msgCall);
      expect(lihat.visibility.includes("visible"), `${W} tab terlihat`, JSON.stringify(lihat.visibility));
      expect(lihat.shown.length === 1 && lihat.shown[0].requireInteraction && lihat.shown[0].title === msgCall.title, `${W} notifikasi tampil walau tab terlihat`, JSON.stringify(lihat.shown));
      const item = toast.getByRole("alert");
      await item.first().waitFor({ timeout: 3000 }).catch(() => {});
      const isi = (await item.first().textContent().catch(() => "")) ?? "";
      expect((await item.count()) === 1 && isi.includes(msgCall.title) && isi.includes("Rapat di ruang 2"), `${W} toast di tab terlihat`, isi || "tidak ada");
      const lay = await layout(p);
      expect(!lay.overflow && lay.small.length === 0, `${W} tata letak toast`, JSON.stringify(lay));
      if (width < 768) {
        const [t, bar] = await Promise.all([toast.boundingBox(), p.locator("nav.bar-bawah").boundingBox()]);
        expect(!!t && !!bar && t.y + t.height <= bar.y, `${W} toast di atas bar bawah`, JSON.stringify({ t, bar }));
      }
      expect((await contrastOf(item.first().locator("p").nth(1))) >= 4.5, `${W} kontras pesan toast`, "di bawah 4.5");
      // Tag sama tidak menumpuk: push yang sama lagi tetap satu notifikasi dan satu toast.
      const ulang = await swPush(p, BASE, msgCall);
      expect(ulang.shown.length === 1 && (await item.count()) === 1, `${W} tag yang sama tidak dobel`, `${ulang.shown.length} notifikasi, ${await item.count()} toast`);
      const before = p.url();
      await swClick(p, lihat.sw, msgCall.tag);
      expect(p.url() === before, `${W} klik notifikasi tidak memindahkan halaman`, `${before} ke ${p.url()}`);
      const tutup = toast.getByRole("button", { name: `Tutup ${msgCall.title}` });
      await tutup.focus();
      await p.keyboard.press("Enter");
      expect((await toast.count()) === 0, `${W} toast ditutup lewat keyboard`, "masih ada");
      await swClear(lihat.sw);
      const sembunyi = await swPush(p, BASE, { ...msgCall, tag: `${msgCall.tag}-h`, id: msgCall.id + 1e6 }, { hidden: true });
      expect(sembunyi.visibility.every((v) => v === "hidden"), `${W} tab tersembunyi`, JSON.stringify(sembunyi.visibility));
      expect(sembunyi.shown.length === 1 && sembunyi.shown[0].requireInteraction, `${W} notifikasi tampil saat tab tersembunyi`, JSON.stringify(sembunyi.shown));
      await p.waitForTimeout(300);
      expect((await toast.count()) === 0, `${W} tanpa toast saat tab tersembunyi`, "toast muncul");
      await swClear(sembunyi.sw);
      await ctx.close();
    }
  }

  // 6. Browser: Staf A di 1280, tombol Panggil di bar papan; state memuat; 429 tampil.
  {
    const { ctx, p } = await pageOf(caller, 1280);
    let slow = true;
    await p.route("**/api/panggil/targets*", async (route) => {
      if (slow) await wait(700);
      return route.fallback();
    });
    await p.goto(`${BASE}/task`);
    const trigger = p.getByRole("button", { name: "Panggil", exact: true });
    await trigger.waitFor({ timeout: 10000 });
    await trigger.click();
    const panel = p.getByRole("dialog", { name: "Panggil" });
    expect(await panel.getByText("Memuat anggota...").isVisible(), "1280 state memuat", "tidak tampil");
    slow = false;
    const boxB = panel.getByRole("checkbox", { name: new RegExp(`^${b.name}`) });
    await boxB.waitFor({ timeout: 8000 });
    const lay = await layout(p);
    expect(!lay.overflow && lay.small.length === 0, "1280 tata letak panel", JSON.stringify(lay));
    expect((await panel.getByText("Kirim notifikasi ke anggota divisi").count()) === 0, "1280 tanpa kalimat penjelasan", "masih ada");
    const allBox = panel.getByRole("checkbox", { name: "Semua anggota divisi", exact: true });
    expect((await allBox.count()) === 1, "1280 Semua tanpa jumlah ganda", `${await panel.getByRole("checkbox").first().getAttribute("aria-label")}`);
    // Cari di atas daftar, dan Semua anggota divisi baris pertama daftar.
    const order = await panel.evaluate((el) => {
      const search = el.querySelector("input[type=search]")?.getBoundingClientRect().top ?? -1;
      const list = el.querySelector("[data-testid=panggil-daftar]");
      return { search, list: list?.getBoundingClientRect().top ?? -1, first: list?.querySelector("li")?.textContent?.trim() };
    });
    expect(order.search >= 0 && order.search < order.list && order.first === "Semua anggota divisi", "1280 urutan cari dan daftar", JSON.stringify(order));
    for (const [label, loc] of [
      ["peran", panel.getByText("SPV").first()],
      ["penghitung", panel.getByText("0/200")],
    ]) {
      const k = await contrastOf(loc);
      expect(k >= 4.5, `1280 kontras ${label}`, k.toFixed(2));
    }
    // Chip pilihan: muncul, dan bisa dihapus lewat keyboard; fokus pindah ke kolom pesan setelah chip terakhir.
    await boxB.check();
    const chips = panel.getByRole("list", { name: "Orang dipilih" });
    const remove = chips.getByRole("button", { name: `Batal pilih ${b.name}` });
    expect((await remove.count()) === 1, "1280 chip muncul", "tidak ada");
    const rb = await remove.boundingBox();
    expect(!!rb && rb.width >= 44 && rb.height >= 44, "1280 tombol hapus chip 44 px", JSON.stringify(rb));
    await remove.focus();
    await p.keyboard.press("Enter");
    expect(!(await boxB.isChecked()) && (await chips.count()) === 0, "1280 chip terhapus lewat Enter", "masih terpilih");
    expect(await panel.getByLabel("Pesan (opsional)").evaluate((el) => el === document.activeElement), "1280 fokus ke pesan setelah chip habis", "fokus hilang");
    await boxB.check();
    await panel.getByLabel("Pesan (opsional)").fill("Cek papan");
    const send = panel.getByRole("button", { name: "Panggil 1 orang" });
    const sb = await send.boundingBox();
    expect(!!sb && sb.y + sb.height <= 720, "1280 tombol Panggil terlihat tanpa menggulir", JSON.stringify(sb));
    await send.click();
    const alert = panel.getByRole("alert");
    await alert.waitFor({ timeout: 5000 }).catch(() => {});
    expect((await alert.textContent())?.includes("baru saja kamu panggil"), "1280 pesan 429 di UI", await alert.textContent().catch(() => "tidak ada"));
    // 429 tampil tepat di atas tombol.
    const ab = await alert.boundingBox();
    const sb2 = await send.boundingBox();
    expect(!!ab && !!sb2 && ab.y + ab.height <= sb2.y && sb2.y - (ab.y + ab.height) <= 16, "1280 galat 429 dekat tombol", JSON.stringify([ab, sb2]));
    await p.keyboard.press("Escape");
    expect(await trigger.evaluate((el) => el === document.activeElement), "1280 Escape mengembalikan fokus ke tombol Panggil", "fokus hilang");
    await ctx.close();
  }

  // 7. Kartu di bawah To Do (1920, kolom samping papan), panggil C.
  {
    const { ctx, p } = await pageOf(caller, 1920);
    await p.goto(`${BASE}/task`);
    const side = p.getByTestId("board-side");
    const card = side.getByTestId("panggil");
    await card.waitFor({ timeout: 10000 });
    // Revisi 71: judul To Do kini tombol panel lipat dengan ringkasan, dan Panggil tertutup secara bawaan.
    const todoBox = await side.locator("section", { has: p.getByRole("heading", { name: /^To Do/ }) }).boundingBox();
    const cardBox = await card.boundingBox();
    expect(todoBox && cardBox && cardBox.y >= todoBox.y + todoBox.height - 1, "1920 Panggil di bawah To Do", `${JSON.stringify(todoBox)} ${JSON.stringify(cardBox)}`);
    const head = card.locator("h2 > button");
    if ((await head.getAttribute("aria-expanded")) === "false") await head.click();
    // Revisi 75: hanya satu panel terbuka, jadi To Do tertutup saat Panggil dibuka.
    const todoHead = side.locator("h2 > button", { hasText: /^\s*To Do/ });
    expect((await todoHead.getAttribute("aria-expanded")) === "false", "1920 To Do tertutup saat Panggil terbuka", "masih terbuka");
    await card.getByRole("checkbox", { name: new RegExp(`^${c.name}`) }).check();
    await card.getByLabel("Pesan (opsional)").fill("Ke ruang rapat");
    await card.getByRole("button", { name: "Panggil 1 orang" }).click();
    const st = card.getByRole("status").filter({ hasText: "Terkirim ke" });
    await st.waitFor({ timeout: 5000 }).catch(() => {});
    const stText = ((await st.textContent().catch(() => "")) ?? "").trim();
    expect(/^Terkirim ke 1 orang, \d{2}\.\d{2}$/.test(stText), "1920 status terkirim", stText || "tidak ada");
    expect((await card.getByLabel("Pesan (opsional)").inputValue()) === "" && (await card.getByRole("list", { name: "Orang dipilih" }).count()) === 0, "1920 pilihan dan pesan dikosongkan", "masih terisi");
    const k = await contrastOf(st.locator("p"));
    expect(k >= 4.5, "1920 kontras status", k.toFixed(2));
    await ctx.close();
  }

  // 8. Ponsel 360: Lainnya, Panggil, lembar; Semua sudah dipakai M jadi dicoba sebagai B; kena batas kedua kalinya.
  {
    const { ctx, p } = await pageOf(b, 360, 800);
    await p.goto(`${BASE}/timeline`);
    await p.locator(".bar-bawah").getByRole("button", { name: "Lainnya" }).click();
    await p.locator("#menu-lainnya").getByRole("button", { name: "Panggil" }).click();
    const sheet = p.getByRole("dialog", { name: "Panggil" });
    await sheet.waitFor({ timeout: 8000 });
    const all = sheet.getByRole("checkbox", { name: "Semua anggota divisi", exact: true });
    await all.waitFor({ timeout: 8000 });
    expect((await sheet.getByText(/Semua anggota divisi \(/).count()) === 0, "360 Semua tanpa jumlah ganda", "masih ada");
    await all.check();
    const people = sheet.getByTestId("panggil-daftar").getByRole("checkbox");
    const states = await people.evaluateAll((els) => els.slice(1).map((e) => e.disabled));
    expect(states.length === 3 && states.every(Boolean), "360 daftar orang nonaktif saat Semua", JSON.stringify(states));
    const sendAll = sheet.getByRole("button", { name: "Panggil 3 orang" });
    const sa = await sendAll.boundingBox();
    expect(!!sa && sa.y + sa.height <= 800, "360 tombol Panggil terlihat di lembar", JSON.stringify(sa));
    await sendAll.click();
    const st = sheet.getByRole("status").filter({ hasText: "Terkirim ke 3 orang" });
    await st.waitFor({ timeout: 5000 }).catch(() => {});
    expect(await st.isVisible(), "360 Semua terkirim", "tidak ada status");
    await all.check();
    await sheet.getByRole("button", { name: "Panggil 3 orang" }).click();
    const al = sheet.getByRole("alert");
    await al.waitFor({ timeout: 5000 }).catch(() => {});
    expect(/Panggil semua lagi dalam \d+ menit/.test((await al.textContent()) ?? ""), "360 pesan batas Semua", await al.textContent().catch(() => "tidak ada"));
    const lay = await layout(p);
    expect(!lay.overflow && lay.small.length === 0, "360 tata letak lembar", JSON.stringify(lay));
    await p.keyboard.press("Escape");
    expect((await sheet.count()) === 0, "360 Escape menutup lembar", "masih tampil");
    // Lonceng B menampilkan panggilan dari A.
    await p.getByTestId("notif-bell").click();
    const item = p.getByTestId("notif-item").filter({ hasText: `Kamu dipanggil ${caller.name}` }).first();
    await item.waitFor({ timeout: 5000 }).catch(() => {});
    expect(await item.getByText("Rapat di ruang 2").isVisible(), "360 lonceng berisi pesan panggilan", await item.textContent().catch(() => "tidak ada"));
    await ctx.close();
  }

  // 9. State kosong dan galat (rute dicegat), Direksi memilih divisi di UI.
  {
    const { ctx, p } = await pageOf(S.direksi, 1280);
    let mode = "error";
    await p.route("**/api/panggil/targets*", (route) => {
      if (mode === "error") return route.fulfill({ status: 500, contentType: "application/json", body: '{"error":{"code":"internal","message":"Daftar anggota gagal dimuat."}}' });
      if (mode === "empty") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ pick_division: true, division_id: divId, people: [] }) });
      return route.fallback();
    });
    await p.goto(`${BASE}/task`);
    await p.getByRole("button", { name: "Panggil", exact: true }).click();
    const panel = p.getByRole("dialog", { name: "Panggil" });
    const retry = panel.getByRole("button", { name: "Coba lagi" });
    await retry.waitFor({ timeout: 8000 }).catch(() => {});
    expect(await retry.isVisible(), "state galat dengan Coba lagi", "tidak ada");
    mode = "real";
    await retry.click();
    await panel.getByText("Pilih divisi untuk melihat anggotanya.").waitFor({ timeout: 8000 }).catch(() => {});
    expect(await panel.getByText("Pilih divisi untuk melihat anggotanya.").isVisible(), "Direksi diminta memilih divisi", "tidak ada");
    mode = "empty";
    await panel.getByLabel("Divisi").selectOption(String(divId));
    await panel.getByTestId("panggil-kosong").waitFor({ timeout: 8000 }).catch(() => {});
    expect(await panel.getByTestId("panggil-kosong").isVisible(), "state kosong", "tidak ada");
    mode = "real";
    await panel.getByLabel("Divisi").selectOption("");
    await panel.getByLabel("Divisi").selectOption(String(divId));
    await panel.getByRole("checkbox", { name: new RegExp(`^${m.name}`) }).waitFor({ timeout: 8000 }).catch(() => {});
    expect((await panel.getByRole("checkbox").count()) === 5, "Direksi melihat 4 anggota dan Semua", `${await panel.getByRole("checkbox").count()}`);
    await ctx.close();
  }

  // 10. Akun layanan tanpa Panggil di papan dan menu.
  {
    const { ctx, p } = await pageOf(cocom, 1280);
    await p.goto(`${BASE}/task`);
    await p.locator("main h1").first().waitFor({ timeout: 10000 }).catch(() => {});
    await p.waitForTimeout(800);
    expect((await p.getByRole("button", { name: "Panggil", exact: true }).count()) === 0, "akun layanan tanpa tombol Panggil", "ada");
    await ctx.close();
  }

  // 11. Akun nonaktif tidak bisa dipanggil.
  await A.direksi.call("POST", `/users/${m.id}/deactivate`);
  r = await A.direksi.call("POST", "/panggil", { division_id: divId, user_ids: [m.id], everyone: false, message: "" });
  expect(r.status === 400, "akun nonaktif ditolak", `${r.status} ${text(r)}`);
} finally {
  for (const u of users) {
    if (u.username.includes(".cocom.")) await A.admin.call("POST", `/users/${u.id}/service`, { on: false, role: "staff", division_id: divId });
    await A.direksi.call("POST", `/users/${u.id}/deactivate`);
    const d = await A.direksi.call("POST", `/users/${u.id}/delete`, { confirm: u.username });
    expect(d.status === 204, `hapus akun ${u.username}`, `${d.status} ${text(d)}`);
    await u.ctx.close();
  }
  if (oldViews) await A.direksi.call("PUT", `/direksi-divisions/${oldViews.id}/views`, { division_ids: oldViews.ids });
  if (divId) {
    await A.direksi.call("POST", `/divisions/${divId}/deactivate`);
    const d = await A.direksi.call("POST", `/divisions/${divId}/delete`, { confirm: divName });
    expect(d.status === 204, "hapus divisi uji", `${d.status} ${text(d)}`);
  }
  for (const a of Object.values(A)) await a.ctx.close();
  await browser.close();
  mock?.close();
}

expect(errors.length === 0, "tanpa galat halaman", errors.join(" | "));
console.log(`pemeriksaan: ${checks}, gagal: ${fails.length}, login sungguhan: ${realLogins}`);
for (const f of fails) console.log("GAGAL", f);
process.exit(fails.length ? 1 : 0);
