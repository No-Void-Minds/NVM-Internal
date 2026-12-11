// Uji revisi 65 M4 (Whiteboard di ponsel, docs/mobile.md bagian 4 "Whiteboard" dan 6). Ponsel 320x568, 360x800,
// 390x844, 412x915 (isMobile, sentuh, DPR 2) dan desktop 1024 dan 1280:
// - kepala papan satu baris: Kembali, judul, status simpan, menu "Opsi papan" berisi cari, riwayat, dan daftar;
//   kolom cari terbuka dari menu di dalam layar dan tertutup dengan Escape;
// - kontrol zoom satu baris: urungkan, ulangi, satu tombol persen berisi Perbesar, Perkecil, dan 100%, lalu Pas ke
//   layar; pinch dua jari memperbesar dan menggeser kanvas;
// - ketuk dua kali catatan pada zoom kecil membuka lembar baca 16 px; Ubah catatan membuka editor di zoom 100%;
// - bar format di layar sentuh: Tebal, Daftar berbutir, dan Tautan paling depan, tepi kanan memudar selama masih
//   bisa digulir;
// - komentar: panel layar penuh, simulasi keyboard (Kirim di atas keyboard), komentar terkirim;
// - desktop: Riwayat, Daftar, tombol zoom dan grid tetap, dobel klik catatan langsung membuka editor, urutan bar
//   format tetap.
// Papan uji dibuat sebagai Manajer di papan akar lalu dipindah ke Tempat sampah di akhir.
//
// Cara menjalankan (dari scripts/e2e, backend uji 8082 dan Vite 5175):
//   E2E_BASE=http://localhost:5175 node uji-r65-m4.mjs
import { chromium } from "playwright-core";
import { api, layout, realLogins, session, wbHome } from "./sesi.mjs";

const BASE = process.env.E2E_BASE || "http://localhost:5173";
const browser = await chromium.launch({ channel: "msedge", headless: true });
let checks = 0;
const fails = [];
const expect = (ok, where, msg) => {
  checks++;
  if (!ok) fails.push(`${where}: ${msg}`);
};

const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const PHONES = [
  [320, 568],
  [360, 800],
  [390, 844],
  [412, 915],
];
const DESKTOPS = [
  [1024, 768],
  [1280, 800],
];

const S = { manajer: await session(browser, BASE, "manajer") };
const M = await api(browser, BASE, S.manajer.state);
const errors = [];
const boards = [];
const stamp = Date.now();
const note = (t) => ({ doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: t }] }] } });

async function newBoard(width) {
  const x = 9000 + Math.floor(Math.random() * 4000);
  const r = await M.call("POST", `/whiteboard/boards/${await wbHome(M.call)}/cards`, { kind: "board", title: `E2E r65 M4 ${width} ${stamp}`, x, y: x, w: 200, h: 120 });
  if (r.status !== 201) throw new Error(`buat papan ${r.status} ${JSON.stringify(r.body)}`);
  boards.push(r.body.card.id);
  const board = r.body.card.ref.id;
  const cards = [];
  for (let i = 0; i < 6; i++) {
    const c = await M.call("POST", `/whiteboard/boards/${board}/cards`, {
      kind: "note",
      x: (i % 3) * 400,
      y: Math.floor(i / 3) * 300,
      w: 240,
      h: 120,
      content: note(`Catatan ${i} uji M4 ${stamp}`),
    });
    cards.push(c.body.card.id);
  }
  return { board, cards };
}

async function open(width, height) {
  const phone = width < 768;
  const ctx = await browser.newContext({
    storageState: S.manajer.state,
    viewport: { width, height },
    locale: "id-ID",
    timezoneId: "Asia/Jakarta",
    ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2, userAgent: ANDROID } : {}),
  });
  await ctx.addInitScript(() => {
    try {
      localStorage.setItem("nvm-push-ajakan", String(Date.now() + 7 * 864e5));
    } catch {}
  });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(`${width} ${e.message}`));
  p.on("console", (m) => m.type() === "error" && errors.push(`${width} ${m.text()}`));
  return { ctx, p };
}

async function checkLayout(p, W, where) {
  const lay = await layout(p);
  expect(!lay.overflow && lay.small.length === 0, `${W} ${where} tata letak`, JSON.stringify(lay));
}

async function keyboardCheck(p, W, where, field, button, height) {
  await field.focus();
  const visible = Math.round(height * 0.58);
  await p.evaluate((h) => {
    Object.defineProperty(window.visualViewport, "height", { configurable: true, get: () => h });
    window.visualViewport.dispatchEvent(new Event("resize"));
  }, visible);
  await p.waitForTimeout(200);
  const b = await button.boundingBox();
  expect(b && b.y > 0 && b.y + b.height <= visible + 1, `${W} ${where} tombol di atas keyboard`, `${JSON.stringify(b)} batas ${visible}`);
  const f = await field.boundingBox();
  expect(f && f.y >= 0 && f.y + f.height <= visible + 1, `${W} ${where} isian terlihat saat keyboard`, JSON.stringify(f));
  await p.evaluate(() => {
    delete window.visualViewport.height;
    window.visualViewport.dispatchEvent(new Event("resize"));
  });
  await p.waitForTimeout(100);
}

const zoomOf = async (p) => Number(((await p.getByTestId("wb-zoom").first().textContent()) ?? "").match(/(\d+)%/)?.[1] ?? NaN);
const gone = (p) => p.waitForFunction(() => !document.querySelector("dialog[open]"), null, { timeout: 3000 }).catch(() => {});

// Dua jari lewat CDP: sentuhan sungguhan (pointerType touch), bukan event sintetis.
async function pinch(p, cx, cy, from, to, shift) {
  const cdp = await p.context().newCDPSession(p);
  const pts = (d, dx) => [
    { x: cx - d + dx, y: cy, id: 1 },
    { x: cx + d + dx, y: cy, id: 2 },
  ];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pts(from, 0) });
  for (let i = 1; i <= 8; i++) {
    const d = from + ((to - from) * i) / 8;
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: pts(d, (shift * i) / 8) });
    await p.waitForTimeout(16);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
  await p.waitForTimeout(200);
}

try {
  for (const [width, height] of PHONES) {
    const W = width;
    const { board, cards } = await newBoard(width);
    const { ctx, p } = await open(width, height);
    await p.goto(`${BASE}/whiteboard/${board}`);
    await p.locator(`[data-card="${cards[0]}"]`).waitFor({ timeout: 15000 });

    // Kepala satu baris.
    const head = p.getByRole("button", { name: "Opsi papan" });
    expect(await head.isVisible(), `${W} menu Opsi papan`, "tidak terlihat");
    const hb = await p.locator("h1").first().boundingBox();
    const ob = await head.boundingBox();
    expect(hb && ob && Math.abs(hb.y + hb.height / 2 - (ob.y + ob.height / 2)) <= 6, `${W} kepala satu baris`, `judul ${JSON.stringify(hb)} menu ${JSON.stringify(ob)}`);
    expect((await p.getByRole("button", { name: "Riwayat", exact: true }).count()) === 0, `${W} Riwayat di menu`, "tombol masih di kepala");
    expect((await p.getByRole("button", { name: "Daftar", exact: true }).count()) === 0, `${W} Daftar di menu`, "tombol masih di kepala");
    await checkLayout(p, W, "papan");

    // Cari dari menu.
    await head.click();
    await p.getByRole("menuitem", { name: "Cari papan dan kartu" }).click();
    const q = p.getByRole("searchbox", { name: "Cari papan dan isi kartu" });
    await q.waitFor({ timeout: 3000 });
    expect(await q.evaluate((el) => el === document.activeElement), `${W} fokus di kolom cari`, "fokus hilang");
    const qb = await q.boundingBox();
    expect(qb && qb.x >= 0 && qb.x + qb.width <= width, `${W} kolom cari di dalam layar`, JSON.stringify(qb));
    await q.fill(`uji M4 ${stamp}`);
    await p.keyboard.press("Enter");
    await p.getByTestId("wb-search-cards").waitFor({ timeout: 8000 }).catch(() => {});
    expect((await p.getByTestId("wb-search-cards").locator("li").count()) >= 1, `${W} hasil cari kartu`, "tidak ada");
    await checkLayout(p, W, "hasil cari");
    await p.keyboard.press("Escape");
    await p.keyboard.press("Escape");
    await p.waitForTimeout(150);
    expect(!(await q.isVisible()), `${W} Escape menutup kolom cari`, "masih terlihat");

    // Riwayat dan Daftar dari menu.
    await head.click();
    await p.getByRole("menuitem", { name: "Riwayat papan" }).click();
    await p.getByRole("dialog", { name: "Riwayat papan" }).waitFor({ timeout: 5000 });
    await p.keyboard.press("Escape");
    await gone(p);
    await head.click();
    await p.getByRole("menuitem", { name: "Tampilkan daftar" }).click();
    const listItem = p.getByTestId("wb-list-item").first();
    expect(await listItem.waitFor({ timeout: 5000 }).then(() => true, () => false), `${W} tampilan daftar dari menu`, "tidak tampil");
    await head.click();
    await p.getByRole("menuitem", { name: "Tampilkan kanvas" }).click();
    await p.locator(`[data-card="${cards[0]}"]`).waitFor({ timeout: 5000 });

    // Kontrol zoom satu baris.
    const fit = p.getByRole("button", { name: "Pas ke layar" });
    await fit.click();
    await p.waitForTimeout(300);
    const zb = await p.getByTestId("wb-zoom").boundingBox();
    const fb = await fit.boundingBox();
    expect(zb && fb && Math.abs(zb.y - fb.y) <= 2, `${W} kontrol zoom satu baris`, `${JSON.stringify(zb)} ${JSON.stringify(fb)}`);
    expect(!(await p.getByRole("button", { name: "Grid dan snap" }).isVisible()), `${W} grid tidak di ponsel`, "terlihat");
    const z0 = await zoomOf(p);
    expect(z0 < 100, `${W} pas ke layar memperkecil`, `${z0}%`);
    await p.getByRole("button", { name: /^Zoom \d+%/ }).click();
    await p.getByRole("menuitem", { name: "Perbesar" }).click();
    await p.waitForTimeout(150);
    const z1 = await zoomOf(p);
    expect(z1 > z0, `${W} Perbesar dari menu zoom`, `${z0} ke ${z1}`);
    await checkLayout(p, W, "zoom");

    // Pinch dua jari: memperbesar dan menggeser.
    await fit.click();
    await p.waitForTimeout(300);
    const before = await zoomOf(p);
    const cb0 = await p.locator(`[data-card="${cards[0]}"]`).boundingBox();
    await pinch(p, width / 2, Math.round(height * 0.45), 40, 100, 30);
    const after = await zoomOf(p);
    expect(after > before, `${W} pinch memperbesar`, `${before} ke ${after}`);
    const cb1 = await p.locator(`[data-card="${cards[0]}"]`).boundingBox();
    expect(cb0 && cb1 && (Math.abs(cb1.x - cb0.x) > 2 || Math.abs(cb1.y - cb0.y) > 2), `${W} pinch menggeser kanvas`, `${JSON.stringify(cb0)} ${JSON.stringify(cb1)}`);

    // Lembar baca: ketuk dua kali catatan pada zoom kecil.
    await fit.click();
    await p.waitForTimeout(300);
    const target = p.locator(`[data-card="${cards[4]}"]`);
    const tb = await target.boundingBox();
    await p.touchscreen.tap(tb.x + tb.width / 2, tb.y + tb.height / 2);
    await p.waitForTimeout(120);
    await p.touchscreen.tap(tb.x + tb.width / 2, tb.y + tb.height / 2);
    const read = p.getByTestId("wb-read");
    const opened = await read.waitFor({ timeout: 3000 }).then(() => true, () => false);
    expect(opened, `${W} lembar baca terbuka`, "tidak terbuka");
    if (opened) {
      await p.waitForTimeout(300);
      const dlg = p.locator("dialog[open]");
      const db = await dlg.boundingBox();
      expect(db && Math.abs(db.y + db.height - height) <= 2 && Math.abs(db.width - width) <= 1, `${W} lembar baca dari bawah`, JSON.stringify(db));
      const size = await read.locator("p").first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      expect(size >= 16, `${W} teks lembar baca 16 px`, `${size}`);
      expect((await read.getByText(`Catatan 4 uji M4 ${stamp}`).count()) === 1, `${W} isi lembar baca`, "tidak tampil");
      await checkLayout(p, W, "lembar baca");
      await dlg.getByRole("button", { name: "Ubah catatan" }).click();
      await p.waitForTimeout(400);
      expect((await zoomOf(p)) === 100, `${W} Ubah catatan di zoom 100%`, `${await zoomOf(p)}%`);
      const editor = p.locator(`[data-card="${cards[4]}"] [contenteditable="true"]`);
      expect(await editor.waitFor({ timeout: 5000 }).then(() => true, () => false), `${W} editor terbuka dari lembar baca`, "tidak terbuka");

      // Bar format di layar sentuh: tiga alat utama di depan.
      const fmt = p.getByTestId("wb-formatbar");
      if (await fmt.waitFor({ timeout: 5000 }).then(() => true, () => false)) {
        const labels = await fmt.locator("[role=toolbar] [data-tb]").evaluateAll((els) => els.slice(0, 3).map((e) => e.getAttribute("aria-label")));
        expect(labels.join(",") === "Tebal,Daftar berbutir,Tautan", `${W} urutan bar format`, labels.join(","));
        const scroll = await fmt.locator("[role=toolbar]").evaluate((el) => ({ more: el.scrollWidth > el.clientWidth + 2, hint: el.classList.contains("wb-scroll-hint") }));
        expect(scroll.more === scroll.hint, `${W} tanda gulir bar format`, JSON.stringify(scroll));
        if (scroll.more) {
          await fmt.locator("[role=toolbar]").evaluate((el) => {
            el.scrollLeft = el.scrollWidth;
            el.dispatchEvent(new Event("scroll"));
          });
          await p.waitForTimeout(100);
          expect(!(await fmt.locator("[role=toolbar]").evaluate((el) => el.classList.contains("wb-scroll-hint"))), `${W} tanda gulir hilang di ujung`, "masih ada");
        }
      } else expect(false, `${W} bar format`, "tidak tampil");
      await p.keyboard.press("Escape");
      await p.waitForTimeout(300);
    }

    // Komentar: panel layar penuh dengan simulasi keyboard.
    await p.getByRole("button", { name: "Pas ke layar" }).click();
    await p.waitForTimeout(300);
    const nb = await p.locator(`[data-card="${cards[1]}"]`).boundingBox();
    const aksi = p.getByTestId("wb-selbar").getByRole("button", { name: "Aksi" });
    for (let i = 0; i < 2 && !(await aksi.isVisible()); i++) {
      await p.touchscreen.tap(nb.x + nb.width / 2, nb.y + nb.height / 2);
      await p.waitForTimeout(400);
    }
    await aksi.click();
    const item = p.getByRole("menuitem", { name: "Komentar" }).first();
    if (!(await item.waitFor({ timeout: 3000 }).then(() => true, () => false)))
      await p.screenshot({ path: `${process.env.E2E_SHOTS || "."}/m4-komentar-${W}.png` });
    await item.click();
    const panel = p.locator("dialog[open]");
    await panel.waitFor({ timeout: 5000 });
    await p.waitForTimeout(300);
    const pb = await panel.boundingBox();
    expect(pb && Math.abs(pb.width - width) <= 1 && pb.y <= 1, `${W} komentar layar penuh`, JSON.stringify(pb));
    const field = panel.getByLabel("Komentar baru");
    await keyboardCheck(p, W, "komentar", field, panel.getByRole("button", { name: "Kirim komentar" }), height);
    await field.fill(`Komentar M4 ${W}`);
    await panel.getByRole("button", { name: "Kirim komentar" }).click();
    expect(await panel.getByText(`Komentar M4 ${W}`).waitFor({ timeout: 8000 }).then(() => true, () => false), `${W} komentar terkirim`, "tidak tampil");
    await checkLayout(p, W, "komentar");
    await ctx.close();
  }

  for (const [width, height] of DESKTOPS) {
    const W = width;
    const { board, cards } = await newBoard(width);
    const { ctx, p } = await open(width, height);
    await p.goto(`${BASE}/whiteboard/${board}`);
    await p.locator(`[data-card="${cards[0]}"]`).waitFor({ timeout: 15000 });
    expect((await p.getByRole("button", { name: "Opsi papan" }).count()) === 0, `${W} tanpa menu Opsi papan`, "ada");
    for (const name of ["Riwayat", "Daftar", "Ekspor", "Perbesar", "Perkecil", "Pas ke layar", "Grid dan snap"])
      expect(await p.getByRole("button", { name, exact: true }).isVisible(), `${W} tombol ${name}`, "tidak terlihat");
    expect(await p.getByRole("searchbox", { name: "Cari papan dan isi kartu" }).isVisible(), `${W} kolom cari di kepala`, "tidak terlihat");
    await checkLayout(p, W, "papan");
    await p.getByRole("button", { name: "Pas ke layar" }).click();
    await p.getByRole("button", { name: "Perkecil", exact: true }).click();
    await p.waitForTimeout(300);
    expect((await zoomOf(p)) < 100, `${W} zoom kecil`, `${await zoomOf(p)}`);
    await p.locator(`[data-card="${cards[4]}"]`).dblclick();
    const editor = p.locator(`[data-card="${cards[4]}"] [contenteditable="true"]`);
    expect(await editor.waitFor({ timeout: 5000 }).then(() => true, () => false), `${W} dobel klik membuka editor`, "tidak terbuka");
    expect((await p.getByTestId("wb-read").count()) === 0, `${W} tanpa lembar baca`, "lembar baca terbuka");
    const fmt = p.getByTestId("wb-formatbar");
    if (await fmt.waitFor({ timeout: 5000 }).then(() => true, () => false)) {
      const labels = await fmt.locator("[role=toolbar] [data-tb]").evaluateAll((els) => els.slice(0, 3).map((e) => e.getAttribute("aria-label")));
      expect(labels.join(",") === "Tebal,Miring,Garis bawah", `${W} urutan bar format desktop`, labels.join(","));
    } else expect(false, `${W} bar format`, "tidak tampil");
    await ctx.close();
  }
} catch (e) {
  fails.push(`galat: ${e.stack || e.message}`);
} finally {
  for (const id of boards) await M.call("POST", `/whiteboard/boards/${await wbHome(M.call)}/cards/delete`, { ids: [id] }).catch(() => {});
  await browser.close();
}

if (errors.length) fails.push(`console: ${errors.slice(0, 5).join(" | ")}`);
for (const f of fails) console.log(`GAGAL ${f}`);
console.log(`pemeriksaan: ${checks}, gagal: ${fails.length}, login sungguhan: ${realLogins}`);
process.exit(fails.length ? 1 : 0);
