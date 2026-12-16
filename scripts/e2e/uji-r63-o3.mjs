// Uji browser revisi 63 tahap O3 di 1280 dan 360 px: Timeline (launching, produksi, kehadiran) dan Important Notes
// per divisi. Filter divisi bawaan divisi sendiri, divisi lain hanya baca, can_edit per entri, kehadiran di divisi
// orangnya, urutan catatan per divisi, Admin wajib memilih divisi (revisi 73; dulu Direksi) untuk isian baru.
//
// Prasyarat di dev: DB sudah migrasi 000034, ada akun Staf, SPV, atau Manajer di divisi selain divisi manajer.uji.
// Kartu dan catatan uji (judul "Uji O3") dibuat lalu dihapus lagi.
//
// Cara menjalankan (dari scripts/e2e, sesi dari .auth seperti uji-r63-o2.mjs):
//   E2E_BASE=http://localhost:5175 node uji-r63-o3.mjs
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
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());
const month = today.slice(0, 7);

const S = {};
for (const r of ["direksi", "admin", "manajer", "staf"]) S[r] = await session(browser, BASE, r);
const A = {};
for (const r of Object.keys(S)) A[r] = await api(browser, BASE, S[r].state);
const events = [];
const notes = [];
const errors = [];

try {
  const me = {};
  for (const r of Object.keys(A)) me[r] = (await A[r].call("GET", "/auth/me")).body.user;
  const DIV = me.manajer.division_id;
  const peopleRes = (await A.manajer.call("GET", "/people")).body;
  const people = peopleRes.people ?? peopleRes;
  const outsider = people.find((p) => !p.is_service && p.division_id && p.division_id !== DIV);
  expect(!!outsider, "ada akun di divisi lain", "tidak ada; sebagian cek dilewati");
  const OTHER = outsider?.division_id;
  const ev = (title, extra = {}) => ({ category: "launching", title, description: "", start_date: today, end_date: "", user_id: 0, absence_type: "", ...extra });
  const list = async (who, q = "") => (await A[who].call("GET", `/timeline/events?month=${month}${q}`)).body;

  // 1. Launching: divisi pembuat, divisi lain hanya baca, Admin wajib memilih divisi.
  let r = await A.manajer.call("POST", "/timeline/events", ev("Uji O3 Manajer"));
  expect(r.status === 201, "Manajer membuat kartu divisinya", `${r.status} ${text(r)}`);
  const own = r.body?.id;
  if (own) events.push(own);
  r = await A.admin.call("POST", "/timeline/events", ev("Uji O3 Admin"));
  expect(r.status === 400 && /Pilih divisi kartu ini/.test(text(r)), "Admin tanpa divisi ditolak", `${r.status} ${text(r)}`);
  let other = null;
  if (OTHER) {
    r = await A.admin.call("POST", "/timeline/events", ev("Uji O3 Admin", { division_id: OTHER }));
    expect(r.status === 201, "Admin membuat kartu divisi lain", `${r.status} ${text(r)}`);
    other = r.body?.id;
    if (other) events.push(other);
    r = await A.manajer.call("PUT", `/timeline/events/${other}`, ev("Uji O3 diganti"));
    expect(r.status === 403 && /divisimu sendiri/.test(text(r)), "Manajer mengubah kartu divisi lain", `${r.status} ${text(r)}`);
    r = await A.manajer.call("POST", "/timeline/events", ev("Uji O3 lintas", { division_id: OTHER }));
    expect(r.status === 403, "Manajer membuat kartu di divisi lain", `${r.status} ${text(r)}`);
  }
  const lOwn = await list("manajer", `&division=${DIV}`);
  const mine = lOwn.events.find((e) => e.id === own);
  expect(lOwn.can_write && mine?.can_edit && mine?.division_id === DIV, "Manajer divisi sendiri", JSON.stringify({ can_write: lOwn.can_write, mine }));
  expect(!lOwn.events.some((e) => e.id === other), "filter divisi sendiri tanpa kartu divisi lain", "kartu divisi lain ikut");
  if (OTHER) {
    // Revisi 68: Timeline divisi lain tertutup sampai ada izin.
    const rOther = await A.manajer.call("GET", `/timeline/events?month=${month}&division=${OTHER}`);
    expect(rOther.status === 403 && rOther.body?.error?.code === "no_access", "Manajer membuka Timeline divisi lain", `${rOther.status} ${text(rOther)}`);
    const lAll = await list("admin");
    expect(!lAll.can_write && lAll.events.find((e) => e.id === other)?.can_edit === true, "Admin semua divisi: can_write false, can_edit per kartu", JSON.stringify({ can_write: lAll.can_write }));
  }
  // Revisi 73: Admin mengubah kartu semua divisi (yang hanya baca kini akun layanan, diuji di test Go).
  const lAdmin = await list("admin");
  expect(lAdmin.events.every((e) => e.can_edit), "Admin mengubah semua kartu", JSON.stringify({ can_write: lAdmin.can_write }));

  // 2. Kehadiran di divisi orangnya.
  const sakit = (id) => ({ ...ev(""), category: "kehadiran", title: "", user_id: id, absence_type: "sakit", description: "Uji O3" });
  r = await A.manajer.call("POST", "/timeline/events", sakit(me.staf.id));
  expect(r.status === 201, "Manajer mengisi kehadiran anggotanya", `${r.status} ${text(r)}`);
  if (r.body?.id) events.push(r.body.id);
  if (outsider) {
    r = await A.manajer.call("POST", "/timeline/events", sakit(outsider.id));
    expect(r.status === 403, "Manajer mengisi kehadiran divisi lain", `${r.status} ${text(r)}`);
  }
  r = await A.manajer.call("POST", "/timeline/events", sakit(me.admin.id));
  expect(r.status === 400 && /punya divisi/.test(text(r)), "kehadiran akun tanpa divisi", `${r.status} ${text(r)}`);

  // 3. Important Notes per divisi.
  r = await A.manajer.call("POST", "/timeline/notes", { title: "Uji O3 catatan", body: "" });
  expect(r.status === 201 && r.body?.note.division_id === DIV, "Manajer menambah catatan divisinya", `${r.status} ${text(r)}`);
  if (r.body?.note) notes.push(r.body.note.id);
  let otherNote = null;
  if (OTHER) {
    r = await A.admin.call("POST", "/timeline/notes", { title: "Uji O3 catatan lain", body: "", division_id: OTHER });
    expect(r.status === 201, "Admin menambah catatan divisi lain", `${r.status} ${text(r)}`);
    otherNote = r.body?.note?.id;
    if (otherNote) notes.push(otherNote);
    r = await A.manajer.call("DELETE", `/timeline/notes/${otherNote}`);
    expect(r.status === 403, "Manajer menghapus catatan divisi lain", `${r.status} ${text(r)}`);
  }
  const nOwn = (await A.manajer.call("GET", `/timeline/notes?division=${DIV}`)).body;
  expect(nOwn.can_write && nOwn.can_reorder && nOwn.notes.every((n) => n.division_id === DIV), "catatan divisi sendiri", JSON.stringify({ can_write: nOwn.can_write, can_reorder: nOwn.can_reorder }));
  r = await A.manajer.call("PUT", "/timeline/notes/order", { ids: nOwn.notes.map((n) => n.id).reverse(), division_id: DIV });
  expect(r.status === 204, "urutkan catatan divisi sendiri", `${r.status} ${text(r)}`);
  r = await A.manajer.call("PUT", "/timeline/notes/order", { ids: nOwn.notes.map((n) => n.id) });
  expect(r.status === 204, "kembalikan urutan", `${r.status}`);
  // Revisi 68: tanpa filter Manajer mendapat catatan divisinya sendiri; divisi lain tertutup.
  const nAll = (await A.manajer.call("GET", "/timeline/notes")).body;
  expect(nAll.notes.every((n) => n.division_id === DIV), "catatan tanpa filter = divisi sendiri", JSON.stringify(nAll.notes.map((n) => n.division_id)));
  if (OTHER) {
    r = await A.manajer.call("GET", `/timeline/notes?division=${OTHER}`);
    expect(r.status === 403 && r.body?.error?.code === "no_access", "catatan divisi lain tertutup", `${r.status} ${text(r)}`);
  }

  for (const W of [1280, 360]) {
    const ctxOf = async (who) => browser.newContext({ storageState: S[who].state, viewport: { width: W, height: 800 } });
    const ready = async (p) => {
      await p.waitForLoadState("networkidle");
      await p.getByText("Memuat jadwal...").waitFor({ state: "detached" }).catch(() => {});
      await p.getByText("Memuat catatan...").waitFor({ state: "detached" }).catch(() => {});
    };

    // Revisi 65 M3: di bawah 768 px divisi ada di lembar Filter, jadi lembarnya dibuka dulu lalu ditutup.
    const pilihDivisi = async (pg, w, v) => {
      if (w < 768) await pg.getByRole("button", { name: /^Filter/ }).click();
      await pg.locator("#timeline-divisi").selectOption(v);
      if (w < 768) await pg.keyboard.press("Escape");
    };

    // 4. Manajer: bawaan divisinya dengan tombol tulis; divisi lain tanpa tombol tulis.
    const mc = await ctxOf("manajer");
    const p = await mc.newPage();
    p.on("pageerror", (e) => errors.push(`${W} ${e}`));
    await p.goto(BASE + "/timeline");
    await ready(p);
    expect((await p.locator("#timeline-divisi").inputValue()) === String(DIV), `${W} filter Timeline bawaan divisi sendiri`, await p.locator("#timeline-divisi").inputValue());
    expect(await p.getByRole("button", { name: "Buat kartu" }).isVisible(), `${W} Buat kartu Manajer`, "tidak tampil");
    expect((await p.getByLabel("Judul catatan baru").count()) === 1, `${W} form catatan Manajer`, "tidak tampil");
    let l = await layout(p);
    expect(!l.overflow && l.small.length === 0, `${W} tata letak Timeline`, JSON.stringify(l));

    // Kehadiran: pilihan nama hanya anggota divisi ini.
    await p.getByRole("button", { name: "Buat kartu" }).click();
    const dlg = p.locator("dialog[open]");
    await dlg.waitFor();
    await dlg.locator("label", { hasText: "Kehadiran" }).first().click();
    await dlg.locator("option", { hasText: me.staf.name }).first().waitFor({ state: "attached", timeout: 8000 }).catch(() => {});
    const names = await dlg.getByLabel("Nama (wajib)").locator("option").allTextContents();
    expect(names.includes(me.staf.name) && (!outsider || !names.includes(outsider.name)), `${W} pilihan kehadiran hanya divisi ini`, names.join(", "));
    await p.keyboard.press("Escape");

    if (OTHER) {
      // Revisi 68: divisi lain bertanda perlu izin dan tidak ada pilihan Semua divisi; alur popupnya di uji-r68-p2.
      const opt = await p.locator(`#timeline-divisi option[value="${OTHER}"]`).textContent();
      expect(/\(perlu izin\)/.test(opt ?? ""), `${W} divisi lain perlu izin`, opt);
      expect((await p.locator('#timeline-divisi option[value="semua"]').count()) === 0, `${W} tanpa Semua divisi`, "tampil");
    }
    await mc.close();

    // 5. Admin: semua divisi bawaan, petunjuk memilih divisi, lalu Buat kartu setelah memilih.
    const dc = await ctxOf("admin");
    const pd = await dc.newPage();
    pd.on("pageerror", (e) => errors.push(`${W} ${e}`));
    await pd.goto(BASE + "/timeline");
    await ready(pd);
    const hint = pd.getByText("Pilih satu divisi di filter untuk membuat kartu.");
    expect(await hint.isVisible(), `${W} petunjuk Admin`, "tidak tampil");
    const ratio = await contrastOf(hint);
    expect(ratio >= 4.5, `${W} kontras petunjuk`, `${ratio.toFixed(2)}:1`);
    if (W === 1280) console.log(`kontras petunjuk ${ratio.toFixed(2)}:1`);
    expect((await pd.getByRole("button", { name: "Buat kartu" }).count()) === 0, `${W} Admin semua divisi tanpa Buat kartu`, "tampil");
    await pilihDivisi(pd, W, String(DIV));
    await ready(pd);
    expect(await pd.getByRole("button", { name: "Buat kartu" }).isVisible(), `${W} Admin setelah memilih divisi`, "Buat kartu tidak tampil");
    l = await layout(pd);
    expect(!l.overflow && l.small.length === 0, `${W} tata letak Admin`, JSON.stringify(l));
    await dc.close();
  }
  expect(errors.length === 0, "galat halaman", errors.join(" | "));
} finally {
  for (const f of fails) console.log("GAGAL", f);
  for (const id of events) await A.admin.call("DELETE", `/timeline/events/${id}`);
  for (const id of notes) await A.admin.call("DELETE", `/timeline/notes/${id}`);
  for (const a of Object.values(A)) await a.ctx.close();
  await browser.close();
}

console.log(`pemeriksaan: ${checks}, gagal: ${fails.length}, login sungguhan: ${realLogins}`);
process.exit(fails.length ? 1 : 0);
