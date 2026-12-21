// Uji revisi 71, 75, dan 76: To Do dan Panggil di kolom kiri papan Task sebagai panel lipat (docs/sprint.md).
// - Kolom kiri tampil bila kontainer papan 90rem (lebar 1920). Di 1920x1080 dan 1920x900 dengan 15 to do dan 20
//   anggota, To Do terbuka atau Panggil terbuka (dengan dan tanpa chip pilihan): kolom kiri tidak bergulir, kartu
//   tidak tumpang tindih dan tidak terpotong, dan tombol Panggil terlihat utuh tanpa menggulir. Di 1920x720 kolom kiri
//   boleh bergulir sejak revisi 76 (kepala profil kembali besar); hasilnya dicetak, dan tombol Panggil harus tercapai
//   setelah kolom digulir. Di 1920x560 kolom kirinya yang bergulir dan tombol Panggil tercapai.
// - 1280x720 dan 1440x900: kolom kiri tersembunyi; To Do dan Panggil lewat tombol di bar, panel tidak terpotong, dan
//   tombol Panggil di panel bar terlihat tanpa menggulir.
// - Hanya satu panel terbuka: membuka yang satu menutup yang lain, keduanya boleh tertutup, simpanan lama yang
//   membuka keduanya jadi To Do saja. Bawaan To Do terbuka, aria-expanded dan aria-controls, klik, Enter, Spasi,
//   ringkasan, Atur tidak membuka-tutup, status diingat setelah muat ulang, localStorage yang melempar galat memakai
//   bawaan, panah ke bawah yang berputar dan diam saat prefers-reduced-motion, satu pola kepala untuk kedua panel.
// - Kartu profil (revisi 76): foto besar di tengah, nama lalu divisi di bawahnya, Ubah profil selebar kartu di bawah,
//   ajakan "Jabatanmu belum diisi" bila jabatan kosong; hitungan Task saya grid 2x2 dengan label status tertulis,
//   kontras AA.
// Data: Manajer dev. To do uji "E2E r71 ..." ditambah sampai 15 yang belum selesai, satu di antaranya dicentang supaya
// kelompok Selesai muncul, lalu semuanya dihapus lagi lewat API. Daftar 20 anggota disuntik lewat route
// /api/panggil/targets karena hanya ukurannya yang diuji; tidak ada panggilan yang dikirim di uji ini.
// Cara menjalankan (dari scripts/e2e): E2E_BASE=http://localhost:5175 node uji-r71-panel.mjs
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
const errors = [];
const S = await session(browser, BASE, "manajer");
const A = await api(browser, BASE, S.state);
const added = [];

// 20 anggota tiruan untuk ukuran daftar Panggil. Nama sengaja panjang supaya chip terpotong dan "+n" muncul.
const PEOPLE = Array.from({ length: 20 }, (_, i) => ({
  id: 900000 + i,
  name: `Anggota Uji Panjang ${i + 1}`,
  username: `uji${i + 1}`,
  role: "staff",
  avatar_id: null,
}));

async function pageAt(width, height, init = {}, opts = {}) {
  const ctx = await browser.newContext({ storageState: S.state, viewport: { width, height }, ...opts });
  await ctx.addInitScript((v) => {
    for (const [k, x] of Object.entries(v)) localStorage.setItem(k, x);
  }, init);
  await ctx.route("**/api/panggil/targets*", (r) =>
    r.fulfill({ json: { pick_division: false, division_id: null, people: PEOPLE } }),
  );
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(`${width}x${height} ${e}`));
  p.on("console", (m) => m.type() === "error" && errors.push(`${width}x${height} console: ${m.text()}`));
  await p.goto(`${BASE}/task`);
  await p.waitForLoadState("networkidle");
  return { ctx, p };
}

// Kartu di kolom kiri: tinggi, isi terpotong, tumpang tindih, dan kepala panel di dalam kartunya.
async function sideReport(p) {
  return p.evaluate(() => {
    const side = document.querySelector("[data-testid=board-side]");
    if (!side || side.offsetParent === null) return null;
    const cards = [...side.children].map((c) => {
      const r = c.getBoundingClientRect();
      // Kepala panel lipat: tombol di dalam h2. Kartu profil tidak punya, jadi tidak diperiksa di sini.
      const head = c.querySelector("h2");
      const hr = c.querySelector("h2 > button")?.getBoundingClientRect();
      return {
        name: (head?.textContent ?? c.textContent ?? "").trim().slice(0, 20),
        top: r.top,
        bottom: r.bottom,
        height: r.height,
        clipped: c.scrollHeight > c.clientHeight + 1,
        headInside: !hr || (hr.top >= r.top - 0.5 && hr.bottom <= r.bottom + 0.5 && hr.height >= 40),
      };
    });
    const send = side.querySelector("[data-testid=panggil] button[type=submit]");
    const sr = send && send.offsetParent !== null ? send.getBoundingClientRect() : null;
    return {
      client: side.clientHeight,
      scroll: side.scrollHeight,
      overflowY: getComputedStyle(side).overflowY,
      cards,
      send: sr && { top: sr.top, bottom: sr.bottom, height: sr.height },
      vh: window.innerHeight,
    };
  });
}

function checkSide(rep, W) {
  expect(!!rep, W, "kolom kiri tidak tampil");
  if (!rep) return;
  for (const c of rep.cards) {
    expect(!c.clipped, W, `isi kartu ${c.name} terpotong`);
    expect(c.headInside, W, `kepala kartu ${c.name} tidak utuh (tinggi kartu ${Math.round(c.height)})`);
  }
  for (let i = 1; i < rep.cards.length; i++)
    expect(rep.cards[i].top >= rep.cards[i - 1].bottom - 0.5, W, `${rep.cards[i].name} menimpa ${rep.cards[i - 1].name}`);
  if (rep.scroll > rep.client + 1) expect(rep.overflowY === "auto", W, "isi lebih tinggi tetapi kolom tidak bergulir");
}

try {
  // 15 to do yang belum selesai, satu tambahan dicentang untuk kelompok Selesai.
  const list = async () => (await A.call("GET", "/todos")).body?.todos ?? [];
  let items = await list();
  const openNow = items.filter((i) => !i.done).length;
  for (let i = openNow; i < 15; i++) {
    const r = await A.call("POST", "/todos", { title: `E2E r71 ${i + 1}` });
    expect(r.status === 201 || r.status === 200, "tambah to do", `${r.status}`);
    if (r.body?.todo?.id) added.push(r.body.todo.id);
  }
  const doneOne = await A.call("POST", "/todos", { title: "E2E r71 selesai" });
  if (doneOne.body?.todo?.id) {
    added.push(doneOne.body.todo.id);
    await A.call("PUT", `/todos/${doneOne.body.todo.id}/done`, { done: true });
  }
  items = await list();
  const openCount = items.filter((i) => !i.done).length;
  expect(openCount >= 15, "data", `to do belum selesai ${openCount}, mau minimal 15`);

  const sideBtn = (p, name) => p.getByTestId("board-side").locator("h2 > button", { hasText: new RegExp(`^\\s*${name}`) });
  const expanded = async (btn) => (await btn.getAttribute("aria-expanded")) === "true";

  // 1. Kolom kiri di 1920: tidak bergulir di tinggi 720 sampai 1080, dengan To Do atau Panggil terbuka.
  for (const h of [1080, 900, 720]) {
    for (const which of ["todo", "panggil"]) {
      const W = `1920x${h} ${which === "todo" ? "To Do" : "Panggil"} terbuka`;
      const init = which === "todo" ? { "nvm-panel-todo": "1", "nvm-panel-panggil": "0" } : { "nvm-panel-todo": "0", "nvm-panel-panggil": "1" };
      const { ctx, p } = await pageAt(1920, h, init);
      await p.getByTestId("panggil").waitFor({ timeout: 8000 });
      await p.waitForTimeout(400);
      let rep = await sideReport(p);
      checkSide(rep, W);
      const scrolls = !!rep && rep.scroll > rep.client + 1;
      if (h === 720) {
        // Revisi 76: di 720 kolom kiri boleh bergulir; dilaporkan, dan tombol Panggil tetap tercapai.
        console.log(`${W}: kolom kiri ${scrolls ? `bergulir ${rep.scroll - rep.client} px` : "tidak bergulir"}`);
        if (which === "panggil" && scrolls) {
          await p.getByTestId("board-side").evaluate((el) => el.scrollTo(0, el.scrollHeight));
          rep = await sideReport(p);
        }
      } else expect(!scrolls, W, `kolom kiri bergulir (${rep?.scroll} > ${rep?.client})`);
      if (which === "panggil") {
        expect(!!rep?.send && rep.send.top >= 0 && rep.send.bottom <= h && rep.send.height >= 44, W, `tombol Panggil tidak terlihat utuh ${JSON.stringify(rep?.send)}`);
        // Daftar nama satu-satunya area gulir di panel; scrollbar tipis.
        const list = p.getByTestId("board-side").getByTestId("panggil-daftar");
        const sc = await list.evaluate((el) => ({ over: el.scrollHeight > el.clientHeight, y: getComputedStyle(el).overflowY, w: getComputedStyle(el).scrollbarWidth }));
        expect(sc.over && sc.y === "auto" && sc.w === "thin", W, `daftar nama bukan area gulir tipis ${JSON.stringify(sc)}`);
        // Pilih tiga orang: chip muncul satu baris dan tombol tetap terlihat.
        for (const n of [1, 2, 3]) await p.getByTestId("board-side").getByRole("checkbox", { name: `Anggota Uji Panjang ${n}`, exact: false }).first().check();
        await p.waitForTimeout(200);
        if (h === 720) await p.getByTestId("board-side").evaluate((el) => el.scrollTo(0, el.scrollHeight));
        rep = await sideReport(p);
        if (h !== 720) expect(!!rep && rep.scroll <= rep.client + 1, `${W} 3 dipilih`, `kolom kiri bergulir (${rep?.scroll} > ${rep?.client})`);
        expect(!!rep?.send && rep.send.bottom <= h, `${W} 3 dipilih`, `tombol Panggil tidak terlihat ${JSON.stringify(rep?.send)}`);
        const chips = p.getByTestId("board-side").getByRole("list", { name: "Orang dipilih" });
        const tops = await chips.locator(":scope > li").evaluateAll((els) => [...new Set(els.map((e) => Math.round(e.getBoundingClientRect().top)))]);
        expect(tops.length === 1, `${W} 3 dipilih`, `chip lebih dari satu baris ${tops}`);
      }
      const lay = await layout(p);
      expect(!lay.overflow && lay.small.length === 0, W, `tata letak ${JSON.stringify(lay)}`);
      await ctx.close();
    }
  }

  // 1b. Layar lebih pendek: kolom kirinya yang bergulir, panel tidak digencet, dan tombol Panggil tercapai.
  {
    const W = "1920x560 Panggil terbuka";
    const { ctx, p } = await pageAt(1920, 560, { "nvm-panel-todo": "0", "nvm-panel-panggil": "1" });
    await p.getByTestId("panggil").waitFor({ timeout: 8000 });
    await p.waitForTimeout(400);
    const rep = await sideReport(p);
    checkSide(rep, W);
    expect(!!rep && rep.scroll > rep.client && rep.overflowY === "auto", W, "kolom kiri tidak bergulir di layar pendek");
    const side = p.getByTestId("board-side");
    await side.evaluate((el) => el.scrollTo(0, el.scrollHeight));
    const send = await side.getByTestId("panggil").locator("button[type=submit]").boundingBox();
    expect(!!send && send.y + send.height <= 560 + 1, W, `tombol Panggil tidak tercapai setelah kolom digulir (${JSON.stringify(send)})`);
    await ctx.close();
  }

  // 2. 1280x720 dan 1440x900: kolom kiri tersembunyi, panel di bar tidak terpotong, tombol Panggil terlihat.
  for (const [w, h] of [
    [1280, 720],
    [1440, 900],
  ]) {
    const W = `${w}x${h}`;
    const { ctx, p } = await pageAt(w, h);
    expect((await sideReport(p)) === null, W, "kolom kiri tampil, padahal kontainer papan di bawah 90rem");
    for (const [label, name] of [
      [/^To Do/, "To Do"],
      ["Panggil", "Panggil"],
    ]) {
      await p.getByRole("button", { name: label, exact: typeof label === "string" }).first().click();
      const panel = p.getByRole("dialog", { name });
      await panel.waitFor({ timeout: 5000 });
      await p.waitForTimeout(300);
      const cut = await panel.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { clipped: el.scrollHeight > el.clientHeight + 1 && getComputedStyle(el).overflowY !== "auto", left: r.left, right: r.right };
      });
      expect(!cut.clipped && cut.left >= 0 && cut.right <= w + 1, `${W} panel ${name}`, JSON.stringify(cut));
      if (name === "Panggil") {
        await panel.getByRole("checkbox", { name: /^Anggota Uji Panjang 1 / }).check();
        const send = await panel.locator("button[type=submit]").boundingBox();
        expect(!!send && send.y >= 0 && send.y + send.height <= h, `${W} panel Panggil`, `tombol Panggil di luar layar ${JSON.stringify(send)}`);
      }
      await p.keyboard.press("Escape");
    }
    const lay = await layout(p);
    expect(!lay.overflow, W, "gulir horizontal");
    await ctx.close();
  }

  // 3. Panel lipat di 1920x1080 dengan status bawaan.
  {
    const W = "panel";
    const { ctx, p } = await pageAt(1920, 1080);
    await p.evaluate(() => {
      localStorage.removeItem("nvm-panel-todo");
      localStorage.removeItem("nvm-panel-panggil");
    });
    await p.reload();
    await p.waitForLoadState("networkidle");
    const side = p.getByTestId("board-side");
    const todoBtn = sideBtn(p, "To Do");
    const callBtn = sideBtn(p, "Panggil");
    await callBtn.waitFor({ timeout: 8000 });
    expect(await expanded(todoBtn), W, "bawaan To Do tidak terbuka");
    expect(!(await expanded(callBtn)), W, "bawaan Panggil tidak tertutup");
    for (const [btn, label] of [
      [todoBtn, "To Do"],
      [callBtn, "Panggil"],
    ]) {
      const id = await btn.getAttribute("aria-controls");
      expect(!!id && (await p.locator(`[id="${id}"]`).count()) === 1, W, `aria-controls ${label} tidak menunjuk isi`);
      const box = await btn.boundingBox();
      expect(!!box && box.height >= 44, W, `tinggi kepala ${label} ${box?.height}`);
      expect(await btn.evaluate((el) => el.closest("h2") !== null), W, `kepala ${label} tidak di dalam judul`);
      // Panah ke bawah (bukan ">"), satu pola untuk kedua panel.
      const d = await btn.locator("svg path").getAttribute("d");
      expect(d === "m6 9 6 6 6-6", W, `panah ${label} "${d}"`);
    }
    // Satu pola kepala: kelas tombol dan latar kartu sama untuk To Do dan Panggil.
    const look = async (btn) =>
      btn.evaluate((el) => {
        const card = el.closest("[data-testid=board-side] > *");
        return { cls: el.className, bg: getComputedStyle(card).backgroundColor, border: getComputedStyle(card).borderTopColor };
      });
    const [lt, lc] = [await look(todoBtn), await look(callBtn)];
    expect(lt.cls === lc.cls && lt.bg === lc.bg && lt.border === lc.border, W, `gaya kepala beda ${JSON.stringify([lt, lc])}`);
    const todoBody = p.locator(`[id="${await todoBtn.getAttribute("aria-controls")}"]`);
    const callBody = p.locator(`[id="${await callBtn.getAttribute("aria-controls")}"]`);

    // Ringkasan.
    // textContent menyambung span tanpa spasi; nama aksesibelnya tetap berspasi karena span-nya item flex.
    const todoSum = ((await todoBtn.textContent()) ?? "").replace(/\s+/g, " ").trim();
    expect(new RegExp(`^To Do\\s*${openCount} tersisa$`).test(todoSum), W, `ringkasan To Do "${todoSum}", mau "${openCount} tersisa"`);
    await p.waitForFunction(() => !/Memuat/.test(document.querySelector("[data-testid=board-side] [data-testid=panggil] h2")?.textContent ?? ""));
    const callSum = ((await callBtn.textContent()) ?? "").replace(/\s+/g, " ").trim();
    expect(/^Panggil\s*20 orang di divisi$/.test(callSum), W, `ringkasan Panggil "${callSum}"`);
    const k = await contrastOf(callBtn.locator("span").nth(1));
    expect(k >= 4.5, W, `kontras ringkasan Panggil ${k.toFixed(2)}`);

    // Hanya satu panel terbuka: membuka Panggil menutup To Do, dan sebaliknya.
    // Tailwind v4 memutar lewat properti rotate, bukan transform.
    const rot = (btn) => btn.locator("svg").evaluate((el) => getComputedStyle(el).rotate);
    const rotClosed = await rot(callBtn);
    await callBtn.click();
    expect((await expanded(callBtn)) && (await callBody.isVisible()), W, "klik tidak membuka Panggil");
    expect(!(await expanded(todoBtn)) && !(await todoBody.isVisible()), W, "To Do tetap terbuka saat Panggil dibuka");
    await p.waitForTimeout(250);
    expect((await rot(callBtn)) !== rotClosed, W, "panah Panggil tidak berputar saat terbuka");
    await todoBtn.click();
    expect((await expanded(todoBtn)) && !(await expanded(callBtn)) && !(await callBody.isVisible()), W, "membuka To Do tidak menutup Panggil");
    // Keyboard: Enter menutup To Do (keduanya boleh tertutup), Spasi membuka lagi.
    await todoBtn.focus();
    await p.keyboard.press("Enter");
    expect(!(await expanded(todoBtn)) && !(await todoBody.isVisible()) && !(await expanded(callBtn)), W, "Enter tidak menutup To Do");
    await p.keyboard.press("Space");
    expect((await expanded(todoBtn)) && (await todoBody.isVisible()), W, "Spasi tidak membuka To Do");
    const focusOk = await todoBtn.evaluate((el) => el === document.activeElement && getComputedStyle(el).outlineStyle !== "none");
    expect(focusOk, W, "fokus keyboard di kepala To Do tidak terlihat");

    // Atur tidak membuka-tutup; Bersihkan ada di dalam isi panel, bukan di kepala.
    const atur = side.getByRole("button", { name: "Atur", exact: true });
    await atur.click();
    expect((await expanded(todoBtn)) && (await atur.getAttribute("aria-pressed")) === "true", W, "Atur memicu buka-tutup");
    await atur.click();
    const bersih = todoBody.getByRole("button", { name: "Bersihkan", exact: true });
    expect((await bersih.count()) === 1, W, "Bersihkan tidak ada di dalam panel To Do");

    // Panah berputar dengan transisi singkat.
    const dur = await todoBtn.locator("svg").evaluate((el) => parseFloat(getComputedStyle(el).transitionDuration) || 0);
    expect(dur > 0 && dur <= 0.2, W, `transisi panah ${dur}s`);

    // Kartu profil revisi 76: foto besar di tengah, nama di bawahnya, Ubah profil selebar kartu di bawah nama.
    const prof = side.locator("> section").first();
    const pbox = await prof.boundingBox();
    const avatar = await prof.locator("[aria-hidden=true], img").first().boundingBox();
    const nameBox = await prof.getByText(S.user.name, { exact: true }).first().boundingBox();
    const edit = await prof.getByRole("button", { name: "Ubah profil" }).boundingBox();
    const mid = (b) => b.x + b.width / 2;
    expect(!!avatar && avatar.height >= 72 && Math.abs(mid(avatar) - mid(pbox)) < 4, W, `foto profil tidak besar di tengah ${JSON.stringify([avatar, pbox])}`);
    expect(!!nameBox && nameBox.y > avatar.y + avatar.height - 1, W, "nama tidak di bawah foto");
    expect(!!edit && edit.y > nameBox.y && edit.width >= pbox.width - 40, W, `Ubah profil bukan tombol lebar di bawah nama ${JSON.stringify(edit)}`);
    const ajakan = prof.getByRole("button", { name: /Jabatanmu belum diisi/ });
    expect((await ajakan.count()) === (S.user.job_title ? 0 : 1), W, `ajakan jabatan ${await ajakan.count()}, jabatan "${S.user.job_title ?? ""}"`);
    const cells = prof.getByRole("list").getByRole("button");
    const boxes = await cells.evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), r.height]; }));
    expect(boxes.length === 4 && new Set(boxes.map((b) => b[0])).size === 2 && new Set(boxes.map((b) => b[1])).size === 2, W, `hitungan bukan grid 2x2 ${JSON.stringify(boxes)}`);
    expect(boxes.every((b) => b[2] >= 44), W, "sel hitungan di bawah 44 px");
    for (const [i, label] of ["Requested", "On Progress", "Ready", "Completed"].entries()) {
      const cell = cells.nth(i);
      const name = (await cell.textContent()) ?? "";
      expect(name.includes(label), W, `sel ${i} tanpa label ${label}: "${name}"`);
      const kc = await contrastOf(cell.locator("span").first());
      const kn = await contrastOf(cell.locator("span").nth(1));
      expect(kc >= 4.5 && kn >= 4.5, W, `kontras sel ${label} ${kc.toFixed(2)} / ${kn.toFixed(2)}`);
    }

    // Diingat setelah muat ulang: To Do tertutup, Panggil terbuka.
    await callBtn.click();
    await p.reload();
    await p.waitForLoadState("networkidle");
    await callBtn.waitFor({ timeout: 8000 });
    expect(!(await expanded(todoBtn)) && (await expanded(callBtn)), W, "status tidak diingat setelah muat ulang");
    checkSide(await sideReport(p), `${W} To Do tertutup`);
    await ctx.close();
  }

  // 3b. Simpanan lama yang membuka keduanya: hanya To Do yang terbuka.
  {
    const W = "simpanan lama";
    const { ctx, p } = await pageAt(1920, 1080, { "nvm-panel-todo": "1", "nvm-panel-panggil": "1" });
    const callBtn = sideBtn(p, "Panggil");
    await callBtn.waitFor({ timeout: 8000 });
    expect((await expanded(sideBtn(p, "To Do"))) && !(await expanded(callBtn)), W, "dua panel terbuka bersamaan");
    await ctx.close();
  }

  // 4. Gerakan dikurangi: panah tanpa transisi.
  {
    const ctx = await browser.newContext({ storageState: S.state, viewport: { width: 1920, height: 1080 }, reducedMotion: "reduce" });
    const p = await ctx.newPage();
    await p.goto(`${BASE}/task`);
    const arrow = p.getByTestId("board-side").locator("h2 > button", { hasText: /^\s*To Do/ }).locator("svg");
    await arrow.waitFor({ timeout: 8000 });
    const dur = await arrow.evaluate((el) => parseFloat(getComputedStyle(el).transitionDuration) || 0);
    expect(dur <= 0.001, "gerakan dikurangi", `transisi panah ${dur}s`);
    await ctx.close();
  }

  // 5. localStorage melempar galat: panel memakai bawaan dan tetap bisa dibuka-tutup.
  {
    const W = "localStorage diblokir";
    const ctx = await browser.newContext({ storageState: S.state, viewport: { width: 1920, height: 1080 } });
    // Hanya kunci panel yang melempar galat, supaya yang diuji penanganan di panel ini, bukan bagian lain aplikasi.
    await ctx.addInitScript(() => {
      const get = Storage.prototype.getItem;
      const set = Storage.prototype.setItem;
      Storage.prototype.getItem = function (k) {
        if (String(k).startsWith("nvm-panel-")) throw new Error("diblokir");
        return get.call(this, k);
      };
      Storage.prototype.setItem = function (k, v) {
        if (String(k).startsWith("nvm-panel-")) throw new Error("diblokir");
        return set.call(this, k, v);
      };
    });
    const p = await ctx.newPage();
    const own = [];
    p.on("pageerror", (e) => own.push(String(e)));
    await p.goto(`${BASE}/task`);
    const side = p.getByTestId("board-side");
    const callBtn = side.locator("h2 > button", { hasText: /^\s*Panggil/ });
    await callBtn.waitFor({ timeout: 8000 });
    expect((await side.locator("h2 > button", { hasText: /^\s*To Do/ }).getAttribute("aria-expanded")) === "true", W, "To Do tidak memakai bawaan");
    expect((await callBtn.getAttribute("aria-expanded")) === "false", W, "Panggil tidak memakai bawaan");
    await callBtn.click();
    expect((await callBtn.getAttribute("aria-expanded")) === "true", W, "tidak bisa dibuka");
    expect(own.length === 0, W, own.join(" | ").slice(0, 300));
    await ctx.close();
  }

  // 6. Ponsel tetap lewat menu Lainnya: kolom kiri tidak tampil.
  {
    const ctx = await browser.newContext({ storageState: S.state, viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true });
    const p = await ctx.newPage();
    await p.goto(`${BASE}/task`);
    await p.waitForLoadState("networkidle");
    expect((await sideReport(p)) === null, "360", "kolom kiri tampil di ponsel");
    await ctx.close();
  }

  expect(errors.length === 0, "console", errors.join(" | ").slice(0, 400));
} finally {
  // Hapus lewat awalan judul juga, supaya run yang berhenti di tengah tidak meninggalkan to do uji.
  const left = ((await A.call("GET", "/todos")).body?.todos ?? []).filter((t) => t.title.startsWith("E2E r71 "));
  for (const id of new Set([...added, ...left.map((t) => t.id)])) await A.call("DELETE", `/todos/${id}`);
  await browser.close();
}

for (const f of fails) console.log("FAIL", f);
console.log(`pemeriksaan: ${checks}, gagal: ${fails.length}, login sungguhan: ${realLogins}`);
process.exit(fails.length ? 1 : 0);
