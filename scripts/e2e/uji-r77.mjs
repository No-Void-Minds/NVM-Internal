// Uji revisi 77, tautan Dashboard per divisi, di server dev Vite dengan VITE_DASHBOARD_URL berisi Launcher:
// - Per peran dan divisi, top bar 1280 dan menu Lainnya 360: Admin ke Launcher, Staf Commerce (sementara) ke tautan
//   divisinya (Launcher dari migrasi 000044), akun layanan (sementara) tanpa tombol. Tautan terisi membuka tab baru
//   dengan rel noopener noreferrer (window.opener null). Tautan kosong tidak membuka tab dan memunculkan pemberitahuan
//   yang sesuai (pengatur dengan "Atur di Pengaturan", anggota lain dengan "Minta Manajer").
// - Pemberitahuan: role status, kontras, di atas bar bawah ponsel, tanpa gulir horizontal dan tombol di bawah 44 px di
//   320, 360, 390, 412; keyboard (Enter membuka, Enter di Tutup menutup); "Atur di Pengaturan" ke Pengaturan.
// - Pengaturan: bagian "Dashboard divisi" paling atas untuk Manajer, Direksi, dan Admin (Admin memilih divisi dulu),
//   tidak ada untuk Staf. javascript: dan http: ditolak dengan galat di bawah isian, pratinjau host, Simpan, Kosongkan.
// Tautan Dashboard divisi Manajer, Direksi, dan Commerce dicatat dulu lalu dikembalikan lewat API Admin.
// Cara menjalankan (dari scripts/e2e), dengan backend kode terbaru dan DB dev versi 44:
//   cd frontend && VITE_DASHBOARD_URL=https://dash.novoidminds.xyz VITE_API_TARGET=http://127.0.0.1:8083 \
//     npx vite --port 5178 --strictPort
//   E2E_BASE=http://localhost:5178 node uji-r77.mjs
import crypto from "node:crypto";
import { chromium } from "playwright-core";
import { api, contrastOf, layout, session } from "./sesi.mjs";

const BASE = process.env.E2E_BASE || "http://localhost:5178";
const DASH = "https://dash.novoidminds.xyz";
const DOC = "https://docs.google.com/spreadsheets/d/r77";
const PHONES = [320, 360, 390, 412];

let checks = 0;
const fails = [];
const expect = (ok, where, msg) => {
  checks++;
  if (!ok) fails.push(`${where}: ${msg}`);
};
const errors = [];

const browser = await chromium.launch({ channel: "msedge", headless: true });
const S = {
  admin: await session(browser, BASE, "admin"),
  direksi: await session(browser, BASE, "direksi"),
  manajer: await session(browser, BASE, "manajer"),
  staf: await session(browser, BASE, "staf"),
};
const aApi = await api(browser, BASE, S.admin.state);
const stamp = Date.now();
const temps = [];
const backup = new Map();

async function tempUser(label, divisionId, service) {
  const username = `uji.r77.${label}.${stamp}`;
  const temp = crypto.randomBytes(12).toString("base64url");
  const r = await aApi.call("POST", "/users", { name: `Uji r77 ${label}`, username, role: "staff", division_id: divisionId, password: temp, can_manage_timeline: false, can_manage_notes: false });
  if (r.status !== 201) throw new Error(`buat ${label}: ${r.status} ${JSON.stringify(r.body)}`);
  temps.push(r.body.id);
  const ctx = await browser.newContext();
  const post = async (url, data) => {
    for (let i = 0; ; i++) {
      const res = await ctx.request.post(BASE + url, { headers: { Origin: BASE }, data });
      if (res.status() !== 429 || i === 2) return res;
      await new Promise((ok) => setTimeout(ok, 40000));
    }
  };
  const login = await post("/api/auth/login", { username, password: temp });
  if (login.status() !== 200) throw new Error(`login ${label}: ${login.status()}`);
  const ch = await post("/api/auth/change-password", { current_password: temp, new_password: crypto.randomBytes(15).toString("base64url") });
  if (ch.status() >= 300) throw new Error(`ganti sandi ${label}: ${ch.status()}`);
  if (service) {
    const on = await aApi.call("POST", `/users/${r.body.id}/service`, { on: true });
    if (on.status >= 300) throw new Error(`akun layanan ${label}: ${on.status} ${JSON.stringify(on.body)}`);
  }
  const state = await ctx.storageState();
  const user = (await (await ctx.request.get(BASE + "/api/auth/me")).json()).user;
  await ctx.close();
  return { state, user };
}

async function open(state, width, url, tag) {
  const ctx = await browser.newContext({ storageState: state, viewport: { width, height: 800 } });
  await ctx.route("**/api/push/key", (r) => r.fulfill({ json: { enabled: false } }));
  await ctx.route(`${DASH}/**`, (r) => r.fulfill({ contentType: "text/html", body: "<title>dash</title>dash" }));
  await ctx.route("https://docs.google.com/**", (r) => r.fulfill({ contentType: "text/html", body: "<title>doc</title>doc" }));
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(`${tag} ${e} ${p.url()}`));
  p.on("console", (m) => {
    if (m.type() === "error" && !/status of 4\d\d/.test(m.text())) errors.push(`${tag} console: ${m.text()}`);
  });
  await p.goto(BASE + url);
  await p.waitForLoadState("networkidle");
  return { ctx, p };
}

// Tombol Dashboard di top bar (1280) atau menu Lainnya (lebar ponsel).
async function dashboard(p, width) {
  if (width >= 1280) return p.getByTestId("dashboard-top").filter({ visible: true });
  await p.locator("nav.bar-bawah").getByRole("button", { name: "Lainnya" }).click();
  return p.getByTestId("dashboard-lainnya").filter({ visible: true });
}

async function expectOpens(ctx, el, href, w) {
  const attrs = await el.evaluate((a) => ({ tag: a.tagName, href: a.getAttribute("href"), target: a.target, rel: a.rel }));
  expect(attrs.tag === "A" && attrs.href === href && attrs.target === "_blank", w, `tautan ${JSON.stringify(attrs)}`);
  expect(/\bnoopener\b/.test(attrs.rel) && /\bnoreferrer\b/.test(attrs.rel), w, `rel ${attrs.rel}`);
  const [pop] = await Promise.all([ctx.waitForEvent("page", { timeout: 5000 }).catch(() => null), el.click()]);
  if (!pop) return expect(false, w, "tab baru tidak terbuka");
  await pop.waitForLoadState().catch(() => {});
  expect(pop.url().startsWith(href), w, `tab baru ke ${pop.url()}`);
  expect(await pop.evaluate(() => window.opener === null), w, "window.opener tidak null");
  await pop.close();
}

const note = (p) => p.getByTestId("dashboard-kosong");
const OTHERS = "Tautan Dashboard divisi belum diatur. Minta Manajer mengisinya di Pengaturan.";
const EDITOR = "Tautan Dashboard divisi belum diatur.";

async function expectEmpty(ctx, p, el, editor, w) {
  expect((await el.evaluate((b) => b.tagName)) === "BUTTON", w, "tombol kosong bukan button");
  const popped = ctx.waitForEvent("page", { timeout: 1500 }).then(() => true, () => false);
  await el.click();
  expect(!(await popped), w, "tautan kosong membuka tab");
  await note(p).waitFor({ timeout: 3000 }).catch(() => {});
  expect(await note(p).isVisible(), w, "pemberitahuan tidak tampil");
  const text = (await note(p).locator("p").textContent())?.replace(/\s+/g, " ").trim();
  expect(text === (editor ? EDITOR : OTHERS), w, `teks "${text}"`);
  const link = note(p).getByRole("link", { name: "Atur di Pengaturan" });
  expect((await link.count()) === (editor ? 1 : 0), w, `tautan Atur ${await link.count()}`);
  expect((await p.locator('[role="status"]:has([data-testid="dashboard-kosong"])').count()) === 1, w, "tanpa role status");
  expect((await contrastOf(note(p).locator("p"))) >= 4.5, w, "kontras pemberitahuan");
  if (editor) expect((await contrastOf(link)) >= 4.5, w, "kontras Atur di Pengaturan");
  expect(p.url().startsWith(BASE), w, `pindah ke ${p.url()}`);
}

try {
  const list = (await aApi.call("GET", "/divisions")).body.divisions;
  const commerce = list.find((d) => !d.deleted && /^commerce$/i.test(d.name));
  if (!commerce) throw new Error("divisi Commerce tidak ada di data dev");
  const mkt = S.manajer.user.division_id;
  const dir = S.direksi.user.division_id;
  expect(S.staf.user.division_id === mkt, "data dev", "staf.uji tidak sedivisi dengan manajer.uji");
  for (const id of [mkt, dir, commerce.id]) {
    const r = await aApi.call("GET", `/divisions/${id}/dashboard`);
    if (r.status !== 200) throw new Error(`baca tautan divisi ${id}: ${r.status} (DB dev sudah versi 44?)`);
    backup.set(id, r.body.url);
  }
  expect(backup.get(commerce.id) === DASH, "Commerce", `tautan dari migrasi ${backup.get(commerce.id)}`);
  for (const id of [mkt, dir]) await aApi.call("PUT", `/divisions/${id}/dashboard`, { url: "" });

  S.commerce = await tempUser("commerce", commerce.id, false);
  S.layanan = await tempUser("layanan", mkt, true);
  const me = (who) => api(browser, BASE, S[who].state).then((a) => a.call("GET", "/auth/me")).then((r) => r.body.user);

  // 1. /me per akun.
  const want = {
    admin: { show_dashboard: true, can_edit_dashboard: true },
    direksi: { show_dashboard: true, can_edit_dashboard: true, dashboard_url: "" },
    manajer: { show_dashboard: true, can_edit_dashboard: true, dashboard_url: "" },
    staf: { show_dashboard: true, can_edit_dashboard: false, dashboard_url: "" },
    commerce: { show_dashboard: true, can_edit_dashboard: false, dashboard_url: DASH },
    layanan: { show_dashboard: false, can_edit_dashboard: false, dashboard_url: "" },
  };
  for (const [who, w] of Object.entries(want)) {
    const u = await me(who);
    for (const [k, v] of Object.entries(w)) expect(u[k] === v, `${who} /me`, `${k} ${JSON.stringify(u[k])}`);
    expect(!("can_open_dashboard" in u), `${who} /me`, "can_open_dashboard masih dikirim");
  }

  // 2. Tombol per peran, top bar dan menu Lainnya.
  for (const width of [1280, 360]) {
    for (const who of ["admin", "commerce"]) {
      const w = `${who} ${width}`;
      const { ctx, p } = await open(S[who].state, width, "/timeline", w);
      await expectOpens(ctx, await dashboard(p, width), DASH, w);
      await ctx.close();
    }
    {
      const w = `layanan ${width}`;
      const { ctx, p } = await open(S.layanan.state, width, "/timeline", w);
      if (width < 1280) await p.locator("nav.bar-bawah").getByRole("button", { name: "Lainnya" }).click();
      const n = await p.locator('[data-testid^="dashboard-"]').filter({ visible: true }).count();
      expect(n === 0, w, `tombol Dashboard tampil (${n})`);
      await ctx.close();
    }
    for (const [who, editor] of [["staf", false], ["manajer", true], ["direksi", true]]) {
      const w = `${who} ${width} kosong`;
      const { ctx, p } = await open(S[who].state, width, "/timeline", w);
      await expectEmpty(ctx, p, await dashboard(p, width), editor, w);
      if (width < 1280) {
        const [b, bar] = await Promise.all([note(p).boundingBox(), p.locator("nav.bar-bawah").boundingBox()]);
        expect(b && bar && b.y + b.height <= bar.y, w, `pemberitahuan tidak di atas bar bawah ${JSON.stringify({ b, bar })}`);
      }
      // Pindah halaman menutup pemberitahuan.
      await p.goto(BASE + "/arsip");
      await p.waitForLoadState("networkidle");
      expect((await note(p).count()) === 0, w, "pemberitahuan tertinggal setelah pindah halaman");
      await ctx.close();
    }
  }

  // 3. Pemberitahuan di lebar ponsel: tata letak, lalu "Atur di Pengaturan".
  for (const width of PHONES) {
    for (const [who, editor] of [["staf", false], ["manajer", true]]) {
      const w = `${who} ${width} tata letak`;
      const { ctx, p } = await open(S[who].state, width, "/timeline", w);
      await (await dashboard(p, width)).click();
      await note(p).waitFor({ timeout: 3000 }).catch(() => {});
      const l = await layout(p);
      expect(!l.overflow && l.small.length === 0, w, JSON.stringify(l));
      const nb = await note(p).boundingBox();
      expect(nb && nb.x >= 0 && nb.x + nb.width <= width, w, `pemberitahuan keluar layar ${JSON.stringify(nb)}`);
      if (editor && width === 360) {
        await note(p).getByRole("link", { name: "Atur di Pengaturan" }).click();
        await p.waitForURL((u) => u.pathname === "/pengaturan", { timeout: 5000 }).catch(() => {});
        expect(new URL(p.url()).pathname === "/pengaturan", w, `Atur di Pengaturan ke ${p.url()}`);
        await p.getByTestId("dashboard-divisi").waitFor({ timeout: 5000 }).catch(() => {});
        expect(await p.getByTestId("dashboard-divisi").isVisible(), w, "bagian Dashboard divisi tidak tampil");
        expect((await note(p).count()) === 0, w, "pemberitahuan tertinggal di Pengaturan");
      }
      await ctx.close();
    }
  }

  // 4. Keyboard di 1280: Enter membuka pemberitahuan, Enter di Tutup menutupnya.
  {
    const w = "staf keyboard";
    const { ctx, p } = await open(S.staf.state, 1280, "/timeline", w);
    await p.getByTestId("dashboard-top").focus();
    await p.keyboard.press("Enter");
    await note(p).waitFor({ timeout: 3000 }).catch(() => {});
    expect(await note(p).isVisible(), w, "Enter tidak memunculkan pemberitahuan");
    await p.getByRole("button", { name: "Tutup pemberitahuan Dashboard" }).focus();
    await p.keyboard.press("Enter");
    expect((await note(p).count()) === 0, w, "Enter di Tutup tidak menutup");
    await ctx.close();
  }

  // 5. Pengaturan: Staf tanpa bagian; Manajer menolak javascript: dan http:, menyimpan, lalu Kosongkan.
  {
    const { ctx, p } = await open(S.staf.state, 1280, "/pengaturan", "staf pengaturan");
    expect((await p.getByTestId("dashboard-divisi").count()) === 0, "staf pengaturan", "bagian Dashboard divisi tampil untuk Staf");
    await ctx.close();
  }
  for (const width of [1280, 360]) {
    const w = `manajer ${width} pengaturan`;
    const { ctx, p } = await open(S.manajer.state, width, "/pengaturan", w);
    const sec = p.getByTestId("dashboard-divisi");
    await sec.waitFor({ timeout: 5000 }).catch(() => {});
    const first = await p.evaluate(() => {
      const h = [...document.querySelectorAll("main h2")].map((x) => x.textContent.trim());
      return h[0];
    });
    expect(first === "Dashboard divisi", w, `bagian pertama ${first}`);
    expect((await sec.textContent()).includes(S.manajer.user.division_name ?? ""), w, "nama divisi tidak tampil");
    const input = sec.getByLabel("Tautan Dashboard");
    const save = sec.getByRole("button", { name: "Simpan" });
    for (const [bad, part] of [["javascript:alert(1)", "https://"], ["http://docs.google.com/x", "bukan http://"], ["data:text/html,x", "https://"]]) {
      await input.fill(bad);
      await save.click();
      const err = sec.getByTestId("dashboard-divisi-galat");
      await err.waitFor({ timeout: 3000 }).catch(() => {});
      expect((await err.textContent())?.includes(part), w, `galat ${bad}: ${await err.textContent().catch(() => "")}`);
      expect((await input.getAttribute("aria-invalid")) === "true", w, `aria-invalid ${bad}`);
      expect((await contrastOf(err)) >= 4.5, w, "kontras galat");
      const [ib, eb] = await Promise.all([input.boundingBox(), err.boundingBox()]);
      expect(ib && eb && eb.y >= ib.y + ib.height && eb.y - (ib.y + ib.height) <= 12, w, "galat tidak tepat di bawah isian");
    }
    const r = await aApi.call("GET", `/divisions/${mkt}/dashboard`);
    expect(r.body.url === "", w, `tautan tersimpan padahal ditolak: ${r.body.url}`);
    await input.fill(DOC);
    expect((await sec.getByTestId("dashboard-divisi-host").textContent()) === "docs.google.com", w, "pratinjau host");
    await save.click();
    await sec.getByText("disimpan.").waitFor({ timeout: 5000 }).catch(() => {});
    expect((await sec.locator('[role="status"]').textContent()).includes("disimpan."), w, "pemberitahuan simpan");
    const l = await layout(p);
    expect(!l.overflow && l.small.length === 0, w, JSON.stringify(l));
    // Tombol Dashboard pengatur langsung memakai tautan baru.
    await expectOpens(ctx, await dashboard(p, width), DOC, `${w} tombol`);
    if (width < 1280) await p.keyboard.press("Escape");
    {
      const s = await open(S.staf.state, width, "/timeline", `staf ${width} terisi`);
      await expectOpens(s.ctx, await dashboard(s.p, width), DOC, `staf ${width} terisi`);
      await s.ctx.close();
    }
    await p.goto(BASE + "/pengaturan");
    await p.waitForLoadState("networkidle");
    await sec.getByRole("button", { name: "Kosongkan" }).click();
    await sec.getByText("dikosongkan.").waitFor({ timeout: 5000 }).catch(() => {});
    expect((await aApi.call("GET", `/divisions/${mkt}/dashboard`)).body.url === "", w, "Kosongkan tidak tersimpan");
    expect(await sec.getByRole("button", { name: "Kosongkan" }).isDisabled(), w, "Kosongkan aktif padahal kosong");
    await ctx.close();
  }
  for (const width of [320, 412]) {
    const w = `manajer ${width} pengaturan`;
    const { ctx, p } = await open(S.manajer.state, width, "/pengaturan", w);
    await p.getByTestId("dashboard-divisi").getByLabel("Tautan Dashboard").fill(`${DOC}/${"a".repeat(120)}`);
    const l = await layout(p);
    expect(!l.overflow && l.small.length === 0, w, JSON.stringify(l));
    await ctx.close();
  }

  // 6. Direksi mengatur divisi Direksi; Admin memilih divisi dulu.
  {
    const w = "direksi pengaturan";
    const { ctx, p } = await open(S.direksi.state, 1280, "/pengaturan", w);
    const sec = p.getByTestId("dashboard-divisi");
    await sec.getByLabel("Tautan Dashboard").fill(DOC);
    await sec.getByRole("button", { name: "Simpan" }).click();
    await sec.getByText("disimpan.").waitFor({ timeout: 5000 }).catch(() => {});
    expect((await aApi.call("GET", `/divisions/${dir}/dashboard`)).body.url === DOC, w, "tautan divisi Direksi tidak tersimpan");
    await expectOpens(ctx, await dashboard(p, 1280), DOC, `${w} tombol`);
    await ctx.close();
  }
  for (const width of [1280, 360]) {
    const w = `admin ${width} pengaturan`;
    const { ctx, p } = await open(S.admin.state, width, "/pengaturan", w);
    const sec = p.getByTestId("dashboard-divisi");
    await sec.getByLabel("Divisi").waitFor({ timeout: 5000 }).catch(() => {});
    expect((await sec.getByLabel("Tautan Dashboard").count()) === 0, w, "isian tampil sebelum divisi dipilih");
    expect((await sec.textContent()).includes("Pilih divisi untuk melihat"), w, "petunjuk pilih divisi");
    await sec.getByLabel("Divisi").selectOption(String(commerce.id));
    await sec.getByLabel("Tautan Dashboard").waitFor({ timeout: 5000 }).catch(() => {});
    expect((await sec.getByLabel("Tautan Dashboard").inputValue()) === DASH, w, "tautan Commerce");
    await sec.getByLabel("Divisi").selectOption(String(dir));
    await p.waitForFunction((d) => document.querySelector("#dashboard-divisi-url")?.value === d, DOC, { timeout: 5000 }).catch(() => {});
    expect((await sec.getByLabel("Tautan Dashboard").inputValue()) === DOC, w, "tautan Direksi setelah ganti divisi");
    const l = await layout(p);
    expect(!l.overflow && l.small.length === 0, w, JSON.stringify(l));
    await ctx.close();
  }
} catch (e) {
  fails.push(`galat: ${e.stack ?? e}`);
} finally {
  for (const [id, url] of backup) {
    const r = await aApi.call("PUT", `/divisions/${id}/dashboard`, { url });
    if (r.status !== 200) fails.push(`kembalikan tautan divisi ${id}: ${r.status}`);
  }
  for (const id of temps) await aApi.call("POST", `/users/${id}/deactivate`);
  await browser.close();
}

for (const e of errors) fails.push(`konsol: ${e}`);
console.log(`Pemeriksaan: ${checks}, gagal: ${fails.length}`);
for (const f of fails) console.log(`  GAGAL ${f}`);
process.exit(fails.length ? 1 : 0);
