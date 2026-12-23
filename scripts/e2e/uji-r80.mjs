// Uji browser revisi 80 O4: daftar pintasan (tombol ?), Cari di papan ini (Ctrl+F, Enter, Shift+Enter, Escape),
// dan Riwayat papan (kelompok hari, saring per orang, Tampilkan kartu, Pulihkan lalu Ctrl+Z, ikut diperbarui saat
// orang lain mengubah papan). Desktop 1280 dan ponsel 360 (menu Opsi papan, tanpa gulir horizontal).
//
// Cara menjalankan (dari scripts/e2e; sesi dari scripts/e2e/.auth atau variabel DEV_* seperti uji13.mjs):
//   E2E_BASE=http://localhost:5175 node uji-r80.mjs
import { chromium } from "playwright-core";
import { api, layout, realLogins, session, wbHome } from "./sesi.mjs";

const BASE = process.env.E2E_BASE || "http://localhost:5173";
const browser = await chromium.launch({ channel: "msedge", headless: true });
let checks = 0;
const fails = [];
const expect = (ok, where, msg) => {
  checks++;
  if (!ok) fails.push(`${where}: ${msg}`);
};

const staf = await session(browser, BASE, "staf");
const manajer = await session(browser, BASE, "manajer");
const sApi = await api(browser, BASE, staf.state);
const mApi = await api(browser, BASE, manajer.state);
const holders = [];
const saved = (p) =>
  p.waitForFunction(() => document.querySelector("[data-testid=wb-save]")?.textContent?.trim() === "Tersimpan", null, { timeout: 15000 }).catch(() => {});
const doc = (text) => ({ doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] } });

try {
  for (const W of [1280, 360]) {
    const holder = (await sApi.call("POST", `/whiteboard/boards/${await wbHome(sApi.call)}/cards`, { kind: "board", title: `E2E r80 ${W} ${Date.now()}`, x: 9900, y: 9400 + holders.length * 200, w: 200, h: 120 })).body.card;
    holders.push(holder);
    const board = holder.ref.id;
    const note = async (call, text, x, y) =>
      (await call("POST", `/whiteboard/boards/${board}/cards`, { kind: "note", x, y, w: 160, h: 100, content: doc(text) })).body.card;
    const a = await note(sApi.call, "Kampanye Ramadan", 0, 0);
    const b = await note(sApi.call, "Lain", 400, 0);
    const c = await note(sApi.call, "kampanye lebaran", 0, 1600);
    const gone = await note(sApi.call, "Dibuang", 400, 1600);
    const del = await sApi.call("POST", `/whiteboard/boards/${board}/cards/delete`, { ids: [gone.id] });
    expect(del.status === 200, `${W}`, `hapus kartu awal gagal ${del.status}`);

    const ctx = await browser.newContext({ storageState: staf.state, viewport: { width: W, height: 800 } });
    const p = await ctx.newPage();
    await p.goto(BASE + `/whiteboard/${board}`);
    await saved(p);
    await p.locator(`[data-card="${b.id}"]`).waitFor({ timeout: 10000 });
    const canvas = p.locator(".wb-canvas");
    const activeCard = () => p.evaluate(() => document.activeElement?.closest("[data-card]")?.getAttribute("data-card") ?? null);
    const selected = () => p.evaluate(() => [...document.querySelectorAll(".wb-card-selected")].map((e) => e.closest("[data-card]")?.getAttribute("data-card")));

    // Daftar pintasan: ? dari kanvas, tombol di desktop, Escape menutup.
    if (W === 1280) {
      await canvas.focus();
      await p.keyboard.press("Shift+Slash");
      const help = p.getByRole("dialog", { name: "Pintasan keyboard" });
      expect(await help.isVisible().catch(() => false), `${W} ?`, "dialog pintasan tidak terbuka");
      const text = (await help.textContent()) ?? "";
      for (const t of ["Cari di papan ini", "Ctrl+F", "Rata kiri", "Alt+Shift+A", "Tambah anak", "Kunci atau buka kunci posisi"])
        expect(text.includes(t), `${W} ?`, `daftar pintasan tanpa "${t}"`);
      await p.keyboard.press("Escape");
      expect(!(await help.isVisible().catch(() => false)), `${W} ?`, "Escape tidak menutup daftar pintasan");
      await p.getByTestId("wb-help-open").click();
      expect(await help.isVisible().catch(() => false), `${W} ?`, "tombol Pintasan keyboard tidak membuka daftar");
      await p.keyboard.press("Escape");
    }

    // Cari di papan ini.
    if (W === 1280) {
      await canvas.focus();
      await p.keyboard.press("Escape");
      await p.keyboard.press("Control+KeyF");
    } else {
      await p.getByRole("button", { name: "Opsi papan" }).click();
      await p.getByRole("menuitem", { name: "Cari di papan ini" }).click();
    }
    const find = p.getByTestId("wb-find");
    expect(await find.isVisible().catch(() => false), `${W} cari`, "bar cari tidak terbuka");
    const input = find.getByRole("searchbox");
    expect(await input.evaluate((el) => el === document.activeElement), `${W} cari`, "fokus tidak di kolom cari");
    await input.fill("KAMPANYE");
    const status = () => p.getByTestId("wb-find-status").textContent().then((t) => t?.trim());
    expect((await status()) === "2 kartu", `${W} cari`, `status awal "${await status()}"`);
    await input.press("Enter");
    await p.waitForTimeout(250);
    expect((await status()) === "1 dari 2", `${W} cari`, `status setelah Enter "${await status()}"`);
    expect(JSON.stringify(await selected()) === JSON.stringify([a.id]), `${W} cari`, `hasil 1 bukan kartu a: ${await selected()}`);
    await input.press("Enter");
    await p.waitForTimeout(250);
    expect(JSON.stringify(await selected()) === JSON.stringify([c.id]), `${W} cari`, `hasil 2 bukan kartu c: ${await selected()}`);
    const inView = await p.locator(`[data-card="${c.id}"]`).evaluate((el) => {
      const r = el.getBoundingClientRect();
      const k = document.querySelector(".wb-canvas").getBoundingClientRect();
      return r.left >= k.left && r.right <= k.right && r.top >= k.top && r.bottom <= k.bottom;
    }).catch(() => false);
    expect(inView, `${W} cari`, "kartu hasil cari tidak terlihat di kanvas");
    await input.press("Shift+Enter");
    await p.waitForTimeout(250);
    expect((await status()) === "1 dari 2", `${W} cari`, `Shift+Enter tidak mundur: "${await status()}"`);
    await input.fill("tidak ada di papan");
    expect((await status()) === "Tidak ada yang cocok", `${W} cari`, `status tanpa hasil "${await status()}"`);
    await input.fill("lebaran");
    await input.press("Enter");
    await input.press("Escape");
    await p.waitForTimeout(300);
    expect(!(await find.isVisible().catch(() => false)), `${W} cari`, "Escape tidak menutup bar cari");
    expect((await activeCard()) === c.id, `${W} cari`, `fokus setelah tutup bukan kartu yang ditemukan: ${await activeCard()} ${await p.evaluate(() => document.activeElement?.outerHTML.slice(0, 160))}`);
    const lay = await layout(p);
    expect(!lay.overflow, `${W} cari`, "gulir horizontal");

    // Riwayat: Pulihkan, Ctrl+Z, Tampilkan kartu, saring per orang, diperbarui saat orang lain mengubah papan.
    await note(mApi.call, "Dari manajer", 800, 0);
    if (W === 1280) await p.getByRole("button", { name: "Riwayat", exact: true }).click();
    else {
      await p.getByRole("button", { name: "Opsi papan" }).click();
      await p.getByRole("menuitem", { name: "Riwayat papan" }).click();
    }
    const dlg = p.getByRole("dialog", { name: "Riwayat papan" });
    await dlg.getByTestId("wb-history-item").first().waitFor({ timeout: 10000 });
    expect(await dlg.getByRole("heading", { name: "Hari ini" }).isVisible().catch(() => false), `${W} riwayat`, "judul hari Hari ini tidak ada");
    const who = dlg.getByTestId("wb-history-who");
    expect(await who.isVisible().catch(() => false), `${W} riwayat`, "saringan orang tidak muncul padahal dua orang mengubah papan");
    const all = await dlg.getByTestId("wb-history-item").count();
    await who.selectOption({ label: (await who.locator("option").allTextContents()).find((t) => /manajer/i.test(t)) });
    const mine = await dlg.getByTestId("wb-history-item").count();
    expect(mine >= 1 && mine < all, `${W} riwayat`, `saringan orang tidak mengurangi daftar: ${mine} dari ${all}`);
    await who.selectOption({ index: 0 });

    // Realtime: kartu baru dari Manajer muncul di Riwayat yang sedang terbuka.
    const before = await dlg.getByTestId("wb-history-item").count();
    await note(mApi.call, "Realtime", 800, 400);
    const grew = await p.waitForFunction((n) => document.querySelectorAll("[data-testid=wb-history-item]").length > n, before, { timeout: 8000 }).then(() => true).catch(() => false);
    expect(grew, `${W} riwayat`, "Riwayat yang terbuka tidak diperbarui saat orang lain menambah kartu");

    await dlg.getByRole("button", { name: "Pulihkan" }).first().click();
    await dlg.getByTestId("wb-history-note").waitFor({ timeout: 10000 });
    const noteText = (await dlg.getByTestId("wb-history-note").textContent()) ?? "";
    expect(/1 kartu dipulihkan/.test(noteText), `${W} pulihkan`, `pesan "${noteText.trim()}"`);
    let ids = (await sApi.call("GET", `/whiteboard/boards/${board}`)).body.board.cards.map((k) => k.id);
    expect(ids.includes(gone.id), `${W} pulihkan`, "kartu tidak kembali ke papan");

    await dlg.getByRole("button", { name: "Tampilkan kartu" }).first().click();
    expect(!(await dlg.isVisible().catch(() => false)), `${W} tampilkan`, "dialog Riwayat tidak tertutup");
    await p.waitForTimeout(300);
    const shown = await activeCard();
    expect(!!shown && (await selected()).includes(shown), `${W} tampilkan`, `kartu tidak terpilih dan terfokus: ${shown}`);

    // Ctrl+Z membuang lagi kartu yang dipulihkan (fokus di kartu dalam kanvas).
    if (W === 1280) {
      await canvas.focus();
      await p.keyboard.press("Escape");
      await p.keyboard.press("Control+KeyZ");
      await saved(p);
      await p.waitForTimeout(500);
      ids = (await sApi.call("GET", `/whiteboard/boards/${board}`)).body.board.cards.map((k) => k.id);
      expect(!ids.includes(gone.id), `${W} urungkan`, "Ctrl+Z tidak membuang kartu yang dipulihkan");
    }
    const lay2 = await layout(p);
    expect(!lay2.overflow, `${W} riwayat`, "gulir horizontal");
    await ctx.close();
  }
} finally {
  if (holders.length) await sApi.call("POST", `/whiteboard/boards/${await wbHome(sApi.call)}/cards/delete`, { ids: holders.map((h) => h.id) });
  await sApi.ctx.close();
  await mApi.ctx.close();
  await browser.close();
}

for (const f of fails) console.log("GAGAL", f);
console.log(`pemeriksaan: ${checks}, gagal: ${fails.length}, login sungguhan: ${realLogins}`);
process.exit(fails.length ? 1 : 0);
