// Uji browser revisi 57d3 di 1280 px: paket UML dan zona arsitektur sebagai wadah, ditambah dua pemeriksaan 57d2.
// Paket: kelas di dalamnya ikut terseret, kelas yang diseret keluar tidak lagi ikut. Zona dari palet: garis
// putus-putus, tanpa isian, judul "Zona", server di dalamnya ikut terseret. Ekspor PNG dan PDF kelas yang tingginya
// menyesuaikan isi: semua baris (stereotip, nama, dan 12 nilai enum) tergambar, tidak terpotong. Kelas yang diputar 90 derajat
// lalu diketik: tinggi bertambah dari tepi atasnya (tepi kanan di layar tetap), dan kelas tetap di dalam paketnya.
//
// Cara menjalankan (dari scripts/e2e; sesi dari .auth atau variabel DEV_* seperti uji13.mjs):
//   E2E_BASE=http://localhost:5174 node uji-r57d3.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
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
const ENUM = Array.from({ length: 12 }, (_, i) => `NILAI_${i + 1}`).join("\n");

try {
  const mkBoard = async (title, y) => {
    const h = (await sApi.call("POST", `/whiteboard/boards/${await wbHome(sApi.call)}/cards`, { kind: "board", title: `${title} ${Date.now()}`, x: 9900, y, w: 200, h: 120 })).body.card;
    holders.push(h);
    return h.ref.id;
  };
  const board = await mkBoard("E2E r57d3", 13400);
  const add = async (b, x, y, w, h, content) => (await sApi.call("POST", `/whiteboard/boards/${b}/cards`, { kind: "shape", x, y, w, h, content })).body.card;
  const PK = await add(board, 0, 0, 400, 300, shape("uml_package", "domain"));
  const K = await add(board, 40, 60, 160, 80, shape("uml_class", "", { variant: "class", name: "Pesanan" }));
  const view = async (b = board) => (await sApi.call("GET", `/whiteboard/boards/${b}`)).body.board;
  const until = async (pred, b = board) => {
    let v = await view(b);
    for (let k = 0; k < 30 && !pred(v); k++) {
      await new Promise((r) => setTimeout(r, 200));
      v = await view(b);
    }
    return v;
  };
  const cardOf = (v, id) => v.cards.find((c) => c.id === id);

  const ctx = await browser.newContext({ storageState: staf.state, viewport: { width: 1280, height: 800 }, acceptDownloads: true });
  const ps = await ctx.newPage();
  const errors = [];
  ps.on("pageerror", (e) => errors.push(String(e)));
  const open = async (b) => {
    await ps.goto(BASE + `/whiteboard/${b}`);
    await saved(ps);
    await ps.getByRole("button", { name: "Pas ke layar" }).click();
    await ps.waitForTimeout(300);
  };
  await open(board);
  const unselect = async () => {
    await ps.locator(".wb-canvas").focus();
    await ps.keyboard.press("Escape");
  };
  const drag = async (id, fx, fy, dx, dy) => {
    await unselect();
    const b = await ps.locator(`[data-card="${id}"]`).boundingBox();
    await ps.mouse.move(b.x + fx, b.y + fy);
    await ps.mouse.down();
    await ps.mouse.move(b.x + fx + dx / 2, b.y + fy + dy / 2, { steps: 4 });
    await ps.mouse.move(b.x + fx + dx, b.y + fy + dy, { steps: 4 });
    await ps.mouse.up();
    await settle(ps);
  };
  const zoom = async () => {
    const a = await ps.locator(`[data-card="${PK.id}"]`).boundingBox();
    return a.width / 400;
  };

  // 1. Paket wadah: kelas di dalamnya ikut terseret.
  let z = await zoom();
  await drag(PK.id, 10, 4, 100 * z, 50 * z);
  let v = await until((x) => cardOf(x, PK.id).x !== 0);
  const pk1 = cardOf(v, PK.id);
  const k1 = cardOf(v, K.id);
  expect(Math.abs(k1.x - pk1.x - 40) <= 1 && Math.abs(k1.y - pk1.y - 60) <= 1, "paket membawa kelas", JSON.stringify({ pk: [pk1.x, pk1.y], k: [k1.x, k1.y] }));
  // Kelas diseret keluar: tidak lagi ikut.
  await drag(K.id, 80, 40, 520 * z, 0);
  v = await until((x) => cardOf(x, K.id).x > pk1.x + 400);
  const k2 = cardOf(v, K.id);
  await drag(PK.id, 10, 4, 0, 60 * z);
  v = await until((x) => cardOf(x, PK.id).y !== pk1.y);
  expect(cardOf(v, K.id).x === k2.x && cardOf(v, K.id).y === k2.y, "kelas di luar tidak ikut", JSON.stringify([cardOf(v, K.id).x, cardOf(v, K.id).y, k2.x, k2.y]));
  const pk2 = cardOf(v, PK.id);
  expect(await ps.locator(`[data-card="${PK.id}"]`).getByText("domain").isVisible(), "nama paket terlihat", "nama paket tidak tampil");

  // 2. Zona dari palet: putus-putus, tanpa isian, judul Zona; server di dalamnya ikut terseret.
  await unselect();
  await ps.getByRole("complementary", { name: "Alat papan" }).getByRole("button", { name: "Bentuk", exact: true }).click();
  const pal = ps.getByRole("dialog", { name: "Pilih bentuk" });
  await pal.waitFor({ timeout: 5000 });
  await pal.getByRole("combobox", { name: "Cari bentuk" }).fill("zona");
  await pal.getByRole("option", { name: "Zona", exact: true }).click();
  await settle(ps);
  v = await until((x) => x.cards.some((c) => c.content?.shape === "arch_zone"));
  const Z = v.cards.find((c) => c.content?.shape === "arch_zone");
  expect(Z && Z.content.stroke_style === "dashed" && Z.content.fill === "" && Z.content.text === "Zona" && Z.w === 420 && Z.h === 280, "zona baru", JSON.stringify(Z && { c: Z.content, w: Z.w, h: Z.h }));
  // Zona baru ditaruh di tengah layar, bisa menimpa paket; dipindah ke tempat kosong supaya seret mengenai yang dimaksud.
  await sApi.call("POST", `/whiteboard/boards/${board}/cards/patch`, { cards: [{ id: Z.id, x: 1400, y: 0 }] });
  Z.x = 1400;
  Z.y = 0;
  const S = await add(board, Z.x + 60, Z.y + 80, 100, 80, shape("arch_server", "API"));
  await ps.reload();
  await saved(ps);
  await ps.getByRole("button", { name: "Pas ke layar" }).click();
  await ps.waitForTimeout(300);
  z = await zoom();
  await drag(Z.id, 20, 4, 0, 80 * z);
  v = await until((x) => cardOf(x, Z.id).y !== Z.y);
  const z1 = cardOf(v, Z.id);
  const s1 = cardOf(v, S.id);
  expect(s1.x - z1.x === 60 && s1.y - z1.y === 80, "zona membawa server", JSON.stringify({ z: [z1.x, z1.y], s: [s1.x, s1.y] }));

  // 3. Kelas diputar 90 derajat di dalam paket lalu diketik: tepi atas (kanan di layar) tetap, tetap di dalam paket.
  const R = await add(board, pk2.x + 160, pk2.y + 120, 160, 80, shape("uml_class", "", { variant: "class", name: "Putar", rotation: 90 }));
  await ps.reload();
  await saved(ps);
  await ps.getByRole("button", { name: "Pas ke layar" }).click();
  await ps.waitForTimeout(300);
  const rb = await ps.locator(`[data-card="${R.id}"]`).boundingBox();
  await unselect();
  await ps.mouse.click(rb.x + rb.width / 2, rb.y + rb.height / 2);
  await ps.waitForTimeout(200);
  await ps.locator(`[data-card="${R.id}"]`).focus();
  await ps.keyboard.press("Enter");
  await ps.waitForTimeout(400);
  await ps.keyboard.press("Enter");
  await ps.waitForTimeout(400);
  for (const [i, l] of ["- id: int", "- nama: text", "- harga: decimal", "- stok: int"].entries()) {
    if (i) await ps.keyboard.press("Enter");
    await ps.keyboard.type(l);
  }
  await ps.waitForTimeout(500);
  await ps.keyboard.press("Escape");
  await ps.waitForTimeout(300);
  // Satu Escape menutup editor: fokus tidak lepas walau kartu bergeser saat tingginya bertambah.
  expect((await ps.locator(`[data-card="${R.id}"] [contenteditable="true"]`).count()) === 0, "editor tertutup", "Escape tidak menutup editor (fokus lepas)");
  await settle(ps);
  v = await until((x) => (cardOf(x, R.id).content.attributes ?? "").includes("stok") && cardOf(x, R.id).h > 80);
  const r1 = cardOf(v, R.id);
  // Putar 90: kotak tampil selebar h, berpusat di pusat kartu; tepi atas lokal ada di kanan.
  const right = (c) => c.x + c.w / 2 + c.h / 2;
  const cy = (c) => c.y + c.h / 2;
  expect(r1.h > 80 && Math.abs(right(r1) - right(R)) <= 1, "tepi atas tetap", JSON.stringify({ h: r1.h, kanan: [right(R), right(r1)] }));
  expect(Math.abs(cy(r1) - cy(R)) <= 1, "tidak bergeser tegak", JSON.stringify({ pusat_y: [cy(R), cy(r1)] }));
  const rx0 = r1.x + r1.w / 2 - r1.h / 2;
  const ry0 = r1.y + r1.h / 2 - r1.w / 2;
  const pkNow = cardOf(v, PK.id);
  expect(rx0 >= pkNow.x && ry0 >= pkNow.y && rx0 + r1.h <= pkNow.x + pkNow.w && ry0 + r1.w <= pkNow.y + pkNow.h, "tetap di dalam paket", JSON.stringify({ r: [rx0, ry0, r1.h, r1.w], pk: [pkNow.x, pkNow.y, pkNow.w, pkNow.h] }));
  // Paket diseret: kelas yang diputar ikut, karena anggota diukur dari kotak tampilnya.
  z = await zoom();
  const v0 = await view();
  await drag(PK.id, 10, 4, 80 * z, 0);
  v = await until((x) => cardOf(x, PK.id).x !== cardOf(v0, PK.id).x);
  const moved = (id) => cardOf(v, id).x - cardOf(v0, id).x;
  expect(moved(PK.id) !== 0 && moved(R.id) === moved(PK.id), "kelas putar ikut paket", JSON.stringify({ r: moved(R.id), pk: moved(PK.id), sebelum: (({ x, y, w, h }) => ({ x, y, w, h }))(cardOf(v0, R.id)), sesudah: (({ x, y, w, h }) => ({ x, y, w, h }))(cardOf(v, R.id)) }));

  // 4. Ekspor PNG dan PDF kelas enum 12 nilai yang tingginya menyesuaikan isi.
  const eb = await mkBoard("E2E r57d3 ekspor", 13600);
  const E = await add(eb, 0, 0, 220, 80, shape("uml_class", "", { variant: "enum", name: "Status", attributes: ENUM }));
  await open(eb);
  await ps.locator(`[data-card="${E.id}"]`).dblclick({ position: { x: 110, y: 10 } });
  await ps.waitForTimeout(400);
  await ps.keyboard.press("Escape");
  await settle(ps);
  v = await until((x) => cardOf(x, E.id).h > 200, eb);
  const e1 = cardOf(v, E.id);
  expect(e1.h > 200, "tinggi enum menyesuaikan", `${e1.h}`);
  const grab = async (fmt) => {
    await ps.getByRole("button", { name: "Ekspor", exact: true }).first().click();
    const dlg = ps.getByRole("dialog", { name: "Ekspor papan" });
    await dlg.waitFor({ timeout: 5000 });
    await dlg.getByRole("radio", { name: fmt === "png" ? /^PNG/ : /^PDF/ }).check();
    const [dl] = await Promise.all([ps.waitForEvent("download", { timeout: 20000 }), dlg.getByRole("button", { name: `Unduh ${fmt.toUpperCase()}` }).click()]);
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "nvm-57d3-")), dl.suggestedFilename());
    await dl.saveAs(file);
    await dlg.getByRole("button", { name: "Selesai" }).click();
    return fs.readFileSync(file);
  };
  // Baris teks di dalam kotak kelas pada gambar ekspor (skala 2, tepi 32 px): baris piksel gelap yang bukan garis
  // pemisah selebar kotak, dikelompokkan per baris teks.
  const lines = (mime, buf) =>
    ps.evaluate(
      async ([src, w, h]) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const c = document.createElement("canvas");
        c.width = img.width;
        c.height = img.height;
        const g = c.getContext("2d");
        g.drawImage(img, 0, 0);
        const s = 2;
        const x0 = 32 * s + 8;
        const bw = w * s - 16;
        const d = g.getImageData(x0, 32 * s + 8, bw, h * s - 16).data;
        // Celah kurang dari 10 px (garis bawah di bawah huruf) masih satu baris teks.
        let n = 0;
        let last = -100;
        for (let y = 0; y < h * s - 16; y++) {
          let dark = 0;
          for (let x = 0; x < bw; x++) {
            const i = (y * bw + x) * 4;
            if (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11 < 128) dark++;
          }
          if (dark > 0 && dark < bw * 0.6) {
            if (y - last > 10) n++;
            last = y;
          }
        }
        return { n, w: img.width, h: img.height };
      },
      [`data:${mime};base64,${buf.toString("base64")}`, e1.w, e1.h],
    );
  const png = await grab("png");
  const pl = await lines("image/png", png);
  expect(pl.n === 14, "PNG semua baris", JSON.stringify(pl));
  const pdf = await grab("pdf");
  const at = pdf.indexOf("stream\n", pdf.indexOf("/DCTDecode")) + 7;
  const jpeg = pdf.subarray(at, pdf.indexOf("\nendstream", at));
  const jl = await lines("image/jpeg", jpeg);
  expect(jl.n === 14 && jl.w === pl.w && jl.h === pl.h, "PDF semua baris", JSON.stringify(jl));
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
