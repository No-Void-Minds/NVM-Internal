// Uji browser revisi 57d5 di 1280 px: ekor callout yang bisa diarahkan, konektor halaman lain yang menaut ke kartu
// atau papan, dan alamat di jendela browser. Ekor: callout baru berekor, pegangan 44 px di ujungnya, seret dan panah
// satu langkah undo, callout lama berubah menjadi berekor dengan badan setinggi badan lamanya. Tautan: dipilih dari
// dialog (kartu di papan ini atau papan), Enter dan tombol Buka tujuan pindah ke tujuan, F2 mengedit teks, Lepas
// tautan, server menolak tujuan selain kartu dan papan. Alamat: dobel klik kolom alamat, Enter menyimpan, Escape
// membatalkan, juga lewat Gaya bentuk.
//
// Cara menjalankan (dari scripts/e2e; sesi dari .auth atau variabel DEV_* seperti uji13.mjs):
//   E2E_BASE=http://localhost:5174 node uji-r57d5.mjs
import { chromium } from "playwright-core";
import { api, realLogins, session, wbHome } from "./sesi.mjs";

const BASE = process.env.E2E_BASE || "http://localhost:5173";
const browser = await chromium.launch({ channel: "msedge", headless: true });
let checks = 0;
const fails = [];
const expect = (ok, where, msg) => {
  checks++;
  if (!ok) fails.push(`${where}: ${msg}`);
};

const staf = await session(browser, BASE, "staf");
const sApi = await api(browser, BASE, staf.state);
const holders = [];
const saved = (p) =>
  p.waitForFunction(() => document.querySelector("[data-testid=wb-save]")?.textContent?.trim() === "Tersimpan", null, { timeout: 15000 }).catch(() => {});
const settle = async (p) => {
  await p.waitForTimeout(400);
  await saved(p);
};
const shape = (s, text, extra = {}) => ({ shape: s, rotation: 0, fill: "putih", stroke: "tinta", stroke_width: 2, stroke_style: "solid", text, align: "center", font_size: 16, ...extra });

try {
  const mk = async (title, y) => {
    const h = (await sApi.call("POST", `/whiteboard/boards/${await wbHome(sApi.call)}/cards`, { kind: "board", title, x: 9900, y, w: 200, h: 120 })).body.card;
    holders.push(h);
    return h.ref.id;
  };
  const stamp = Date.now();
  const board = await mk(`E2E r57d5 ${stamp}`, 14000);
  const other = await mk(`E2E r57d5 tujuan ${stamp}`, 14200);
  const add = async (x, y, w, h, content) => (await sApi.call("POST", `/whiteboard/boards/${board}/cards`, { kind: "shape", x, y, w, h, content })).body.card;
  const L = await add(0, 0, 200, 120, shape("callout", "Catatan lama"));
  const O = await add(0, 300, 80, 80, shape("fc_offpage", "A"));
  const X = await add(900, 300, 160, 80, shape("process", "Tujuan uji"));
  const W = await add(300, 0, 360, 240, shape("wf_browser", "Halaman"));
  const view = async () => (await sApi.call("GET", `/whiteboard/boards/${board}`)).body.board;
  const until = async (pred) => {
    let v = await view();
    for (let k = 0; k < 30 && !pred(v); k++) {
      await new Promise((r) => setTimeout(r, 200));
      v = await view();
    }
    return v;
  };
  const cardOf = (v, id) => v.cards.find((c) => c.id === id);

  // Server hanya menerima tautan ke kartu atau papan.
  const bad = await sApi.call("POST", `/whiteboard/boards/${board}/cards`, { kind: "shape", x: 0, y: 600, w: 80, h: 80, content: shape("fc_offpage", "B", { link: { kind: "url", id: "https://contoh.invalid" } }) });
  expect(bad.status === 400, "tolak tautan luar", `${bad.status}`);
  const bad2 = await sApi.call("POST", `/whiteboard/boards/${board}/cards`, { kind: "shape", x: 0, y: 600, w: 80, h: 80, content: shape("process", "B", { link: { kind: "board", id: other } }) });
  expect(bad2.status === 400, "tautan hanya konektor", `${bad2.status}`);

  const ctx = await browser.newContext({ storageState: staf.state, viewport: { width: 1280, height: 800 } });
  const ps = await ctx.newPage();
  const errors = [];
  ps.on("pageerror", (e) => errors.push(String(e)));
  const open = async () => {
    await ps.goto(BASE + `/whiteboard/${board}`);
    await saved(ps);
    await ps.getByRole("button", { name: "Pas ke layar" }).click();
    await ps.waitForTimeout(300);
  };
  await open();
  const unselect = async () => {
    await ps.locator(".wb-canvas").focus();
    await ps.keyboard.press("Escape");
  };
  const pick = async (id) => {
    await unselect();
    const b = await ps.locator(`[data-card="${id}"]`).boundingBox();
    await ps.mouse.click(b.x + b.width / 2, b.y + 8);
    await ps.waitForTimeout(200);
  };
  const press = async (k) => {
    await ps.locator(".wb-canvas").focus();
    await ps.keyboard.press(k);
    await settle(ps);
  };

  // 1. Callout lama: pegangan di ujung lamanya; menyeretnya menjadikannya berekor, badan setinggi badan lama.
  await pick(L.id);
  const handle = ps.locator(`[data-card="${L.id}"] [data-callout-tail]`);
  await handle.waitFor({ timeout: 5000 });
  const hb = await handle.boundingBox();
  expect(hb.width >= 43.5 && hb.height >= 43.5, "pegangan 44 px", JSON.stringify(hb));
  const lb = await ps.locator(`[data-card="${L.id}"]`).boundingBox();
  const z = lb.width / 200;
  await ps.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await ps.mouse.down();
  await ps.mouse.move(hb.x + hb.width / 2 + 100 * z, hb.y + hb.height / 2 + 20 * z, { steps: 6 });
  await ps.mouse.up();
  await settle(ps);
  let v = await until((x) => !!cardOf(x, L.id).content.tail);
  const l1 = cardOf(v, L.id);
  expect(l1.h === 90 && l1.content.tail && Math.abs(l1.content.tail.x - (0.16 + 0.5)) < 0.02 && Math.abs(l1.content.tail.y - (140 / 90)) < 0.03, "callout lama berekor", JSON.stringify({ h: l1.h, t: l1.content.tail }));
  const d1 = await ps.locator(`[data-card="${L.id}"] svg path`).first().getAttribute("d");
  expect(d1.includes(`L${Math.round(l1.content.tail.x * 196)}`) || /L1[23]\d/.test(d1), "ekor digambar", d1.slice(0, 120));
  await press("Control+z");
  v = await until((x) => !cardOf(x, L.id).content.tail);
  expect(cardOf(v, L.id).h === 120 && !cardOf(v, L.id).content.tail, "undo konversi satu langkah", JSON.stringify({ h: cardOf(v, L.id).h, t: cardOf(v, L.id).content.tail }));
  await press("Control+Shift+z");
  v = await until((x) => !!cardOf(x, L.id).content.tail);
  // Panah pada pegangan: 8 px per tombol.
  await pick(L.id);
  await handle.focus();
  await ps.keyboard.press("ArrowRight");
  await settle(ps);
  v = await until((x) => cardOf(x, L.id).content.tail.x !== l1.content.tail.x);
  expect(Math.abs(cardOf(v, L.id).content.tail.x - (l1.content.tail.x + 8 / 200)) < 0.002, "panah menggeser ekor", JSON.stringify(cardOf(v, L.id).content.tail));
  await press("Control+z");
  v = await until((x) => cardOf(x, L.id).content.tail.x === l1.content.tail.x);
  expect(cardOf(v, L.id).content.tail.x === l1.content.tail.x, "undo panah", JSON.stringify(cardOf(v, L.id).content.tail));

  // Callout baru dari palet sudah berekor.
  await unselect();
  await ps.getByRole("complementary", { name: "Alat papan" }).getByRole("button", { name: "Bentuk", exact: true }).click();
  const pal = ps.getByRole("dialog", { name: "Pilih bentuk" });
  await pal.waitFor({ timeout: 5000 });
  await pal.getByRole("combobox", { name: "Cari bentuk" }).fill("callout");
  await pal.getByRole("option", { name: "Callout", exact: true }).click();
  await settle(ps);
  v = await until((x) => x.cards.some((c) => c.content?.shape === "callout" && c.id !== L.id));
  const N = v.cards.find((c) => c.content?.shape === "callout" && c.id !== L.id);
  expect(N.content.tail && N.content.tail.x === 0.2 && N.content.tail.y === 1.45, "callout baru berekor", JSON.stringify(N.content.tail));

  // 2. Tautan ke kartu di papan ini lewat menu klik kanan dan dialog.
  await unselect();
  await ps.locator(`[data-card="${O.id}"]`).click({ button: "right", position: { x: 40, y: 20 } });
  await ps.getByRole("menuitem", { name: "Tautkan ke kartu atau papan" }).first().click();
  const dlg = ps.getByRole("dialog", { name: "Tautkan ke kartu atau papan" });
  await dlg.waitFor();
  await dlg.getByLabel("Cari tujuan").fill("Tujuan uji");
  await dlg.getByRole("radio", { name: /Tujuan uji/ }).check();
  await dlg.getByRole("button", { name: "Tautkan" }).click();
  await settle(ps);
  v = await until((x) => !!cardOf(x, O.id).content.link);
  expect(cardOf(v, O.id).content.link?.kind === "card" && cardOf(v, O.id).content.link?.id === X.id, "tautan kartu", JSON.stringify(cardOf(v, O.id).content.link));
  expect((await ps.locator(`[data-card="${O.id}"] [data-link-mark]`).count()) === 1, "ikon tautan", "ikon tidak tampil");
  // Enter pada konektor bertaut: tujuan terpilih dan terfokus.
  await pick(O.id);
  await ps.locator(`[data-card="${O.id}"]`).focus();
  await ps.keyboard.press("Enter");
  await ps.waitForTimeout(400);
  expect((await ps.locator(`[data-card="${X.id}"]`).getAttribute("class")).includes("wb-card-selected"), "Enter ke tujuan", "tujuan tidak terpilih");
  expect(await ps.evaluate((id) => document.activeElement?.getAttribute("data-card") === id, X.id), "tujuan terfokus", "fokus tidak di tujuan");
  // Tombol Buka tujuan di bar pilihan.
  await pick(O.id);
  const follow = ps.getByTestId("wb-follow-link");
  expect(await follow.isVisible(), "tombol Buka tujuan", "tombol tidak tampil");
  await follow.click();
  await ps.waitForTimeout(300);
  expect((await ps.locator(`[data-card="${X.id}"]`).getAttribute("class")).includes("wb-card-selected"), "tombol ke tujuan", "tujuan tidak terpilih");
  // F2 mengedit teks konektor bertaut.
  await pick(O.id);
  await ps.locator(`[data-card="${O.id}"]`).focus();
  await ps.keyboard.press("F2");
  await ps.waitForTimeout(300);
  expect((await ps.locator(`[data-card="${O.id}"] [contenteditable="true"]`).count()) === 1, "F2 mengedit", "editor tidak terbuka");
  await ps.keyboard.press("Escape");
  await settle(ps);

  // Tautan ke papan lain: Enter membuka papan itu.
  await unselect();
  await ps.locator(`[data-card="${O.id}"]`).click({ button: "right", position: { x: 40, y: 20 } });
  await ps.getByRole("menuitem", { name: "Ganti tujuan tautan" }).first().click();
  await dlg.waitFor();
  await dlg.getByLabel("Cari tujuan").fill(`tujuan ${stamp}`);
  await dlg.getByRole("radio", { name: `E2E r57d5 tujuan ${stamp}` }).check();
  await dlg.getByRole("button", { name: "Tautkan" }).click();
  await settle(ps);
  v = await until((x) => cardOf(x, O.id).content.link?.kind === "board");
  expect(cardOf(v, O.id).content.link?.kind === "board" && cardOf(v, O.id).content.link?.id === other, "tautan papan", JSON.stringify(cardOf(v, O.id).content.link));
  await pick(O.id);
  await ps.locator(`[data-card="${O.id}"]`).focus();
  await ps.keyboard.press("Enter");
  await ps.waitForURL(new RegExp(`/whiteboard/${other}`), { timeout: 10000 }).catch(() => {});
  expect(ps.url().includes(`/whiteboard/${other}`), "Enter membuka papan", ps.url());
  await open();
  // Lepas tautan.
  await unselect();
  await ps.locator(`[data-card="${O.id}"]`).click({ button: "right", position: { x: 40, y: 20 } });
  await ps.getByRole("menuitem", { name: "Lepas tautan" }).first().click();
  await settle(ps);
  v = await until((x) => !cardOf(x, O.id).content.link);
  expect(!cardOf(v, O.id).content.link, "lepas tautan", JSON.stringify(cardOf(v, O.id).content.link));

  // 3. Alamat jendela browser: dobel klik kolom alamat, Enter menyimpan, Escape membatalkan.
  await unselect();
  await ps.locator(`[data-card="${W.id}"] [data-address]`).dblclick();
  const inp = ps.locator(`[data-card="${W.id}"] [data-address-input]`);
  await inp.waitFor({ timeout: 5000 });
  expect((await inp.getAttribute("aria-label")) === "Alamat halaman", "label isian alamat", await inp.getAttribute("aria-label"));
  await inp.fill("nvm.id/promo-desember");
  await inp.press("Enter");
  await settle(ps);
  v = await until((x) => cardOf(x, W.id).content.address === "nvm.id/promo-desember");
  expect(cardOf(v, W.id).content.address === "nvm.id/promo-desember", "alamat tersimpan", JSON.stringify(cardOf(v, W.id).content.address));
  expect((await ps.locator(`[data-card="${W.id}"] [data-address]`).textContent()).trim() === "nvm.id/promo-desember", "alamat tampil", "teks alamat tidak tampil");
  const ab = await ps.locator(`[data-card="${W.id}"] [data-address]`).boundingBox();
  await ps.mouse.dblclick(ab.x + 20, ab.y + ab.height / 2);
  await inp.waitFor();
  await inp.fill("salah");
  await inp.press("Escape");
  await settle(ps);
  expect((await view()).cards.find((c) => c.id === W.id).content.address === "nvm.id/promo-desember", "Escape membatalkan", "alamat berubah");
  await press("Control+z");
  v = await until((x) => !cardOf(x, W.id).content.address);
  expect(!cardOf(v, W.id).content.address, "undo alamat", JSON.stringify(cardOf(v, W.id).content.address));
  // Gaya bentuk sebagai jalur keyboard.
  await unselect();
  await ps.locator(`[data-card="${W.id}"]`).click({ button: "right", position: { x: 180, y: 120 } });
  await ps.getByRole("menuitem", { name: "Gaya bentuk" }).first().click();
  const sdlg = ps.getByRole("dialog", { name: "Gaya bentuk" });
  await sdlg.waitFor();
  await sdlg.getByLabel("Alamat").fill("nvm.id");
  await sdlg.getByLabel("Alamat").press("Tab");
  await settle(ps);
  v = await until((x) => cardOf(x, W.id).content.address === "nvm.id");
  expect(cardOf(v, W.id).content.address === "nvm.id", "alamat lewat Gaya bentuk", JSON.stringify(cardOf(v, W.id).content.address));
  await ps.keyboard.press("Escape");
  expect(errors.length === 0, "galat halaman", errors.join(" | "));
  await ctx.close();
} finally {
  for (const f of fails) console.log("GAGAL", f);
  if (holders.length) await sApi.call("POST", `/whiteboard/boards/${await wbHome(sApi.call)}/cards/delete`, { ids: holders.map((h) => h.id) });
  await sApi.ctx.close();
  await browser.close();
}

console.log(`pemeriksaan: ${checks}, gagal: ${fails.length}, login sungguhan: ${realLogins}`);
process.exit(fails.length ? 1 : 0);
