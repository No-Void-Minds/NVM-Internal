// Uji browser revisi 63 tahap O2 di 1280 dan 360 px: divisi task tetap, PIC satu divisi (AI boleh lintas), persetujuan
// per divisi, tanda "beda divisi" untuk PIC lama, filter divisi bawaan di papan dan Aktivitas, hak ubah dan ekspor
// Aktivitas per divisi, label per divisi, dan task_role di /auth/me.
//
// Prasyarat di dev: DB sudah migrasi 000033 (task lama pindah ke Commerce, PIC-nya tetap di Marketing atau Creative,
// jadi tanda "beda divisi" muncul). Task uji dibuat lalu dihapus lagi; label uji dinonaktifkan di akhir.
//
// Cara menjalankan (dari scripts/e2e, sesi dari .auth seperti uji-r63-o1.mjs):
//   E2E_BASE=http://localhost:5175 node uji-r63-o2.mjs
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
const text = (r) => JSON.stringify(r.body);

const S = {};
for (const r of ["direksi", "admin", "manajer", "staf"]) S[r] = await session(browser, BASE, r);
const A = {};
for (const r of Object.keys(S)) A[r] = await api(browser, BASE, S[r].state);
const created = [];
let labelID = 0;
const errors = [];

try {
  // 1. task_role per peran.
  const me = {};
  for (const r of Object.keys(A)) me[r] = (await A[r].call("GET", "/auth/me")).body.user;
  // Revisi 73: Admin memimpin semua divisi (task_role manager, modify_all) dan Direksi hanya divisinya sendiri.
  expect(me.direksi.task_role === "manager" && me.admin.task_role === "manager" && me.admin.modify_all && !me.direksi.modify_all, "task_role Direksi dan Admin", `${me.direksi.task_role} ${me.admin.task_role}`);
  expect(me.manajer.task_role === "manager" && me.staf.task_role === "staff", "task_role Manajer dan Staf", `${me.manajer.task_role} ${me.staf.task_role}`);
  const DIV = me.manajer.division_id;
  const divisions = (await A.manajer.call("GET", "/divisions")).body.divisions;
  const commerce = divisions.find((d) => d.name.toLowerCase() === "commerce");
  const people = (await A.manajer.call("GET", "/people")).body.people ?? (await A.manajer.call("GET", "/people")).body;
  const outsider = people.find((p) => !p.is_service && p.division_id && p.division_id !== DIV && ["staff", "spv", "manager"].includes(p.role));
  const ai = people.find((p) => p.is_service);
  expect(people.every((p) => "division_id" in p && "is_service" in p), "people membawa divisi", JSON.stringify(people[0]));

  // 2. Membuat task: divisi pembuat, PIC divisi lain ditolak, Admin wajib memilih divisi.
  const base = { title: "Uji O2", urgency: "low", label_ids: [], subtasks: [] };
  let r = await A.manajer.call("POST", "/tasks", { ...base, pic_ids: [me.staf.id] });
  expect(r.status === 201, "Manajer membuat task divisinya", `${r.status} ${text(r)}`);
  const own = r.body?.id;
  if (own) created.push(own);
  const ownTask = (await A.manajer.call("GET", `/tasks/${own}`)).body.task;
  expect(ownTask?.division.id === DIV, "divisi task = divisi pembuat", JSON.stringify(ownTask?.division));
  if (outsider) {
    // Revisi 68: PIC divisi lain jadi pinjaman yang menunggu persetujuan Manajernya, bukan ditolak.
    r = await A.manajer.call("POST", "/tasks", { ...base, pic_ids: [me.staf.id, outsider.id] });
    expect(r.status === 201, "PIC divisi lain jadi pinjaman", `${r.status} ${text(r)}`);
    if (r.body?.id) created.push(r.body.id);
  }
  if (ai) {
    r = await A.manajer.call("POST", "/tasks", { ...base, pic_ids: [ai.id] });
    expect(r.status === 201, "akun AI boleh jadi PIC", `${r.status} ${text(r)}`);
    if (r.body?.id) created.push(r.body.id);
  }
  r = await A.admin.call("POST", "/tasks", { ...base, pic_ids: [me.staf.id] });
  expect(r.status === 400 && /Pilih divisi task/.test(text(r)), "Admin tanpa divisi ditolak", `${r.status} ${text(r)}`);
  let other = null;
  if (outsider) {
    r = await A.admin.call("POST", "/tasks", { ...base, pic_ids: [outsider.id], division_id: outsider.division_id });
    expect(r.status === 201, "Admin membuat task divisi lain", `${r.status} ${text(r)}`);
    other = r.body?.id;
    if (other) created.push(other);
  }

  // 3. Persetujuan per divisi: Manajer tidak punya hak di task divisi lain, Admin punya.
  if (other) {
    // Revisi 68: Manajer tidak melihat task divisi lain sama sekali.
    const g = await A.manajer.call("GET", `/tasks/${other}`);
    expect(g.status === 404, "Manajer membuka task divisi lain", `${g.status} ${text(g)}`);
    r = await A.manajer.call("POST", `/tasks/${other}/move`, { version: 1, to: "on_progress", note: "" });
    expect(r.status === 404, "Manajer memindahkan task divisi lain", `${r.status} ${text(r)}`);
    const td = (await A.admin.call("GET", `/tasks/${other}`)).body.task;
    expect(td.can.move_to.includes("on_progress") && td.can.edit, "Admin memimpin semua divisi", JSON.stringify(td.can));
  }

  // 4. Task lama di Commerce dengan PIC dari divisi lain: tanda other_division.
  let legacy = null;
  if (commerce) {
    const board = (await A.admin.call("GET", `/board?division=${commerce.id}`)).body;
    for (const col of board.columns) {
      for (const t of col.tasks) {
        if (legacy) break;
        const d = (await A.admin.call("GET", `/tasks/${t.id}`)).body.task;
        if (d.assignees.some((a) => a.other_division)) legacy = d;
      }
    }
  }
  expect(!!legacy, "ada task lama dengan PIC beda divisi", commerce ? "tidak ketemu di Commerce" : "divisi Commerce tidak ada");

  // 5. Aktivitas: hak ubah dan ekspor per divisi.
  const actOwn = (await A.manajer.call("GET", `/activities?division=${DIV}`)).body;
  expect(actOwn.can_export === true && actOwn.people.every((p) => p.can_edit === (p.id !== me.manajer.id)), "Aktivitas divisi sendiri", JSON.stringify({ can_export: actOwn.can_export, people: actOwn.people.map((p) => [p.name, p.can_edit]) }));
  if (outsider) {
    // Revisi 68: Aktivitas divisi lain tertutup sampai ada izin.
    const actOther = await A.manajer.call("GET", `/activities?division=${outsider.division_id}`);
    expect(actOther.status === 403 && actOther.body?.error?.code === "no_access", "Aktivitas divisi lain tertutup", `${actOther.status} ${text(actOther)}`);
  }
  const today = actOwn.today;
  const exp = (who, q) => A[who].call("GET", `/activities/export?from=${today}&to=${today}${q}`);
  // Revisi 68: tanpa filter Manajer mendapat divisinya sendiri, jadi ekspor tanpa divisi = divisinya.
  expect((await exp("manajer", "")).status === 200, "Manajer ekspor tanpa filter", "bukan 200");
  if (outsider) expect((await exp("manajer", `&division=${outsider.division_id}`)).status === 403, "Manajer ekspor divisi lain", "bukan 403");
  expect((await exp("manajer", `&division=${DIV}`)).status === 200, "Manajer ekspor divisinya", "bukan 200");
  expect((await exp("staf", `&division=${DIV}`)).status === 403, "Staf ekspor", "bukan 403");
  expect((await exp("admin", "")).status === 200, "Admin ekspor semua divisi", "bukan 200");
  expect((await exp("direksi", "")).status === 403, "Direksi tanpa ekspor Aktivitas", "bukan 403");

  // 6. Label per divisi.
  const lm = (await A.manajer.call("GET", "/labels")).body;
  const la = (await A.admin.call("GET", "/labels")).body;
  expect(lm.can_manage_shared === false && la.can_manage_shared === true, "can_manage_shared", `${lm.can_manage_shared} ${la.can_manage_shared}`);
  r = await A.manajer.call("POST", "/labels", { name: "Uji O2 bersama", color: "#E6E1D7", division_id: null });
  expect(r.status === 403, "Manajer membuat label semua divisi", `${r.status} ${text(r)}`);
  r = await A.manajer.call("POST", "/labels", { name: `Uji O2 ${Date.now() % 100000}`, color: "#E6E1D7", division_id: DIV });
  expect(r.status === 201, "Manajer membuat label divisinya", `${r.status} ${text(r)}`);
  labelID = r.body?.id ?? 0;

  for (const W of [1280, 360]) {
    const ctxOf = async (who) => browser.newContext({ storageState: S[who].state, viewport: { width: W, height: 800 } });

    // 7. Manajer: filter divisi bawaan divisinya di papan dan Aktivitas; form task tanpa pilihan divisi.
    const mc = await ctxOf("manajer");
    const p = await mc.newPage();
    p.on("pageerror", (e) => errors.push(`${W} ${e}`));
    await p.goto(BASE + "/task");
    await p.waitForLoadState("networkidle");
    if (W < 1024) await p.getByRole("button", { name: /^Filter/ }).first().click().catch(() => {});
    const boardDiv = await p.locator("#filter-division").inputValue();
    expect(boardDiv === String(DIV), `${W} filter papan bawaan divisi sendiri`, boardDiv);
    let l = await layout(p);
    expect(!l.overflow && l.small.length === 0, `${W} tata letak papan`, JSON.stringify(l));

    await p.goto(BASE + "/aktivitas");
    await p.waitForLoadState("networkidle");
    expect((await p.locator("#aktivitas-divisi").inputValue()) === String(DIV), `${W} filter Aktivitas bawaan`, await p.locator("#aktivitas-divisi").inputValue());
    // Revisi 65 M3: di bawah 768 px Ekspor ada di menu "..." kepala halaman, divisi di lembar Filter.
    const ekspor = W < 768 ? p.getByRole("button", { name: "Menu Aktivitas" }) : p.getByRole("button", { name: /Ekspor/ }).first();
    expect(await ekspor.isVisible(), `${W} tombol ekspor Manajer`, "tidak tampil");
    if (outsider) {
      // Revisi 68: divisi lain bertanda perlu izin di filter; alur popupnya diuji di uji-r68-p2.
      const opt = await p.locator(`#aktivitas-divisi option[value="${outsider.division_id}"]`).textContent();
      expect(/\(perlu izin\)/.test(opt ?? ""), `${W} divisi lain perlu izin`, opt);
    }
    l = await layout(p);
    expect(!l.overflow && l.small.length === 0, `${W} tata letak Aktivitas`, JSON.stringify(l));

    await p.goto(BASE + "/task/baru");
    await p.getByText("PIC task (wajib)").waitFor({ timeout: 10000 });
    expect((await p.locator("#task-division").count()) === 0, `${W} Manajer tanpa pilihan divisi`, "tampil");
    expect(await p.getByText(/Divisi task: .+\. PIC dari divisi lain baru aktif/).isVisible(), `${W} keterangan divisi task`, "tidak tampil");
    l = await layout(p);
    expect(!l.overflow && l.small.length === 0, `${W} tata letak Buat task`, JSON.stringify(l));
    await mc.close();

    // 8. Admin: pilihan divisi wajib di form, tanda beda divisi di detail task lama.
    const dc = await ctxOf("admin");
    const pd = await dc.newPage();
    pd.on("pageerror", (e) => errors.push(`${W} ${e}`));
    await pd.goto(BASE + "/task/baru");
    await pd.locator("#task-division").waitFor({ timeout: 10000 });
    await pd.locator("#task-title").fill("Uji O2 tanpa divisi");
    await pd.locator("button[form=task-form]").click();
    expect(await pd.getByText("Pilih divisi task.").first().isVisible().catch(() => false), `${W} Admin wajib memilih divisi`, "galat tidak tampil");
    l = await layout(pd);
    expect(!l.overflow && l.small.length === 0, `${W} tata letak Buat task Admin`, JSON.stringify(l));
    if (legacy) {
      await pd.goto(BASE + `/task/${legacy.id}`);
      await pd.getByText("(beda divisi)").first().waitFor({ timeout: 10000 }).catch(() => {});
      expect(await pd.getByText("(beda divisi)").first().isVisible(), `${W} tanda beda divisi di detail`, legacy.id);
      const ratio = await contrastOf(pd.getByText("(beda divisi)").first());
      expect(ratio >= 4.5, `${W} kontras beda divisi`, `${ratio.toFixed(2)}:1`);
      if (W === 1280) console.log(`kontras beda divisi ${ratio.toFixed(2)}:1`);
    }
    await dc.close();
  }
  expect(errors.length === 0, "galat halaman", errors.join(" | "));
} finally {
  for (const f of fails) console.log("GAGAL", f);
  for (const id of created) {
    const t = (await A.admin.call("GET", `/tasks/${id}`)).body?.task;
    if (t) await A.admin.call("DELETE", `/tasks/${id}?version=${t.version}`);
  }
  if (labelID) await A.manajer.call("POST", `/labels/${labelID}/deactivate`);
  for (const a of Object.values(A)) await a.ctx.close();
  await browser.close();
}

console.log(`pemeriksaan: ${checks}, gagal: ${fails.length}, login sungguhan: ${realLogins}`);
process.exit(fails.length ? 1 : 0);
