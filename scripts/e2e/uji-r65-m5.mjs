// Uji revisi 65 M5 (Pengguna, Audit log, Profil, Pengaturan, lonceng di ponsel, docs/mobile.md bagian 4 "Lonceng dan
// permintaan" dan "Pengguna, Pengaturan, Audit log, Profil"). Ponsel 320x568, 360x800, 390x844, 412x915 (isMobile,
// sentuh, DPR 2) dan desktop 1024 dan 1280:
// - Pengguna ponsel: satu akun satu baris ringkas, kelompok divisi bisa dilipat, ketuk baris membuka lembar detail
//   berisi username, login terakhir, dan aksi; fokus kembali ke baris; form Tambah pengguna dengan simulasi keyboard;
//   alur Ubah lewat lembar detail (360) pada akun uji yang dibuat dan dihapus lagi lewat API;
// - Audit log ponsel: dikelompokkan per hari dengan baris ringkas, filter jenis aksi lewat tombol Filter;
// - Profil ponsel: Ganti password dilipat, dibuka dengan ketukan, validasi tampil;
// - Pengaturan ponsel: form Tambah divisi sebagai lembar dengan Simpan di atas keyboard;
// - lonceng: "Tandai semua dibaca" di bawah panel, Tolak permintaan sebagai lembar dengan simulasi keyboard dan
//   penolakan sungguhan pada task uji (dihapus di akhir);
// - desktop: tabel Pengguna dan Audit log, Ganti password terbuka, aksi lonceng di atas, dialog di tengah.
//
// Cara menjalankan (dari scripts/e2e, backend uji 8082 dan Vite 5175):
//   E2E_BASE=http://localhost:5175 node uji-r65-m5.mjs
import { chromium } from "playwright-core";
import { api, layout, realLogins, session } from "./sesi.mjs";

const BASE = process.env.E2E_BASE || "http://localhost:5173";
const browser = await chromium.launch({ channel: "msedge", headless: true });
let checks = 0;
const fails = [];
const expect = (ok, where, msg) => {
  checks++;
  if (!ok) fails.push(`${where}: ${msg}`);
};

const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const SIZES = [
  [320, 568],
  [360, 800],
  [390, 844],
  [412, 915],
  [1024, 768],
  [1280, 800],
];

const S = {
  direksi: await session(browser, BASE, "direksi"),
  manajer: await session(browser, BASE, "manajer"),
  staf: await session(browser, BASE, "staf"),
};
const D = await api(browser, BASE, S.direksi.state);
const M = await api(browser, BASE, S.manajer.state);
const T = await api(browser, BASE, S.staf.state);
const errors = [];
const stamp = Date.now();
const tasks = [];
const madeUsers = [];

async function open(role, width, height) {
  const phone = width < 768;
  const ctx = await browser.newContext({
    storageState: S[role].state,
    viewport: { width, height },
    locale: "id-ID",
    timezoneId: "Asia/Jakarta",
    ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2, userAgent: ANDROID } : {}),
  });
  await ctx.addInitScript(() => {
    try {
      localStorage.setItem("nvm-push-ajakan", String(Date.now() + 7 * 864e5));
    } catch {}
  });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(`${width} ${e.message}`));
  p.on("console", (m) => m.type() === "error" && errors.push(`${width} ${m.text()}`));
  return { ctx, p };
}

const smallInputs = (p) =>
  p.evaluate(() =>
    [...document.querySelectorAll("input, select, textarea")]
      .filter((el) => !["checkbox", "radio", "range", "color", "file", "hidden"].includes(el.type))
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 2 && r.height > 2 && getComputedStyle(el).visibility !== "hidden";
      })
      .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 16)
      .map((el) => `${el.id || el.name || el.type} ${getComputedStyle(el).fontSize}`),
  );

async function checkLayout(p, W, where, phone) {
  const lay = await layout(p);
  expect(!lay.overflow && lay.small.length === 0, `${W} ${where} tata letak`, JSON.stringify(lay));
  if (phone) {
    const small = await smallInputs(p);
    expect(small.length === 0, `${W} ${where} isian 16 px`, small.join(", "));
  }
}

async function sheetCheck(p, W, where, dialog) {
  await p.waitForTimeout(300);
  const b = await dialog.boundingBox();
  const vw = await p.evaluate(() => [innerWidth, innerHeight]);
  expect(
    !!b && Math.abs(b.y + b.height - vw[1]) <= 2 && Math.abs(b.width - vw[0]) <= 1 && b.x <= 1,
    `${W} ${where} lembar dari bawah`,
    `${JSON.stringify(b)} layar ${vw}`,
  );
}

async function centerCheck(p, W, where, dialog, width, height) {
  await p.waitForTimeout(300);
  const b = await dialog.boundingBox();
  expect(!!b && b.y > 8 && b.y + b.height < height - 8 && b.width < width - 100, `${W} ${where} dialog di tengah`, JSON.stringify(b));
}

// Keyboard iPhone ditiru seperti uji M1 sampai M4: visualViewport dipendekkan, tombol harus di atas batasnya.
async function keyboardCheck(p, W, where, field, button, height) {
  await field.focus();
  const visible = Math.round(height * 0.58);
  await p.evaluate((h) => {
    Object.defineProperty(window.visualViewport, "height", { configurable: true, get: () => h });
    window.visualViewport.dispatchEvent(new Event("resize"));
  }, visible);
  await p.waitForTimeout(200);
  const b = await button.boundingBox();
  expect(b && b.y > 0 && b.y + b.height <= visible + 1, `${W} ${where} tombol di atas keyboard`, `${JSON.stringify(b)} batas ${visible}`);
  const f = await field.boundingBox();
  expect(f && f.y >= 0 && f.y + f.height <= visible + 1, `${W} ${where} isian terlihat saat keyboard`, JSON.stringify(f));
  await p.evaluate(() => {
    delete window.visualViewport.height;
    window.visualViewport.dispatchEvent(new Event("resize"));
  });
  await p.waitForTimeout(100);
}

const focused = (l) => l.evaluate((el) => el === document.activeElement);

// Akun uji untuk alur Ubah di 360; dihapus lagi (nonaktif lalu hapus) di akhir.
const div = (await D.call("GET", "/divisions")).body.divisions.find((d) => d.is_active)?.id;
const uname = `uji.m5.${stamp}`;
const made = await D.call("POST", "/users", {
  name: `Uji M5 ${stamp}`,
  username: uname,
  role: "staff",
  division_id: div,
  password: "rahasia-uji-m5-65",
});
if (made.status === 201 || made.status === 200) madeUsers.push({ id: made.body.id ?? made.body.user?.id, username: uname });
else fails.push(`siapkan akun uji: ${made.status} ${JSON.stringify(made.body)}`);

try {
  for (const [width, height] of SIZES) {
    const W = `${width}px`;
    const phone = width < 768;

    // Pengguna.
    {
      const { ctx, p } = await open("direksi", width, height);
      await p.goto(`${BASE}/pengguna`);
      await p.locator("[data-testid=user-group-head]:visible").first().waitFor({ timeout: 10000 });
      const rows = p.locator("[data-testid=user-row]");
      if (width < 1024) {
        expect(!(await p.locator("table").isVisible()), `${W} pengguna tanpa tabel`, "tabel tampil");
        const n = await rows.count();
        expect(n > 0, `${W} pengguna ada baris`, "kosong");
        const hs = await rows.evaluateAll((els) => els.slice(0, 10).map((e) => e.getBoundingClientRect().height));
        expect(hs.every((h) => h <= 72), `${W} baris ringkas`, `tinggi ${hs.join(", ")}`);
        await checkLayout(p, W, "pengguna", phone);

        const head = p.locator("[data-testid=user-group-head]:visible").first().getByRole("button");
        expect((await head.getAttribute("aria-expanded")) === "true", `${W} kelompok terbuka`, "tertutup");
        const list = p.locator(`#${await head.getAttribute("aria-controls")}`);
        await head.click();
        expect((await head.getAttribute("aria-expanded")) === "false" && !(await list.isVisible()), `${W} kelompok dilipat`, "masih terbuka");
        await head.click();
        expect(await list.isVisible(), `${W} kelompok dibuka lagi`, "tertutup");

        const target = madeUsers[0] ? rows.filter({ hasText: `Uji M5 ${stamp}` }) : rows.first();
        const rowBtn = target.first().getByRole("button").first();
        await rowBtn.scrollIntoViewIfNeeded();
        await rowBtn.click();
        const detail = p.locator("dialog[open]");
        await detail.waitFor({ timeout: 3000 });
        if (phone) await sheetCheck(p, W, "detail pengguna", detail);
        else await centerCheck(p, W, "detail pengguna", detail, width, height);
        const dl = detail.getByTestId("user-detail");
        expect(madeUsers[0] ? ((await dl.textContent()) ?? "").includes(uname) : true, `${W} detail berisi username`, (await dl.textContent()) ?? "");
        expect(((await dl.textContent()) ?? "").includes("Login terakhir"), `${W} detail berisi login terakhir`, "tidak ada");
        const acts = detail.locator("button");
        const small = await acts.evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height < 44).length);
        expect(small === 0 && (await detail.getByRole("button", { name: "Ubah", exact: true }).count()) === 1, `${W} aksi di lembar`, `kecil ${small}`);
        await p.keyboard.press("Escape");
        await p.waitForTimeout(200);
        expect(await focused(rowBtn), `${W} fokus kembali ke baris`, "tidak");

        if (width === 360 && madeUsers[0]) {
          await rowBtn.click();
          await detail.getByRole("button", { name: "Ubah", exact: true }).click();
          const form = p.getByRole("dialog", { name: "Ubah pengguna" });
          await form.waitFor({ timeout: 5000 });
          const nameField = form.locator("#user-name");
          await keyboardCheck(p, W, "form Ubah pengguna", nameField, form.getByRole("button", { name: "Simpan perubahan" }), height);
          await nameField.fill(`Uji M5 ${stamp} ubah`);
          await form.getByRole("button", { name: "Simpan perubahan" }).click();
          await form.waitFor({ state: "hidden", timeout: 8000 }).catch(() => {});
          await p.waitForTimeout(500);
          expect((await rows.filter({ hasText: `Uji M5 ${stamp} ubah` }).count()) === 1, `${W} alur Ubah tersimpan`, "nama baru tidak tampil");
        }

        await p.getByTestId("aksi-utama").getByRole("button", { name: "Tambah pengguna" }).click();
        const add = p.getByRole("dialog", { name: "Tambah pengguna" });
        await add.waitFor({ timeout: 5000 });
        await keyboardCheck(p, W, "form Tambah pengguna", add.locator("#user-name"), add.getByRole("button", { name: "Buat akun" }), height);
        await add.getByRole("button", { name: "Buat akun" }).click();
        expect(await add.getByRole("alert").first().isVisible().catch(() => false), `${W} validasi Tambah pengguna`, "tidak tampil");
        await p.keyboard.press("Escape");
      } else {
        expect(await p.locator("table").isVisible(), `${W} tabel pengguna`, "tidak terlihat");
        expect((await rows.count()) === 0 || !(await rows.first().isVisible()), `${W} tanpa baris ringkas`, "tampil");
        await checkLayout(p, W, "pengguna", false);
      }
      await ctx.close();
    }

    // Audit log.
    {
      const { ctx, p } = await open("direksi", width, height);
      await p.goto(`${BASE}/audit-log`);
      await p.waitForLoadState("networkidle");
      const days = p.getByTestId("audit-day");
      if (width < 1024) {
        await days.first().waitFor({ timeout: 10000 });
        expect(!(await p.locator("table").isVisible()), `${W} audit tanpa tabel`, "tabel tampil");
        const hs = await p.getByTestId("audit-row").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
        const avg = hs.reduce((a, b) => a + b, 0) / Math.max(1, hs.length);
        expect(hs.length > 0 && avg < 110, `${W} baris audit ringkas`, `rata-rata ${Math.round(avg)} px dari ${hs.length}`);
        const labels = await days.allTextContents();
        expect(new Set(labels).size === labels.length, `${W} satu kepala per hari`, labels.join(" | "));
        await checkLayout(p, W, "audit", phone);
        if (phone) await p.getByRole("button", { name: /^Filter/ }).click();
        await p.locator("#audit-category").selectOption("account");
        await p.waitForLoadState("networkidle");
        await p.waitForTimeout(300);
        const after = await p.getByTestId("audit-row").count();
        const empty = await p.getByText("Tidak ada catatan yang cocok dengan filter ini.").isVisible().catch(() => false);
        expect(after > 0 || empty, `${W} filter audit`, "tidak ada hasil maupun keadaan kosong");
        if (phone) expect((await p.getByRole("button", { name: /^Filter\s*\(1\)/ }).count()) === 1, `${W} jumlah filter di tombol`, "tidak");
      } else {
        await p.locator("table").waitFor({ timeout: 10000 });
        expect(!(await days.first().isVisible().catch(() => false)), `${W} audit tanpa kepala hari`, "tampil");
        await checkLayout(p, W, "audit", false);
      }
      await ctx.close();
    }

    // Profil.
    {
      const { ctx, p } = await open("staf", width, height);
      await p.goto(`${BASE}/profil`);
      await p.getByRole("heading", { name: "Ganti password" }).waitFor({ timeout: 10000 });
      const cur = p.locator("#profile-current");
      if (phone) {
        const t = p.getByRole("button", { name: "Ganti password" });
        expect((await t.getAttribute("aria-expanded")) === "false" && !(await cur.isVisible()), `${W} ganti password dilipat`, "terbuka");
        await checkLayout(p, W, "profil", true);
        await t.click();
        expect((await t.getAttribute("aria-expanded")) === "true" && (await cur.isVisible()), `${W} ganti password dibuka`, "tertutup");
      } else {
        expect((await p.getByRole("button", { name: "Ganti password" }).count()) === 0 && (await cur.isVisible()), `${W} ganti password terbuka`, "dilipat");
      }
      await cur.fill("bukan-password");
      await p.locator("#profile-new").fill("password-baru-satu");
      await p.locator("#profile-confirm").fill("password-baru-dua");
      await p.getByRole("button", { name: "Simpan password" }).click();
      expect(await p.getByRole("alert").first().isVisible().catch(() => false), `${W} validasi ganti password`, "tidak tampil");
      await checkLayout(p, W, "profil terbuka", phone);
      await ctx.close();
    }

    // Pengaturan.
    {
      const { ctx, p } = await open("direksi", width, height);
      await p.goto(`${BASE}/pengaturan`);
      await p.getByRole("button", { name: "Tambah divisi", exact: true }).waitFor({ timeout: 10000 });
      await checkLayout(p, W, "pengaturan", phone);
      await p.getByRole("button", { name: "Tambah divisi", exact: true }).click();
      const dlg = p.locator("dialog[open]");
      await dlg.waitFor({ timeout: 3000 });
      if (phone) {
        await sheetCheck(p, W, "Tambah divisi", dlg);
        await keyboardCheck(p, W, "Tambah divisi", dlg.locator("input").first(), dlg.getByRole("button", { name: "Simpan" }), height);
      } else await centerCheck(p, W, "Tambah divisi", dlg, width, height);
      await p.keyboard.press("Escape");
      await ctx.close();
    }

    // Lonceng dan Tolak permintaan.
    {
      const created = await M.call("POST", "/tasks", { title: `E2E r65 M5 ${stamp} ${width}`, urgency: "low", pic_ids: [S.staf.user.id] });
      const id = created.body.id;
      tasks.push(id);
      await M.call("POST", "/notifications/read-all");
      const req = await T.call("POST", `/tasks/${id}/requests`, { kind: "delete", reason: "Tidak jadi dipakai" });
      expect(req.status === 201 || req.status === 200, `${W} siapkan permintaan`, `${req.status}`);

      const { ctx, p } = await open("manajer", width, height);
      await p.goto(`${BASE}/task`);
      await p.getByTestId("notif-bell").click();
      const panel = p.getByTestId("notif-panel");
      await panel.waitFor({ timeout: 5000 });
      const item = panel.getByTestId("notif-item").filter({ hasText: `E2E r65 M5 ${stamp} ${width}` });
      await item.first().waitFor({ timeout: 8000 });
      const markAll = panel.getByRole("button", { name: "Tandai semua dibaca" });
      expect((await markAll.count()) === 1, `${W} satu tombol Tandai semua dibaca`, `${await markAll.count()}`);
      const mb = await markAll.boundingBox();
      const pb = await panel.boundingBox();
      const list = await panel.getByTestId("notif-list").boundingBox();
      if (phone) {
        expect(!!mb && !!pb && mb.y + mb.height >= pb.y + pb.height - 72 && mb.y > list.y, `${W} Tandai semua dibaca di bawah`, `${JSON.stringify(mb)} panel ${JSON.stringify(pb)}`);
        expect(!!mb && mb.height >= 44 && mb.width >= width - 40, `${W} Tandai semua dibaca lebar`, JSON.stringify(mb));
      } else {
        expect(!!mb && !!list && mb.y < list.y, `${W} Tandai semua dibaca di atas`, JSON.stringify(mb));
      }
      await checkLayout(p, W, "lonceng", phone);

      await item.first().getByRole("button", { name: "Tolak permintaan" }).click();
      const dlg = p.getByRole("dialog", { name: "Tolak permintaan" });
      await dlg.waitFor({ timeout: 3000 });
      if (phone) {
        await sheetCheck(p, W, "Tolak permintaan", dlg);
        await keyboardCheck(p, W, "Tolak permintaan", dlg.getByLabel("Alasan penolakan"), dlg.getByRole("button", { name: "Tolak permintaan" }), height);
      } else await centerCheck(p, W, "Tolak permintaan", dlg, width, height);
      await dlg.getByLabel("Alasan penolakan").fill("Masih dipakai");
      await dlg.getByRole("button", { name: "Tolak permintaan" }).click();
      await dlg.waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});
      await p.waitForTimeout(400);
      expect(((await item.first().textContent()) ?? "").includes("Sudah ditolak."), `${W} permintaan ditolak`, "item tidak berubah");
      if ((await markAll.count()) === 1) {
        await markAll.click();
        await p.waitForTimeout(400);
        expect((await markAll.count()) === 0, `${W} tandai semua dibaca`, "tombol masih ada");
      }
      await ctx.close();
    }
  }
} catch (e) {
  fails.push(`galat: ${e.stack || e.message}`);
} finally {
  for (const id of tasks) {
    const t = (await M.call("GET", `/tasks/${id}`)).body?.task;
    if (t) await M.call("DELETE", `/tasks/${id}?version=${t.version}`).catch(() => {});
  }
  await T.call("POST", "/notifications/read-all").catch(() => {});
  await M.call("POST", "/notifications/read-all").catch(() => {});
  for (const u of madeUsers) {
    await D.call("POST", `/users/${u.id}/deactivate`).catch(() => {});
    const r = await D.call("POST", `/users/${u.id}/delete`, { confirm: u.username }).catch((e) => ({ status: e.message }));
    if (r.status !== 200 && r.status !== 204) fails.push(`hapus akun uji ${u.username}: ${r.status}`);
  }
  await browser.close();
}

if (errors.length) fails.push(`console: ${errors.slice(0, 5).join(" | ")}`);
for (const f of fails) console.log(`GAGAL ${f}`);
console.log(`pemeriksaan: ${checks}, gagal: ${fails.length}, login sungguhan: ${realLogins}`);
process.exit(fails.length ? 1 : 0);
