// Uji revisi 72: Deliverable task berisi daftar tautan (docs/sprint.md revisi 72).
// - Manajer (desktop 1280): tautan dari form buat task jadi item pertama; tambah dua tautan lewat Enter dan tombol,
//   isian kosong lagi; galat kosong, bukan http(s), dan duplikat tampil di dekat isian; hapus, Urungkan, hapus lagi,
//   Tutup; fokus pindah ke isian sesudah hapus; tautan tab baru dengan rel noopener noreferrer; tautan panjang
//   dipotong tanpa gulir horizontal; batas 20 tautan; pencarian papan menemukan task lewat tautan kedua.
// - Staf PIC di ponsel 320, 360, 412: tambah dan hapus, tanpa gulir horizontal, tombol 44 px.
// - Direksi (hanya baca di task divisi lain, revisi 73; dulu Admin): daftar tampil tanpa isian dan tanpa tombol hapus;
//   API menolak tambah.
// Data: satu task uji "E2E r72" milik Manajer dev dengan PIC Staf dev, dihapus lagi di akhir.
// Cara menjalankan (dari scripts/e2e): E2E_BASE=http://localhost:5175 node uji-r72-deliverable.mjs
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
const M = await session(browser, BASE, "manajer");
const St = await session(browser, BASE, "staf");
const Dr = await session(browser, BASE, "direksi");
const mApi = await api(browser, BASE, M.state);
const aApi = await api(browser, BASE, Dr.state);
const AWAL = "https://contoh.test/r72-awal";
const PANJANG = "https://contoh.test/r72-panjang/" + "segmen-sangat-panjang-".repeat(14);
let id = null;

const taskOf = async () => (await mApi.call("GET", `/tasks/${id}`)).body?.task;

async function open(state, width, height, tag) {
  const ctx = await browser.newContext({ storageState: state, viewport: { width, height } });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(`${tag} ${e}`));
  p.on("console", (m) => m.type() === "error" && !/status of 4\d\d/.test(m.text()) && errors.push(`${tag} console: ${m.text()}`));
  await p.goto(`${BASE}/task/${id}`);
  await p.getByRole("heading", { name: "Deliverable", exact: true }).waitFor();
  return { ctx, p };
}
const list = (p) => p.getByRole("list", { name: "Tautan deliverable" }).getByRole("link");
const galat = (p) => p.locator("#detail-deliverable-galat");

async function add(p, url, how = "enter") {
  const input = p.locator("#detail-deliverable");
  await input.fill(url);
  const before = await list(p).count();
  if (how === "enter") await input.press("Enter");
  else await p.getByRole("button", { name: "Tambah tautan" }).click();
  // Isian harus ada lagi: tanpa syarat itu, skeleton sesaat (daftar 0) terbaca sebagai "sudah berubah".
  await p.waitForFunction(
    ([n]) =>
      document.querySelector("#detail-deliverable") &&
      (document.querySelectorAll('[aria-label="Tautan deliverable"] a').length !== n ||
        document.querySelector("#detail-deliverable-galat")),
    [before],
  );
}

try {
  const create = await mApi.call("POST", "/tasks", {
    title: "E2E r72 tautan deliverable",
    urgency: "low",
    pic_ids: [St.user.id],
    deliverable_url: AWAL,
  });
  expect(create.status === 201, "buat", `task uji: ${create.status} ${JSON.stringify(create.body)}`);
  id = create.body?.id;
  if (!id) throw new Error("task uji tidak terbuat");

  // 1. Manajer di desktop.
  {
    const tag = "manajer 1280";
    const { ctx, p } = await open(M.state, 1280, 800, tag);
    expect((await list(p).count()) === 1, tag, "tautan dari form buat task harus jadi item pertama");
    const first = list(p).first();
    expect((await first.getAttribute("href")) === AWAL, tag, "href item pertama");
    expect((await first.getAttribute("target")) === "_blank", tag, "tautan harus membuka tab baru");
    expect((await first.getAttribute("rel")) === "noopener noreferrer", tag, "rel tautan");
    expect(await p.getByRole("button", { name: `Hapus tautan ${AWAL}` }).isVisible(), tag, "tombol hapus berlabel alamat");

    await add(p, "https://contoh.test/r72-dua", "enter");
    expect((await list(p).count()) === 2, tag, "Enter menambah tautan");
    expect((await p.locator("#detail-deliverable").inputValue()) === "", tag, "isian kosong sesudah berhasil");
    expect(
      await p.evaluate(() => document.activeElement?.id === "detail-deliverable"),
      tag,
      "fokus tetap di isian sesudah Enter, untuk menambah tautan berikutnya",
    );
    await add(p, "https://contoh.test/r72-tiga", "button");
    expect((await list(p).count()) === 3, tag, "tombol Tambah tautan menambah tautan");

    // Galat di dekat isian.
    await p.locator("#detail-deliverable").fill("");
    await p.getByRole("button", { name: "Tambah tautan" }).click();
    expect((await galat(p).textContent())?.includes("Isi tautan deliverable dulu"), tag, "galat isian kosong");
    await p.locator("#detail-deliverable").fill("ftp://contoh.test/x");
    await p.locator("#detail-deliverable").press("Enter");
    expect((await galat(p).textContent())?.includes("http:// atau https://"), tag, "galat bukan http(s)");
    expect((await p.locator("#detail-deliverable").getAttribute("aria-invalid")) === "true", tag, "aria-invalid saat galat");
    await add(p, "https://contoh.test/r72-dua");
    expect((await galat(p).textContent())?.includes("sudah ada"), tag, "galat duplikat dari server");
    expect((await list(p).count()) === 3, tag, "duplikat tidak menambah");
    const gap = await p.evaluate(() => {
      const i = document.querySelector("#detail-deliverable").getBoundingClientRect();
      const g = document.querySelector("#detail-deliverable-galat").getBoundingClientRect();
      return g.top - i.bottom;
    });
    expect(gap >= 0 && gap < 80, tag, `galat harus tepat di bawah isian, jarak ${Math.round(gap)} px`);
    const kontras = await contrastOf(galat(p));
    expect(kontras >= 4.5, tag, `kontras galat ${kontras.toFixed(2)}`);
    await p.locator("#detail-deliverable").fill("");

    // Hapus, Urungkan, hapus lagi, Tutup.
    await p.getByRole("button", { name: "Hapus tautan https://contoh.test/r72-dua" }).click();
    await p.getByText("Tautan dihapus.").waitFor();
    expect((await list(p).count()) === 2, tag, "hapus mengurangi daftar");
    expect(await p.evaluate(() => document.activeElement?.id === "detail-deliverable"), tag, "fokus pindah ke isian sesudah hapus");
    await p.getByRole("button", { name: "Urungkan" }).click();
    await p.waitForFunction(() => document.querySelectorAll('[aria-label="Tautan deliverable"] a').length === 3);
    expect(!(await p.getByText("Tautan dihapus.").isVisible()), tag, "pesan hilang sesudah Urungkan");
    expect(
      (await list(p).allTextContents()).map((s) => s.trim()).includes("https://contoh.test/r72-dua"),
      tag,
      "Urungkan mengembalikan tautan",
    );
    await p.getByRole("button", { name: "Hapus tautan https://contoh.test/r72-tiga" }).click();
    await p.getByText("Tautan dihapus.").waitFor();
    await p.getByRole("button", { name: "Tutup pesan" }).click();
    expect(!(await p.getByText("Tautan dihapus.").isVisible()), tag, "Tutup menyembunyikan pesan");
    expect((await list(p).count()) === 2, tag, "tautan tetap terhapus sesudah Tutup");

    // Tautan panjang dipotong rapi.
    await add(p, PANJANG);
    const cut = await p.evaluate((u) => {
      const a = [...document.querySelectorAll('[aria-label="Tautan deliverable"] a')].find((x) => x.href === u || x.getAttribute("href") === u);
      const span = a?.querySelector("span");
      const btn = a?.parentElement?.querySelector("button")?.getBoundingClientRect();
      return { truncated: span && span.scrollWidth > span.clientWidth, btnIn: btn && btn.right <= window.innerWidth };
    }, PANJANG);
    expect(cut.truncated, tag, "tautan panjang harus dipotong");
    expect(cut.btnIn, tag, "tombol hapus tautan panjang tetap di dalam layar");
    const l = await layout(p);
    expect(!l.overflow, tag, "gulir horizontal");

    // Riwayat task mencatat tambah dan hapus.
    const t = await taskOf();
    const acts = t.history.map((h) => h.action);
    expect(acts.filter((a) => a === "task_deliverable_link_added").length === 4, tag, `audit tambah ${acts.join(",")}`);
    expect(acts.filter((a) => a === "task_deliverable_link_removed").length === 2, tag, "audit hapus");
    await ctx.close();
  }

  // 2. Pencarian papan lewat tautan kedua.
  {
    const r = await mApi.call("GET", `/board?q=${encodeURIComponent("r72-dua")}`);
    const ids = JSON.stringify(r.body);
    expect(r.status === 200 && ids.includes(id), "cari", "pencarian papan harus menemukan task lewat tautan selain yang pertama");
  }

  // 3. Staf PIC di ponsel.
  for (const w of [320, 360, 412]) {
    const tag = `staf ${w}`;
    const { ctx, p } = await open(St.state, w, 800, tag);
    const url = `https://contoh.test/r72-ponsel-${w}`;
    await add(p, url);
    expect((await list(p).allTextContents()).some((s) => s.trim() === url), tag, "PIC menambah tautan");
    const l = await layout(p);
    expect(!l.overflow, tag, "gulir horizontal");
    expect(l.small.length === 0, tag, `tombol < 44 px: ${l.small.join(", ")}`);
    const btn = await p.getByRole("button", { name: `Hapus tautan ${url}` }).boundingBox();
    expect(btn && btn.width >= 44 && btn.height >= 44 && btn.x + btn.width <= w, tag, `tombol hapus ${JSON.stringify(btn)}`);
    await p.getByRole("button", { name: `Hapus tautan ${url}` }).click();
    await p.getByText("Tautan dihapus.").waitFor();
    expect(!(await list(p).allTextContents()).some((s) => s.trim() === url), tag, "PIC menghapus tautan");
    await ctx.close();
  }

  // 4. Direksi hanya baca di task divisi lain.
  {
    const tag = "direksi";
    const { ctx, p } = await open(Dr.state, 360, 800, tag);
    expect((await list(p).count()) >= 2, tag, "daftar tautan tampil");
    expect((await p.locator("#detail-deliverable").count()) === 0, tag, "isian tidak ada");
    expect((await p.getByRole("button", { name: /^Hapus tautan / }).count()) === 0, tag, "tombol hapus tidak ada");
    const t = await taskOf();
    const r = await aApi.call("POST", `/tasks/${id}/deliverable-links`, { version: t.version, url: "https://contoh.test/r72-admin" });
    expect(r.status === 403, tag, `API tambah oleh Direksi: ${r.status}`);
    await ctx.close();
  }

  // 5. Batas 20 tautan.
  {
    const tag = "batas";
    let t = await taskOf();
    for (let i = t.deliverable_links.length; i < 20; i++) {
      const r = await mApi.call("POST", `/tasks/${id}/deliverable-links`, { version: t.version, url: `https://contoh.test/r72-isi-${i}` });
      expect(r.status === 201, tag, `tautan ke-${i + 1}: ${r.status}`);
      t = await taskOf();
    }
    const { ctx, p } = await open(M.state, 1280, 800, tag);
    expect((await list(p).count()) === 20, tag, "20 tautan tampil");
    await add(p, "https://contoh.test/r72-ke-21");
    expect((await galat(p).textContent())?.includes("paling banyak"), tag, "galat tautan ke-21");
    await ctx.close();
  }
} catch (e) {
  fails.push(`crash: ${e.stack || e}`);
} finally {
  if (id) {
    const t = await taskOf();
    const r = t ? await mApi.call("DELETE", `/tasks/${id}?version=${t.version}`) : { status: 0 };
    if (r.status !== 204) console.error(`Task uji ${id} gagal dihapus: ${r.status}`);
  }
  await mApi.ctx.close();
  await aApi.ctx.close();
  await browser.close();
}

expect(errors.length === 0, "halaman", `galat halaman: ${errors.join(" | ")}`);
console.log(`uji-r72-deliverable: ${checks - fails.length}/${checks} lolos${fails.length ? `, ${fails.length} gagal` : ""}`);
for (const f of fails) console.log(`  GAGAL ${f}`);
process.exit(fails.length ? 1 : 0);
