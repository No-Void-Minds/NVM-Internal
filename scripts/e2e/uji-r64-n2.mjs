// Uji browser revisi 64 tahap N2 (docs/notifikasi.md bagian 3): permintaan "Minta dicek" dan "Minta dihapus" di 1280
// dan 360 px.
//   1. PIC (Staf) di detail task: tombol dari can_request, dialog alasan wajib, permintaan tampil di bagian
//      "Permintaan ke pembuat", tombol jenis yang sudah terbuka hilang.
//   2. Pembuat (Manajer): badge lonceng bertambah tanpa muat ulang, item menampilkan alasan, Tolak dari lonceng
//      (alasan wajib, Escape hanya menutup dialog, panel tetap terbuka), item menjadi "Sudah ditolak.".
//   3. Peminta menerima alasan penolakan di lonceng; riwayat task mencatat permintaan dan penolakan beserta alasannya.
//   4. Pembuat menghapus task dari bagian permintaan: semua permintaan terbuka selesai dan pemintanya diberi kabar.
//   5. API: 409 permintaan ganda, 403 bukan PIC.
//   6. (N5, titipan N2) "Minta dihapus" yang masih terbuka saat task disetujui ke Completed ditutup, dan lonceng
//      peminta menampilkan "Permintaanmu ditutup karena task sudah Completed.". "Minta dicek" tidak dipakai di sini:
//      Manajer yang memindah status lebih dulu menindaklanjutinya (done).
//
// Cara menjalankan (dari scripts/e2e):
//   E2E_BASE=http://localhost:5175 node uji-r64-n2.mjs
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
const admin = await session(browser, BASE, "admin");
const sApi = await api(browser, BASE, staf.state);
const mApi = await api(browser, BASE, mgr.state);
const aApi = await api(browser, BASE, admin.state);
const made = [];
const stamp = Date.now();
const errors = [];

const taskOf = async (id) => (await mApi.call("GET", `/tasks/${id}`)).body?.task;
const notifs = async (apiCtx) => (await apiCtx.call("GET", "/notifications?limit=50")).body;
async function moveTo(apiCtx, id, path) {
  for (const to of path) {
    const t = await taskOf(id);
    const r = await apiCtx.call("POST", `/tasks/${id}/move`, { version: t.version, to });
    if (r.status !== 200) throw new Error(`pindah ke ${to}: ${r.status} ${JSON.stringify(r.body)}`);
  }
}
const latest = (list, kind, id) => list.items.find((n) => n.kind === kind && n.task_id === id);

try {
  for (const width of [1280, 360]) {
    const W = `${width}px`;
    const created = await mApi.call("POST", "/tasks", {
      title: `E2E r64 N2 ${stamp} ${width}`,
      urgency: "low",
      pic_ids: [staf.user.id],
    });
    const id = created.body.id;
    made.push(id);
    await mApi.call("POST", "/notifications/read-all");

    // 1. PIC meminta lewat detail task.
    const sCtx = await browser.newContext({ storageState: staf.state, viewport: { width, height: 900 } });
    const sPage = await sCtx.newPage();
    sPage.on("pageerror", (e) => errors.push(`${W} staf ${e}`));
    await sPage.goto(`${BASE}/task/${id}`);
    const section = sPage.getByTestId("task-requests");
    await section.waitFor({ timeout: 8000 });
    const askDelete = section.getByRole("button", { name: "Minta dihapus" });
    expect(await section.getByRole("button", { name: "Minta dicek" }).isVisible(), W, "tombol Minta dicek");
    expect(await askDelete.isVisible(), W, "tombol Minta dihapus");

    // Halaman Manajer dibuka sebelum permintaan dikirim, supaya badge harus bertambah lewat WebSocket.
    const mCtx = await browser.newContext({ storageState: mgr.state, viewport: { width, height: 900 } });
    const mPage = await mCtx.newPage();
    mPage.on("pageerror", (e) => errors.push(`${W} manajer ${e}`));
    await mPage.goto(`${BASE}/timeline`);
    const bell = mPage.getByTestId("notif-bell");
    await bell.waitFor();
    await mPage.waitForTimeout(800);

    await askDelete.click();
    const dialog = sPage.getByRole("dialog", { name: "Minta task ini dihapus" });
    await dialog.waitFor();
    await dialog.getByRole("button", { name: "Kirim permintaan" }).click();
    expect(await dialog.getByRole("alert").filter({ hasText: "Tulis alasan permintaanmu." }).isVisible(), W, "alasan wajib");
    await dialog.getByLabel("Alasan").fill("Kampanye ini dibatalkan klien");
    await dialog.getByRole("button", { name: "Kirim permintaan" }).click();
    await dialog.waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});
    const req = section.getByTestId("task-request");
    await req.first().waitFor({ timeout: 5000 }).catch(() => {});
    expect((await req.count()) === 1, W, `permintaan terbuka tampil: ${await req.count()}`);
    expect(((await req.first().textContent()) ?? "").includes("Alasan: Kampanye ini dibatalkan klien"), W, "alasan di detail");
    expect((await askDelete.count()) === 0, W, "tombol Minta dihapus masih ada");
    expect(!(await req.first().getByRole("button", { name: "Tolak" }).count()), W, "peminta melihat tombol Tolak");
    const muted = req.first().locator("p.text-ink-muted").first();
    const c = await contrastOf(muted);
    expect(c >= 4.5, W, `kontras waktu permintaan ${c.toFixed(2)}`);
    const lay = await layout(sPage);
    expect(!lay.overflow && lay.small.length === 0, W, `tata letak detail ${JSON.stringify(lay)}`);

    // 2. Pembuat menolak dari lonceng.
    const badge = mPage.getByTestId("notif-badge");
    await badge.waitFor({ timeout: 6000 }).catch(() => {});
    expect((await badge.count()) === 1, W, "badge Manajer tidak bertambah tanpa muat ulang");
    await bell.click();
    const panel = mPage.getByTestId("notif-panel");
    const item = panel.getByTestId("notif-item").filter({ hasText: id }).first();
    await item.waitFor({ timeout: 5000 }).catch(() => {});
    const itemText = (await item.textContent()) ?? "";
    expect(itemText.includes("minta task ini dihapus") && itemText.includes("Alasan: Kampanye ini dibatalkan klien"), W, `item lonceng: ${itemText}`);
    const rejectBtn = item.getByRole("button", { name: "Tolak permintaan" });
    expect(await rejectBtn.isVisible().catch(() => false), W, "tombol Tolak permintaan di lonceng");
    const lay2 = await layout(mPage);
    expect(!lay2.overflow && lay2.small.length === 0, W, `tata letak panel ${JSON.stringify(lay2)}`);
    await rejectBtn.click();
    const rDialog = mPage.getByRole("dialog", { name: "Tolak permintaan" });
    await rDialog.waitFor();
    await mPage.keyboard.press("Escape");
    await mPage.waitForTimeout(400);
    expect((await rDialog.isVisible()) === false && (await panel.count()) === 1, W, "Escape di dialog menutup panel");
    await rejectBtn.click();
    await rDialog.waitFor();
    await rDialog.getByRole("button", { name: "Tolak permintaan" }).click();
    expect(await rDialog.getByRole("alert").filter({ hasText: "Tulis alasan penolakan." }).isVisible(), W, "alasan tolak wajib");
    await rDialog.getByLabel("Alasan penolakan").fill("Masih dipakai untuk laporan");
    await rDialog.getByRole("button", { name: "Tolak permintaan" }).click();
    await rDialog.waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});
    await mPage.waitForTimeout(500);
    expect((await panel.count()) === 1, W, "panel tertutup setelah menolak");
    expect(((await item.textContent()) ?? "").includes("Sudah ditolak."), W, "item tidak menjadi Sudah ditolak.");
    expect((await rejectBtn.count()) === 0, W, "tombol Tolak masih ada setelah ditolak");

    // 3. Peminta menerima alasan; riwayat task.
    const sn = latest(await notifs(sApi), "request_rejected", id);
    expect(sn?.request?.resolve_note === "Masih dipakai untuk laporan", W, `kabar penolakan: ${JSON.stringify(sn)}`);
    await sPage.reload();
    await section.waitFor();
    const history = (await sPage.locator("section").filter({ hasText: "Riwayat" }).last().textContent()) ?? "";
    expect(history.includes("minta task ini dihapus") && history.includes("Catatan: Kampanye ini dibatalkan klien"), W, "riwayat permintaan");
    expect(history.includes("menolak permintaan dihapus") && history.includes("Catatan: Masih dipakai untuk laporan"), W, "riwayat penolakan");
    expect(await section.getByRole("button", { name: "Minta dihapus" }).isVisible(), W, "Minta dihapus kembali setelah ditolak");

    // 5. API: ganda dan bukan PIC.
    const r1 = await sApi.call("POST", `/tasks/${id}/requests`, { kind: "check", reason: "Sudah siap" });
    const r2 = await sApi.call("POST", `/tasks/${id}/requests`, { kind: "check", reason: "Sudah siap" });
    expect(r1.status === 201 && r2.status === 409, W, `ganda ${r1.status} ${r2.status}`);
    expect(r2.body?.error?.message === "Permintaan ini sudah terkirim dan masih menunggu.", W, "pesan 409");
    const r3 = await aApi.call("POST", `/tasks/${id}/requests`, { kind: "check", reason: "x" });
    expect(r3.status === 403, W, `Admin meminta: ${r3.status}`);
    await sApi.call("POST", `/tasks/${id}/requests`, { kind: "delete", reason: "Tetap tidak dipakai" });

    // 4. Pembuat menghapus dari bagian permintaan.
    await mPage.goto(`${BASE}/task/${id}`);
    const mSection = mPage.getByTestId("task-requests");
    await mSection.waitFor({ timeout: 8000 });
    expect((await mSection.getByTestId("task-request").count()) === 2, W, "dua permintaan terbuka di detail pembuat");
    expect(await mSection.getByText("Permintaan ini selesai saat kamu memindah status task.").isVisible(), W, "petunjuk Minta dicek");
    await mSection.getByRole("button", { name: "Hapus task" }).click();
    const del = mPage.getByRole("dialog", { name: `Hapus ${id}?` });
    await del.waitFor();
    await del.getByRole("button", { name: "Hapus task" }).click();
    await mPage.waitForTimeout(1200);
    const done = (await notifs(sApi)).items.filter((n) => n.kind === "request_done" && n.task_id === id);
    expect(done.length === 2 && done.every((n) => n.request?.status === "done"), W, `kabar selesai setelah hapus: ${done.length}`);
    expect(!(await taskOf(id)), W, "task belum terhapus");

    // 6. Ditutup karena Completed.
    const done2 = await mApi.call("POST", "/tasks", { title: `E2E r64 N2 ${stamp} ${width} selesai`, urgency: "low", pic_ids: [staf.user.id] });
    const id2 = done2.body.id;
    made.push(id2);
    await sApi.call("POST", `/tasks/${id2}/requests`, { kind: "delete", reason: "Tidak jadi dipakai" });
    await moveTo(sApi, id2, ["on_progress", "ready"]);
    await moveTo(mApi, id2, ["completed"]);
    const closed = latest(await notifs(sApi), "request_done", id2);
    expect(closed?.request?.status === "closed", W, `status permintaan setelah Completed: ${JSON.stringify(closed?.request)}`);
    await sPage.goto(`${BASE}/timeline`);
    const sBell = sPage.getByTestId("notif-bell");
    await sBell.waitFor();
    await sBell.click();
    const closedItem = sPage.getByTestId("notif-panel").getByTestId("notif-item").filter({ hasText: id2 }).filter({ hasText: "Permintaanmu" });
    await closedItem.first().waitFor({ timeout: 5000 }).catch(() => {});
    const closedText = (await closedItem.first().textContent().catch(() => "")) ?? "";
    expect(closedText.includes("Permintaanmu ditutup karena task sudah Completed."), W, `teks lonceng: ${closedText}`);
    expect(!closedText.includes("sudah ditindaklanjuti"), W, "teks lama ditindaklanjuti masih tampil");
    const lay3 = await layout(sPage);
    expect(!lay3.overflow && lay3.small.length === 0, W, `tata letak panel peminta ${JSON.stringify(lay3)}`);

    await sCtx.close();
    await mCtx.close();
  }
  expect(errors.length === 0, "galat halaman", errors.join(" | "));
} finally {
  for (const f of fails) console.log("GAGAL", f);
  for (const id of made) {
    const t = await taskOf(id);
    if (t) await mApi.call("DELETE", `/tasks/${id}?version=${t.version}`);
  }
  await sApi.call("POST", "/notifications/read-all");
  await mApi.call("POST", "/notifications/read-all");
  await sApi.ctx.close();
  await mApi.ctx.close();
  await aApi.ctx.close();
  await browser.close();
}

console.log(`pemeriksaan: ${checks}, gagal: ${fails.length}, login sungguhan: ${realLogins}`);
process.exit(fails.length ? 1 : 0);
