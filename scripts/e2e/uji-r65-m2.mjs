// Uji revisi 65 M2 (Task di ponsel, docs/mobile.md bagian 4 "Task" dan 6).
// Ponsel 320x568, 360x800, 390x844, 412x915 (isMobile, sentuh, DPR 2) dan desktop 1024 dan 1280:
// - papan: bar Profil dan tombol To Do tidak tampil di ponsel, To Do dibuka dari menu Lainnya sebagai lembar dan fokus
//   kembali ke Lainnya; tab status menempel di atas saat menggulir; kartu Staf Aktivitas terlipat di ponsel dan
//   terbuka dengan satu ketukan; kartu task lebih pendek;
// - alur Manajer per ukuran: buka detail dari kartu (judul menempel di atas saat digulir, bar aksi di bawah), pindah
//   status lewat dialog, tambah sub task di lembar layar penuh (simulasi keyboard: tombol simpan di atas keyboard),
//   centang sub task, ubah task (simulasi keyboard: Simpan perubahan di atas keyboard);
// - Arsip: tata letak dan isian 16 px;
// - desktop: semua di atas tetap seperti sebelum M2 (bar Profil dan To Do di papan, To Do tidak ada di Lainnya, kartu
//   Aktivitas terbuka, form sub task terlipat di tempat, judul detail tidak menempel).
// Task uji dibuat lewat API (Manajer, PIC Staf) dan dihapus di akhir.
//
// Cara menjalankan (dari scripts/e2e, backend uji 8082 dan Vite 5175):
//   E2E_BASE=http://localhost:5175 node uji-r65-m2.mjs
import { chromium } from "playwright-core";
import { api, layout, realLogins, session } from "./sesi.mjs";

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

const S = { manajer: await session(browser, BASE, "manajer"), staf: await session(browser, BASE, "staf") };
const M = await api(browser, BASE, S.manajer.state);
const errors = [];
const made = [];
const stamp = Date.now();

async function open(role, width, height) {
  const phone = width < 768;
  const ctx = await browser.newContext({
    storageState: S[role].state,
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

const smallInputs = (p) =>
  p.evaluate(() =>
    [...document.querySelectorAll("input, select, textarea")]
      .filter((el) => !["checkbox", "radio", "range", "color", "file", "hidden"].includes(el.type))
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 2 && r.height > 2 && getComputedStyle(el).visibility !== "hidden";
      })
      .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 16)
      .map((el) => `${el.id || el.name || el.type} ${getComputedStyle(el).fontSize}`),
  );

async function checkLayout(p, W, where, phone) {
  const lay = await layout(p);
  expect(!lay.overflow && lay.small.length === 0, `${W} ${where} tata letak`, JSON.stringify(lay));
  if (phone) {
    const small = await smallInputs(p);
    expect(small.length === 0, `${W} ${where} isian 16 px`, small.join(", "));
  }
}

// Keyboard iPhone ditiru seperti uji M1: visualViewport dipendekkan, lalu tombol harus berada di atas batasnya.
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

async function newTask(width) {
  const r = await M.call("POST", "/tasks", { title: `E2E r65 M2 ${width} ${stamp}`, urgency: "low", pic_ids: [S.staf.user.id] });
  if (r.status !== 201) throw new Error(`buat task ${r.status} ${JSON.stringify(r.body)}`);
  made.push(r.body.id);
  return r.body.id;
}

try {
  // 1. Ponsel: papan, detail, pindah, sub task, ubah.
  for (const [width, height] of PHONES) {
    const W = width;
    const id = await newTask(width);
    const { ctx, p } = await open("manajer", width, height);
    await p.goto(`${BASE}/task?scope=all`);
    await p.getByRole("group", { name: "Pilih kolom" }).waitFor({ timeout: 10000 });
    await p.waitForLoadState("networkidle");

    // Bar Profil dan To Do tidak tampil; To Do dari Lainnya.
    expect((await p.getByRole("button", { name: /^To Do/ }).filter({ visible: true }).count()) === 0, `${W} tombol To Do tidak di papan`, "masih tampil");
    expect((await p.getByRole("region", { name: /^Profil / }).filter({ visible: true }).count()) === 0, `${W} bar Profil tidak di papan`, "masih tampil");
    const more = p.locator("nav.bar-bawah").getByRole("button", { name: /Lainnya/ });
    await more.click();
    await p.locator("#menu-lainnya").getByRole("button", { name: "To Do" }).click();
    const todo = p.getByRole("dialog", { name: "To Do" });
    await todo.waitFor({ timeout: 5000 });
    const tb = await todo.boundingBox();
    expect(tb && Math.abs(tb.y + tb.height - height) <= 2 && tb.width >= width - 1, `${W} To Do lembar dari bawah`, JSON.stringify(tb));
    await p.locator("#menu-lainnya").waitFor({ state: "detached", timeout: 2000 }).catch(() => {});
    expect((await p.locator("#menu-lainnya").count()) === 0, `${W} menu Lainnya tertutup saat To Do terbuka`, "masih terbuka");
    await p.keyboard.press("Escape");
    await todo.waitFor({ state: "detached", timeout: 3000 }).catch(() => {});
    expect(await more.evaluate((el) => el === document.activeElement), `${W} fokus kembali ke Lainnya`, "fokus hilang");
    await checkLayout(p, W, "papan", true);

    // Kartu task uji: tinggi dan tab menempel.
    const card = p.locator("article").filter({ hasText: id }).filter({ visible: true });
    await card.waitFor({ timeout: 8000 });
    const ch = (await card.boundingBox())?.height ?? 0;
    expect(ch > 0 && ch <= 210, `${W} kartu task ringkas`, `${Math.round(ch)} px`);
    const tabs = p.getByRole("group", { name: "Pilih kolom" });
    await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await p.waitForTimeout(150);
    const scrolled = await p.evaluate(() => window.scrollY);
    const tabBox = await tabs.boundingBox();
    expect(scrolled < 50 || (tabBox && Math.abs(tabBox.y) <= 1), `${W} tab status menempel saat digulir`, `scrollY ${scrolled} tab ${JSON.stringify(tabBox)}`);
    await p.evaluate(() => window.scrollTo(0, 0));

    // Detail: judul menempel, bar aksi di dasar panel.
    await card.getByRole("button", { name: `E2E r65 M2 ${width} ${stamp}` }).click();
    const detail = p.getByRole("dialog", { name: id });
    await detail.waitFor({ timeout: 8000 });
    const titleEl = detail.locator("h2, h3").filter({ hasText: `E2E r65 M2 ${width} ${stamp}` }).first();
    await titleEl.waitFor({ timeout: 8000 });
    expect((await titleEl.evaluate((el) => getComputedStyle(el).position)) === "sticky", `${W} judul detail menempel`, "bukan sticky");
    await detail.locator(".overflow-y-auto").first().evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await p.waitForTimeout(150);
    const scroller = await detail.locator(".overflow-y-auto").first().boundingBox();
    const tBox = await titleEl.boundingBox();
    expect(tBox && scroller && tBox.y >= scroller.y - 1 && tBox.y <= scroller.y + 2, `${W} judul tetap terlihat di atas setelah digulir`, `${JSON.stringify(tBox)} area ${JSON.stringify(scroller)}`);
    const edit = detail.getByRole("button", { name: "Ubah", exact: true });
    const eb = await edit.boundingBox();
    expect(eb && eb.y + eb.height <= height && eb.y > height - 140, `${W} bar aksi di dasar panel`, JSON.stringify(eb));
    await checkLayout(p, W, "detail", true);

    // Tambah sub task sebagai lembar.
    await detail.getByRole("button", { name: "Tambah sub task" }).click();
    const sheet = p.getByRole("dialog", { name: "Tambah sub task" });
    await sheet.waitFor({ timeout: 5000 });
    const sh = await sheet.boundingBox();
    expect(sh && sh.width >= width - 1 && sh.height >= height - 2, `${W} sub task lembar layar penuh`, JSON.stringify(sh));
    const subTitle = sheet.locator("#sub-new-title");
    expect(await subTitle.evaluate((el) => el === document.activeElement), `${W} fokus ke nama sub task`, "tidak fokus");
    await subTitle.fill(`Sub M2 ${width}`);
    await keyboardCheck(p, W, "sub task", subTitle, sheet.getByRole("button", { name: "Simpan sub task" }), height);
    await checkLayout(p, W, "lembar sub task", true);
    await sheet.getByRole("button", { name: "Simpan sub task" }).click();
    await sheet.waitFor({ state: "hidden", timeout: 8000 }).catch(() => {});
    expect(!(await sheet.isVisible()), `${W} lembar sub task tertutup sesudah simpan`, "masih terbuka");
    const box = detail.getByRole("checkbox").filter({ visible: true }).first();
    await box.waitFor({ timeout: 8000 });
    expect((await detail.locator("ol li").filter({ hasText: `Sub M2 ${width}` }).count()) >= 1, `${W} sub task tersimpan`, "tidak tampil");

    // Ubah task dengan simulasi keyboard.
    await edit.click();
    const form = p.getByRole("dialog", { name: `Ubah ${id}` });
    await form.waitFor({ timeout: 8000 });
    const save = form.getByRole("button", { name: "Simpan perubahan" });
    await keyboardCheck(p, W, "ubah task", form.locator("#task-title"), save, height);
    await form.locator("#task-title").fill(`E2E r65 M2 ${width} ${stamp} ubah`);
    await save.click();
    await form.waitFor({ state: "hidden", timeout: 8000 }).catch(() => {});
    const after = (await M.call("GET", `/tasks/${id}`)).body;
    expect(after.task?.title === `E2E r65 M2 ${width} ${stamp} ubah`, `${W} ubah task tersimpan`, after.task?.title);

    // Pindah status lewat tombol di detail dan dialog.
    const before = after.task?.status;
    const moveBtn = detail.getByRole("button", { name: /^(Pindahkan ke|Mulai|On Progress)/ }).filter({ visible: true }).first();
    await moveBtn.waitFor({ timeout: 8000 }).catch(() => {});
    if (await moveBtn.count()) {
      await moveBtn.click();
      const mv = p.getByRole("dialog", { name: `Pindahkan ${id}` });
      if (await mv.isVisible().catch(() => false)) {
        await mv.getByRole("button", { name: "Pindahkan", exact: true }).click();
        await mv.waitFor({ state: "hidden", timeout: 8000 }).catch(() => {});
      }
      await p.waitForTimeout(800);
      const moved = (await M.call("GET", `/tasks/${id}`)).body.task?.status;
      expect(moved && moved !== before, `${W} status berpindah`, `${before} ke ${moved}`);
      // Centang sub task sesudah task berjalan (server yang menentukan can_check).
      await box.waitFor({ timeout: 8000 });
      await p.waitForFunction((el) => !el.disabled, await box.elementHandle(), { timeout: 8000 }).catch(() => {});
      await box.check();
      await p.waitForTimeout(800);
      const sub = (await M.call("GET", `/tasks/${id}`)).body;
      const subs = sub.subtasks ?? sub.task?.subtasks ?? [];
      expect(subs[0]?.done === true, `${W} sub task tercentang di server`, JSON.stringify(subs.map((s) => [s.done, s.can_check])));
    } else {
      const names = await detail.getByRole("button").filter({ visible: true }).allTextContents();
      expect(false, `${W} tombol pindah status`, `tidak ada di detail; status ${before}; tombol ${names.map((n) => n.trim()).join(" | ")}`);
    }
    await ctx.close();

    // Staf: kartu Aktivitas terlipat, satu ketukan membuka.
    const st = await open("staf", width, height);
    await st.p.goto(`${BASE}/task`);
    const act = st.p.getByRole("button", { name: /jam terisi/ });
    await act.waitFor({ timeout: 10000 });
    expect((await act.getAttribute("aria-expanded")) === "false", `${W} kartu Aktivitas terlipat di ponsel`, "terbuka");
    await act.click();
    expect((await act.getAttribute("aria-expanded")) === "true", `${W} kartu Aktivitas terbuka dengan satu ketukan`, "tetap terlipat");
    await checkLayout(st.p, W, "papan Staf", true);
    await st.p.goto(`${BASE}/arsip`);
    await st.p.getByRole("heading", { level: 1 }).waitFor({ timeout: 8000 });
    await st.p.waitForLoadState("networkidle");
    await checkLayout(st.p, W, "Arsip", true);
    await st.ctx.close();
  }

  // 2. Desktop: perilaku sebelum M2 tetap.
  for (const [width, height] of DESKTOPS) {
    const W = width;
    const id = await newTask(width);
    const { ctx, p } = await open("manajer", width, height);
    await p.goto(`${BASE}/task?scope=all`);
    await p.waitForLoadState("networkidle");
    expect((await p.getByRole("button", { name: /^To Do/ }).filter({ visible: true }).count()) === 1, `${W} tombol To Do di papan`, "tidak ada");
    expect((await p.getByRole("region", { name: /^Profil / }).filter({ visible: true }).count()) === 1, `${W} bar Profil di papan`, "tidak ada");
    const more = p.locator("nav.bar-bawah").getByRole("button", { name: /Lainnya/ });
    if (await more.isVisible()) {
      await more.click();
      expect((await p.locator("#menu-lainnya").getByRole("button", { name: "To Do" }).filter({ visible: true }).count()) === 0, `${W} To Do tidak ada di Lainnya`, "tampil");
      await p.keyboard.press("Escape");
    }
    await checkLayout(p, W, "papan", false);
    const card = p.locator("article").filter({ hasText: id }).filter({ visible: true });
    await card.getByRole("button", { name: `E2E r65 M2 ${width} ${stamp}` }).click();
    const detail = p.getByRole("dialog", { name: id });
    await detail.waitFor({ timeout: 8000 });
    const titleEl = detail.locator("h2, h3").filter({ hasText: `E2E r65 M2 ${width} ${stamp}` }).first();
    await titleEl.waitFor({ timeout: 8000 });
    expect((await titleEl.evaluate((el) => getComputedStyle(el).position)) === "static", `${W} judul detail tidak menempel`, "berubah");
    await detail.getByRole("button", { name: "Tambah sub task" }).click();
    await p.waitForTimeout(300);
    expect((await p.getByRole("dialog", { name: "Tambah sub task" }).count()) === 0, `${W} sub task tetap form di tempat`, "jadi lembar");
    expect(await detail.locator("#sub-new-form").isVisible(), `${W} form sub task terbuka di detail`, "tidak tampil");
    // M6: di halaman penuh /task/:id bar aksi menempel di atas bar bawah (tampil sampai 1279 px), tidak tertutup.
    await p.goto(`${BASE}/task/${id}`);
    await p.locator("main div.sticky.z-10.mt-auto button").last().waitFor({ timeout: 10000 });
    const fb = await p.evaluate(() => {
      const bar = document.querySelector("main div.sticky.z-10.mt-auto");
      const btn = [...bar.querySelectorAll("button")].pop().getBoundingClientRect();
      const nav = document.querySelector("nav.bar-bawah");
      const navTop = nav && getComputedStyle(nav).display !== "none" ? nav.getBoundingClientRect().top : innerHeight;
      const hit = bar.contains(document.elementFromPoint(btn.x + btn.width / 2, btn.y + btn.height / 2));
      return { hit, barBottom: Math.round(bar.getBoundingClientRect().bottom), navTop: Math.round(navTop) };
    });
    expect(fb.hit && fb.barBottom <= fb.navTop + 1, `${W} bar aksi halaman detail tidak tertutup bar bawah`, JSON.stringify(fb));
    await ctx.close();

    const st = await open("staf", width, height);
    await st.p.goto(`${BASE}/task`);
    const act = st.p.getByRole("button", { name: /jam terisi/ });
    await act.waitFor({ timeout: 10000 });
    expect((await act.getAttribute("aria-expanded")) === "true", `${W} kartu Aktivitas terbuka di desktop`, "terlipat");
    await st.ctx.close();
  }

  expect(errors.length === 0, "console", errors.slice(0, 5).join(" | "));
} finally {
  for (const f of fails) console.log("GAGAL", f);
  for (const id of made) {
    const t = (await M.call("GET", `/tasks/${id}`)).body?.task;
    if (t) await M.call("DELETE", `/tasks/${id}?version=${t.version}`);
  }
  await M.ctx.close();
  await browser.close();
}

console.log(`pemeriksaan: ${checks}, gagal: ${fails.length}, login sungguhan: ${realLogins}`);
process.exit(fails.length ? 1 : 0);
