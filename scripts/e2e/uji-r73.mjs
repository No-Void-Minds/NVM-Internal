// Uji revisi 73: peran Admin, Direksi, dan cocom (docs/direksi.md), di desktop 1280 dan ponsel 360. Sejak revisi 78
// divisi Direksi bernama Creative Marketing: label kartu "Dari <nama> (Direksi)", jadwal "Dari Creative Marketing",
// papan "Papan Creative Marketing".
// - Navigasi: Direksi tanpa Aktivitas dan Status (alamatnya 404), Arsip di bar bawah ponsel; Manajer tanpa Status;
//   Admin membuka Status.
// - Task Direksi: form Direksi hanya menawarkan Manajer; kartu kuning "Dari Direksi" di papan bawaan Manajer PIC,
//   bisa disembunyikan lewat saklar; Staf tidak melihatnya; kontras label di tema terang dan gelap.
// - Timeline: jadwal "Seluruh divisi" tampil di Timeline Manajer berlabel, jadwal "Direksi saja" tidak; pilihan
//   "Tampil di" hanya di panel Direksi.
// - Whiteboard: Direksi langsung ke "Papan Direksi" tanpa pemilih papan divisi lain; Admin membuka Hub.
// Data: satu task dan dua jadwal buatan Direksi dev, dihapus lagi di akhir.
// Cara menjalankan (dari scripts/e2e): E2E_BASE=http://localhost:5175 node uji-r73.mjs
import { chromium } from "playwright-core";
import { api, contrastOf, layout, session } from "./sesi.mjs";

const BASE = process.env.E2E_BASE || "http://localhost:5173";
const browser = await chromium.launch({ channel: "msedge", headless: true });
let checks = 0;
const fails = [];
const expect = (ok, where, msg) => {
  checks++;
  if (!ok) fails.push(`${where}: ${msg}`);
};
const errors = [];
const D = await session(browser, BASE, "direksi");
const Ad = await session(browser, BASE, "admin");
const M = await session(browser, BASE, "manajer");
const St = await session(browser, BASE, "staf");
const dApi = await api(browser, BASE, D.state);
const aApi = await api(browser, BASE, Ad.state);
const sApi = await api(browser, BASE, St.state);
expect(D.user.role === "direksi", "sesi", `akun direksi berperan ${D.user.role}`);
expect(!D.user.can_see_aktivitas && !D.user.can_see_status, "sesi", "flag Direksi /me salah");
expect(Ad.user.can_see_status && Ad.user.can_see_aktivitas, "sesi", "flag Admin /me salah");

const stamp = Date.now();
const TASK = `E2E r73 Direksi ${stamp}`;
const SEMUA = `E2E r73 semua ${stamp}`;
const DIVISI = `E2E r73 divisi ${stamp}`;
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());
let taskId = null;
const eventIds = [];

async function open(state, width, url, tag, scheme = "light") {
  const ctx = await browser.newContext({ storageState: state, viewport: { width, height: 800 }, colorScheme: scheme });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(`${tag} ${e}`));
  p.on("console", (m) => m.type() === "error" && !/status of 4\d\d/.test(m.text()) && errors.push(`${tag} console: ${m.text()}`));
  await p.goto(BASE + url);
  await p.waitForLoadState("networkidle");
  return { ctx, p };
}
async function checkLayout(p, where) {
  const l = await layout(p);
  expect(!l.overflow, where, "gulir horizontal");
  expect(l.small.length === 0, where, `tombol di bawah 44 px: ${l.small.join(", ")}`);
}
const notFound = (p) => p.getByText("Halaman tidak ditemukan").count();
const navLinks = (p) =>
  p.locator('nav[aria-label="Navigasi utama"]:visible a').evaluateAll((as) => as.map((a) => a.textContent.trim()));

try {
  // Navigasi per peran.
  for (const width of [1280, 360]) {
    for (const [tag, s] of [["Direksi", D], ["Manajer", M], ["Admin", Ad]]) {
      const w = `${tag} ${width}`;
      const { ctx, p } = await open(s.state, width, "/timeline", w);
      const links = await navLinks(p);
      if (tag === "Direksi") {
        expect(!links.some((t) => /Aktivitas|Status/.test(t)), w, `menu memuat ${links.join(", ")}`);
        if (width === 360) expect(links.some((t) => t.includes("Arsip")), w, `bar bawah tanpa Arsip: ${links.join(", ")}`);
      }
      if (tag === "Manajer") expect(!links.some((t) => t.includes("Status")), w, "menu memuat Status");
      await checkLayout(p, `${w} Timeline`);
      for (const url of ["/aktivitas", "/status"]) {
        await p.goto(BASE + url);
        await p.waitForLoadState("networkidle");
        const nf = await notFound(p);
        const want = tag === "Direksi" || (tag === "Manajer" && url === "/status");
        // Manajer tanpa Status dialihkan ke beranda (route tanpa hideFromOthers) atau 404; yang penting halaman Status tidak terbuka.
        if (tag === "Direksi") expect(nf > 0, w, `${url} bukan 404`);
        if (!want) expect(nf === 0, w, `${url} 404 padahal boleh`);
        if (tag === "Manajer" && url === "/status")
          expect(!(await p.getByRole("heading", { name: /Status/ }).count()) || nf > 0, w, "halaman Status terbuka");
      }
      await ctx.close();
    }
  }

  // Form task Direksi: hanya Manajer, tanpa persetujuan.
  {
    const { ctx, p } = await open(D.state, 1280, "/task/baru", "Direksi form");
    expect(
      (await p.getByText("Task divisi direksi hanya untuk Manajer").count()) > 0,
      "Direksi form",
      "petunjuk task Direksi tidak tampil",
    );
    await checkLayout(p, "Direksi form 1280");
    await ctx.close();
  }

  // Task Direksi ke Manajer dev.
  const created = await dApi.call("POST", "/tasks", {
    title: TASK,
    description: "",
    urgency: "medium",
    pic_ids: [M.user.id],
    subtasks: [],
    label_ids: [],
  });
  expect(created.status === 201, "API", `Direksi membuat task: ${created.status} ${JSON.stringify(created.body)}`);
  taskId = created.body?.id ?? null;
  const toStaf = await dApi.call("POST", "/tasks", { title: TASK + " staf", urgency: "medium", pic_ids: [St.user.id] });
  expect(toStaf.status === 400, "API", `task Direksi ke Staf: ${toStaf.status}, mau 400`);
  if (toStaf.status === 201) await dApi.call("DELETE", `/tasks/${toStaf.body.id}?version=1`);
  if (taskId) {
    const st = (await sApi.call("GET", `/tasks/${taskId}`)).status;
    expect(st === 404 || st === 403, "API", `Staf membuka task Direksi: ${st}`);

    for (const [width, scheme] of [[1280, "light"], [360, "light"], [360, "dark"]]) {
      const w = `Manajer papan ${width} ${scheme}`;
      const { ctx, p } = await open(M.state, width, "/task", w, scheme);
      const card = p.locator("article[data-direksi]", { hasText: TASK });
      await card.first().waitFor({ timeout: 10000 }).catch(() => {});
      expect((await card.count()) === 1, w, "kartu Dari Direksi tidak ada di papan bawaan");
      if (await card.count()) {
        const label = card.getByTestId("direksi-label");
        const want = `Dari ${D.user.name} (Direksi)`;
        expect((await label.textContent())?.includes(want), w, `label "${await label.textContent()}", mau ${want}`);
        const ratio = await contrastOf(label);
        expect(ratio >= 4.5, w, `kontras label ${ratio.toFixed(2)}`);
      }
      await checkLayout(p, w);
      if (width === 1280) {
        const toggle = p.getByTestId("filter-direksi");
        if (!(await toggle.isVisible())) await p.getByRole("button", { name: /Filter/ }).first().click();
        await toggle.click();
        await p.waitForLoadState("networkidle");
        // Papan disaring di render berikutnya, beberapa milidetik setelah URL berubah.
        await p.locator("article", { hasText: TASK }).first().waitFor({ state: "detached", timeout: 3000 }).catch(() => {});
        expect((await p.locator("article", { hasText: TASK }).count()) === 0, w, "saklar tidak menyembunyikan task Direksi");
        expect(p.url().includes("direksi=hide"), w, "saklar tidak tercatat di URL");
      }
      await ctx.close();
    }
    {
      const { ctx, p } = await open(St.state, 1280, "/task", "Staf papan");
      expect((await p.locator("article", { hasText: TASK }).count()) === 0, "Staf papan", "Staf melihat task Direksi");
      await ctx.close();
    }
  }

  // Timeline.
  for (const [title, scope] of [[SEMUA, "semua"], [DIVISI, "divisi"]]) {
    const r = await dApi.call("POST", "/timeline/events", {
      category: "launching",
      title,
      description: "",
      start_date: today,
      end_date: "",
      user_id: 0,
      absence_type: "",
      scope,
    });
    expect(r.status === 201, "API", `jadwal ${scope}: ${r.status} ${JSON.stringify(r.body)}`);
    if (r.body?.id) eventIds.push(r.body.id);
  }
  for (const width of [1280, 360]) {
    {
      const w = `Manajer Timeline ${width}`;
      const { ctx, p } = await open(M.state, width, "/timeline", w);
      await p.getByText(SEMUA).first().waitFor({ timeout: 10000 }).catch(() => {});
      const text = await p.locator("main").innerText();
      expect(text.includes(SEMUA), w, "jadwal Seluruh divisi tidak tampil");
      expect(!text.includes(DIVISI), w, "jadwal Direksi saja bocor");
      expect(/Creative Marketing/.test(text), w, "label divisi direksi tidak ada");
      await checkLayout(p, w);
      await p.getByRole("button", { name: "Buat kartu" }).first().click();
      await p.waitForTimeout(400);
      expect((await p.getByText("Tampil di", { exact: true }).count()) === 0, w, "Manajer mendapat pilihan Tampil di");
      await ctx.close();
    }
    {
      const w = `Direksi Timeline ${width}`;
      const { ctx, p } = await open(D.state, width, "/timeline", w);
      await p.getByText(SEMUA).first().waitFor({ timeout: 10000 }).catch(() => {});
      const text = await p.locator("main").innerText();
      expect(text.includes(SEMUA) && text.includes(DIVISI), w, "jadwal Direksi tidak lengkap");
      expect(/Seluruh divisi|Semua:/.test(text), w, "label Seluruh divisi tidak ada");
      await checkLayout(p, w);
      await p.getByRole("button", { name: "Buat kartu" }).first().click();
      const legend = p.getByText("Tampil di", { exact: true });
      await legend.waitFor({ timeout: 5000 }).catch(() => {});
      expect((await legend.count()) === 1, w, "pilihan Tampil di tidak ada");
      if (await legend.count()) {
        await p.getByText("Seluruh divisi", { exact: true }).last().click();
        expect(
          (await p.getByText("Jadwal ini tampil di Timeline divisi yang ada di daftar lihat divisi direksi ini.").count()) === 1,
          w,
          "petunjuk Seluruh divisi tidak berganti",
        );
        await checkLayout(p, `${w} panel`);
      }
      await p.keyboard.press("Escape");
      await ctx.close();
    }
  }

  // Whiteboard.
  for (const width of [1280, 360]) {
    {
      const w = `Direksi Whiteboard ${width}`;
      const { ctx, p } = await open(D.state, width, "/whiteboard", w);
      const h1 = p.getByRole("heading", { level: 1 });
      await p.waitForFunction(() => document.querySelector("h1")?.textContent?.includes("Papan"), null, { timeout: 15000 }).catch(() => {});
      expect((await h1.textContent())?.trim() === "Papan Creative Marketing", w, `judul ${await h1.textContent()}`);
      expect(/\/whiteboard\/.+/.test(p.url()), w, `tidak dialihkan ke Papan Direksi: ${p.url()}`);
      // Revisi 78: pemilih boleh ada untuk papan divisi direksi lain; divisi biasa tidak boleh ditawarkan.
      const homes = await dApi.call("GET", "/whiteboard/homes");
      const list = homes.body?.homes ?? [];
      const dirs = new Set(((await dApi.call("GET", "/direksi-divisions")).body?.divisions ?? []).map((d) => d.id));
      expect(
        homes.status === 200 && list.every((h) => h.board_id && dirs.has(h.division_id)),
        w,
        `pemilih Direksi berisi divisi biasa: ${JSON.stringify(list.map((h) => h.name))}`,
      );
      await checkLayout(p, w);
      await ctx.close();
    }
  }
  const hub = await aApi.call("GET", "/whiteboard/boards/root");
  expect(hub.status === 200, "Admin Hub", `GET root ${hub.status}`);
  const dHub = await dApi.call("GET", "/whiteboard/boards/root");
  expect(dHub.status !== 200, "Direksi Hub", "Direksi membuka Hub");
} finally {
  for (const id of eventIds) await dApi.call("DELETE", `/timeline/events/${id}`);
  if (taskId) {
    const t = (await dApi.call("GET", `/tasks/${taskId}`)).body?.task;
    const del = await dApi.call("DELETE", `/tasks/${taskId}?version=${t?.version ?? 1}`);
    expect(del.status === 204, "bersih", `hapus task ${del.status}`);
  }
  for (const c of [dApi, aApi, sApi]) await c.ctx.close();
  await browser.close();
}

for (const e of errors) fails.push(`galat halaman: ${e}`);
console.log(`${checks} pemeriksaan, ${fails.length} gagal`);
for (const f of fails) console.log(`  gagal: ${f}`);
process.exit(fails.length ? 1 : 0);
