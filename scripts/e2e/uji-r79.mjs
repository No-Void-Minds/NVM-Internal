// Uji revisi 79, Admin mengelola semua akun, di server dev Vite (desktop 1280 dan ponsel 360):
// - API: Admin membuat akun Direksi di divisi direksi, mereset password dan mencabut sesinya; Admin menonaktifkan
//   dirinya ditolak 403; Sekretaris tidak bisa menonaktifkan Admin (403).
// - Halaman Pengguna sebagai Admin: baris Direksi uji punya menu Aksi berisi Ubah, Atur ulang password, Nonaktifkan,
//   dan Cabut semua sesi; Nonaktifkan lewat dialog dan Aktifkan lewat menu benar-benar mengubah status; form Ubah
//   membuka peran Direksi dengan pilihan "Divisi direksi"; baris Admin sendiri tanpa menu.
// - Tata letak: tanpa gulir horizontal dan tombol di bawah 44 px.
// Akun uji dibuat dan dihapus lewat API Admin.
// Cara menjalankan (dari scripts/e2e), dengan backend kode terbaru:
//   cd frontend && VITE_API_TARGET=http://127.0.0.1:8080 npx vite --port 5178 --strictPort
//   E2E_BASE=http://localhost:5178 node uji-r79.mjs
import crypto from "node:crypto";
import { chromium } from "playwright-core";
import { api, layout, session } from "./sesi.mjs";

const BASE = process.env.E2E_BASE || "http://localhost:5178";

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
};
const aApi = await api(browser, BASE, S.admin.state);
const stamp = Date.now();
const made = [];

async function make(role, label, division) {
  const username = `uji.r79.${label}.${stamp}`;
  const r = await aApi.call("POST", "/users", {
    name: `Uji r79 ${label}`, username, role, division_id: division,
    password: crypto.randomBytes(12).toString("base64url"), can_manage_timeline: false, can_manage_notes: false,
  });
  expect(r.status === 201, `Admin membuat ${role}`, `${r.status} ${JSON.stringify(r.body)}`);
  if (r.status !== 201) throw new Error(`buat ${label} gagal`);
  made.push({ id: r.body.id, username });
  return { id: r.body.id, username, name: `Uji r79 ${label}` };
}

const statusOf = async (id) => (await aApi.call("GET", "/users")).body.users.find((u) => u.id === id)?.status;

try {
  const dirId = S.direksi.user.division_id;
  const dir = await make("direksi", "dir", dirId);
  const sek = await make("sekretaris", "sek", dirId);

  // 1. API.
  {
    let r = await aApi.call("POST", `/users/${dir.id}/reset-password`, { password: crypto.randomBytes(12).toString("base64url") });
    expect(r.status === 204, "Admin reset password Direksi", `${r.status}`);
    r = await aApi.call("POST", `/users/${dir.id}/revoke-sessions`);
    expect(r.status === 204 || r.status === 200, "Admin cabut sesi Direksi", `${r.status}`);
    r = await aApi.call("POST", `/users/${S.admin.user.id}/deactivate`);
    expect(r.status === 403 && /sendiri/.test(JSON.stringify(r.body)), "Admin menonaktifkan dirinya", `${r.status} ${JSON.stringify(r.body)}`);
    // Sekretaris tidak mengelola Admin: masuk sebagai Sekretaris uji dengan password sementara yang diketahui.
    const pw = crypto.randomBytes(12).toString("base64url");
    await aApi.call("POST", `/users/${sek.id}/reset-password`, { password: pw });
    const ctx = await browser.newContext();
    const login = await ctx.request.post(BASE + "/api/auth/login", { headers: { Origin: BASE }, data: { username: sek.username, password: pw } });
    expect(login.status() === 200, "login Sekretaris uji", `${login.status()}`);
    const np = crypto.randomBytes(15).toString("base64url");
    await ctx.request.post(BASE + "/api/auth/change-password", { headers: { Origin: BASE }, data: { current_password: pw, new_password: np } });
    const deny = await ctx.request.post(BASE + `/api/users/${S.admin.user.id}/deactivate`, { headers: { Origin: BASE } });
    expect(deny.status() === 403, "Sekretaris menonaktifkan Admin", `${deny.status()}`);
    await ctx.close();
    expect((await statusOf(S.admin.user.id)) !== "nonaktif", "Admin tetap aktif", "nonaktif");
  }

  // 2. Halaman Pengguna sebagai Admin.
  for (const width of [1280, 360]) {
    const W = `${width}px`;
    const ctx = await browser.newContext({ storageState: S.admin.state, viewport: { width, height: 800 } });
    await ctx.route("**/api/push/key", (r) => r.fulfill({ json: { enabled: false } }));
    const p = await ctx.newPage();
    p.on("pageerror", (e) => errors.push(`${W} ${e}`));
    await p.goto(BASE + "/pengguna");
    const rowOf = (text) => (width >= 1024 ? p.locator("tr", { hasText: text }) : p.locator("li", { hasText: text })).first();
    const row = rowOf(dir.username);
    await row.waitFor({ timeout: 10000 });
    expect((await rowOf(S.admin.user.username).getByRole("button", { name: /Aksi/ }).count()) === 0, W, "baris Admin sendiri punya menu");
    const menu = row.getByRole("button", { name: /Aksi/ });
    expect((await menu.count()) === 1, W, "baris Direksi tanpa menu Aksi");
    await menu.click();
    const items = await p.getByRole("menuitem").allTextContents();
    for (const want of ["Ubah", "Atur ulang password", "Nonaktifkan", "Cabut semua sesi"]) {
      expect(items.some((t) => t.trim() === want), W, `menu tanpa ${want}: ${items.join(", ")}`);
    }
    let l = await layout(p);
    expect(!l.overflow && l.small.length === 0, `${W} tata letak menu`, JSON.stringify(l));

    // Nonaktifkan lewat dialog.
    await p.getByRole("menuitem", { name: "Nonaktifkan" }).click();
    const dlg = p.getByRole("dialog", { name: new RegExp(`Nonaktifkan ${dir.name}`) });
    await dlg.waitFor({ timeout: 5000 });
    await dlg.getByRole("button", { name: "Nonaktifkan", exact: true }).click();
    await dlg.waitFor({ state: "hidden", timeout: 10000 }).catch(() => {});
    expect((await statusOf(dir.id)) === "nonaktif", W, "Direksi tidak nonaktif sesudah dialog");

    // Aktifkan lagi lewat menu.
    await p.waitForTimeout(300);
    await rowOf(dir.username).getByRole("button", { name: /Aksi/ }).click();
    await p.getByRole("menuitem", { name: "Aktifkan" }).click();
    await p.getByText(`${dir.name} aktif kembali.`).waitFor({ timeout: 10000 }).catch(() => {});
    expect((await statusOf(dir.id)) !== "nonaktif", W, "Direksi tidak aktif lagi");

    // Form Ubah: peran Direksi dengan pilihan divisi direksi, Escape menutup.
    await rowOf(dir.username).getByRole("button", { name: /Aksi/ }).click();
    await p.getByRole("menuitem", { name: "Ubah" }).click();
    const role = p.locator("input[name=user-role][value=direksi]");
    await role.waitFor({ state: "attached", timeout: 5000 });
    expect(await role.isChecked(), W, "peran Direksi tidak terpilih di form");
    expect(await p.getByText("Divisi direksi", { exact: true }).isVisible(), W, "pilihan Divisi direksi tidak tampil");
    l = await layout(p);
    expect(!l.overflow && l.small.length === 0, `${W} tata letak form`, JSON.stringify(l));
    await p.keyboard.press("Escape");
    await ctx.close();
  }
} finally {
  for (const u of made) {
    await aApi.call("POST", `/users/${u.id}/deactivate`);
    const d = await aApi.call("POST", `/users/${u.id}/delete`, { confirm: u.username });
    expect(d.status === 204, `hapus ${u.username}`, `${d.status} ${JSON.stringify(d.body)}`);
  }
  await browser.close();
}

expect(errors.length === 0, "tanpa galat halaman", errors.join(" | "));
console.log(`Pemeriksaan: ${checks}, gagal: ${fails.length}`);
for (const f of fails) console.log("GAGAL", f);
process.exit(fails.length ? 1 : 0);
