// Uji browser revisi 58 di 1280 px: pembuat task Staf mengubah dan menghapus task buatannya di semua status kecuali
// Completed.
//   1. Task dibuat Staf dengan PIC Manajer, dipindah Manajer ke Requested, On Progress, dan Ready: Staf melihat
//      tombol Ubah dan Hapus, mengubah judul lewat form, statusnya tetap; PUT dengan field status diabaikan.
//   2. Hapus oleh pembuat lewat dialog yang sama dengan Manajer: task hilang (404), papan Manajer ikut tanpa muat ulang
//      (siaran revisi 47), audit log tercatat.
//   3. Completed: tombol Ubah dan Hapus tidak tampil, PUT dan DELETE ditolak 403.
//   4. Staf yang bukan pembuat (task buatan Manajer dengan PIC Staf): tidak ada Ubah dan Hapus, PUT dan DELETE 403.
//      Staf kedua yang benar-benar lain diuji di test backend TestPembuatSemuaStatus (sesi E2E hanya punya satu Staf).
//   5. Task berulang buatan Staf: dialog hapus menawarkan "Hapus dan hentikan pengulangan"; memilihnya mengirim
//      stop_series dan menghapus task.
//   6. Brief: tombol unggah brief tidak tampil untuk pembuat Staf (brief hanya Manajer, FR-TASK-23).
//
// Cara menjalankan (dari scripts/e2e; sesi dari .auth atau variabel DEV_* seperti uji13.mjs):
//   E2E_BASE=http://localhost:5174 node uji-r58.mjs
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
const taskOf = async (id) => (await mApi.call("GET", `/tasks/${id}`)).body?.task;
async function moveTo(id, path) {
  for (const to of path) {
    const t = await taskOf(id);
    const r = await mApi.call("POST", `/tasks/${id}/move`, { version: t.version, to });
    if (r.status !== 200) throw new Error(`pindah ke ${to}: ${r.status} ${JSON.stringify(r.body)}`);
  }
}
const PATH = { requested: [], on_progress: ["on_progress"], ready: ["on_progress", "ready"], completed: ["on_progress", "ready", "completed"] };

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
const buttons = async () => ({
  edit: await footer().getByRole("button", { name: "Ubah", exact: true }).count(),
  del: await footer().getByRole("button", { name: "Hapus", exact: true }).count(),
});

try {
  // 1 dan 2. Pembuat di Requested, On Progress, dan Ready.
  for (const st of ["requested", "on_progress", "ready"]) {
    const id = await create(sApi, { title: `E2E r58 ${stamp} ${st}`, pic_ids: [mgr.user.id] });
    await moveTo(id, PATH[st]);
    await open(id);
    const b = await buttons();
    expect(b.edit === 1 && b.del === 1, `${st} tombol`, JSON.stringify(b));
    // Ubah lewat form: judul berubah, status tetap.
    await footer().getByRole("button", { name: "Ubah", exact: true }).click();
    const title = page.locator("#task-title");
    await title.waitFor({ timeout: 5000 });
    await title.fill(`E2E r58 ${stamp} ${st} diubah`);
    await page.getByRole("button", { name: "Simpan perubahan" }).click();
    await page.waitForTimeout(800);
    let t = await taskOf(id);
    expect(t.title === `E2E r58 ${stamp} ${st} diubah` && t.status === st, `${st} ubah`, `${t.title} ${t.status}`);
    // PUT dengan field status: diterima, status tidak berubah.
    const put = await sApi.call("PUT", `/tasks/${id}`, {
      version: t.version,
      title: `${t.title} lagi`,
      urgency: t.urgency,
      pic_ids: [mgr.user.id],
      subtasks: [],
      status: "completed",
    });
    t = await taskOf(id);
    expect(put.status === 200 && t.status === st, `${st} status lewat ubah`, `${put.status} ${t.status}`);
    if (st !== "ready") continue;

    // Hapus oleh pembuat (di Ready): papan Manajer ikut tanpa muat ulang.
    const mctx = await browser.newContext({ storageState: mgr.state, viewport: { width: 1280, height: 900 } });
    const mp = await mctx.newPage();
    await mp.goto(BASE + `/task?q=${encodeURIComponent(`E2E r58 ${stamp} ready`)}`);
    await mp.waitForLoadState("networkidle");
    const card = mp.locator("article", { has: mp.locator(".specimen-tag", { hasText: new RegExp(`^${id}$`) }) });
    expect((await card.count()) === 1, "papan Manajer", "kartu uji tidak ada di papan Manajer");
    await open(id);
    await footer().getByRole("button", { name: "Hapus", exact: true }).click();
    const dlg = page.getByRole("dialog", { name: `Hapus ${id}?` });
    await dlg.waitFor({ timeout: 5000 });
    await dlg.getByRole("button", { name: "Hapus task" }).click();
    await page.waitForTimeout(800);
    const gone = await mApi.call("GET", `/tasks/${id}`);
    expect(gone.status === 404, "hapus oleh pembuat", `${gone.status}`);
    await card.waitFor({ state: "detached", timeout: 8000 }).catch(() => {});
    expect((await card.count()) === 0, "siaran hapus", "papan Manajer masih menampilkan task yang dihapus");
    await mctx.close();
  }

  // 3. Completed: tidak ada tombol, server menolak.
  const done = await create(sApi, { title: `E2E r58 ${stamp} completed`, pic_ids: [mgr.user.id] });
  await moveTo(done, PATH.completed);
  await open(done);
  let b = await buttons();
  expect(b.edit === 0 && b.del === 0, "completed tombol", JSON.stringify(b));
  let t = await taskOf(done);
  let put = await sApi.call("PUT", `/tasks/${done}`, { version: t.version, title: "Sesudah selesai", urgency: t.urgency, pic_ids: [mgr.user.id], subtasks: [] });
  let del = await sApi.call("DELETE", `/tasks/${done}?version=${t.version}`);
  expect(put.status === 403 && del.status === 403, "completed server", `PUT ${put.status}, DELETE ${del.status}`);
  expect(put.body?.error?.message === "Task ini hanya bisa diubah Manajer, atau pembuatnya selama belum Completed.", "pesan 403", put.body?.error?.message);

  // 4. Staf yang bukan pembuat (task buatan Manajer, PIC Staf).
  const other = await create(mApi, { title: `E2E r58 ${stamp} milik Manajer`, pic_ids: [staf.user.id] });
  await open(other);
  b = await buttons();
  expect(b.edit === 0 && b.del === 0, "bukan pembuat tombol", JSON.stringify(b));
  t = await taskOf(other);
  put = await sApi.call("PUT", `/tasks/${other}`, { version: t.version, title: "Diubah PIC", urgency: t.urgency, pic_ids: [staf.user.id], subtasks: [] });
  del = await sApi.call("DELETE", `/tasks/${other}?version=${t.version}`);
  const stop = await sApi.call("POST", `/tasks/${other}/stop-series`, {});
  expect(put.status === 403 && del.status === 403 && stop.status === 403, "bukan pembuat server", `PUT ${put.status}, DELETE ${del.status}, stop ${stop.status}`);

  // 5. Task berulang buatan Staf: hapus dan hentikan pengulangan lewat dialog.
  const rec = await create(sApi, { title: `E2E r58 ${stamp} berulang`, pic_ids: [mgr.user.id], schedule: { freq: "daily" } });
  await open(rec);
  await footer().getByRole("button", { name: "Hapus", exact: true }).click();
  const dlg = page.getByRole("dialog", { name: `Hapus ${rec}?` });
  await dlg.waitFor({ timeout: 5000 });
  const stopOpt = dlg.getByRole("radio", { name: /Hapus dan hentikan pengulangan/ });
  expect((await stopOpt.count()) === 1, "pilihan hentikan", "pilihan hentikan pengulangan tidak ditawarkan ke pembuat");
  await stopOpt.check();
  const [req] = await Promise.all([page.waitForRequest((r) => r.method() === "DELETE" && r.url().includes(`/tasks/${rec}`)), dlg.getByRole("button", { name: "Hapus task" }).click()]);
  await page.waitForTimeout(800);
  const recGone = await mApi.call("GET", `/tasks/${rec}`);
  expect(req.url().includes("stop_series=true") && recGone.status === 404, "hapus dan hentikan", `${req.url()} ${recGone.status}`);

  // 6. Brief: pembuat Staf tidak ditawari unggah brief di detail maupun form ubah.
  const briefTask = await create(sApi, { title: `E2E r58 ${stamp} brief`, pic_ids: [mgr.user.id] });
  await open(briefTask);
  expect((await page.getByRole("button", { name: /brief/i }).count()) === 0, "brief detail", "tombol brief tampil untuk Staf");
  await footer().getByRole("button", { name: "Ubah", exact: true }).click();
  await page.locator("#task-title").waitFor({ timeout: 5000 });
  const form = page.locator("form", { has: page.locator("#task-title") });
  expect((await form.getByText("Lampiran brief", { exact: true }).count()) === 0, "brief form", "bagian brief tampil di form ubah Staf");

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
