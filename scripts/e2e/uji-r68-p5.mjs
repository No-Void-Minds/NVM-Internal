// Uji revisi 68 P5 (Whiteboard tanpa Hub) di browser 1280 dan 360 px.
// - API dan WebSocket: Staf dan Manajer ditolak di Hub (403 no_access berisi papan divisinya) dan di papan divisi
//   lain tanpa izin; pencarian tidak menemukan Hub; daftar pemilih papan divisi lain tanpa id papan yang belum
//   diizinkan. Admin membuka dan menulis di Hub; Direksi dialihkan ke Papan Direksi (revisi 73).
// - Browser Staf: /whiteboard diganti ke papan divisinya tanpa menambah riwayat, breadcrumb tanpa Hub, pemilih
//   "Papan divisi lain" (tombol di desktop, menu Opsi papan di ponsel) membuka popup minta akses untuk divisi tanpa
//   izin, papan divisi lain lewat URL langsung menampilkan keadaan terkunci. Admin melihat Hub tanpa pemilih.
// - 360 px: tanpa gulir horizontal dan tap target 44 px.
// Membuka papan dengan izin dari pemilih diuji di test Go (TestAksesP1Whiteboard, /whiteboard/homes).
//
// Prasyarat: DB dev versi 39, minimal dua divisi aktif, Staf uji tanpa izin Whiteboard ke salah satu divisi lain.
// Tidak menulis data.
//
// Cara menjalankan (dari scripts/e2e):
//   E2E_BASE=http://localhost:5175 node uji-r68-p5.mjs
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
const errors = [];

const S = {};
for (const r of ["direksi", "admin", "manajer", "staf"]) S[r] = await session(browser, BASE, r);
const A = {};
for (const r of Object.keys(S)) A[r] = await api(browser, BASE, S[r].state);

try {
  // 1. API.
  // Revisi 73: Hub milik Admin; Direksi dialihkan ke Papan Direksi.
  let r = await A.admin.call("GET", "/whiteboard/boards/root");
  expect(r.status === 200 && r.body.board.is_root && r.body.can_write === true, "Admin membuka dan menulis di Hub", `${r.status} ${r.body.can_write}`);
  const ROOT = r.body.board.id;
  r = await A.direksi.call("GET", "/whiteboard/boards/root");
  expect(r.status === 403 && r.body.error?.code === "no_access" && !!r.body.error?.home, "Direksi Hub 403 dengan Papan Direksi", `${r.status} ${text(r)}`);

  const homes = {};
  for (const who of ["staf", "manajer"]) {
    r = await A[who].call("GET", "/whiteboard/boards/root");
    expect(r.status === 403 && r.body.error?.code === "no_access" && !!r.body.error?.home, `${who} Hub 403 dengan papan divisi`, `${r.status} ${text(r)}`);
    homes[who] = r.body.error?.home;
    r = await A[who].call("GET", `/whiteboard/boards/${ROOT}`);
    expect(r.status === 403 && r.body.error?.home === homes[who], `${who} Hub lewat id 403`, `${r.status} ${text(r)}`);
    r = await A[who].call("GET", "/whiteboard/search?q=Hub");
    expect(!(r.body.results ?? []).some((b) => b.id === ROOT), `${who} pencarian tanpa Hub`, text(r));
  }
  const STAF_HOME = homes.staf;
  const me = (await A.staf.call("GET", "/auth/me")).body.user;
  const list = (await A.staf.call("GET", "/whiteboard/homes")).body.homes;
  expect(list.find((h) => h.division_id === me.division_id)?.board_id === STAF_HOME, "pemilih: papan sendiri", JSON.stringify(list));
  const other = list.find((h) => h.division_id !== me.division_id && h.board_id === null);
  if (!other) throw new Error("butuh divisi lain yang belum diizinkan untuk Staf uji");
  const OTH = (await A.admin.call("GET", "/whiteboard/homes")).body.homes.find((h) => h.division_id === other.division_id).board_id;
  r = await A.staf.call("GET", `/whiteboard/boards/${OTH}`);
  expect(r.status === 403 && r.body.error?.division?.id === other.division_id, "Staf papan divisi lain 403", `${r.status} ${text(r)}`);

  // 2. WebSocket: bergabung ke Hub dan papan divisi lain ditolak.
  const wc = await browser.newContext({ storageState: S.staf.state });
  const wp = await wc.newPage();
  await wp.goto(BASE + "/profil");
  const ws = await wp.evaluate(
    async ({ root, oth }) => {
      const sock = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/whiteboard/ws`);
      const got = [];
      sock.onmessage = (e) => got.push(JSON.parse(e.data));
      await new Promise((ok, no) => {
        sock.onopen = ok;
        sock.onerror = no;
      });
      const wait = (board) =>
        new Promise((ok) => {
          const t0 = Date.now();
          const tick = () => {
            const m = got.find((x) => x.board === board && (x.t === "no_access" || x.t === "joined"));
            if (m || Date.now() - t0 > 5000) ok(m ?? null);
            else setTimeout(tick, 50);
          };
          tick();
        });
      sock.send(JSON.stringify({ t: "join", board: root, tab_id: "uji-p5" }));
      const a = await wait(root);
      sock.send(JSON.stringify({ t: "join", board: oth, tab_id: "uji-p5" }));
      const b = await wait(oth);
      sock.close();
      return { root: a, oth: b };
    },
    { root: ROOT, oth: OTH },
  );
  expect(ws.root?.t === "no_access" && ws.root.home === STAF_HOME, "WS Hub ditolak dengan papan divisi", JSON.stringify(ws.root));
  expect(ws.oth?.t === "no_access" && ws.oth.division === other.division_id, "WS papan divisi lain ditolak", JSON.stringify(ws.oth));
  await wc.close();

  // 3. Browser.
  for (const W of [1280, 360]) {
    const ctx = await browser.newContext({ storageState: S.staf.state, viewport: { width: W, height: 800 } });
    const p = await ctx.newPage();
    p.on("pageerror", (e) => errors.push(`${W} ${e}`));
    await p.goto(BASE + "/profil");
    await p.waitForLoadState("networkidle");
    await p.goto(BASE + "/whiteboard");
    await p.waitForURL((u) => u.pathname === `/whiteboard/${STAF_HOME}`, { timeout: 10000 }).catch(() => {});
    expect(new URL(p.url()).pathname === `/whiteboard/${STAF_HOME}`, `${W} /whiteboard ke papan divisi`, p.url());
    await p.waitForLoadState("networkidle");
    expect((await p.getByText("Hub NVM").count()) === 0, `${W} tanpa Hub di halaman`, "Hub NVM tampil");
    await p.goBack();
    await p.waitForLoadState("networkidle");
    expect(new URL(p.url()).pathname === "/profil", `${W} pengalihan tanpa riwayat baru`, p.url());
    await p.goForward();
    await p.waitForLoadState("networkidle");

    // Pemilih papan divisi lain.
    if (W >= 768) await p.getByTestId("wb-division-open").click();
    else {
      await p.getByRole("button", { name: /Opsi papan/ }).click();
      await p.getByRole("menuitem", { name: "Papan divisi lain" }).click();
    }
    const picker = p.getByTestId("wb-division-picker");
    const row = picker.getByRole("button", { name: new RegExp(other.name) });
    await row.waitFor({ timeout: 8000 }).catch(() => {});
    expect((await row.count()) === 1, `${W} pemilih memuat divisi lain`, await picker.textContent().catch(() => "tidak ada"));
    // Nama tombol diawali nama divisi; cocokkan di awal supaya "Creative Marketing" (revisi 78) tidak dihitung "Marketing".
    const esc = me.division_name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const own = new RegExp(`^${esc} (Hanya lihat|Belum ada akses)`);
    expect((await picker.getByRole("button", { name: own }).count()) === 0, `${W} pemilih tanpa divisi sendiri`, "divisi sendiri tampil");
    const note = row.locator("span").nth(1);
    expect((await note.textContent())?.includes("Belum ada akses"), `${W} keterangan tanpa izin`, await note.textContent());
    const ratio = await contrastOf(note);
    expect(ratio >= 4.5, `${W} kontras keterangan pemilih`, `${ratio.toFixed(2)}:1`);
    // Dialog desktop masuk dengan animasi skala; ukuran tap target dibaca sesudah animasinya selesai.
    await p.waitForTimeout(400);
    const lay = await layout(p);
    expect(!lay.overflow, `${W} pemilih tanpa gulir horizontal`, "bisa digulir");
    expect(lay.small.length === 0, `${W} tap target pemilih`, lay.small.join(", "));
    await row.click();
    const ask = p.getByRole("dialog", { name: new RegExp(`^Minta akses ke`) });
    await ask.waitFor({ timeout: 8000 }).catch(() => {});
    expect(await ask.isVisible().catch(() => false), `${W} divisi tanpa izin membuka popup minta akses`, "popup tidak tampil");
    await p.keyboard.press("Escape");
    await ask.waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});
    expect(new URL(p.url()).pathname === `/whiteboard/${STAF_HOME}`, `${W} tetap di papan sendiri`, p.url());

    // URL langsung ke papan divisi lain: keadaan terkunci, "Kembali ke divisiku" ke papan sendiri.
    await p.goto(BASE + `/whiteboard/${OTH}`);
    const lock = p.getByRole("alert").filter({ hasText: "Kamu belum punya akses melihat" });
    await lock.waitFor({ timeout: 8000 }).catch(() => {});
    expect((await lock.textContent().catch(() => ""))?.includes(other.name), `${W} papan divisi lain terkunci`, await lock.textContent().catch(() => "tidak ada"));
    expect(!(await layout(p)).overflow, `${W} terkunci tanpa gulir horizontal`, "bisa digulir");
    await lock.getByRole("button", { name: "Kembali ke divisiku" }).click();
    await p.waitForURL((u) => u.pathname === `/whiteboard/${STAF_HOME}`, { timeout: 10000 }).catch(() => {});
    expect(new URL(p.url()).pathname === `/whiteboard/${STAF_HOME}`, `${W} kembali ke papan divisi`, p.url());
    await ctx.close();

    // Admin: Hub, tanpa pemilih (Direksi dan Papan Direksi diuji di uji-r73.mjs).
    const dctx = await browser.newContext({ storageState: S.admin.state, viewport: { width: W, height: 800 } });
    const dp = await dctx.newPage();
    dp.on("pageerror", (e) => errors.push(`${W} admin ${e}`));
    await dp.goto(BASE + "/whiteboard");
    await dp.waitForLoadState("networkidle");
    expect((await dp.locator("h1").first().textContent())?.trim() === "Hub NVM", `${W} Admin di Hub`, await dp.locator("h1").first().textContent());
    expect((await dp.getByTestId("wb-division-open").count()) === 0, `${W} Admin tanpa pemilih`, "tampil");
    await dctx.close();
  }
  expect(errors.length === 0, "galat halaman", errors.join(" | "));
} finally {
  for (const f of fails) console.log("GAGAL", f);
  for (const a of Object.values(A)) await a.ctx.close();
  await browser.close();
}

console.log(`pemeriksaan: ${checks}, gagal: ${fails.length}, login sungguhan: ${realLogins}`);
process.exit(fails.length ? 1 : 0);
