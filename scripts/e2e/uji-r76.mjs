// Uji revisi 76 (docs/sprint.md revisi 76).
// A. Hasil sub task banyak tautan, pola sama dengan Deliverable revisi 72:
//    - Manajer desktop 1280: galat kosong, bukan http(s), dan duplikat di dekat isian; tambah lewat Enter dan tombol,
//      isian kosong lagi dan fokus tetap di isian yang sama (muat ulang diam, elemen tidak dipasang ulang); hapus,
//      Urungkan; kolom lama berisi tautan pertama; riwayat mencatat tambah dan hapus; pencarian papan lewat tautan kedua.
//    - Staf PIC sub task di ponsel 360: tambah dan hapus, tanpa gulir horizontal, tombol 44 px.
//    - Direksi: daftar tampil tanpa isian; API menolak tambah.
// D. Whiteboard, desktop 1280 dan ponsel 360 (sentuh):
//    - Kartu Catatan dalam mode edit teks kaya diseret dari tepinya: kartu pindah, mode edit dan isi tetap, ketikan
//      sesudahnya masuk; seret di area teks memilih tulisan tanpa memindah kartu; kursor move di tepi dan text di teks;
//      kartu Judul dan Checklist juga bisa diseret saat diedit; seret sentuh pada kartu yang diedit memindahkannya.
//    - Klik dua kali area kosong membuat teks bebas tanpa latar dan bingkai; ditinggal kosong tidak tersimpan dan tidak
//      masuk Tempat sampah; berisi tersimpan, bisa diurungkan; dobel ketuk di ponsel membuat teks bebas.
//    - Bilah format menempel di atas atau bawah kartu yang diedit, tidak beririsan, tetap di dalam layar, dan ikut
//      bergeser saat kanvas digeser; di ponsel menempel di atas keyboard (tepi bawah layar).
//    - Seret halus (posisi selama seret tidak dipaksa ke grid) dan bayangan angkat; tanpa transisi saat reduced motion.
//    - D9 yang disetujui: panduan sejajar menarik tepi kiri ke tepi kartu lain dan tersimpan sejajar; panduan jarak
//      menampilkan jarak ke tetangga tanpa menarik; titik latar 48 px dan hilang di bawah zoom 50%. Tombol lipat mind
//      map yang hanya tampil saat terpilih diuji di uji-r57c.
// Data: task uji "E2E r76" milik Manajer dev dan papan uji "E2E r76" di papan divisi Staf, dihapus lagi di akhir.
// Cara menjalankan (dari scripts/e2e): E2E_BASE=http://localhost:5178 node uji-r76.mjs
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
const errors = [];
const watch = (p, tag) => {
  p.on("pageerror", (e) => errors.push(`${tag} ${e}`));
  p.on("console", (m) => m.type() === "error" && !/status of 4\d\d/.test(m.text()) && errors.push(`${tag} console: ${m.text()}`));
};
const M = await session(browser, BASE, "manajer");
const St = await session(browser, BASE, "staf");
const Dr = await session(browser, BASE, "direksi");
const mApi = await api(browser, BASE, M.state);
const sApi = await api(browser, BASE, St.state);
const dApi = await api(browser, BASE, Dr.state);
let id = null;
let holder = null;

const taskOf = async () => (await mApi.call("GET", `/tasks/${id}`)).body?.task;
const box = (l) => l.boundingBox();
const overlap = (a, b) => !!a && !!b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

try {
  // ---------------------------------------------------------------------------------------------------------------
  // A. Hasil sub task banyak tautan
  const create = await mApi.call("POST", "/tasks", { title: "E2E r76 hasil sub task", urgency: "low", pic_ids: [St.user.id] });
  id = create.body?.id;
  if (!id) throw new Error(`task uji tidak terbuat: ${create.status}`);
  const sub = await mApi.call("POST", `/tasks/${id}/subtasks`, { title: "Desain poster", pic_id: St.user.id });
  expect(sub.status === 201, "data", `sub task: ${sub.status}`);
  const sid = (await taskOf()).subtasks[0].id;
  const inputSel = `#sub-result-${sid}`;
  const galat = (p) => p.locator(`${inputSel}-galat`);
  const links = (p) => p.locator(`#sub-detail-${sid}`).getByRole("list", { name: "Tautan hasil" }).getByRole("link");

  async function openTask(state, width, tag) {
    const ctx = await browser.newContext({ storageState: state, viewport: { width, height: 800 } });
    const p = await ctx.newPage();
    watch(p, tag);
    await p.goto(`${BASE}/task/${id}`);
    await p.getByRole("heading", { name: "Deliverable", exact: true }).waitFor();
    await p.getByRole("button", { name: "Detail", exact: true }).first().click();
    return { ctx, p };
  }
  async function add(p, url, how = "enter") {
    const input = p.locator(inputSel);
    await input.fill(url);
    const before = await links(p).count();
    if (how === "enter") await input.press("Enter");
    else await p.locator(`#sub-detail-${sid}`).getByRole("button", { name: "Tambah tautan" }).click();
    await p.waitForFunction(
      ([sel, n, sidv]) =>
        document.querySelectorAll(`#sub-detail-${sidv} [aria-label="Tautan hasil"] a`).length !== n || document.querySelector(`${sel}-galat`),
      [inputSel, before, sid],
    );
  }

  {
    const tag = "manajer 1280";
    const { ctx, p } = await openTask(M.state, 1280, tag);
    const input = p.locator(inputSel);
    await input.waitFor();
    // Penanda di elemen isian: hilang bila isian dipasang ulang (muat ulang dengan skeleton).
    await input.evaluate((el) => (el.dataset.ujiR76 = "1"));
    await input.press("Enter");
    expect((await galat(p).textContent())?.includes("Isi tautan hasil dulu"), tag, "galat isian kosong");
    await input.fill("ftp://contoh.test/x");
    await input.press("Enter");
    expect((await galat(p).textContent())?.includes("http:// atau https://"), tag, "galat bukan http(s)");
    await add(p, "https://contoh.test/r76-hasil-satu");
    await add(p, "https://contoh.test/r76-hasil-dua", "button");
    expect((await links(p).count()) === 2, tag, `jumlah tautan ${await links(p).count()}`);
    expect((await input.inputValue()) === "", tag, "isian tidak kosong sesudah tambah");
    const kept = await p.evaluate((sel) => {
      const el = document.querySelector(sel);
      return { same: el?.dataset.ujiR76 === "1", focus: document.activeElement === el };
    }, inputSel);
    expect(kept.same, tag, "isian dipasang ulang (muat ulang tidak diam)");
    expect(kept.focus, tag, "fokus tidak di isian sesudah Tambah tautan");
    await add(p, "https://contoh.test/r76-hasil-satu");
    expect((await galat(p).textContent())?.includes("sudah ada"), tag, `galat duplikat: ${await galat(p).textContent()}`);

    const t = await taskOf();
    const st = t.subtasks.find((s) => s.id === sid);
    expect(st.result_links.length === 2 && st.deliverable_url === "https://contoh.test/r76-hasil-satu", tag, `data server ${JSON.stringify(st.result_links)} ${st.deliverable_url}`);

    await p.getByRole("button", { name: "Hapus tautan https://contoh.test/r76-hasil-satu" }).click();
    await p.getByText("Tautan dihapus.").waitFor();
    expect((await links(p).count()) === 1, tag, "hapus tidak mengurangi daftar");
    expect(await p.evaluate((sel) => document.activeElement === document.querySelector(sel), inputSel), tag, "fokus tidak pindah ke isian sesudah hapus");
    const after = (await taskOf()).subtasks.find((s) => s.id === sid);
    expect(after.deliverable_url === "https://contoh.test/r76-hasil-dua", tag, `kolom lama sesudah hapus ${after.deliverable_url}`);
    await p.getByRole("button", { name: "Urungkan" }).click();
    await p.waitForFunction((sidv) => document.querySelectorAll(`#sub-detail-${sidv} [aria-label="Tautan hasil"] a`).length === 2, sid);
    expect((await links(p).count()) === 2, tag, "Urungkan tidak mengembalikan tautan");
    const rel = await links(p).first().getAttribute("rel");
    expect(rel?.includes("noopener") && rel.includes("noreferrer"), tag, `rel tautan ${rel}`);

    const acts = (await taskOf()).history.map((h) => h.action);
    expect(acts.filter((a) => a === "subtask_result_link_added").length === 3, tag, `audit tambah ${acts.join(",")}`);
    expect(acts.filter((a) => a === "subtask_result_link_removed").length === 1, tag, "audit hapus");
    const r = await mApi.call("GET", `/board?q=${encodeURIComponent("r76-hasil-dua")}`);
    expect(r.status === 200 && JSON.stringify(r.body).includes(id), tag, "pencarian papan tidak menemukan task lewat tautan hasil sub task");
    const l = await layout(p);
    expect(!l.overflow && l.small.length === 0, tag, `tata letak ${JSON.stringify(l)}`);
    await ctx.close();
  }

  {
    const tag = "staf 360";
    const { ctx, p } = await openTask(St.state, 360, tag);
    const url = "https://contoh.test/r76-ponsel/" + "segmen-panjang-".repeat(8);
    await add(p, url);
    expect((await links(p).allTextContents()).some((s) => s.trim() === url), tag, "PIC sub task menambah tautan");
    const l = await layout(p);
    expect(!l.overflow && l.small.length === 0, tag, `tata letak ${JSON.stringify(l)}`);
    const del = await p.getByRole("button", { name: `Hapus tautan ${url}` }).boundingBox();
    expect(!!del && del.width >= 44 && del.height >= 44 && del.x + del.width <= 360, tag, `tombol hapus ${JSON.stringify(del)}`);
    await p.getByRole("button", { name: `Hapus tautan ${url}` }).click();
    await p.getByText("Tautan dihapus.").waitFor();
    await ctx.close();
  }

  {
    const tag = "direksi";
    const { ctx, p } = await openTask(Dr.state, 360, tag);
    await links(p).first().waitFor();
    expect((await links(p).count()) === 2, tag, "daftar tidak tampil");
    expect((await p.locator(inputSel).count()) === 0, tag, "isian tampil untuk Direksi");
    expect((await p.getByRole("button", { name: /^Hapus tautan/ }).count()) === 0, tag, "tombol hapus tampil untuk Direksi");
    const r = await dApi.call("POST", `/tasks/${id}/subtasks/${sid}/result-links`, { url: "https://contoh.test/r76-direksi" });
    expect(r.status === 403, tag, `API tambah Direksi ${r.status}`);
    await ctx.close();
  }

  // ---------------------------------------------------------------------------------------------------------------
  // D. Whiteboard
  holder = (await sApi.call("POST", `/whiteboard/boards/${await wbHome(sApi.call)}/cards`, { kind: "board", title: `E2E r76 ${Date.now()}`, x: 9900, y: 9400, w: 200, h: 120 })).body.card;
  const board = holder.ref.id;
  const addCard = async (body) => (await sApi.call("POST", `/whiteboard/boards/${board}/cards`, body)).body.card;
  const doc = (text) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
  const cardsNow = async () => (await sApi.call("GET", `/whiteboard/boards/${board}`)).body.board.cards;
  const saved = (p) =>
    p.waitForFunction(() => document.querySelector("[data-testid=wb-save]")?.textContent?.trim() === "Tersimpan", null, { timeout: 15000 }).catch(() => {});
  const note = await addCard({ kind: "note", x: 0, y: 0, w: 260, h: 140, content: { doc: doc("Catatan seret uji") } });
  const heading = await addCard({ kind: "heading", x: 420, y: 0, w: 260, h: 64, content: { text: "Judul seret uji", level: 1 } });
  const list = await addCard({ kind: "checklist", x: 0, y: 320, w: 280, h: 140, content: { title: "Checklist seret uji", items: [{ id: crypto.randomUUID(), text: "Butir", done: false }] } });

  async function openBoard(width, height, opts = {}) {
    const ctx = await browser.newContext({ storageState: St.state, viewport: { width, height }, ...opts });
    const p = await ctx.newPage();
    watch(p, `wb ${width}`);
    await p.goto(`${BASE}/whiteboard/${board}`);
    await saved(p);
    await p.locator(`[data-card="${note.id}"]`).waitFor();
    // Zoom 100 persen supaya jarak seret di layar sama dengan jarak di papan.
    await p.getByRole("button", { name: "Pas ke layar" }).click();
    await p.waitForTimeout(300);
    return { ctx, p };
  }
  const cardBox = (p, cid) => box(p.locator(`[data-card="${cid}"]`));
  const zoomOf = (p) => p.evaluate(() => {
    const m = getComputedStyle(document.querySelector(".wb-world")).transform.match(/matrix\(([^,]+)/);
    return m ? parseFloat(m[1]) : 1;
  });

  {
    const where = "wb 1280";
    const { ctx, p } = await openBoard(1280, 800);
    const card = p.locator(`[data-card="${note.id}"]`);
    let cb = await box(card);
    await p.mouse.dblclick(cb.x + cb.width / 2, cb.y + 30);
    const editor = card.locator("[role=textbox][aria-label='Isi catatan']");
    await editor.waitFor({ timeout: 8000 });
    await p.keyboard.press("Control+End");
    await p.keyboard.type(" plus ketikan");
    // Bilah format menempel di kartu, tidak beririsan, di dalam layar.
    const bar = p.getByTestId("wb-formatbar");
    await bar.waitFor();
    await p.waitForTimeout(150);
    let bb = await box(bar);
    cb = await box(card);
    const gap = Math.min(Math.abs(cb.y - (bb.y + bb.height)), Math.abs(bb.y - (cb.y + cb.height)));
    expect(!overlap(bb, cb) && gap <= 12, where, `bilah format tidak menempel di kartu ${JSON.stringify({ bb, cb })}`);
    expect(bb.x >= 0 && bb.y >= 0 && bb.x + bb.width <= 1280 && bb.y + bb.height <= 800, where, "bilah format keluar layar");

    // Kursor: move di tepi kartu, text di area teks.
    const cursors = await card.evaluate((el) => ({ edge: getComputedStyle(el).cursor, text: getComputedStyle(el.querySelector("[contenteditable=true]")).cursor }));
    expect(cursors.edge === "move" && cursors.text === "text", where, `kursor ${JSON.stringify(cursors)}`);

    // Seret di area teks memilih tulisan, kartu diam.
    const eb = await box(editor);
    await p.mouse.move(eb.x + 4, eb.y + 8);
    await p.mouse.down();
    await p.mouse.move(eb.x + 80, eb.y + 8, { steps: 6 });
    await p.mouse.up();
    const sel = await p.evaluate(() => String(window.getSelection()));
    const still = await box(card);
    expect(sel.length > 0 && Math.abs(still.x - cb.x) < 1, where, `seret di teks: pilihan "${sel}", kartu geser ${still.x - cb.x}`);
    // Kursor kembali ke akhir teks: pilihan yang tersisa akan diganti ketikan berikutnya (perilaku editor biasa).
    await p.keyboard.press("Control+End");

    // Seret dari tepi (padding atas) saat mode edit: kartu pindah, mode edit dan isi tetap, bayangan angkat terlihat.
    const z = await zoomOf(p);
    await p.mouse.move(cb.x + cb.width / 2, cb.y + 4);
    await p.mouse.down();
    await p.mouse.move(cb.x + cb.width / 2 + 70, cb.y + 4 + 45, { steps: 8 });
    const lifted = await card.evaluate((el) => el.classList.contains("wb-card-lifted"));
    const mid = await box(card);
    const off = (mid.x - cb.x) / z;
    expect(lifted, where, "kartu yang diseret tidak diberi bayangan angkat");
    // Seret halus: offset selama seret mengikuti penunjuk, tidak dipaksa ke kelipatan grid 8.
    expect(Math.abs(off - 70 / z) < 2, where, `offset selama seret ${off}, penunjuk ${70 / z}`);
    // Bilah format ikut bergerak bersama kartu.
    await p.waitForTimeout(100);
    const bb2 = await box(bar);
    expect(Math.abs(bb2.y - bb.y - (mid.y - cb.y)) < 4, where, `bilah format tidak ikut kartu ${bb.y} ke ${bb2.y}, kartu ${cb.y} ke ${mid.y}`);
    await p.mouse.up();
    await saved(p);
    expect(await editor.isVisible(), where, "mode edit tertutup sesudah seret");
    await p.keyboard.type(" sesudah");
    await saved(p);
    await p.keyboard.press("Escape");
    await saved(p);
    const n = (await cardsNow()).find((c) => c.id === note.id);
    const text = JSON.stringify(n.content);
    expect(n.x > 40 && n.y > 20, where, `posisi tersimpan ${n.x},${n.y}`);
    expect(n.x % 8 === 0 && n.y % 8 === 0, where, `posisi tersimpan tidak di grid ${n.x},${n.y}`);
    expect(text.includes("plus ketikan") && text.includes("sesudah"), where, `isi hilang: ${text}`);

    // Kartu Judul dan Checklist: seret dari tepi saat mode edit.
    for (const [cid, label] of [[heading.id, "Judul"], [list.id, "Checklist"]]) {
      const c = p.locator(`[data-card="${cid}"]`);
      const b0 = await box(c);
      await p.mouse.dblclick(b0.x + b0.width / 2, b0.y + b0.height / 2);
      await p.waitForFunction((id) => !!document.querySelector(`[data-card="${id}"] [contenteditable=true], [data-card="${id}"] input`), cid, { timeout: 8000 });
      await p.mouse.move(b0.x + 3, b0.y + b0.height / 2);
      await p.mouse.down();
      await p.mouse.move(b0.x + 3 + 60, b0.y + b0.height / 2 + 40, { steps: 8 });
      await p.mouse.up();
      const b1 = await box(c);
      expect(b1.x - b0.x > 30 && b1.y - b0.y > 20, `${where} ${label}`, `kartu tidak pindah saat diedit ${JSON.stringify([b0, b1])}`);
      await p.keyboard.press("Escape");
      await saved(p);
    }

    // Teks bebas: klik dua kali area kosong, ditinggal kosong tidak tersimpan dan tidak masuk Tempat sampah.
    const trash0 = JSON.stringify((await sApi.call("GET", "/whiteboard/trash")).body);
    const count0 = (await cardsNow()).length;
    const canvas = await box(p.locator(".wb-canvas"));
    const empty = { x: canvas.x + canvas.width - 220, y: canvas.y + canvas.height - 140 };
    await p.mouse.dblclick(empty.x, empty.y);
    await p.locator("[role=textbox][aria-label='Isi catatan']").waitFor({ timeout: 8000 });
    await p.keyboard.press("Escape");
    await p.waitForTimeout(600);
    expect((await cardsNow()).length === count0, where, "teks bebas kosong tersimpan");
    expect(JSON.stringify((await sApi.call("GET", "/whiteboard/trash")).body) === trash0, where, "teks bebas kosong masuk Tempat sampah");
    expect((await p.locator("[role=textbox][aria-label='Isi catatan']").count()) === 0, where, "editor teks bebas kosong masih ada");

    // Berisi: tersimpan sebagai Catatan tanpa latar, bingkai, dan bayangan.
    await p.mouse.dblclick(empty.x, empty.y);
    await p.locator("[role=textbox][aria-label='Isi catatan']").waitFor({ timeout: 8000 });
    await p.keyboard.type("Teks bebas uji");
    await p.keyboard.press("Escape");
    await saved(p);
    const free = (await cardsNow()).find((c) => JSON.stringify(c.content).includes("Teks bebas uji"));
    expect(!!free && free.kind === "note" && free.style?.bg === "transparan" && free.style?.border === "tanpa", where, `teks bebas ${JSON.stringify(free?.style)}`);
    if (free) {
      const look = await p.locator(`[data-card="${free.id}"]`).evaluate((el) => {
        const s = getComputedStyle(el);
        return { bg: s.backgroundColor, border: s.borderTopWidth, shadow: s.boxShadow };
      });
      expect(/rgba\(0, 0, 0, 0\)|transparent/.test(look.bg) && look.border === "0px", where, `tampilan teks bebas ${JSON.stringify(look)}`);
      // Urungkan menghapus teks bebas yang baru dibuat.
      await p.locator(".wb-canvas").click({ position: { x: 20, y: canvas.height - 20 } });
      await p.keyboard.press("Control+z");
      await saved(p);
      expect(!(await cardsNow()).some((c) => c.id === free.id), where, "Urungkan tidak menghapus teks bebas");
    }

    // Klik dua kali di atas kartu tetap membuka editornya, bukan teks bebas. Urungkan tadi menggeser tampilan ke letak
    // teks bebas, jadi pas ke layar dulu.
    await p.getByRole("button", { name: "Pas ke layar" }).click();
    await p.waitForTimeout(300);
    const before = (await cardsNow()).length;
    const nb = await cardBox(p, note.id);
    await p.mouse.dblclick(nb.x + nb.width / 2, nb.y + nb.height / 2);
    await p.locator(`[data-card="${note.id}"] [role=textbox]`).waitFor({ timeout: 8000 });
    await p.keyboard.press("Escape");
    await saved(p);
    expect((await cardsNow()).length === before, where, "klik dua kali di kartu membuat kartu baru");
    const l = await layout(p);
    expect(!l.overflow, where, "gulir horizontal");
    await ctx.close();
  }

  // D9: panduan sejajar dan jarak, titik latar.
  {
    const where = "wb 1280 D9";
    const { ctx, p } = await openBoard(1280, 800);
    const z = await zoomOf(p);
    const cs = await cardsNow();
    const n = cs.find((c) => c.id === note.id);
    const h = cs.find((c) => c.id === heading.id);
    // Judul diseret ke bawah Catatan: tepi kiri 3 px (dunia) dari tepi kiri Catatan, jarak 40 px di bawahnya.
    const target = { x: n.x + 3, y: n.y + n.h + 40 };
    const hb = await cardBox(p, heading.id);
    const sx = hb.x + hb.width / 2;
    const sy = hb.y + hb.height / 2;
    await p.mouse.move(sx, sy);
    await p.mouse.down();
    await p.mouse.move(sx + (target.x - h.x) * z, sy + (target.y - h.y) * z, { steps: 10 });
    await p.waitForTimeout(100);
    const lines = await p.getByTestId("wb-guide-line").count();
    const gaps = await p.getByTestId("wb-guide-gap").allTextContents();
    expect(lines >= 1, where, "garis panduan sejajar tidak tampil");
    expect(gaps.some((t) => /^\d+ px$/.test(t.trim())), where, `label jarak ${JSON.stringify(gaps)}`);
    const live = await cardBox(p, heading.id);
    const nb = await cardBox(p, note.id);
    expect(Math.abs(live.x - nb.x) < 1, where, `tidak ditarik sejajar selama seret ${live.x} vs ${nb.x}`);
    await p.mouse.up();
    await saved(p);
    expect((await p.getByTestId("wb-guide-line").count()) === 0 && (await p.getByTestId("wb-guide-gap").count()) === 0, where, "panduan tertinggal sesudah dilepas");
    const h2 = (await cardsNow()).find((c) => c.id === heading.id);
    expect(h2.x === n.x, where, `tersimpan tidak sejajar ${h2.x} vs ${n.x}`);
    // Panduan jarak tidak menarik: y mengikuti grid biasa, bukan dipaksa ke jarak tertentu.
    expect(h2.y % 8 === 0 && Math.abs(h2.y - target.y) <= 8, where, `y tersimpan ${h2.y}, tujuan ${target.y}`);
    // Titik latar 48 px pada zoom sekarang, hilang di bawah 50%.
    // Revisi 80 O3: titik grid lapisan sendiri di dalam kanvas.
    const grid = await p.locator(".wb-canvas").evaluate((el) => {
      const g = el.querySelector(":scope > .wb-grid");
      return { on: !!g, size: g?.style.backgroundSize ?? "" };
    });
    expect(grid.on && Math.abs(parseFloat(grid.size) - 48 * z) < 0.5, where, `grid ${JSON.stringify(grid)} zoom ${z}`);
    for (let i = 0; i < 8 && (await zoomOf(p)) >= 0.5; i++) await p.getByRole("button", { name: "Perkecil" }).click();
    const small = await p.locator(".wb-canvas").evaluate((el) => !!el.querySelector(":scope > .wb-grid"));
    expect(!small && (await zoomOf(p)) < 0.5, where, "titik latar masih tampil di bawah zoom 50%");
    await ctx.close();
  }

  // Reduced motion: bayangan angkat tanpa transisi.
  {
    const where = "wb reduced motion";
    const { ctx, p } = await openBoard(1280, 800, { reducedMotion: "reduce" });
    const card = p.locator(`[data-card="${heading.id}"]`);
    const b = await box(card);
    await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await p.mouse.down();
    await p.mouse.move(b.x + b.width / 2 + 30, b.y + b.height / 2 + 30, { steps: 4 });
    const dur = await card.evaluate((el) => getComputedStyle(el).transitionDuration);
    // Aturan reduced motion global (style.css) memaksa 0,01 ms, setara tanpa transisi.
    expect(dur.split(",").every((d) => parseFloat(d) <= 0.00001), where, `transisi ${dur}`);
    await p.mouse.up();
    await saved(p);
    await ctx.close();
  }

  // Ponsel 360 (sentuh): seret kartu yang diedit, dobel ketuk area kosong, bilah format di atas keyboard.
  {
    const where = "wb 360 sentuh";
    const { ctx, p } = await openBoard(360, 740, { hasTouch: true, isMobile: true });
    const card = p.locator(`[data-card="${note.id}"]`);
    const touch = (type, x, y) =>
      p.evaluate(
        ([t, cx, cy]) => {
          const target = document.elementFromPoint(cx, cy);
          const init = { bubbles: true, cancelable: true, pointerId: 7, pointerType: "touch", isPrimary: true, clientX: cx, clientY: cy, button: 0, buttons: t === "pointerup" ? 0 : 1 };
          (t === "pointerdown" ? target : window).dispatchEvent(new PointerEvent(t, init));
        },
        [type, x, y],
      );
    // Di ponsel dobel ketuk Catatan pada zoom di bawah 100% membuka lembar baca, jadi kembali ke 100% dulu.
    await p.getByRole("button", { name: /^Zoom \d+%$/ }).click();
    await p.getByRole("menuitem", { name: "Kembali ke 100%" }).click();
    await p.waitForTimeout(300);
    let cb = await box(card);
    // Pilih lalu dobel ketuk membuka editor.
    for (let i = 0; i < 3; i++) {
      await touch("pointerdown", cb.x + cb.width / 2, cb.y + 30);
      await touch("pointerup", cb.x + cb.width / 2, cb.y + 30);
      await p.waitForTimeout(80);
    }
    await card.locator("[role=textbox]").waitFor({ timeout: 8000 });
    const bar = await box(p.getByTestId("wb-formatbar"));
    expect(!!bar && bar.y + bar.height >= 740 - 2 && bar.width >= 340, where, `bilah format tidak menempel di tepi bawah ${JSON.stringify(bar)}`);
    cb = await box(card);
    await touch("pointerdown", cb.x + 3, cb.y + cb.height / 2);
    for (let i = 1; i <= 6; i++) await touch("pointermove", cb.x + 3 + i * 10, cb.y + cb.height / 2 + i * 5);
    await touch("pointerup", cb.x + 63, cb.y + cb.height / 2 + 30);
    await saved(p);
    const cb2 = await box(card);
    expect(cb2.x - cb.x > 20 && (await card.locator("[role=textbox]").count()) === 1, where, `seret sentuh saat edit ${JSON.stringify([cb, cb2])}`);
    await p.keyboard.press("Escape");
    await saved(p);

    // Dobel ketuk area kosong: teks bebas.
    const canvas = await box(p.locator(".wb-canvas"));
    const ex = canvas.x + canvas.width - 60;
    const ey = canvas.y + canvas.height - 120;
    for (let i = 0; i < 2; i++) {
      await touch("pointerdown", ex, ey);
      await touch("pointerup", ex, ey);
      await p.waitForTimeout(60);
    }
    await p.locator("[role=textbox][aria-label='Isi catatan']").waitFor({ timeout: 8000 });
    const free = await p.locator(".wb-card-editing").evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(/rgba\(0, 0, 0, 0\)|transparent/.test(free), where, `teks bebas ponsel berlatar ${free}`);
    await p.keyboard.press("Escape");
    const l = await layout(p);
    expect(!l.overflow, where, "gulir horizontal");
    await ctx.close();
  }
} catch (e) {
  fails.push(`galat: ${e.stack ?? e}`);
} finally {
  if (id) {
    const d = await mApi.call("GET", `/tasks/${id}`);
    await mApi.call("DELETE", `/tasks/${id}?version=${d.body?.task?.version}`);
  }
  if (holder) await sApi.call("POST", `/whiteboard/boards/${await wbHome(sApi.call)}/cards/delete`, { ids: [holder.id] });
  await browser.close();
}

for (const e of errors) fails.push(`console: ${e}`);
console.log(`uji-r76: ${checks - fails.length} lolos, ${fails.length} gagal, login sungguhan ${realLogins}`);
for (const f of fails) console.log(`GAGAL ${f}`);
process.exit(fails.length ? 1 : 0);
