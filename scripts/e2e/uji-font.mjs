// Uji revisi 59 (font DIN): font yang benar-benar dipakai, tata letak, dan tangkapan layar sebelum dan sesudah.
// Memeriksa di login, papan task, dan Whiteboard: keluarga font yang dirender untuk 400, 500, dan 700 (lewat
// document.fonts), tanpa gulir mendatar di 360, 768, dan 1024 px, teks tombol dan isian tidak
// terpotong (ukuran tiap elemen disimpan untuk dibandingkan sebelum dan sesudah), dan ekspor PNG Whiteboard memuat font sebelum menggambar. Dengan FONT_SHOT=<folder> dan
// FONT_TAG=<sebelum|sesudah> juga menyimpan tangkapan layar ketiga halaman di 1280 px.
// Tanpa berkas DIN (klon publik, CI) font yang dirender adalah cadangan; pemeriksaan "dirender DIN" hanya dijalankan
// bila FONT_EXPECT=din.
//
// Cara menjalankan (dari scripts/e2e; sesi dari .auth atau variabel DEV_* seperti uji13.mjs):
//   E2E_BASE=http://localhost:5174 FONT_EXPECT=din node uji-font.mjs
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import { api, realLogins, session, wbHome } from "./sesi.mjs";

const BASE = process.env.E2E_BASE || "http://localhost:5173";
const SHOT = process.env.FONT_SHOT || "";
const TAG = process.env.FONT_TAG || "sesudah";
const EXPECT_DIN = process.env.FONT_EXPECT === "din";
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
const shape = (s, text, extra = {}) => ({ shape: s, rotation: 0, fill: "putih", stroke: "tinta", stroke_width: 2, stroke_style: "solid", text, align: "center", font_size: 16, ...extra });

// Wajah font yang sudah termuat untuk keluarga DIN aplikasi, per ketebalan.
const loadedFaces = (p) =>
  p.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].filter((f) => f.status === "loaded").map((f) => `${f.family.replace(/["']/g, "")}:${f.weight}`);
  });
// Ukuran semua elemen interaktif yang terlihat (di luar kartu Whiteboard dan tautan sr-only), dan apakah teksnya
// terpotong. Dibandingkan antara tangkapan sebelum dan sesudah oleh banding-font.mjs, karena beberapa elemen kecil
// (avatar dan judul di dalam kartu task) sudah ada sebelum revisi 59.
const targets = (p) =>
  p.evaluate(() =>
    [...document.querySelectorAll("button, a[href], input:not([type=hidden]), select, [role=button], [role=tab]")]
      .filter((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 1 && r.height > 1 && getComputedStyle(e).visibility !== "hidden" && !e.closest("[data-card], [aria-hidden=true]");
      })
      .map((e, i) => {
        const r = e.getBoundingClientRect();
        const clipped = e.scrollWidth > e.clientWidth + 1 && ["hidden", "clip"].includes(getComputedStyle(e).overflowX);
        const text = (e.getAttribute("aria-label") || e.textContent || e.getAttribute("placeholder") || e.tagName).trim().replace(/\s+/g, " ").slice(0, 40);
        return { k: `${e.tagName}:${text}`, i, w: Math.round(r.width), h: Math.round(r.height), clipped };
      }),
  );
const noHScroll = (p) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

try {
  const holder = (await sApi.call("POST", `/whiteboard/boards/${await wbHome(sApi.call)}/cards`, { kind: "board", title: `E2E font ${Date.now()}`, x: 9900, y: 15000, w: 200, h: 120 })).body.card;
  holders.push(holder);
  const board = holder.ref.id;
  const add = (kind, x, y, w, h, content) => sApi.call("POST", `/whiteboard/boards/${board}/cards`, { kind, x, y, w, h, content });
  await add("note", 0, 0, 240, 160, { text: "Rencana kampanye Desember 2026: 12 unggahan, anggaran Rp1.250.000", color: "kuning" });
  await add("shape", 280, 0, 220, 140, shape("uml_class", "", { variant: "class", name: "Pesanan", attributes: "- id: bigint\n- total: decimal\n- dibuat: timestamp", methods: "+ bayar()" }));
  await add("shape", 540, 0, 520, 130, shape("timeline", "Peluncuran", { events: [{ id: "a1", label: "Brief", date: "1 Des", at: 8 }, { id: "a2", label: "Desain", date: "8 Des", at: 36 }, { id: "a3", label: "Revisi", date: "15 Des", at: 64 }, { id: "a4", label: "Tayang", date: "22 Des", at: 92 }] }));
  await add("shape", 0, 200, 200, 90, shape("process", "Terima pesanan **12:30**"));
  await add("shape", 240, 200, 160, 90, shape("bpmn_task", "Periksa stok", { variant: "user", marker: "loop" }));

  const pages = [
    { name: "login", url: "/", anon: true },
    { name: "papan-task", url: "/task" },
    { name: "whiteboard", url: `/whiteboard/${board}`, wb: true },
  ];
  for (const pg of pages) {
    for (const width of [360, 768, 1024, 1280]) {
      const ctx = await browser.newContext({ ...(pg.anon ? {} : { storageState: staf.state }), viewport: { width, height: 800 } });
      const p = await ctx.newPage();
      const errors = [];
      p.on("pageerror", (e) => errors.push(String(e)));
      await p.goto(BASE + pg.url);
      if (pg.wb) {
        await saved(p);
        await p.getByRole("button", { name: "Pas ke layar" }).click();
      } else await p.waitForLoadState("networkidle");
      await p.waitForTimeout(600);
      const where = `${pg.name} ${width}`;
      expect(await noHScroll(p), `${where} gulir mendatar`, "halaman bisa digulir mendatar");
      const list = await targets(p);
      const clipped = list.filter((t) => t.clipped).map((t) => t.k);
      expect(clipped.length === 0, `${where} teks terpotong`, clipped.join(", "));
      if (SHOT) fs.writeFileSync(path.join(SHOT, `${TAG}-${pg.name}-${width}.json`), JSON.stringify(list));
      if (width === 1280) {
        const faces = await loadedFaces(p);
        const family = await p.evaluate(() => getComputedStyle(document.body).fontFamily);
        expect(family.startsWith('"NVM DIN"'), `${where} tumpukan font`, family);
        if (EXPECT_DIN) {
          for (const w of ["400", "500"]) expect(faces.includes(`NVM DIN:${w}`), `${where} DIN ${w} termuat`, faces.join(", "));
        }
        if (SHOT) await p.screenshot({ path: path.join(SHOT, `${TAG}-${pg.name}.png`) });
      }
      if (pg.wb && width === 1280) {
        // Ekspor PNG: font dimuat sebelum kanvas menggambar, termasuk tebal yang belum dipakai halaman.
        const ok = await p.evaluate(async () => {
          const m = await import("/src/components/whiteboard/exportBoard.ts");
          return typeof m.ensureExportFonts === "function" ? (await m.ensureExportFonts(), true) : false;
        });
        expect(ok, `${where} ekspor memuat font`, "ensureExportFonts tidak ada");
        if (EXPECT_DIN) {
          const faces = await loadedFaces(p);
          for (const w of ["400", "700"]) expect(faces.some((f) => f === `NVM DIN:${w}` || (w === "700" && f === "NVM DIN:600 700")), `${where} ekspor DIN ${w}`, faces.join(", "));
        }
      }
      expect(errors.length === 0, `${where} galat halaman`, errors.join(" | "));
      await ctx.close();
    }
  }
} finally {
  for (const f of fails) console.log("GAGAL", f);
  if (holders.length) await sApi.call("POST", `/whiteboard/boards/${await wbHome(sApi.call)}/cards/delete`, { ids: holders.map((h) => h.id) });
  await sApi.ctx.close();
  await browser.close();
}

console.log(`pemeriksaan: ${checks}, gagal: ${fails.length}, login sungguhan: ${realLogins}`);
process.exit(fails.length ? 1 : 0);
