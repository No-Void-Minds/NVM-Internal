// Uji browser revisi 63 tahap O4 di 1280 dan 360 px: Whiteboard dengan Hub NVM dan papan per divisi.
// - API: Hub ditulis semua kecuali Admin; papan divisi hanya anggota divisinya dan Direksi (403 "Kamu hanya bisa
//   melihat papan divisi ini."); nama Hub hanya Direksi; papan divisi tidak bisa diganti nama, dihapus, atau dipindah;
//   papan baru mewarisi divisi induk; pindah antarsubtree butuh hak asal dan tujuan dan mengubah divisi subtree;
//   pilihan pindah dan Tempat sampah membawa hak per papan; hub WebSocket menolak pesan tulis di papan divisi lain.
// - Browser: Hub menampilkan papan divisi; papan divisi lain tanpa alat tulis dengan tanda hanya baca (kontras
//   dihitung); papan divisi sendiri dengan alat tulis; tanpa gulir horizontal.
// Revisi 73: peran pemegang Hub pindah dari Direksi ke Admin; Direksi hanya membuka Papan Direksi. Uji di bawah sudah
// mengikuti itu.
// Revisi 68 (docs/akses.md): Hub hanya untuk Direksi (Admin dan akun layanan hanya lihat), papan divisi lain tidak
// terlihat tanpa izin. Pemeriksaan yang dibalik aturan itu diganti: Staf dan Manajer di Hub dan papan divisi lain
// mendapat 403 no_access, tanda hanya baca diuji lewat Admin, Staf yang membuka /whiteboard dialihkan ke papannya.
//
// Prasyarat di dev: DB sudah migrasi 000035, minimal dua divisi aktif. Kartu uji (judul "Uji O4") dibuat lalu
// dipindah ke Tempat sampah.
//
// Cara menjalankan (dari scripts/e2e, sesi dari .auth seperti uji-r63-o3.mjs):
//   E2E_BASE=http://localhost:5175 node uji-r63-o4.mjs
import { chromium } from "playwright-core";
import { api, contrastOf, realLogins, session } from "./sesi.mjs";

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
// Kartu uji untuk dibersihkan: [papan, kartu].
const made = [];
const errors = [];

try {
  const me = {};
  for (const r of Object.keys(A)) me[r] = (await A[r].call("GET", "/auth/me")).body.user;
  expect(!("module_role" in me.staf), "module_role dibuang dari /auth/me", "masih ada");
  const DIV = me.staf.division_id;

  // 1. Hub NVM dan papan divisi.
  let r = await A.admin.call("GET", "/whiteboard/boards/root");
  const hub = r.body.board;
  expect(hub?.title === "Hub NVM" && hub.division_id === null && r.body.can_write, "Hub NVM", JSON.stringify({ title: hub?.title, d: hub?.division_id }));
  const homes = hub.cards.filter((c) => c.kind === "board" && c.ref);
  const own = homes.find((c) => c.ref.title === me.staf.division_name);
  // Papan Direksi (revisi 73) bukan papan divisi biasa untuk uji ini.
  const other = homes.find((c) => c.ref.title !== me.staf.division_name && c !== own && c.ref.title !== "Papan Direksi");
  expect(!!own && !!other, "papan divisi di Hub", homes.map((c) => c.ref.title).join(", "));
  const OWN = own.ref.id;
  const OTH = other.ref.id;

  const note = async (who, board, title) => {
    // Isi bawaan dari server; judul hanya penanda di log.
    const res = await A[who].call("POST", `/whiteboard/boards/${board}/cards`, { kind: "note", x: 0, y: 0, w: 200, h: 120 });
    if (res.status !== 201 && res.status !== 403) console.log(`buat ${title}: ${res.status} ${text(res)}`);
    if (res.status === 201) made.push([board, res.body.card.id]);
    return res;
  };
  r = await note("staf", "root", "Uji O4 Hub");
  expect(r.status === 403 && r.body.error?.code === "no_access" && r.body.error?.home === OWN, "Staf di Hub 403 dengan papan divisinya", `${r.status} ${text(r)}`);
  // Revisi 73: Hub milik Admin; Direksi dialihkan ke Papan Direksi seperti Staf ke papan divisinya.
  r = await note("direksi", "root", "Uji O4 Direksi");
  expect(r.status === 403 && r.body.error?.code === "no_access" && r.body.error?.home && r.body.error.home !== OWN, "Direksi di Hub 403 dengan Papan Direksi", `${r.status} ${text(r)}`);
  r = await note("staf", OWN, "Uji O4 sendiri");
  expect(r.status === 201, "Staf di papan divisinya", `${r.status} ${text(r)}`);
  r = await note("staf", OTH, "Uji O4 lain");
  expect(r.status === 403 && r.body.error?.code === "no_access", "Staf di papan divisi lain 403", `${r.status} ${text(r)}`);
  r = await note("manajer", OTH, "Uji O4 Manajer lain");
  expect(r.status === 403, "Manajer di papan divisi lain 403", `${r.status}`);
  r = await note("admin", OTH, "Uji O4 Admin");
  expect(r.status === 201, "Admin di papan divisi lain", `${r.status} ${text(r)}`);

  // 2. can_write, can_rename, dan judul.
  const view = async (who, id) => (await A[who].call("GET", `/whiteboard/boards/${id}`)).body;
  let v = await view("admin", OTH);
  expect(v.can_write === true && v.board.division_name === other.ref.title && v.board.is_division_home && !v.board.can_rename, "Admin mengubah papan divisi lain tanpa ganti nama", JSON.stringify({ w: v.can_write, d: v.board.division_name }));
  r = await A.direksi.call("GET", `/whiteboard/boards/${OTH}`);
  expect(r.status === 403 || r.status === 404, "Direksi tidak membuka papan divisi lain", `${r.status}`);
  v = await view("staf", OWN);
  expect(v.can_write === true && !v.board.can_rename, "papan divisi sendiri", JSON.stringify({ w: v.can_write, rn: v.board.can_rename }));
  r = await A.manajer.call("GET", "/whiteboard/boards/root");
  expect(r.status === 403 && r.body.error?.code === "no_access", "Manajer tidak membuka Hub", `${r.status} ${text(r)}`);
  r = await A.manajer.call("PUT", "/whiteboard/boards/root", { title: "Hub lain", version: hub.version });
  expect(r.status === 403, "ganti nama Hub oleh Manajer 403", `${r.status} ${text(r)}`);
  expect((await view("admin", "root")).board.can_rename, "Admin boleh mengganti nama Hub", "can_rename false");
  r = await A.admin.call("PUT", `/whiteboard/boards/${OTH}`, { title: "Ganti", version: 1 });
  expect(r.status === 400 && r.body.error?.message?.startsWith("Papan divisi tidak bisa"), "nama papan divisi tetap", `${r.status} ${text(r)}`);
  r = await A.admin.call("POST", "/whiteboard/boards/root/cards/delete", { ids: [other.id] });
  expect(r.status === 400 && r.body.error?.message?.startsWith("Papan divisi tidak bisa"), "papan divisi tidak bisa dihapus", `${r.status} ${text(r)}`);
  r = await A.admin.call("POST", "/whiteboard/boards/root/move", { ids: [other.id], to: OWN });
  expect(r.status === 400 && r.body.error?.message?.startsWith("Papan divisi tidak bisa"), "papan divisi tidak bisa dipindah", `${r.status} ${text(r)}`);

  // 3. Papan anak mewarisi divisi, pindah antarsubtree.
  r = await A.staf.call("POST", `/whiteboard/boards/${OWN}/cards`, { kind: "board", title: "Uji O4 papan", x: 300, y: 0, w: 200, h: 120 });
  expect(r.status === 201, "papan anak di papan divisi", `${r.status} ${text(r)}`);
  const child = r.body.card;
  made.push([OWN, child.id]);
  v = await view("staf", child.ref.id);
  expect(v.board.division_id === DIV && v.can_write && v.board.can_rename, "papan anak mewarisi divisi", JSON.stringify({ d: v.board.division_id }));
  r = await A.staf.call("POST", `/whiteboard/boards/${OWN}/move`, { ids: [child.id], to: OTH });
  // Tujuan yang tidak terlihat dijawab seperti tidak ada, jadi keberadaannya tidak bocor.
  expect(r.status === 400 && r.body.error?.message === "Papan tujuan tidak ditemukan.", "pindah ke papan divisi lain ditolak", `${r.status} ${text(r)}`);
  const opts = (await A.staf.call("GET", "/whiteboard/boards")).body.boards;
  expect(!opts.some((b) => b.id === OTH || b.is_root) && opts.find((b) => b.id === OWN)?.can_write === true, "pilihan pindah tanpa Hub dan papan divisi lain", "masih ada");
  r = await A.staf.call("POST", `/whiteboard/boards/${OWN}/move`, { ids: [child.id], to: "root" });
  expect(r.status === 400 && r.body.error?.message === "Papan tujuan tidak ditemukan.", "Staf memindah ke Hub ditolak", `${r.status} ${text(r)}`);
  // Pindah antarsubtree tetap mengubah divisi; sejak revisi 73 hanya Admin yang memegang Hub.
  r = await A.admin.call("POST", `/whiteboard/boards/${OWN}/move`, { ids: [child.id], to: "root" });
  expect(r.status === 200, "Admin memindah ke Hub", `${r.status} ${text(r)}`);
  expect((await view("admin", child.ref.id)).board.division_id === null, "papan di Hub jadi bersama", "masih berdivisi");
  r = await A.admin.call("POST", "/whiteboard/boards/root/move", { ids: [child.id], to: OWN });
  expect(r.status === 200 && (await view("staf", child.ref.id)).board.division_id === DIV, "kembali ke papan divisi", `${r.status}`);

  // 4. Tempat sampah: hak pulihkan per batch.
  const temp = await note("staf", OWN, "Uji O4 sampah");
  r = await A.staf.call("POST", `/whiteboard/boards/${OWN}/cards/delete`, { ids: [temp.body.card.id] });
  const batch = r.body.batch;
  const trash = async (who) => (await A[who].call("GET", "/whiteboard/trash")).body.batches.find((b) => b.batch === batch);
  expect((await trash("staf"))?.can_restore === true && !(await trash("direksi"))?.can_restore, "can_restore per batch", "salah");
  r = await A.direksi.call("POST", `/whiteboard/trash/${batch}/restore`);
  expect(r.status === 403 || r.status === 404, "Direksi memulihkan batch divisi lain ditolak", `${r.status}`);
  r = await A.staf.call("POST", `/whiteboard/trash/${batch}/restore`);
  expect(r.status === 200, "Staf memulihkan batch divisinya", `${r.status} ${text(r)}`);

  // 5. Hub WebSocket: pesan tulis di papan divisi lain ditolak, di papan sendiri diterima.
  const wc = await browser.newContext({ storageState: S.staf.state });
  const wp = await wc.newPage();
  await wp.goto(BASE + "/profil");
  const ws = await wp.evaluate(
    async ({ oth, own }) => {
      const sock = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/whiteboard/ws`);
      const got = [];
      sock.onmessage = (e) => got.push(JSON.parse(e.data));
      await new Promise((ok, no) => {
        sock.onopen = ok;
        sock.onerror = no;
      });
      const wait = (t) =>
        new Promise((ok) => {
          const t0 = Date.now();
          const tick = () => {
            const m = got.find((x) => x.t === t);
            if (m || Date.now() - t0 > 5000) ok(m ?? null);
            else setTimeout(tick, 50);
          };
          tick();
        });
      sock.send(JSON.stringify({ t: "join", board: oth, tab_id: "uji-o4" }));
      const denied = await wait("no_access");
      got.length = 0;
      sock.send(JSON.stringify({ t: "join", board: own, tab_id: "uji-o4" }));
      await wait("joined");
      sock.send(JSON.stringify({ t: "grab", ids: ["00000000-0000-4000-8000-000000000000"] }));
      const granted = await wait("grab_result");
      const deniedOwn = got.some((x) => x.t === "denied");
      sock.close();
      return { denied: denied?.t ?? null, granted: !!granted, deniedOwn };
    },
    { oth: OTH, own: OWN },
  );
  expect(ws.denied === "no_access", "hub menolak bergabung ke papan divisi lain", JSON.stringify(ws));
  expect(ws.granted && !ws.deniedOwn, "hub menerima papan sendiri", JSON.stringify(ws));
  await wc.close();

  // 6. Browser.
  for (const W of [1280, 360]) {
    const ctx = await browser.newContext({ storageState: S.staf.state, viewport: { width: W, height: 800 } });
    const p = await ctx.newPage();
    const actx = await browser.newContext({ storageState: S.admin.state, viewport: { width: W, height: 800 } });
    const ap = await actx.newPage();
    ap.on("pageerror", (e) => errors.push(`${W} admin ${e}`));
    p.on("pageerror", (e) => errors.push(`${W} ${e}`));
    const ready = async (path) => {
      await p.goto(BASE + path);
      await p.waitForLoadState("networkidle");
      await p.locator("[data-card]").first().waitFor({ timeout: 10000 }).catch(() => {});
    };
    const noScroll = () => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    const tools = () => p.getByRole("button", { name: /^(Catatan|Judul|Checklist|Papan|Tambah)$/ }).count();

    await ready("/whiteboard");
    await p.waitForURL((u) => u.pathname === `/whiteboard/${OWN}`, { timeout: 10000 }).catch(() => {});
    expect(new URL(p.url()).pathname === `/whiteboard/${OWN}`, `${W} Staf dialihkan dari Hub ke papan divisinya`, p.url());
    expect((await p.getByRole("button", { name: "Ubah judul papan" }).count()) === 0, `${W} Staf tanpa ubah nama papan divisi`, "tampil");
    expect(await noScroll(), `${W} papan divisi tanpa gulir horizontal`, "bisa digulir");

    await ap.goto(BASE + "/whiteboard");
    await ap.waitForLoadState("networkidle");
    await ap.locator("[data-card]").first().waitFor({ timeout: 10000 }).catch(() => {});
    expect((await ap.locator("h1").first().textContent())?.trim() === "Hub NVM", `${W} Admin melihat Hub`, await ap.locator("h1").first().textContent());
    expect((await ap.locator("[data-card]", { hasText: other.ref.title }).count()) >= 1, `${W} kartu papan divisi di Hub`, "tidak tampil");

    // Revisi 73: Admin mengubah papan divisi lain, jadi tanpa tanda hanya baca dan dengan alat tulis; judul papan
    // divisi tetap tidak bisa diubah. Tanda hanya baca kini untuk akun layanan (test Go).
    await ap.goto(BASE + `/whiteboard/${OTH}`);
    await ap.waitForLoadState("networkidle");
    await ap.locator("[data-card]").first().waitFor({ timeout: 10000 }).catch(() => {});
    expect((await ap.getByTestId("wb-readonly").count()) === 0, `${W} Admin tanpa tanda hanya baca`, "tampil");
    const adminTools = await ap.getByRole("button", { name: /^(Catatan|Judul|Checklist|Papan|Tambah)$/ }).count();
    expect(adminTools > 0, `${W} Admin dengan alat tulis di papan divisi lain`, "tidak tampil");
    expect((await ap.getByRole("button", { name: "Ubah judul papan" }).count()) === 0, `${W} papan divisi tanpa ubah judul`, "tampil");
    expect(await ap.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${W} papan divisi lain tanpa gulir horizontal`, "bisa digulir");
    await actx.close();

    await ready(`/whiteboard/${OWN}`);
    expect((await p.getByTestId("wb-readonly").count()) === 0, `${W} papan sendiri tanpa tanda`, "tampil");
    expect((await tools()) > 0, `${W} papan sendiri dengan alat tulis`, "tidak tampil");
    expect(await noScroll(), `${W} papan sendiri tanpa gulir horizontal`, "bisa digulir");

    await ready(`/whiteboard/${child.ref.id}`);
    expect((await p.getByRole("button", { name: "Ubah judul papan" }).count()) === 1, `${W} ubah judul papan anak`, "tidak tampil");
    await ctx.close();
  }
  expect(errors.length === 0, "galat halaman", errors.join(" | "));
} finally {
  for (const f of fails) console.log("GAGAL", f);
  for (const [board, id] of made.reverse()) await A.admin.call("POST", `/whiteboard/boards/${board}/cards/delete`, { ids: [id] });
  for (const a of Object.values(A)) await a.ctx.close();
  await browser.close();
}

console.log(`pemeriksaan: ${checks}, gagal: ${fails.length}, login sungguhan: ${realLogins}`);
process.exit(fails.length ? 1 : 0);
