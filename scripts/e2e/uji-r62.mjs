// Uji browser revisi 62 di 1280 px: pembuat task (requested_by) menyetujui task buatannya seperti Manajer.
//   1. Task dibuat Staf dengan PIC Manajer, dipindah Manajer ke Ready: detail Staf menampilkan "Tandai Completed" dan
//      "Kembalikan untuk revisi" (dari can.move_to), dan kartu papannya menawarkan Completed dan On Progress.
//   2. Staf mengembalikan lewat dialog revisi (catatan wajib, tanpa catatan ditolak 400): riwayat task mencatat Staf
//      sebagai pelakunya beserta catatannya.
//   3. Manajer memindah ke Ready lagi; Staf menandai Completed dari detail: papan Manajer yang terbuka memindah kartu ke
//      Completed tanpa muat ulang (siaran revisi 47), riwayat mencatat Staf.
//   4. Completed: tidak ada tombol pindah untuk Staf, buka kembali lewat API ditolak 403 (revisi 58 tetap).
//   5. Staf PIC yang bukan pembuat (task buatan Manajer): di Ready hanya "Kembalikan untuk revisi", Completed lewat API
//      ditolak 403 dengan pesan hak. Staf lain yang bukan PIC dan bukan pembuat diuji di TestPembuatMenyetujuiTask.
//   6. Pembuat sekaligus PIC menutup task-nya sendiri lewat API.
//
// Cara menjalankan (dari scripts/e2e; sesi dari .auth atau variabel DEV_* seperti uji13.mjs):
//   E2E_BASE=http://localhost:5174 node uji-r62.mjs
import { chromium } from "playwright-core";
import { api, realLogins, session } from "./sesi.mjs";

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

async function create(apiCtx, body) {
  const r = await apiCtx.call("POST", "/tasks", { urgency: "medium", ...body });
  if (r.status !== 201) throw new Error(`membuat task: ${r.status} ${JSON.stringify(r.body)}`);
  made.push(r.body.id);
  return r.body.id;
}
const detailOf = async (apiCtx, id) => (await apiCtx.call("GET", `/tasks/${id}`)).body;
const taskOf = async (id) => (await detailOf(mApi, id))?.task;
async function moveBy(apiCtx, id, to, note) {
  const t = await taskOf(id);
  return apiCtx.call("POST", `/tasks/${id}/move`, { version: t.version, to, ...(note ? { note } : {}) });
}
async function moveTo(apiCtx, id, path) {
  for (const to of path) {
    const r = await moveBy(apiCtx, id, to);
    if (r.status !== 200) throw new Error(`pindah ke ${to}: ${r.status} ${JSON.stringify(r.body)}`);
  }
}
const lastHistory = async (id) => {
  const h = (await taskOf(id))?.history ?? [];
  return h.filter((x) => x.action === "task_status_changed").sort((a, b) => b.id - a.id)[0];
};
const boardCard = async (apiCtx, id) => {
  const b = (await apiCtx.call("GET", `/board?q=${encodeURIComponent(id)}`)).body;
  return b?.columns?.flatMap((c) => c.tasks).find((t) => t.id === id);
};
const columnOf = (page, id) =>
  page.evaluate((id) => {
    const tag = [...document.querySelectorAll(".specimen-tag")].find((e) => e.textContent.trim() === id);
    const sec = tag?.closest("section[aria-labelledby]");
    return sec ? sec.getAttribute("aria-labelledby").replace("kolom-", "") : null;
  }, id);
const waitColumn = async (page, id, status, ms = 8000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if ((await columnOf(page, id)) === status) return true;
    await page.waitForTimeout(100);
  }
  return false;
};

const ctx = await browser.newContext({ storageState: staf.state, viewport: { width: 1280, height: 900 } });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
const footer = () => page.locator("div.sticky").last();
const open = async (id) => {
  await page.goto(BASE + `/task/${id}`);
  await page.getByRole("heading", { level: 1 }).first().waitFor({ timeout: 10000 });
  await page.waitForLoadState("networkidle");
};
const moveButtons = async () => ({
  done: await footer().getByRole("button", { name: "Tandai Completed", exact: true }).count(),
  back: await footer().getByRole("button", { name: "Kembalikan untuk revisi", exact: true }).count(),
  reopen: await footer().getByRole("button", { name: "Buka kembali", exact: true }).count(),
});

try {
  // 1. Pembuat Staf, PIC Manajer, di Ready.
  const id = await create(sApi, { title: `E2E r62 ${stamp} pembuat`, pic_ids: [mgr.user.id] });
  await moveTo(mApi, id, ["on_progress", "ready"]);
  await open(id);
  let b = await moveButtons();
  expect(b.done === 1 && b.back === 1, "detail Ready", JSON.stringify(b));
  const card = await boardCard(sApi, id);
  expect(
    JSON.stringify(card?.move_to) === JSON.stringify(["on_progress", "completed"]) && card?.revision_note_required === true,
    "kartu papan Ready",
    JSON.stringify({ move_to: card?.move_to, note: card?.revision_note_required }),
  );

  // 2. Kembalikan untuk revisi: tanpa catatan ditolak server, lewat dialog berhasil dan tercatat atas nama Staf.
  const noNote = await moveBy(sApi, id, "on_progress", "");
  expect(noNote.status === 400, "revisi tanpa catatan", `${noNote.status}`);
  await footer().getByRole("button", { name: "Kembalikan untuk revisi", exact: true }).click();
  const dlg = page.getByRole("dialog", { name: "Kembalikan untuk revisi" });
  await dlg.waitFor({ timeout: 5000 });
  await dlg.locator("#revision-note").fill("Logo kurang besar");
  await dlg.getByRole("button", { name: "Kembalikan", exact: true }).click();
  await page.waitForTimeout(800);
  let h = await lastHistory(id);
  expect((await taskOf(id)).status === "on_progress", "revisi oleh pembuat", (await taskOf(id)).status);
  expect(h?.actor_id === staf.user.id && JSON.stringify(h).includes("Logo kurang besar"), "riwayat revisi", JSON.stringify(h));

  // 3. Tandai Completed dari detail; papan Manajer ikut tanpa muat ulang.
  await moveTo(mApi, id, ["ready"]);
  const mctx = await browser.newContext({ storageState: mgr.state, viewport: { width: 1280, height: 900 } });
  const mp = await mctx.newPage();
  await mp.goto(BASE + `/task?q=${encodeURIComponent(`E2E r62 ${stamp} pembuat`)}`);
  await mp.waitForLoadState("networkidle");
  expect(await waitColumn(mp, id, "ready"), "papan Manajer", `kartu di ${await columnOf(mp, id)}, mau ready`);
  await open(id);
  await footer().getByRole("button", { name: "Tandai Completed", exact: true }).click();
  await page.waitForTimeout(800);
  expect((await taskOf(id)).status === "completed", "Completed oleh pembuat", (await taskOf(id)).status);
  expect(await waitColumn(mp, id, "completed"), "siaran Completed", `kartu di ${await columnOf(mp, id)}, mau completed`);
  await mctx.close();
  h = await lastHistory(id);
  expect(h?.actor_id === staf.user.id && h?.actor_name !== "", "riwayat Completed", JSON.stringify(h));

  // 4. Completed: tidak ada tombol pindah, buka kembali ditolak.
  await open(id);
  b = await moveButtons();
  expect(b.done + b.back + b.reopen === 0, "detail Completed", JSON.stringify(b));
  const reopen = await moveBy(sApi, id, "on_progress", "Buka lagi");
  expect(reopen.status === 403, "buka kembali oleh pembuat", `${reopen.status}`);

  // 5. Staf PIC yang bukan pembuat.
  const other = await create(mApi, { title: `E2E r62 ${stamp} milik Manajer`, pic_ids: [staf.user.id] });
  await moveTo(sApi, other, ["on_progress", "ready"]);
  await open(other);
  b = await moveButtons();
  expect(b.done === 0 && b.back === 1, "PIC bukan pembuat detail", JSON.stringify(b));
  const close = await moveBy(sApi, other, "completed");
  expect(
    close.status === 403 && close.body?.error?.message === "Kamu tidak punya hak memindahkan task ini ke Completed.",
    "PIC bukan pembuat menutup",
    `${close.status} ${close.body?.error?.message}`,
  );

  // 6. Pembuat sekaligus PIC.
  const own = await create(sApi, { title: `E2E r62 ${stamp} milik sendiri`, pic_ids: [staf.user.id] });
  await moveTo(sApi, own, ["on_progress", "ready", "completed"]);
  expect((await taskOf(own)).status === "completed", "pembuat sekaligus PIC", (await taskOf(own)).status);

  expect(errors.length === 0, "galat halaman", errors.join(" | "));
} finally {
  for (const f of fails) console.log("GAGAL", f);
  for (const id of made) {
    const t = await taskOf(id);
    if (t) await mApi.call("DELETE", `/tasks/${id}?version=${t.version}`);
  }
  await ctx.close();
  await sApi.ctx.close();
  await mApi.ctx.close();
  await browser.close();
}

console.log(`pemeriksaan: ${checks}, gagal: ${fails.length}, login sungguhan: ${realLogins}`);
process.exit(fails.length ? 1 : 0);
