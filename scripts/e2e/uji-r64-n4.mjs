// Uji browser revisi 64 tahap N4 (docs/notifikasi.md bagian 6 dan 7): pengaturan notifikasi per orang di Profil, di
// 1280 dan 360 px.
//   - State memuat, galat dengan Coba lagi, galat simpan (rute dicegat).
//   - Bawaan semua aktif; ubah dengan keyboard (Tab, Space, Enter), simpan, muat ulang tetap tersimpan, dan API
//     menyimpan daftar jenis yang dimatikan.
//   - Tata letak (tanpa gulir horizontal, tap target 44 px) dan kontras teks bantuan.
// Logika pengingat (hari kerja, ambang, ulang, batas 3 kali) diuji di Go dengan waktu palsu: TestPengingatTaskTerbengkalai.
//
// Cara menjalankan (dari scripts/e2e):
//   E2E_BASE=http://localhost:5175 node uji-r64-n4.mjs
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
const sApi = await api(browser, BASE, staf.state);
const defaults = { push_muted_kinds: [], reminder_enabled: true };
const errors = [];
const isSettings = (u) => new URL(u).pathname === "/api/notifications/settings";

try {
  for (const width of [1280, 360]) {
    const W = `${width}px`;
    await sApi.call("PUT", "/notifications/settings", defaults);
    const ctx = await browser.newContext({ storageState: staf.state, viewport: { width, height: 900 } });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(`${W} ${e}`));
    const section = page.getByTestId("notif-settings");

    // Memuat lalu galat, lalu Coba lagi.
    let failGet = true;
    await page.route(isSettings, async (route) => {
      if (route.request().method() === "GET" && failGet) {
        await new Promise((r) => setTimeout(r, 600));
        return route.fulfill({
          status: 500,
          contentType: "application/json",
          body: '{"error":{"code":"internal","message":"Pengaturan notifikasi tidak bisa dimuat."}}',
        });
      }
      return route.fallback();
    });
    await page.goto(`${BASE}/profil`);
    await section.waitFor({ timeout: 8000 });
    expect(await section.getByRole("status").filter({ hasText: "Memuat pengaturan notifikasi" }).isVisible(), W, "state memuat");
    const retry = section.getByRole("button", { name: "Coba lagi" });
    await retry.waitFor({ timeout: 5000 }).catch(() => {});
    expect(await retry.isVisible(), W, "state galat");
    failGet = false;
    await retry.click();

    const boxes = section.getByRole("checkbox");
    await boxes.first().waitFor({ timeout: 5000 });
    // Revisi 68 menambah dua kelompok: permintaan akses lihat dan PIC dari divisi lain.
    expect((await boxes.count()) === 8, W, `jumlah kotak centang ${await boxes.count()}`);
    const states = async () => Promise.all((await boxes.all()).map((b) => b.isChecked()));
    expect((await states()).every(Boolean), W, `bawaan semua aktif: ${await states()}`);
    const lay = await layout(page);
    expect(!lay.overflow && lay.small.length === 0, W, `tata letak ${JSON.stringify(lay)}`);
    const c = await contrastOf(section.locator("#reminder-hint"));
    expect(c >= 4.5, W, `kontras teks bantuan ${c.toFixed(2)}`);

    // Keyboard: Space mematikan "Jadi PIC" dan pengingat, Enter di tombol menyimpan.
    const pic = section.getByRole("checkbox", { name: "Jadi PIC task atau sub task" });
    const reminder = section.getByRole("checkbox", { name: "Ingatkan saya tentang task terbengkalai" });
    await pic.focus();
    await page.keyboard.press("Space");
    await reminder.focus();
    await page.keyboard.press("Space");
    const saveBtn = section.getByRole("button", { name: "Simpan pengaturan notifikasi" });
    await saveBtn.focus();
    await page.keyboard.press("Enter");
    const ok = section.getByRole("status").filter({ hasText: "Pengaturan notifikasi disimpan." });
    await ok.waitFor({ timeout: 5000 }).catch(() => {});
    expect(await ok.isVisible(), W, "status tersimpan");
    const saved = (await sApi.call("GET", "/notifications/settings")).body;
    expect(
      JSON.stringify(saved) === JSON.stringify({ push_muted_kinds: ["pic_task", "pic_subtask"], reminder_enabled: false }),
      W,
      `tersimpan di server: ${JSON.stringify(saved)}`,
    );

    await page.reload();
    await boxes.first().waitFor({ timeout: 8000 });
    expect(!(await pic.isChecked()) && !(await reminder.isChecked()), W, "pilihan hilang setelah muat ulang");
    expect(await section.getByRole("checkbox", { name: "Pengingat task terbengkalai" }).isChecked(), W, "kelompok lain ikut berubah");

    // Galat simpan tampil di form, dan pilihan di layar tidak dibuang.
    await page.route(isSettings, (route) =>
      route.request().method() === "PUT"
        ? route.fulfill({
            status: 500,
            contentType: "application/json",
            body: '{"error":{"code":"internal","message":"Terjadi kesalahan. Coba lagi."}}',
          })
        : route.fallback(),
    );
    await pic.check();
    await saveBtn.click();
    const alert = section.getByRole("alert").filter({ hasText: "Terjadi kesalahan. Coba lagi." });
    await alert.waitFor({ timeout: 5000 }).catch(() => {});
    expect(await alert.isVisible(), W, "galat simpan");
    expect(await pic.isChecked(), W, "pilihan dibuang setelah galat");
    await ctx.close();
  }
  expect(errors.length === 0, "galat halaman", errors.join(" | "));
} finally {
  for (const f of fails) console.log("GAGAL", f);
  await sApi.call("PUT", "/notifications/settings", defaults);
  await sApi.ctx.close();
  await browser.close();
}

console.log(`pemeriksaan: ${checks}, gagal: ${fails.length}, login sungguhan: ${realLogins}`);
process.exit(fails.length ? 1 : 0);
