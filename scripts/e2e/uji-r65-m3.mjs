// Uji revisi 65 M3 (Aktivitas dan Timeline di ponsel, docs/mobile.md bagian 4 "Aktivitas", "Timeline dan Important
// Notes", dan 6). Ponsel 320x568, 360x800, 390x844, 412x915 (isMobile, sentuh, DPR 2) dan desktop 1024 dan 1280:
// - Aktivitas ponsel: tanpa tabel, daftar per hari dimulai di layar pertama, kontrol ringkas (Minggu atau Hari,
//   Filter, pindah tanggal), lembar Filter dari bawah dengan divisi dan orang (jumlah di tombol, fokus kembali),
//   Ekspor Excel dari menu "..." sebagai lembar, baris orang terlipat dan terbuka dengan ketukan, isi satu jam sebagai
//   Manajer lewat lembar sel (simulasi keyboard: Simpan di atas keyboard), isi baru tampil di daftar;
// - Aktivitas Staf: hanya baca, dialog sel tanpa Ubah;
// - Timeline ponsel: lembar Filter (divisi dan kategori, jumlah di tombol), form Important Notes terlipat di balik
//   "Tambah catatan" yang membuka lembar (simulasi keyboard), catatan baru tampil di daftar;
// - desktop: tabel, tombol Ekspor, filter sebaris, dialog sel di tengah, form catatan terbuka seperti sebelum M3.
// Isian jam dan catatan uji dibuat sebagai Manajer lalu dikosongkan atau dihapus di akhir.
//
// Cara menjalankan (dari scripts/e2e, backend uji 8082 dan Vite 5175):
//   E2E_BASE=http://localhost:5175 node uji-r65-m3.mjs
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
const notes = [];
const stamp = Date.now();
const staf = S.staf.user;

// Hari kerja terdekat ke belakang, zona kantor: Sabtu dan Minggu tidak tampil kalau kosong.
const day = (() => {
  const d = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Jakarta" }));
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
})();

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

// Lembar dari bawah: selebar layar dan menempel di tepi bawah.
async function sheetCheck(p, W, where, dialog) {
  const b = await dialog.boundingBox();
  const vw = await p.evaluate(() => [innerWidth, innerHeight]);
  expect(
    !!b && Math.abs(b.y + b.height - vw[1]) <= 2 && Math.abs(b.width - vw[0]) <= 1 && b.x <= 1,
    `${W} ${where} lembar dari bawah`,
    `${JSON.stringify(b)} layar ${vw}`,
  );
}

// Keyboard iPhone ditiru seperti uji M1 dan M2: visualViewport dipendekkan, tombol harus di atas batasnya.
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

const focused = (l) => l.evaluate((el) => el === document.activeElement);

// Jam kosong milik Staf yang tidak tersambung dan tidak menjadi kepala rantai, supaya isian uji tidak mengubah rantai.
async function freeSlot() {
  const r = await M.call("GET", `/activities?date=${day}&division=${staf.division_id}`);
  if (r.status !== 200) throw new Error(`aktivitas ${r.status}`);
  const cells = r.body.people.find((x) => x.id === staf.id)?.days[day];
  if (!cells) throw new Error("Staf tidak ada di Aktivitas divisinya");
  for (let i = cells.length - 1; i >= 0; i--) {
    const c = cells[i];
    const chained = cells.some((o, j) => j !== i && o.head === i + 1);
    if (!c.linked && !chained && !c.activity && !c.output && c.files.length === 0) return { slot: i + 1, span: c.span };
  }
  return null;
}
const saved = [];
async function putCell(slot, activity) {
  const r = await M.call("PUT", "/activities", { user_id: staf.id, date: day, slot, activity, output: "" });
  if (r.status !== 200) throw new Error(`simpan jam ${r.status} ${JSON.stringify(r.body)}`);
}

try {
  // 1. Aktivitas ponsel sebagai Manajer.
  for (const [width, height] of PHONES) {
    const W = width;
    const { ctx, p } = await open("manajer", width, height);
    await p.goto(`${BASE}/aktivitas`);
    await p.locator("[data-hari]").first().waitFor({ timeout: 10000 });
    expect((await p.locator("table").count()) === 0, `${W} aktivitas tanpa tabel`, "tabel masih ada");
    const first = await p.locator("[data-hari]").first().boundingBox();
    // Sebelum M3 tabel mulai sekitar 600 px dari atas; kontrol sekarang tiga baris ringkas.
    expect(first && first.y < 420, `${W} aktivitas daftar mulai di layar pertama`, `hari pertama di ${first?.y}`);
    const heads = await p.locator("[data-hari]").count();
    expect(heads >= 1 && heads <= 7, `${W} aktivitas bagian per hari`, `${heads}`);
    await checkLayout(p, W, "aktivitas", true);

    // Lembar Filter: divisi dan orang, jumlah di tombol, fokus kembali ke Filter.
    const filterBtn = p.getByRole("button", { name: /^Filter/ });
    await filterBtn.click();
    const dlg = p.locator("dialog[open]");
    await dlg.waitFor({ timeout: 3000 });
    await p.waitForTimeout(300);
    await sheetCheck(p, W, "filter aktivitas", dlg);
    expect((await dlg.locator("#aktivitas-divisi").count()) === 1, `${W} filter berisi divisi`, "tidak ada");
    expect((await dlg.locator("#aktivitas-orang input[type=checkbox]").count()) >= 1, `${W} filter berisi orang`, "tidak ada");
    await checkLayout(p, W, "lembar filter", true);
    await dlg.locator("#aktivitas-orang label", { hasText: staf.name }).first().click();
    await p.waitForURL(/orang=/, { timeout: 5000 }).catch(() => {});
    await dlg.getByRole("button", { name: "Selesai" }).click();
    await p.waitForFunction(() => !document.querySelector("dialog[open]"), null, { timeout: 3000 }).catch(() => {});
    await p.waitForTimeout(150);
    expect(((await filterBtn.textContent()) ?? "").trim() === "Filter (1)", `${W} jumlah filter`, (await filterBtn.textContent())?.trim());
    expect(await focused(filterBtn), `${W} fokus kembali ke Filter`, "fokus hilang");
    await p.goto(`${BASE}/aktivitas`);
    await p.locator("[data-hari]").first().waitFor({ timeout: 10000 });

    // Ekspor dari menu "..." di kepala halaman, sebagai lembar.
    expect((await p.getByRole("button", { name: "Ekspor Excel", exact: true }).count()) === 0, `${W} tombol Ekspor tidak di kepala`, "masih ada");
    await p.getByRole("button", { name: "Menu Aktivitas" }).click();
    await p.getByRole("menuitem", { name: "Ekspor Excel" }).click();
    const ekspor = p.locator("dialog[open]");
    await ekspor.waitFor({ timeout: 3000 });
    await p.waitForTimeout(300);
    await sheetCheck(p, W, "ekspor", ekspor);
    await p.keyboard.press("Escape");
    await p.waitForFunction(() => !document.querySelector("dialog[open]"), null, { timeout: 3000 }).catch(() => {});

    // Pindah minggu dan kembali.
    const before = p.url();
    await p.getByRole("button", { name: "Minggu berikutnya" }).click();
    await p.waitForURL(/tanggal=/, { timeout: 5000 }).catch(() => {});
    expect(p.url() !== before, `${W} minggu berikutnya`, "URL tidak berubah");
    await p.getByRole("button", { name: "Minggu ini", exact: true }).click();
    await p.waitForTimeout(300);

    // Isi satu jam sebagai Manajer lewat lembar sel, di mode Hari.
    const free = await freeSlot();
    if (!free) {
      expect(false, `${W} jam kosong Staf`, "tidak ada jam kosong untuk diuji");
    } else {
      await p.goto(`${BASE}/aktivitas?mode=hari&tanggal=${day}`);
      const row = p.locator(`button[aria-controls="jam-${day}-${staf.id}"]`);
      await row.waitFor({ timeout: 10000 });
      if ((await row.getAttribute("aria-expanded")) === "false") await row.click();
      expect((await row.getAttribute("aria-expanded")) === "true", `${W} baris orang terbuka`, "tidak terbuka");
      const cellBtn = p.locator(`#jam-${day}-${staf.id} button[aria-label^="Lihat aktivitas ${staf.name}, ${free.span},"]`);
      await cellBtn.click();
      const sel = p.locator("dialog[open]");
      await sel.waitFor({ timeout: 3000 });
      await p.waitForTimeout(300);
      await sheetCheck(p, W, "lembar sel", sel);
      await sel.getByRole("button", { name: "Ubah", exact: true }).click();
      const area = sel.locator("#sel-aktivitas");
      await area.waitFor({ timeout: 3000 });
      saved.push(free.slot);
      await keyboardCheck(p, W, "lembar sel", area, sel.getByRole("button", { name: "Simpan", exact: true }), height);
      await checkLayout(p, W, "lembar sel ubah", true);
      const text = `E2E r65 M3 ${W} ${stamp}`;
      await area.fill(text);
      await sel.getByRole("button", { name: "Simpan", exact: true }).click();
      const back = await p
        .waitForFunction(() => document.querySelectorAll("dialog[open] textarea").length === 0, null, { timeout: 5000 })
        .then(() => true, () => false);
      expect(back, `${W} simpan jam kembali ke mode lihat`, "masih mode ubah");
      expect((await sel.getByText(text).count()) === 1, `${W} isi baru di lembar`, "tidak tampil");
      await p.keyboard.press("Escape");
      await p.waitForFunction(() => !document.querySelector("dialog[open]"), null, { timeout: 3000 }).catch(() => {});
      await p.waitForTimeout(150);
      expect(await focused(cellBtn), `${W} fokus kembali ke jam`, "fokus hilang");
      expect((await p.locator(`#jam-${day}-${staf.id}`).getByText(text).count()) === 1, `${W} isi baru di daftar`, "tidak tampil");
      await putCell(free.slot, "");
    }
    await ctx.close();
  }

  // 2. Aktivitas ponsel sebagai Staf: hanya baca.
  {
    const { ctx, p } = await open("staf", 360, 800);
    await p.goto(`${BASE}/aktivitas?mode=hari&tanggal=${day}`);
    const row = p.locator(`button[aria-controls="jam-${day}-${staf.id}"]`);
    await row.waitFor({ timeout: 10000 });
    if ((await row.getAttribute("aria-expanded")) === "false") await row.click();
    await p.locator(`#jam-${day}-${staf.id} button[aria-label^="Lihat aktivitas"]`).first().click();
    const sel = p.locator("dialog[open]");
    await sel.waitFor({ timeout: 3000 });
    expect((await sel.getByRole("button", { name: "Ubah", exact: true }).count()) === 0, "staf 360 lembar sel tanpa Ubah", "Ubah tampil");
    expect((await p.getByRole("button", { name: "Menu Aktivitas" }).count()) === 0, "staf 360 tanpa menu Ekspor", "menu tampil");
    await ctx.close();
  }

  // 3. Timeline ponsel sebagai Manajer.
  for (const [width, height] of PHONES) {
    const W = width;
    const { ctx, p } = await open("manajer", width, height);
    await p.goto(`${BASE}/timeline`);
    await p.waitForLoadState("networkidle");
    expect(!(await p.locator("#timeline-divisi").isVisible()), `${W} timeline divisi tidak di halaman`, "masih tampil");
    expect(!(await p.getByRole("group", { name: "Tampilkan kategori" }).isVisible()), `${W} timeline kategori tidak di halaman`, "masih tampil");
    await checkLayout(p, W, "timeline", true);

    const filterBtn = p.getByRole("button", { name: /^Filter/ });
    await filterBtn.click();
    const dlg = p.locator("dialog[open]");
    await dlg.waitFor({ timeout: 3000 });
    await p.waitForTimeout(300);
    await sheetCheck(p, W, "filter timeline", dlg);
    expect((await dlg.locator("#timeline-divisi").count()) === 1, `${W} filter timeline berisi divisi`, "tidak ada");
    await dlg.getByRole("button", { name: /Produksi/ }).click();
    await dlg.getByRole("button", { name: "Selesai" }).click();
    await p.waitForTimeout(200);
    expect(((await filterBtn.textContent()) ?? "").trim() === "Filter (1)", `${W} jumlah filter timeline`, (await filterBtn.textContent())?.trim());
    expect(await focused(filterBtn), `${W} fokus kembali ke Filter timeline`, "fokus hilang");
    await filterBtn.click();
    await dlg.getByRole("button", { name: /Produksi/ }).click();
    await p.keyboard.press("Escape");
    await p.waitForTimeout(200);
    expect(((await filterBtn.textContent()) ?? "").trim() === "Filter", `${W} filter timeline kembali bawaan`, (await filterBtn.textContent())?.trim());

    // Important Notes: form terlipat, lembar Tambah catatan.
    expect(!(await p.getByLabel("Judul catatan baru").isVisible()), `${W} form catatan terlipat`, "form terbuka di halaman");
    const addBtn = p.getByRole("button", { name: "Tambah catatan", exact: true });
    await addBtn.click();
    const sheet = p.locator("dialog[open]");
    await sheet.waitFor({ timeout: 3000 });
    await p.waitForTimeout(300);
    await sheetCheck(p, W, "lembar catatan", sheet);
    const title = sheet.getByLabel("Judul catatan baru");
    await keyboardCheck(p, W, "lembar catatan", title, sheet.getByRole("button", { name: "Simpan catatan" }), height);
    await checkLayout(p, W, "lembar catatan", true);
    const judul = `E2E r65 M3 ${W} ${stamp}`;
    await title.fill(judul);
    await sheet.getByLabel("Isi").fill("Catatan uji, dihapus otomatis.");
    await sheet.getByRole("button", { name: "Simpan catatan" }).click();
    const closed = await p
      .waitForFunction(() => !document.querySelector("dialog[open]"), null, { timeout: 5000 })
      .then(() => true, () => false);
    expect(closed, `${W} lembar catatan tertutup setelah simpan`, "masih terbuka");
    await p.getByText(judul).waitFor({ timeout: 5000 }).catch(() => {});
    expect((await p.getByText(judul).count()) === 1, `${W} catatan baru di daftar`, "tidak tampil");
    expect(await focused(addBtn), `${W} fokus kembali ke Tambah catatan`, "fokus hilang");
    const list = await M.call("GET", `/timeline/notes?division=${S.manajer.user.division_id}`);
    const n = list.body?.notes?.find((x) => x.title === judul);
    if (n) notes.push(n.id);
    await ctx.close();
  }

  // 4. Desktop: perilaku sebelum M3.
  for (const [width, height] of DESKTOPS) {
    const W = width;
    const { ctx, p } = await open("manajer", width, height);
    await p.goto(`${BASE}/aktivitas`);
    await p.locator("table").waitFor({ timeout: 10000 });
    expect((await p.locator("[data-hari]").count()) === 0, `${W} aktivitas tanpa daftar ponsel`, "daftar tampil");
    expect(await p.getByRole("button", { name: "Ekspor Excel", exact: true }).isVisible(), `${W} tombol Ekspor di kepala`, "tidak ada");
    expect((await p.getByRole("button", { name: /^Filter/ }).count()) === 0, `${W} tanpa tombol Filter`, "ada");
    expect(await p.locator("#aktivitas-divisi").isVisible(), `${W} divisi sebaris`, "tidak terlihat");
    expect(await p.locator("button[aria-controls='aktivitas-orang']").isVisible(), `${W} tombol Orang`, "tidak terlihat");
    expect(await p.getByRole("button", { name: "Minggu sebelumnya" }).isVisible(), `${W} tombol minggu sebelumnya berteks`, "tidak terlihat");
    await checkLayout(p, W, "aktivitas", false);
    await p.locator("tbody td button").first().click();
    const sel = p.locator("dialog[open]");
    await sel.waitFor({ timeout: 3000 });
    await p.waitForTimeout(300);
    const b = await sel.boundingBox();
    expect(b && b.y > 8 && b.y + b.height < height - 8 && b.width < width - 100, `${W} dialog sel di tengah`, JSON.stringify(b));
    await p.keyboard.press("Escape");

    await p.goto(`${BASE}/timeline`);
    await p.waitForLoadState("networkidle");
    expect(await p.locator("#timeline-divisi").isVisible(), `${W} timeline divisi di halaman`, "tidak terlihat");
    expect(await p.getByRole("group", { name: "Tampilkan kategori" }).isVisible(), `${W} timeline kategori di halaman`, "tidak terlihat");
    expect((await p.getByRole("button", { name: /^Filter/ }).count()) === 0, `${W} timeline tanpa tombol Filter`, "ada");
    expect(await p.getByLabel("Judul catatan baru").isVisible(), `${W} form catatan terbuka`, "tidak terlihat");
    await checkLayout(p, W, "timeline", false);
    await ctx.close();
  }
} catch (e) {
  fails.push(`galat: ${e.stack || e.message}`);
} finally {
  for (const id of notes) await M.call("DELETE", `/timeline/notes/${id}`).catch(() => {});
  for (const slot of saved) await putCell(slot, "").catch(() => {});
  await browser.close();
}

if (errors.length) fails.push(`console: ${errors.slice(0, 5).join(" | ")}`);
for (const f of fails) console.log(`GAGAL ${f}`);
console.log(`pemeriksaan: ${checks}, gagal: ${fails.length}, login sungguhan: ${realLogins}`);
process.exit(fails.length ? 1 : 0);
