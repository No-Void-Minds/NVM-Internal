// Uji revisi 71: To Do dan Panggil di kolom kiri papan Task sebagai panel lipat (docs/sprint.md revisi 71).
// - Kolom kiri tampil bila kontainer papan 90rem (1920 px). Di 1920x1080, 1920x1080 dengan 15 to do, dan 1920x720,
//   dengan Panggil tertutup dan terbuka: kartu tidak tumpang tindih, tidak ada kartu yang isinya terpotong
//   (scrollHeight <= clientHeight), kepala panel utuh di dalam kartunya, dan kolom kiri bergulir bila isinya lebih
//   tinggi dari layar, sehingga kartu terbawah bisa dicapai.
// - 1280x720 dan 1440x900: kolom kiri tersembunyi; To Do dan Panggil lewat tombol di bar, panelnya tidak terpotong.
// - Panel lipat: bawaan To Do terbuka dan Panggil tertutup, aria-expanded dan aria-controls, klik, Enter, Spasi,
//   ringkasan "<n> tersisa" dan "<n> orang di divisi", Atur tidak membuka-tutup, Bersihkan ada di dalam panel,
//   status diingat setelah muat ulang, localStorage yang melempar galat memakai bawaan, panah diam saat
//   prefers-reduced-motion, tap target, kontras ringkasan Panggil, tanpa gulir horizontal.
// Data: Manajer dev. To do uji "E2E r71 ..." ditambah sampai 15 yang belum selesai, satu di antaranya dicentang supaya
// kelompok Selesai muncul, lalu semuanya dihapus lagi lewat API. To do lain milik akun itu tidak disentuh.
// Cara menjalankan (dari scripts/e2e): E2E_BASE=http://localhost:5175 node uji-r71-panel.mjs
import { chromium } from "playwright-core";
import { api, contrastOf, layout, realLogins, session } from "./sesi.mjs";

const BASE = process.env.E2E_BASE || "http://localhost:5173";
const browser = await chromium.launch({ channel: "msedge", headless: true });
let checks = 0;
const fails = [];
const expect = (ok, where, msg) => {
  checks++;
  if (!ok) fails.push(`${where}: ${msg}`);
};
const errors = [];
const S = await session(browser, BASE, "manajer");
const A = await api(browser, BASE, S.state);
const added = [];

async function pageAt(width, height, init = {}) {
  const ctx = await browser.newContext({ storageState: S.state, viewport: { width, height } });
  await ctx.addInitScript((v) => {
    for (const [k, x] of Object.entries(v)) localStorage.setItem(k, x);
  }, init);
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(`${width}x${height} ${e}`));
  p.on("console", (m) => m.type() === "error" && errors.push(`${width}x${height} console: ${m.text()}`));
  await p.goto(`${BASE}/task`);
  await p.waitForLoadState("networkidle");
  return { ctx, p };
}

// Kartu di kolom kiri: tinggi, isi terpotong, tumpang tindih, dan kepala panel di dalam kartunya.
async function sideReport(p) {
  return p.evaluate(() => {
    const side = document.querySelector("[data-testid=board-side]");
    if (!side || side.offsetParent === null) return null;
    const cards = [...side.children].map((c) => {
      const r = c.getBoundingClientRect();
      // Kepala panel lipat: tombol di dalam h2. Kartu profil tidak punya, jadi tidak diperiksa di sini.
      const head = c.querySelector("h2");
      const hr = c.querySelector("h2 > button")?.getBoundingClientRect();
      return {
        name: (head?.textContent ?? c.textContent ?? "").trim().slice(0, 20),
        top: r.top,
        bottom: r.bottom,
        height: r.height,
        clipped: c.scrollHeight > c.clientHeight + 1,
        headInside: !hr || (hr.top >= r.top - 0.5 && hr.bottom <= r.bottom + 0.5 && hr.height >= 40),
      };
    });
    return { client: side.clientHeight, scroll: side.scrollHeight, overflowY: getComputedStyle(side).overflowY, cards };
  });
}

function checkSide(rep, W) {
  expect(!!rep, W, "kolom kiri tidak tampil");
  if (!rep) return;
  for (const c of rep.cards) {
    expect(!c.clipped, W, `isi kartu ${c.name} terpotong`);
    expect(c.headInside, W, `kepala kartu ${c.name} tidak utuh (tinggi kartu ${Math.round(c.height)})`);
  }
  for (let i = 1; i < rep.cards.length; i++)
    expect(rep.cards[i].top >= rep.cards[i - 1].bottom - 0.5, W, `${rep.cards[i].name} menimpa ${rep.cards[i - 1].name}`);
  if (rep.scroll > rep.client + 1) expect(rep.overflowY === "auto", W, "isi lebih tinggi tetapi kolom tidak bergulir");
}

try {
  // 15 to do yang belum selesai, satu tambahan dicentang untuk kelompok Selesai.
  const list = async () => (await A.call("GET", "/todos")).body?.todos ?? [];
  let items = await list();
  const openNow = items.filter((i) => !i.done).length;
  for (let i = openNow; i < 15; i++) {
    const r = await A.call("POST", "/todos", { title: `E2E r71 ${i + 1}` });
    expect(r.status === 201 || r.status === 200, "tambah to do", `${r.status}`);
    if (r.body?.todo?.id) added.push(r.body.todo.id);
  }
  const doneOne = await A.call("POST", "/todos", { title: "E2E r71 selesai" });
  if (doneOne.body?.todo?.id) {
    added.push(doneOne.body.todo.id);
    await A.call("PUT", `/todos/${doneOne.body.todo.id}/done`, { done: true });
  }
  items = await list();
  const openCount = items.filter((i) => !i.done).length;
  expect(openCount >= 15, "data", `to do belum selesai ${openCount}, mau minimal 15`);

  // 1. Kolom kiri di 1920, Panggil tertutup dan terbuka, layar tinggi dan pendek.
  for (const [w, h] of [
    [1920, 1080],
    [1920, 720],
  ]) {
    for (const panggil of ["0", "1"]) {
      const W = `${w}x${h} Panggil ${panggil === "1" ? "terbuka" : "tertutup"}`;
      const { ctx, p } = await pageAt(w, h, { "nvm-panel-panggil": panggil });
      await p.getByTestId("panggil").waitFor({ timeout: 8000 });
      await p.waitForTimeout(400);
      const rep = await sideReport(p);
      checkSide(rep, W);
      // Kartu terbawah bisa dicapai dengan menggulir kolom kiri.
      const side = p.getByTestId("board-side");
      await side.evaluate((el) => el.scrollTo(0, el.scrollHeight));
      const last = await p.getByTestId("panggil").boundingBox();
      expect(!!last && last.y + last.height <= h + 1, W, `Panggil tidak tercapai setelah kolom digulir (${JSON.stringify(last)})`);
      const lay = await layout(p);
      expect(!lay.overflow && lay.small.length === 0, W, `tata letak ${JSON.stringify(lay)}`);
      await ctx.close();
    }
  }

  // 2. 1280x720 dan 1440x900: kolom kiri tersembunyi, panel di bar tidak terpotong.
  for (const [w, h] of [
    [1280, 720],
    [1440, 900],
  ]) {
    const W = `${w}x${h}`;
    const { ctx, p } = await pageAt(w, h);
    expect((await sideReport(p)) === null, W, "kolom kiri tampil, padahal kontainer papan di bawah 90rem");
    for (const [label, name] of [
      [/^To Do/, "To Do"],
      ["Panggil", "Panggil"],
    ]) {
      await p.getByRole("button", { name: label, exact: typeof label === "string" }).first().click();
      const panel = p.getByRole("dialog", { name });
      await panel.waitFor({ timeout: 5000 });
      await p.waitForTimeout(300);
      const cut = await panel.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { clipped: el.scrollHeight > el.clientHeight + 1 && getComputedStyle(el).overflowY !== "auto", left: r.left, right: r.right };
      });
      expect(!cut.clipped && cut.left >= 0 && cut.right <= w + 1, `${W} panel ${name}`, JSON.stringify(cut));
      await p.keyboard.press("Escape");
    }
    const lay = await layout(p);
    expect(!lay.overflow, W, "gulir horizontal");
    await ctx.close();
  }

  // 3. Panel lipat di 1920x1080 dengan status bawaan.
  {
    const W = "panel";
    const { ctx, p } = await pageAt(1920, 1080);
    await p.evaluate(() => {
      localStorage.removeItem("nvm-panel-todo");
      localStorage.removeItem("nvm-panel-panggil");
    });
    await p.reload();
    await p.waitForLoadState("networkidle");
    const side = p.getByTestId("board-side");
    const todoBtn = side.locator("h2 > button", { hasText: /^\s*To Do/ });
    const callBtn = side.locator("h2 > button", { hasText: /^\s*Panggil/ });
    await callBtn.waitFor({ timeout: 8000 });
    expect((await todoBtn.getAttribute("aria-expanded")) === "true", W, "bawaan To Do tidak terbuka");
    expect((await callBtn.getAttribute("aria-expanded")) === "false", W, "bawaan Panggil tidak tertutup");
    for (const [btn, label] of [
      [todoBtn, "To Do"],
      [callBtn, "Panggil"],
    ]) {
      const id = await btn.getAttribute("aria-controls");
      expect(!!id && (await p.locator(`[id="${id}"]`).count()) === 1, W, `aria-controls ${label} tidak menunjuk isi`);
      const box = await btn.boundingBox();
      expect(!!box && box.height >= 44, W, `tinggi kepala ${label} ${box?.height}`);
      expect((await btn.evaluate((el) => el.closest("h2") !== null)), W, `kepala ${label} tidak di dalam judul`);
    }
    const todoBody = p.locator(`[id="${await todoBtn.getAttribute("aria-controls")}"]`);
    const callBody = p.locator(`[id="${await callBtn.getAttribute("aria-controls")}"]`);

    // Ringkasan.
    // textContent menyambung span tanpa spasi; nama aksesibelnya tetap berspasi karena span-nya item flex.
    const todoSum = ((await todoBtn.textContent()) ?? "").replace(/\s+/g, " ").trim();
    expect(new RegExp(`^To Do\\s*${openCount} tersisa$`).test(todoSum), W, `ringkasan To Do "${todoSum}", mau "${openCount} tersisa"`);
    await p.waitForFunction(() => !/Memuat/.test(document.querySelector("[data-testid=board-side] [data-testid=panggil] h2")?.textContent ?? ""));
    const callSum = ((await callBtn.textContent()) ?? "").replace(/\s+/g, " ").trim();
    expect(/^Panggil\s*\d+ orang di divisi$/.test(callSum), W, `ringkasan Panggil "${callSum}"`);
    const k = await contrastOf(callBtn.locator("span").nth(1));
    expect(k >= 4.5, W, `kontras ringkasan Panggil ${k.toFixed(2)}`);

    // Klik membuka dan menutup.
    await callBtn.click();
    expect((await callBtn.getAttribute("aria-expanded")) === "true" && (await callBody.isVisible()), W, "klik tidak membuka Panggil");
    await callBtn.click();
    expect((await callBtn.getAttribute("aria-expanded")) === "false" && !(await callBody.isVisible()), W, "klik tidak menutup Panggil");
    // Keyboard: Enter dan Spasi.
    await todoBtn.focus();
    await p.keyboard.press("Enter");
    expect((await todoBtn.getAttribute("aria-expanded")) === "false" && !(await todoBody.isVisible()), W, "Enter tidak menutup To Do");
    await p.keyboard.press("Space");
    expect((await todoBtn.getAttribute("aria-expanded")) === "true" && (await todoBody.isVisible()), W, "Spasi tidak membuka To Do");
    const focusOk = await todoBtn.evaluate((el) => el === document.activeElement && getComputedStyle(el).outlineStyle !== "none");
    expect(focusOk, W, "fokus keyboard di kepala To Do tidak terlihat");

    // Atur tidak membuka-tutup; Bersihkan ada di dalam isi panel, bukan di kepala.
    const atur = side.getByRole("button", { name: "Atur", exact: true });
    await atur.click();
    expect((await todoBtn.getAttribute("aria-expanded")) === "true" && (await atur.getAttribute("aria-pressed")) === "true", W, "Atur memicu buka-tutup");
    await atur.click();
    const bersih = todoBody.getByRole("button", { name: "Bersihkan", exact: true });
    expect((await bersih.count()) === 1, W, "Bersihkan tidak ada di dalam panel To Do");

    // Panah berputar dengan transisi singkat.
    const arrow = todoBtn.locator("svg");
    const dur = await arrow.evaluate((el) => parseFloat(getComputedStyle(el).transitionDuration) || 0);
    expect(dur > 0 && dur <= 0.2, W, `transisi panah ${dur}s`);

    // Diingat setelah muat ulang: To Do tertutup, Panggil terbuka.
    await todoBtn.click();
    await callBtn.click();
    await p.reload();
    await p.waitForLoadState("networkidle");
    await callBtn.waitFor({ timeout: 8000 });
    expect((await todoBtn.getAttribute("aria-expanded")) === "false" && (await callBtn.getAttribute("aria-expanded")) === "true", W, "status tidak diingat setelah muat ulang");
    const rep = await sideReport(p);
    checkSide(rep, `${W} To Do tertutup`);
    await ctx.close();
  }

  // 4. Gerakan dikurangi: panah tanpa transisi.
  {
    const ctx = await browser.newContext({ storageState: S.state, viewport: { width: 1920, height: 1080 }, reducedMotion: "reduce" });
    const p = await ctx.newPage();
    await p.goto(`${BASE}/task`);
    const arrow = p.getByTestId("board-side").locator("h2 > button", { hasText: /^\s*To Do/ }).locator("svg");
    await arrow.waitFor({ timeout: 8000 });
    const dur = await arrow.evaluate((el) => parseFloat(getComputedStyle(el).transitionDuration) || 0);
    expect(dur <= 0.001, "gerakan dikurangi", `transisi panah ${dur}s`);
    await ctx.close();
  }

  // 5. localStorage melempar galat: panel memakai bawaan dan tetap bisa dibuka-tutup.
  {
    const W = "localStorage diblokir";
    const ctx = await browser.newContext({ storageState: S.state, viewport: { width: 1920, height: 1080 } });
    // Hanya kunci panel yang melempar galat, supaya yang diuji penanganan di panel ini, bukan bagian lain aplikasi.
    await ctx.addInitScript(() => {
      const get = Storage.prototype.getItem;
      const set = Storage.prototype.setItem;
      Storage.prototype.getItem = function (k) {
        if (String(k).startsWith("nvm-panel-")) throw new Error("diblokir");
        return get.call(this, k);
      };
      Storage.prototype.setItem = function (k, v) {
        if (String(k).startsWith("nvm-panel-")) throw new Error("diblokir");
        return set.call(this, k, v);
      };
    });
    const p = await ctx.newPage();
    const own = [];
    p.on("pageerror", (e) => own.push(String(e)));
    await p.goto(`${BASE}/task`);
    const side = p.getByTestId("board-side");
    const callBtn = side.locator("h2 > button", { hasText: /^\s*Panggil/ });
    await callBtn.waitFor({ timeout: 8000 });
    expect((await side.locator("h2 > button", { hasText: /^\s*To Do/ }).getAttribute("aria-expanded")) === "true", W, "To Do tidak memakai bawaan");
    expect((await callBtn.getAttribute("aria-expanded")) === "false", W, "Panggil tidak memakai bawaan");
    await callBtn.click();
    expect((await callBtn.getAttribute("aria-expanded")) === "true", W, "tidak bisa dibuka");
    expect(own.length === 0, W, own.join(" | ").slice(0, 300));
    await ctx.close();
  }

  // 6. Ponsel tetap lewat menu Lainnya: kolom kiri tidak tampil.
  {
    const ctx = await browser.newContext({ storageState: S.state, viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true });
    const p = await ctx.newPage();
    await p.goto(`${BASE}/task`);
    await p.waitForLoadState("networkidle");
    expect((await sideReport(p)) === null, "360", "kolom kiri tampil di ponsel");
    await ctx.close();
  }

  expect(errors.length === 0, "console", errors.join(" | ").slice(0, 400));
} finally {
  // Hapus lewat awalan judul juga, supaya run yang berhenti di tengah tidak meninggalkan to do uji.
  const left = ((await A.call("GET", "/todos")).body?.todos ?? []).filter((t) => t.title.startsWith("E2E r71 "));
  for (const id of new Set([...added, ...left.map((t) => t.id)])) await A.call("DELETE", `/todos/${id}`);
  await browser.close();
}

for (const f of fails) console.log("FAIL", f);
console.log(`pemeriksaan: ${checks}, gagal: ${fails.length}, login sungguhan: ${realLogins}`);
process.exit(fails.length ? 1 : 0);
