// Uji browser revisi 64 tahap N1 (docs/notifikasi.md): lonceng notifikasi di 1280 dan 360 px.
//   1. Manajer menjadikan Staf PIC: badge lonceng Staf bertambah tanpa muat ulang (WebSocket hanya ke penerima).
//   2. Panel: focus ke judul, item belum dibaca ditandai titik dan teks tebal, teks jenis kejadian, kontras, tata letak
//      (tanpa gulir horizontal, tombol 44 px), di 360 px panel selebar layar.
//   3. Klik item membuka detail task dan menandainya dibaca; badge hilang.
//   4. Escape menutup panel dan mengembalikan focus ke lonceng.
//   5. "Tandai semua dibaca" dan tombol tandai dibaca per item.
//   6. Penerima: Ready ke Manajer pembuat, bukan ke Staf pelaku; Completed ke PIC (lewat API).
//   7. State kosong, galat dengan Coba lagi, muat lebih banyak, dan task terhapus (rute dicegat).
//
// Cara menjalankan (dari scripts/e2e; sesi dari .auth atau variabel DEV_* seperti uji13.mjs):
//   E2E_BASE=http://localhost:5175 node uji-r64-n1.mjs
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

const staf = await session(browser, BASE, "staf");
const mgr = await session(browser, BASE, "manajer");
const sApi = await api(browser, BASE, staf.state);
const mApi = await api(browser, BASE, mgr.state);
const made = [];
const stamp = Date.now();

async function create(body) {
  const r = await mApi.call("POST", "/tasks", { urgency: "medium", ...body });
  if (r.status !== 201) throw new Error(`membuat task: ${r.status} ${JSON.stringify(r.body)}`);
  made.push(r.body.id);
  return r.body.id;
}
const taskOf = async (id) => (await mApi.call("GET", `/tasks/${id}`)).body?.task;
async function moveTo(apiCtx, id, path) {
  for (const to of path) {
    const t = await taskOf(id);
    const r = await apiCtx.call("POST", `/tasks/${id}/move`, { version: t.version, to });
    if (r.status !== 200) throw new Error(`pindah ke ${to}: ${r.status} ${JSON.stringify(r.body)}`);
  }
}
const notifs = async (apiCtx) => (await apiCtx.call("GET", "/notifications?limit=50")).body;
const has = (list, kind, id) => list.items.some((n) => n.kind === kind && n.task_id === id);

const errors = [];
try {
  for (const width of [1280, 360]) {
    const W = `${width}px`;
    await sApi.call("POST", "/notifications/read-all");
    const ctx = await browser.newContext({ storageState: staf.state, viewport: { width, height: 800 } });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(`${W} ${e}`));
    await page.goto(`${BASE}/timeline`);
    const bell = page.getByTestId("notif-bell");
    const badge = page.getByTestId("notif-badge");
    await bell.waitFor();
    // Koneksi WebSocket perlu tersambung sebelum notifikasi dibuat.
    await page.waitForTimeout(800);
    expect((await badge.count()) === 0, W, "badge tampil padahal semua sudah dibaca");
    expect((await bell.getAttribute("aria-label")) === "Notifikasi, tidak ada yang belum dibaca", W, "aria-label awal");

    // 1. Realtime ke penerima.
    const id = await create({ title: `E2E r64 ${stamp} ${width}`, pic_ids: [staf.user.id] });
    let shown = false;
    try {
      await badge.waitFor({ timeout: 6000 });
      shown = (await badge.textContent()).trim() === "1";
    } catch {}
    expect(shown, W, "badge 1 tidak muncul tanpa muat ulang");
    expect((await bell.getAttribute("aria-label")) === "Notifikasi, 1 belum dibaca", W, "aria-label sesudah notifikasi");
    if (await badge.count()) {
      const c = await contrastOf(badge);
      expect(c >= 4.5, W, `kontras badge ${c.toFixed(2)}`);
    }

    // 2. Panel.
    await bell.click();
    const panel = page.getByTestId("notif-panel");
    await panel.waitFor();
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => document.activeElement?.id === "judul-notifikasi"), W, "focus tidak ke judul panel");
    const item = page.getByTestId("notif-item").filter({ hasText: id }).first();
    await item.waitFor({ timeout: 4000 }).catch(() => {});
    expect((await item.count()) === 1, W, "item task baru tidak ada di panel");
    expect((await item.getAttribute("data-read")) === "false", W, "item baru tidak ditandai belum dibaca");
    const text = (await item.textContent()) ?? "";
    expect(text.includes("menjadikanmu PIC task ini") && text.includes("Belum dibaca"), W, `teks item: ${text}`);
    const muted = item.locator("span.text-ink-muted").first();
    const cm = await contrastOf(muted);
    expect(cm >= 4.5, W, `kontras teks kejadian ${cm.toFixed(2)}`);
    const lay = await layout(page);
    expect(!lay.overflow, W, "gulir horizontal saat panel terbuka");
    expect(lay.small.length === 0, W, `tombol kecil: ${lay.small.join(", ")}`);
    const box = await panel.boundingBox();
    if (width < 768) expect(Math.round(box.width) === width, W, `panel ponsel lebar ${box.width}`);
    else expect(box.x + box.width <= width && box.width <= 384, W, `panel desktop ${JSON.stringify(box)}`);

    // 3. Klik item membuka task dan menandai dibaca.
    await item.locator("button").first().click();
    await page.waitForURL(`**/task/${id}`, { timeout: 5000 }).catch(() => {});
    expect(page.url().endsWith(`/task/${id}`), W, `klik item membuka ${page.url()}`);
    await page.waitForTimeout(800);
    expect((await badge.count()) === 0, W, "badge masih tampil setelah item dibuka");
    expect((await panel.count()) === 0, W, "panel tidak tertutup setelah item dibuka");

    // 4. Escape.
    await bell.click();
    await panel.waitFor();
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    expect((await panel.count()) === 0, W, "Escape tidak menutup panel");
    expect(await page.evaluate(() => document.activeElement?.dataset.testid === "notif-bell"), W, "focus tidak kembali ke lonceng");

    // 5. Tandai dibaca per item dan semua.
    await mApi.call("POST", `/tasks/${id}/subtasks`, { title: "Naskah", pic_id: staf.user.id });
    const id2 = await create({ title: `E2E r64 ${stamp} ${width} kedua`, pic_ids: [staf.user.id] });
    await page.waitForFunction(() => document.querySelector('[data-testid="notif-badge"]')?.textContent.trim() === "2", null, { timeout: 6000 }).catch(() => {});
    expect(((await badge.textContent().catch(() => "")) ?? "").trim() === "2", W, "badge tidak menjadi 2");
    await bell.click();
    await panel.waitFor();
    const sub = page.getByTestId("notif-item").filter({ hasText: "Naskah" }).first();
    // Panel tampil sebelum daftarnya selesai dimuat (kerangka memuat dulu).
    await sub.waitFor({ timeout: 4000 }).catch(() => {});
    expect((await sub.count()) === 1, W, "notifikasi sub task tidak ada");
    await sub.getByRole("button", { name: `Tandai dibaca: ${id}` }).click();
    await page.waitForTimeout(600);
    expect(((await badge.textContent().catch(() => "")) ?? "").trim() === "1", W, "tandai per item tidak menurunkan badge");
    expect((await sub.getAttribute("data-read")) === "true", W, "item tidak ditandai dibaca");
    expect((await panel.count()) === 1, W, "panel tertutup setelah tandai dibaca per item");
    expect(await page.evaluate(() => !!document.activeElement?.closest('[data-testid="notif-panel"]')), W, "focus keluar dari panel setelah tandai dibaca");
    await panel.getByRole("button", { name: "Tandai semua dibaca" }).click();
    await page.waitForTimeout(600);
    expect((await badge.count()) === 0, W, "tandai semua tidak menghapus badge");
    expect((await panel.count()) === 1, W, "panel tertutup setelah tandai semua dibaca");
    await page.keyboard.press("Escape");

    // 6. Penerima per kejadian (API).
    await moveTo(sApi, id2, ["on_progress", "ready"]);
    const mn = await notifs(mApi);
    expect(has(mn, "task_ready", id2), W, "Manajer pembuat tidak menerima task_ready");
    expect(!has(await notifs(sApi), "task_ready", id2), W, "Staf pelaku menerima task_ready");
    await moveTo(mApi, id2, ["completed"]);
    expect(has(await notifs(sApi), "task_completed", id2), W, "PIC tidak menerima task_completed");
    expect(!has(mn, "pic_task", id2), W, "Manajer pembuat menerima pic_task orang lain");

    // 7. State kosong, galat, muat lebih banyak, task terhapus.
    const fake = (n, extra = {}) => ({
      id: n, kind: "task_completed", task_id: `T-9${n}`, task_title: `Contoh ${n}`, task_deleted: false,
      subtask_title: null, actor_name: "Uji", created_at: new Date().toISOString(), read: true, ...extra,
    });
    let mode = "empty";
    // Daftar dipanggil tanpa query string, jadi pola glob dengan "?" tidak cocok.
    const listURL = (u) => u.pathname === "/api/notifications";
    await page.route(listURL, (route) => {
      const u = new URL(route.request().url());
      if (u.searchParams.get("limit") === "1") return route.continue();
      if (mode === "error") return route.fulfill({ status: 500, json: { error: { code: "internal", message: "Server sedang bermasalah." } } });
      if (mode === "empty") return route.fulfill({ json: { items: [], unread: 0, next_before: null } });
      if (u.searchParams.get("before") === "500")
        return route.fulfill({ json: { items: [fake(499, { task_deleted: true })], unread: 0, next_before: null } });
      return route.fulfill({ json: { items: [fake(501), fake(500)], unread: 0, next_before: 500 } });
    });
    await bell.click();
    await panel.getByText("Belum ada notifikasi.").waitFor({ timeout: 4000 }).catch(() => {});
    expect(await panel.getByText("Belum ada notifikasi.").isVisible().catch(() => false), W, "state kosong");
    if (width >= 768) {
      // Di ponsel panel menutupi seluruh layar di bawah top bar, jadi klik di luar hanya diuji di layar lebar.
      await page.mouse.click(100, 500);
      await page.waitForTimeout(300);
      expect((await panel.count()) === 0, W, "klik di luar tidak menutup panel");
    } else await page.keyboard.press("Escape");
    mode = "error";
    await bell.click();
    const retry = panel.getByRole("button", { name: "Coba lagi" });
    await retry.waitFor({ timeout: 4000 }).catch(() => {});
    expect(await panel.getByRole("alert").filter({ hasText: "Server sedang bermasalah." }).isVisible().catch(() => false), W, "state galat");
    mode = "pages";
    await retry.click().catch(() => {});
    const more = panel.getByRole("button", { name: "Muat lebih banyak" });
    await more.waitFor({ timeout: 4000 }).catch(() => {});
    expect((await page.getByTestId("notif-item").count()) === 2, W, "Coba lagi tidak memuat daftar");
    await more.click().catch(() => {});
    await page.waitForTimeout(500);
    expect((await page.getByTestId("notif-item").count()) === 3, W, "muat lebih banyak tidak menambah item");
    expect((await more.count()) === 0, W, "tombol muat lebih banyak masih ada di halaman terakhir");
    const gone = page.getByTestId("notif-item").filter({ hasText: "T-9499" });
    expect((await gone.textContent()).includes("Task sudah dihapus.") && (await gone.locator("button").count()) === 0, W, "task terhapus");
    await page.unroute(listURL);
    await ctx.close();
  }
  expect(errors.length === 0, "galat halaman", errors.join(" | "));
} finally {
  for (const f of fails) console.log("GAGAL", f);
  for (const id of made) {
    const t = await taskOf(id);
    if (t) await mApi.call("DELETE", `/tasks/${id}?version=${t.version}`);
  }
  await sApi.call("POST", "/notifications/read-all");
  await sApi.ctx.close();
  await mApi.ctx.close();
  await browser.close();
}

console.log(`pemeriksaan: ${checks}, gagal: ${fails.length}, login sungguhan: ${realLogins}`);
process.exit(fails.length ? 1 : 0);
