// Uji browser revisi 57d2 di 1280 px: kotak centang wireframe dicentang langsung, tinggi kelas UML mengikuti isi.
// Kotak centang: area klik 44 px di kotaknya (role checkbox), klik mencentang dan melepas, satu langkah undo per klik,
// Spasi di kartu terfokus mencentang tanpa menahan geser kanvas, kartu tetap bisa dipilih lewat teksnya. Kelas UML:
// hanya pegangan kiri dan kanan, isian Tinggi di Gaya bentuk dikunci, tinggi ikut bertambah selama mengetik, sesudah
// editor ditutup tinggi sama dengan isi (tidak terpotong) dan isi plus tinggi satu langkah undo, lebar lebih sempit
// menambah tinggi (bungkus baris), ukuran huruf lewat Gaya bentuk mengubah tinggi dalam satu langkah undo.
//
// Cara menjalankan (dari scripts/e2e; sesi dari .auth atau variabel DEV_* seperti uji13.mjs):
//   E2E_BASE=http://localhost:5174 node uji-r57d2.mjs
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
const shape = (s, text, extra = {}) => ({ shape: s, rotation: 0, fill: "putih", stroke: "tinta", stroke_width: 2, stroke_style: "solid", text, align: "left", font_size: 16, ...extra });

try {
  const holder = (await sApi.call("POST", `/whiteboard/boards/${await wbHome(sApi.call)}/cards`, { kind: "board", title: `E2E r57d2 ${Date.now()}`, x: 9900, y: 13200, w: 200, h: 120 })).body.card;
  holders.push(holder);
  const board = holder.ref.id;
  const add = async (x, y, w, h, content) => (await sApi.call("POST", `/whiteboard/boards/${board}/cards`, { kind: "shape", x, y, w, h, content })).body.card;
  const K = await add(0, 0, 180, 40, shape("wf_checkbox", "Ingat saya", { variant: "unchecked" }));
  const U = await add(0, 120, 220, 180, shape("uml_class", "", { variant: "class", align: "center", name: "Pesanan", attributes: "", methods: "" }));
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

  const ctx = await browser.newContext({ storageState: staf.state, viewport: { width: 1280, height: 800 } });
  const ps = await ctx.newPage();
  const errors = [];
  ps.on("pageerror", (e) => errors.push(String(e)));
  await ps.goto(BASE + `/whiteboard/${board}`);
  await saved(ps);
  await ps.getByRole("button", { name: "Pas ke layar" }).click();
  await ps.waitForTimeout(300);
  const unselect = async () => {
    await ps.locator(".wb-canvas").focus();
    await ps.keyboard.press("Escape");
  };
  const press = async (k) => {
    await ps.locator(".wb-canvas").focus();
    await ps.keyboard.press(k);
    await settle(ps);
  };

  // 1. Kotak centang: area klik 44 px, klik mencentang dan melepas, undo satu langkah per klik.
  const tog = ps.locator(`[data-card="${K.id}"] [data-check-toggle]`);
  await tog.waitFor({ timeout: 5000 });
  const tb = await tog.boundingBox();
  expect(tb.width >= 43.5 && tb.height >= 43.5, "area klik 44 px", JSON.stringify(tb));
  expect((await tog.getAttribute("role")) === "checkbox" && (await tog.getAttribute("aria-checked")) === "false", "role checkbox", `${await tog.getAttribute("aria-checked")}`);
  await tog.click();
  await settle(ps);
  let v = await until((x) => cardOf(x, K.id).content.variant === "checked");
  expect(cardOf(v, K.id).content.variant === "checked", "klik mencentang", cardOf(v, K.id).content.variant);
  expect((await tog.getAttribute("aria-checked")) === "true", "aria-checked", await tog.getAttribute("aria-checked"));
  expect((await ps.locator(`[data-card="${K.id}"] [data-mark]`).count()) === 1, "tanda centang", "tanda tidak digambar");
  await tog.click();
  await settle(ps);
  v = await until((x) => cardOf(x, K.id).content.variant === "unchecked");
  expect(cardOf(v, K.id).content.variant === "unchecked", "klik melepas", cardOf(v, K.id).content.variant);
  await press("Control+z");
  v = await until((x) => cardOf(x, K.id).content.variant === "checked");
  expect(cardOf(v, K.id).content.variant === "checked", "undo satu klik", cardOf(v, K.id).content.variant);
  await press("Control+z");
  v = await until((x) => cardOf(x, K.id).content.variant === "unchecked");
  expect(cardOf(v, K.id).content.variant === "unchecked", "undo klik pertama", cardOf(v, K.id).content.variant);

  // 2. Klik teks memilih kartu (bukan mencentang); Spasi di kartu terfokus mencentang, tanpa mode geser kanvas.
  await unselect();
  const kb = await ps.locator(`[data-card="${K.id}"]`).boundingBox();
  await ps.mouse.click(kb.x + kb.width - 20, kb.y + kb.height / 2);
  await ps.waitForTimeout(200);
  expect((await ps.locator(`[data-card="${K.id}"]`).getAttribute("class")).includes("wb-card-selected"), "klik teks memilih", "tidak terpilih");
  await ps.keyboard.press(" ");
  await settle(ps);
  v = await until((x) => cardOf(x, K.id).content.variant === "checked");
  expect(cardOf(v, K.id).content.variant === "checked", "Spasi mencentang", cardOf(v, K.id).content.variant);
  const grab = await ps.locator(".wb-canvas").evaluate((el) => getComputedStyle(el).cursor);
  expect(grab !== "grab" && grab !== "grabbing", "Spasi tidak menahan geser", grab);
  expect((await ps.locator("[aria-live]").allTextContents()).some((t) => t.includes("Kotak centang dicentang.")), "diumumkan", "pengumuman tidak ada");
  await ps.keyboard.press(" ");
  await settle(ps);
  v = await until((x) => cardOf(x, K.id).content.variant === "unchecked");
  expect(cardOf(v, K.id).content.variant === "unchecked", "Spasi melepas", cardOf(v, K.id).content.variant);

  // 3. Kelas UML: hanya pegangan kiri dan kanan.
  await unselect();
  const ub0 = await ps.locator(`[data-card="${U.id}"]`).boundingBox();
  await ps.mouse.click(ub0.x + ub0.width / 2, ub0.y + 10);
  await ps.waitForTimeout(200);
  const handles = await ps.locator(`[data-card="${U.id}"] [data-handle]`).evaluateAll((els) => els.map((e) => e.getAttribute("data-handle")).filter((h) => h !== "rotate").sort());
  expect(JSON.stringify(handles) === JSON.stringify(["e", "w"]), "pegangan kiri kanan", JSON.stringify(handles));

  // 4. Mengetik atribut: tinggi bertambah selama mengetik; sesudah ditutup sama dengan isi; satu undo.
  const body = ps.locator(`[data-card="${U.id}"] [data-class-body]`);
  const natural = () => body.evaluate((el) => {
    el.style.bottom = "auto";
    const h = el.offsetHeight;
    el.style.bottom = "";
    return h;
  });
  await ps.locator(`[data-card="${U.id}"]`).dblclick({ position: { x: 110, y: 10 } });
  await ps.waitForTimeout(300);
  await ps.keyboard.press("Enter");
  await ps.waitForTimeout(500);
  const lines = ["- id: bigint", "- pelanggan: Pelanggan", "- total: decimal", "- status: StatusPesanan", "- dibuat: timestamp", "- catatan: text", "- alamat: Alamat", "- kurir: Kurir", "- ongkir: decimal", "- diskon: decimal"];
  for (const [i, l] of lines.entries()) {
    await ps.keyboard.type(l);
    if (i < lines.length - 1) await ps.keyboard.press("Enter");
  }
  await ps.waitForTimeout(600);
  const live = await ps.locator(`[data-card="${U.id}"]`).evaluate((el) => parseFloat(el.style.height));
  expect(live > 180, "tinggi ikut mengetik", `${live}`);
  await ps.keyboard.press("Escape");
  await settle(ps);
  v = await until((x) => (cardOf(x, U.id).content.attributes ?? "").includes("diskon"));
  const u1 = cardOf(v, U.id);
  const nat1 = await natural();
  expect(u1.h === nat1 && u1.h > 180, "tinggi sama dengan isi", `server ${u1.h}, isi ${nat1}`);
  const clipped = await body.evaluate((el) => el.scrollHeight > el.clientHeight + 1);
  expect(!clipped, "isi tidak terpotong", "isi kelas masih terpotong");
  await press("Control+z");
  v = await until((x) => cardOf(x, U.id).h === 180);
  expect(cardOf(v, U.id).h === 180 && !(cardOf(v, U.id).content.attributes ?? ""), "undo isi dan tinggi", JSON.stringify({ h: cardOf(v, U.id).h, a: cardOf(v, U.id).content.attributes }));
  await press("Control+Shift+z");
  v = await until((x) => cardOf(x, U.id).h === u1.h);
  expect(cardOf(v, U.id).h === u1.h && (cardOf(v, U.id).content.attributes ?? "").includes("diskon"), "redo isi dan tinggi", `${cardOf(v, U.id).h}`);

  // 5. Lebar lebih sempit lewat pegangan kanan: baris terbungkus, tinggi bertambah, isi tidak terpotong.
  await unselect();
  const ub = await ps.locator(`[data-card="${U.id}"]`).boundingBox();
  await ps.mouse.click(ub.x + ub.width / 2, ub.y + 10);
  await ps.waitForTimeout(200);
  const eh = await ps.locator(`[data-card="${U.id}"] [data-handle="e"]`).boundingBox();
  await ps.mouse.move(eh.x + eh.width / 2, eh.y + eh.height / 2);
  await ps.mouse.down();
  await ps.mouse.move(eh.x + eh.width / 2 - 60, eh.y + eh.height / 2, { steps: 6 });
  await ps.mouse.up();
  await settle(ps);
  v = await until((x) => cardOf(x, U.id).w < 220);
  const u2 = cardOf(v, U.id);
  await ps.waitForTimeout(200);
  expect(u2.w < 220 && u2.h > u1.h && u2.h === (await natural()), "lebar sempit tinggi bertambah", JSON.stringify({ w: u2.w, h: u2.h, sebelum: u1.h, isi: await natural() }));
  expect(!(await body.evaluate((el) => el.scrollHeight > el.clientHeight + 1)), "sempit tidak terpotong", "isi terpotong");

  // 6. Gaya bentuk: isian Tinggi dikunci; ukuran huruf mengubah tinggi dalam satu langkah undo.
  await ps.locator(`[data-card="${U.id}"]`).click({ button: "right", position: { x: 40, y: 10 } });
  await ps.getByRole("menuitem", { name: /Gaya bentuk/ }).first().click();
  const dlg = ps.getByRole("dialog", { name: "Gaya bentuk" });
  await dlg.waitFor();
  expect(await dlg.getByLabel("Tinggi (px)").isDisabled(), "Tinggi dikunci", "isian Tinggi masih bisa diubah");
  expect((await dlg.getByText("Tinggi kelas mengikuti isinya.").count()) === 1, "keterangan tinggi", "keterangan tidak ada");
  await dlg.getByRole("button", { name: /^Ukuran huruf:/ }).click();
  await ps.getByTestId("wb-picker").getByRole("button", { name: "24 px", exact: true }).click();
  await settle(ps);
  v = await until((x) => cardOf(x, U.id).content.font_size === 24 && cardOf(x, U.id).h > u2.h);
  const u3 = cardOf(v, U.id);
  expect(u3.content.font_size === 24 && u3.h > u2.h, "ukuran huruf menambah tinggi", JSON.stringify({ f: u3.content.font_size, h: u3.h, sebelum: u2.h }));
  await ps.keyboard.press("Escape");
  await press("Control+z");
  v = await until((x) => cardOf(x, U.id).content.font_size === 16);
  expect(cardOf(v, U.id).content.font_size === 16 && cardOf(v, U.id).h === u2.h, "undo ukuran huruf satu langkah", JSON.stringify({ f: cardOf(v, U.id).content.font_size, h: cardOf(v, U.id).h }));

  // 7. Kelas dari palet: tinggi awal sama dengan isinya, jadi tidak melompat saat pertama diedit.
  await ps.getByRole("complementary", { name: "Alat papan" }).getByRole("button", { name: "Bentuk", exact: true }).click();
  const pal = ps.getByRole("dialog", { name: "Pilih bentuk" });
  await pal.waitFor({ timeout: 5000 });
  await pal.getByRole("combobox", { name: "Cari bentuk" }).fill("kelas");
  await pal.getByRole("option", { name: "Kelas", exact: true }).click();
  await settle(ps);
  v = await until((x) => x.cards.some((c) => c.content?.shape === "uml_class" && c.id !== U.id));
  const N = v.cards.find((c) => c.content?.shape === "uml_class" && c.id !== U.id);
  const nb = ps.locator(`[data-card="${N.id}"] [data-class-body]`);
  const nh = await nb.evaluate((el) => {
    el.style.bottom = "auto";
    const h = el.offsetHeight;
    el.style.bottom = "";
    return h;
  });
  expect(N.h === nh, "kelas palet setinggi isi", `kartu ${N.h}, isi ${nh}`);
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
