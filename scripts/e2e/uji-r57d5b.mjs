// Uji browser revisi 57d5 tambahan: dialog tautan konektor halaman lain dan isian alamat jendela browser di 360 px
// (tanpa gulir horizontal, tap 44 px, keyboard penuh), dan konektor yang tujuannya dihapus atau dipindah (tetap di
// papan ini dengan pesan, tanpa galat halaman).
//
// Cara menjalankan (dari scripts/e2e; sesi dari .auth atau variabel DEV_* seperti uji13.mjs):
//   E2E_BASE=http://localhost:5174 node uji-r57d5b.mjs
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
  const stamp = Date.now();
  const mk = async (title, y) => {
    const h = (await sApi.call("POST", `/whiteboard/boards/${await wbHome(sApi.call)}/cards`, { kind: "board", title, x: 9900, y, w: 200, h: 120 })).body.card;
    holders.push(h);
    return h;
  };
  const board = (await mk(`E2E r57d5b ${stamp}`, 14400)).ref.id;
  const other = (await mk(`E2E r57d5b lain ${stamp}`, 14600)).ref.id;
  const gone = await mk(`E2E r57d5b hapus ${stamp}`, 14800);
  const add = async (x, y, w, h, content) => (await sApi.call("POST", `/whiteboard/boards/${board}/cards`, { kind: "shape", x, y, w, h, content })).body.card;
  const X = await add(0, 0, 160, 80, shape("process", "Tujuan hapus"));
  const Y = await add(0, 160, 160, 80, shape("process", "Tujuan pindah"));
  await add(0, 320, 160, 80, shape("process", "Tujuan uji"));
  const O1 = await add(240, 0, 80, 80, shape("fc_offpage", "A", { link: { kind: "card", id: X.id } }));
  const O2 = await add(240, 160, 80, 80, shape("fc_offpage", "B", { link: { kind: "card", id: Y.id } }));
  const O3 = await add(240, 320, 80, 80, shape("fc_offpage", "C", { link: { kind: "board", id: gone.ref.id } }));
  const O4 = await add(240, 480, 80, 80, shape("fc_offpage", "D"));
  const W = await add(0, 640, 320, 220, shape("wf_browser", "Halaman"));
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

  const ctx = await browser.newContext({ storageState: staf.state, viewport: { width: 360, height: 740 }, hasTouch: false });
  const ps = await ctx.newPage();
  const errors = [];
  ps.on("pageerror", (e) => errors.push(String(e)));
  await ps.goto(BASE + `/whiteboard/${board}`);
  await saved(ps);
  const fit = async () => {
    await ps.getByRole("button", { name: "Pas ke layar" }).click();
    await ps.waitForTimeout(300);
  };
  await fit();
  const noHScroll = (where) =>
    ps.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth).then((ok) => expect(ok, where, "halaman bisa digulir mendatar"));
  // Pilih kartu lewat keyboard: fokus kanvas, Home, lalu panah sampai kartu itu terfokus.
  const focusCard = async (id) => {
    await ps.locator(".wb-canvas").focus();
    await ps.keyboard.press("Escape");
    await ps.keyboard.press("Home");
    for (let i = 0; i < 20; i++) {
      if (await ps.evaluate((x) => document.activeElement?.getAttribute("data-card") === x, id)) return true;
      await ps.keyboard.press("ArrowDown");
      if (await ps.evaluate((x) => document.activeElement?.getAttribute("data-card") === x, id)) return true;
      await ps.keyboard.press("ArrowRight");
    }
    return ps.evaluate((x) => document.activeElement?.getAttribute("data-card") === x, id);
  };
  const menuByKeyboard = async (id, label) => {
    expect(await focusCard(id), `fokus ${label}`, "kartu tidak terfokus lewat keyboard");
    await ps.keyboard.press("Shift+F10");
    await ps.getByTestId("wb-menu").first().waitFor({ timeout: 5000 });
    for (let i = 0; i < 40; i++) {
      const t = await ps.evaluate(() => document.activeElement?.textContent?.trim() ?? "");
      if (t === label) break;
      await ps.keyboard.press("ArrowDown");
    }
    expect((await ps.evaluate(() => document.activeElement?.textContent?.trim())) === label, `menu ${label}`, "item tidak tercapai keyboard");
    await ps.keyboard.press("Enter");
  };
  const tabTo = async (pred, max = 25) => {
    for (let i = 0; i < max; i++) {
      if (await ps.evaluate(pred)) return true;
      await ps.keyboard.press("Tab");
    }
    return ps.evaluate(pred);
  };
  const lastAnnounce = () => ps.locator("[aria-live]").allTextContents().then((t) => t.join(" | "));

  // 1. Dialog tautan di 360 px, seluruhnya lewat keyboard.
  await menuByKeyboard(O4.id, "Tautkan ke kartu atau papan");
  const dlg = ps.getByRole("dialog", { name: "Tautkan ke kartu atau papan" });
  await dlg.waitFor();
  await dlg.getByText("Papan", { exact: true }).waitFor();
  await ps.waitForFunction(() => !document.querySelector("[role=dialog] [role=status]"), null, { timeout: 10000 }).catch(() => {});
  // Ukuran diukur sesudah animasi buka dialog (skala 0,98) selesai.
  await ps.waitForTimeout(500);
  await noHScroll("dialog tanpa gulir mendatar");
  const dw = await dlg.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth, r: el.getBoundingClientRect().right }));
  expect(dw.sw <= dw.cw + 1 && dw.r <= 360, "dialog muat 360 px", JSON.stringify(dw));
  const small = await dlg.evaluate((el) =>
    [...el.querySelectorAll("label:has(input[type=radio]), button, input[type=search]")]
      .map((e) => ({ t: (e.textContent || e.getAttribute("aria-label") || e.tagName).trim().slice(0, 30), h: e.getBoundingClientRect().height, w: e.getBoundingClientRect().width }))
      .filter((b) => b.h < 43.5 || b.w < 43.5),
  );
  expect(small.length === 0, "tap 44 px di dialog", JSON.stringify(small));
  expect(await tabTo(() => document.activeElement?.getAttribute("type") === "search"), "Tab ke pencarian", "isian cari tidak tercapai");
  await ps.keyboard.type("Tujuan uji");
  expect(await tabTo(() => document.activeElement?.getAttribute("type") === "radio", 3), "Tab ke pilihan", "radio tidak tercapai");
  await ps.keyboard.press("Space");
  expect(await dlg.getByRole("radio", { name: /Tujuan uji/ }).isChecked(), "Spasi memilih", "radio tidak terpilih");
  const focusRing = await ps.evaluate(() => getComputedStyle(document.activeElement).outlineStyle !== "none" || getComputedStyle(document.activeElement).boxShadow !== "none");
  expect(focusRing, "fokus terlihat", "radio terfokus tanpa tanda fokus");
  expect(await tabTo(() => document.activeElement?.textContent?.trim() === "Tautkan", 8), "Tab ke Tautkan", "tombol tidak tercapai");
  await ps.keyboard.press("Enter");
  await settle(ps);
  let v = await until((x) => !!cardOf(x, O4.id).content.link);
  expect(cardOf(v, O4.id).content.link?.kind === "card", "tautan lewat keyboard", JSON.stringify(cardOf(v, O4.id).content.link));
  // Escape menutup dialog tanpa menyimpan.
  await menuByKeyboard(O4.id, "Ganti tujuan tautan");
  await dlg.waitFor();
  await ps.keyboard.press("Escape");
  await ps.waitForTimeout(300);
  expect(!(await dlg.isVisible()), "Escape menutup dialog", "dialog masih terbuka");

  // 2. Alamat jendela browser di 360 px: Gaya bentuk (jalur keyboard) dan isian di tempat.
  await menuByKeyboard(W.id, "Gaya bentuk");
  const sdlg = ps.getByRole("dialog", { name: "Gaya bentuk" });
  await sdlg.waitFor();
  await ps.waitForTimeout(500);
  const addr = sdlg.getByLabel("Alamat");
  const ah = await addr.boundingBox();
  expect(ah.height >= 43.5, "isian Alamat 44 px", JSON.stringify(ah));
  await noHScroll("Gaya bentuk tanpa gulir mendatar");
  const sd = await sdlg.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth }));
  expect(sd.sw <= sd.cw + 1, "Gaya bentuk muat 360 px", JSON.stringify(sd));
  expect(await tabTo(() => document.activeElement?.getAttribute("aria-label") === null && document.activeElement?.id?.endsWith("-address"), 60), "Tab ke Alamat", "isian alamat tidak tercapai");
  await ps.keyboard.type("nvm.id/360");
  await ps.keyboard.press("Tab");
  await settle(ps);
  v = await until((x) => cardOf(x, W.id).content.address === "nvm.id/360");
  expect(cardOf(v, W.id).content.address === "nvm.id/360", "alamat lewat keyboard", JSON.stringify(cardOf(v, W.id).content.address));
  await ps.keyboard.press("Escape");
  await ps.waitForTimeout(300);
  // Isian di tempat (dobel klik kolom alamat): tidak membuat halaman bisa digulir mendatar.
  await fit();
  const ab = await ps.locator(`[data-card="${W.id}"] [data-address]`).boundingBox();
  await ps.mouse.dblclick(ab.x + Math.min(20, ab.width / 2), ab.y + ab.height / 2);
  const inp = ps.locator(`[data-card="${W.id}"] [data-address-input]`);
  await inp.waitFor({ timeout: 5000 });
  await noHScroll("isian alamat tanpa gulir mendatar");
  const ib = await inp.boundingBox();
  expect(ib.height >= 43.5 && ib.width >= 259 && ib.x >= 0, "isian di tempat 44 px", JSON.stringify(ib));
  await ps.keyboard.press("End");
  await ps.keyboard.type("/promo");
  await ps.keyboard.press("Enter");
  await settle(ps);
  v = await until((x) => cardOf(x, W.id).content.address === "nvm.id/360/promo");
  expect(cardOf(v, W.id).content.address === "nvm.id/360/promo", "isian di tempat lewat keyboard", JSON.stringify(cardOf(v, W.id).content.address));

  // 3. Tujuan dihapus, dipindah, atau papannya di Tempat sampah: tetap di papan ini dengan pesan.
  await sApi.call("POST", `/whiteboard/boards/${board}/cards/delete`, { ids: [X.id] });
  await sApi.call("POST", `/whiteboard/boards/${board}/move`, { ids: [Y.id], to: other });
  await sApi.call("POST", `/whiteboard/boards/${await wbHome(sApi.call)}/cards/delete`, { ids: [gone.id] });
  await ps.reload();
  await saved(ps);
  await fit();
  const url = ps.url();
  for (const [o, label, text] of [
    [O1, "kartu dihapus", "Kartu tujuan sudah tidak ada di papan ini"],
    [O2, "kartu dipindah", "Kartu tujuan sudah tidak ada di papan ini"],
    [O3, "papan di Tempat sampah", "Papan tujuan sudah tidak ada"],
  ]) {
    // Klik konektor: hanya memilih, tanpa galat.
    const b = await ps.locator(`[data-card="${o.id}"]`).boundingBox();
    await ps.mouse.click(b.x + b.width / 2, b.y + 6);
    await ps.waitForTimeout(200);
    expect(await focusCard(o.id), `fokus ${label}`, "konektor tidak terfokus");
    await ps.keyboard.press("Enter");
    await ps.waitForTimeout(800);
    expect((await lastAnnounce()).includes(text), `pesan ${label}`, await lastAnnounce());
    expect(ps.url() === url, `tetap di papan (${label})`, ps.url());
    await ps.getByTestId("wb-follow-link").click();
    await ps.waitForTimeout(600);
    expect(ps.url() === url, `tombol tetap di papan (${label})`, ps.url());
  }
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
