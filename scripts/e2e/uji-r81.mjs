// Uji browser revisi 81. A: sebut orang di komentar Whiteboard (daftar @ lewat keyboard, klik, dan sentuh; nama
// tebal; disimpan sebagai <@id>; ditolak server bila orangnya tidak boleh melihat papan atau lebih dari 20; lonceng
// Manajer membuka papan di kartu dan komentarnya; realtime ke panel orang lain; jenis bisa dibisukan). B: Ajak ke
// tampilanku dengan dua browser (Staf dan Manajer): pengikut ikut posisi dan zoom, banner, jumlah pengikut, berhenti
// lewat geser dan Escape, yang terakhir mengajak menang, Selesai melepas. Desktop 1280 dan ponsel 360 (banner di
// atas bar bawah, reduced motion, tanpa gulir horizontal).
//
// Cara menjalankan (dari scripts/e2e; sesi dari scripts/e2e/.auth atau variabel DEV_* seperti uji13.mjs):
//   E2E_BASE=http://localhost:5175 node uji-r81.mjs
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

const staf = await session(browser, BASE, "staf");
const manajer = await session(browser, BASE, "manajer");
const sApi = await api(browser, BASE, staf.state);
const mApi = await api(browser, BASE, manajer.state);
const holders = [];
const saved = (p) =>
  p.waitForFunction(() => document.querySelector("[data-testid=wb-save]")?.textContent?.trim() === "Tersimpan", null, { timeout: 15000 }).catch(() => {});
const doc = (text) => ({ doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] } });
// Zoom dan titik tengah layar dari transform dunia, untuk membandingkan tampilan dua browser.
const viewOf = (p) =>
  p.evaluate(() => {
    const w = document.querySelector(".wb-canvas [style*='scale(']");
    const m = /translate\(([-\d.]+)px, ([-\d.]+)px\) scale\(([-\d.]+)\)/.exec(w?.style.transform ?? "");
    const c = document.querySelector(".wb-canvas").getBoundingClientRect();
    if (!m) return null;
    const [x, y, z] = [Number(m[1]), Number(m[2]), Number(m[3])];
    return { zoom: z, cx: (c.width / 2 - x) / z, cy: (c.height / 2 - y) / z };
  });
const close = (a, b, tol = 2) => !!a && !!b && Math.abs(a.zoom - b.zoom) < 1e-3 && Math.abs(a.cx - b.cx) <= tol && Math.abs(a.cy - b.cy) <= tol;

try {
  const home = await wbHome(sApi.call);
  const people = (await sApi.call("GET", `/whiteboard/boards/${home}/mention-candidates`)).body?.people ?? [];
  expect(people.some((p) => p.id === manajer.user.id) && people.some((p) => p.id === staf.user.id), "calon", `calon tanpa Staf atau Manajer: ${people.map((p) => p.username).join(",")}`);

  for (const W of [1280, 360]) {
    const holder = (await sApi.call("POST", `/whiteboard/boards/${home}/cards`, { kind: "board", title: `E2E r81 ${W} ${Date.now()}`, x: 9900, y: 9200 + holders.length * 200, w: 200, h: 120 })).body.card;
    holders.push(holder);
    const board = holder.ref.id;
    const note = (await sApi.call("POST", `/whiteboard/boards/${board}/cards`, { kind: "note", x: 0, y: 0, w: 240, h: 160, content: doc("Kartu sebut") })).body.card;
    const phone = W === 360;
    const vp = { width: W, height: phone ? 800 : 900 };

    // ---------------------------------------------------------------------------------------------------------
    // A. Sebut orang di komentar.
    const sCtx = await browser.newContext({ storageState: staf.state, viewport: vp, hasTouch: phone, isMobile: phone });
    const mCtx = await browser.newContext({ storageState: manajer.state, viewport: vp, hasTouch: phone, isMobile: phone, reducedMotion: phone ? "reduce" : "no-preference" });
    const ps = await sCtx.newPage();
    const pm = await mCtx.newPage();
    const errors = [];
    for (const p of [ps, pm]) p.on("console", (m) => m.type() === "error" && errors.push(m.text()));

    await pm.goto(BASE + `/whiteboard/${board}?kartu=${note.id}`);
    await saved(pm);
    await pm.keyboard.press("Control+Alt+KeyM");
    const mPanel = pm.getByRole("dialog", { name: "Komentar" });
    await mPanel.waitFor({ timeout: 10000 });

    await ps.goto(BASE + `/whiteboard/${board}?kartu=${note.id}`);
    await saved(ps);
    await ps.keyboard.press("Control+Alt+KeyM");
    const panel = ps.getByRole("dialog", { name: "Komentar" });
    await panel.waitFor({ timeout: 10000 });
    const box = panel.getByRole("combobox", { name: "Komentar baru" });
    await box.click();
    const first = manajer.user.name.split(" ")[0];
    await box.pressSequentially(`Tolong cek @${first.slice(0, 4)}`, { delay: 20 });
    const list = panel.getByRole("listbox", { name: "Orang yang bisa disebut" });
    const option = list.getByRole("option", { name: new RegExp(manajer.user.name) });
    await option.waitFor({ timeout: 10000 });
    expect((await box.getAttribute("aria-expanded")) === "true", `${W} daftar @`, "aria-expanded bukan true");
    const optBox = await option.boundingBox();
    expect(optBox && optBox.height >= 43.5, `${W} daftar @`, `opsi ${optBox?.height} px`);
    if (phone) {
      await option.tap();
    } else {
      // Keyboard: pilih dengan panah sampai opsi Manajer aktif, lalu Enter.
      for (let i = 0; i < 8 && (await option.getAttribute("aria-selected")) !== "true"; i++) await box.press("ArrowDown");
      await box.press("Enter");
    }
    expect((await box.inputValue()).includes(`@${manajer.user.name} `), `${W} pilih`, `isi ${await box.inputValue()}`);
    // Escape menutup daftar saja, bukan panel.
    await box.pressSequentially("ya @", { delay: 20 });
    await list.waitFor({ timeout: 5000 }).catch(() => {});
    await box.press("Escape");
    expect((await box.getAttribute("aria-expanded")) === "false" && (await panel.isVisible()), `${W} Escape`, "Escape tidak hanya menutup daftar");
    await box.press("Backspace");
    await box.press("Control+Enter");
    await ps.waitForTimeout(800);
    const strong = panel.locator("ol strong", { hasText: `@${manajer.user.name}` });
    expect((await strong.count()) === 1, `${W} tebal`, "nama yang disebut tidak tebal");
    const comments = (await sApi.call("GET", `/whiteboard/boards/${board}/cards/${note.id}/comments`)).body.comments;
    const mine = comments.at(-1);
    expect(mine?.body.includes(`<@${manajer.user.id}>`) && mine?.mentions?.[manajer.user.id] === manajer.user.name, `${W} tersimpan`, JSON.stringify(mine));

    // Realtime: panel Manajer menampilkan komentar baru dengan nama tebal.
    await pm.waitForFunction((n) => [...document.querySelectorAll("ol strong")].some((s) => s.textContent === `@${n}`), manajer.user.name, { timeout: 10000 }).catch(() => {});
    expect((await mPanel.locator("ol strong", { hasText: `@${manajer.user.name}` }).count()) === 1, `${W} realtime`, "komentar tidak muncul di panel Manajer");

    // Server: orang yang tidak boleh melihat papan dan lebih dari 20 sebutan ditolak.
    const outsider = [5, 6, 8, 9, 10].find((id) => !people.some((p) => p.id === id));
    if (outsider) {
      const r = await sApi.call("POST", `/whiteboard/boards/${board}/cards/${note.id}/comments`, { body: `hai <@${outsider}>` });
      expect(r.status === 400 && /tidak bisa disebut|tidak ditemukan/.test(r.body?.error?.message ?? ""), `${W} tolak`, `${r.status} ${JSON.stringify(r.body)}`);
    }
    const many = Array.from({ length: 21 }, (_, i) => `<@${i + 1}>`).join(" ");
    const r21 = await sApi.call("POST", `/whiteboard/boards/${board}/cards/${note.id}/comments`, { body: many });
    expect(r21.status === 400 && (r21.body?.error?.message ?? "").includes("20 orang"), `${W} batas 20`, `${r21.status} ${JSON.stringify(r21.body)}`);

    // Lonceng Manajer: item sebutan membuka papan di kartu dan komentarnya.
    const items = (await mApi.call("GET", "/notifications?limit=10")).body.items;
    const n = items.find((i) => i.kind === "wb_mention" && i.mention?.comment_id === mine?.id);
    expect(!!n && n.mention.board_title === holder.ref.title && n.actor_name === staf.user.name && n.mention.excerpt.includes(`@${manajer.user.name}`), `${W} lonceng`, JSON.stringify(n));
    await mCtx.close();
    const mCtx2 = await browser.newContext({ storageState: manajer.state, viewport: vp, hasTouch: phone, isMobile: phone });
    const pm2 = await mCtx2.newPage();
    pm2.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    await pm2.goto(BASE + "/");
    await pm2.getByTestId("notif-bell").click();
    const item = pm2.getByTestId("notif-item").filter({ hasText: `Papan ${holder.ref.title}` }).first();
    await item.waitFor({ timeout: 10000 });
    expect((await item.textContent()).includes(`${staf.user.name} menyebutmu di komentar.`), `${W} lonceng teks`, (await item.textContent()).slice(0, 200));
    await item.locator("button").first().click();
    await pm2.waitForURL(new RegExp(`/whiteboard/${board}`), { timeout: 10000 });
    const mPanel2 = pm2.getByRole("dialog", { name: "Komentar" });
    await mPanel2.waitFor({ timeout: 10000 }).catch(() => {});
    await pm2.waitForTimeout(500);
    const focused = await pm2.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? "");
    expect(focused.startsWith("Komentar yang menyebutmu"), `${W} buka dari lonceng`, `fokus di ${focused}`);
    await mCtx2.close();

    // Profil: jenis sebutan bisa dibisukan untuk push.
    const before = (await mApi.call("GET", "/notifications/settings")).body;
    if (before) {
      const put = await mApi.call("PUT", "/notifications/settings", { push_muted_kinds: [...before.push_muted_kinds, "wb_mention"], reminder_enabled: before.reminder_enabled });
      expect(put.status === 200 && put.body.push_muted_kinds.includes("wb_mention"), `${W} bisukan`, `${put.status} ${JSON.stringify(put.body)}`);
      await mApi.call("PUT", "/notifications/settings", before);
    }

    // ---------------------------------------------------------------------------------------------------------
    // B. Ajak ke tampilanku: Staf mengajak, Manajer mengikuti.
    await panel.getByRole("button", { name: "Tutup" }).first().click().catch(() => ps.keyboard.press("Escape"));
    const mCtx3 = await browser.newContext({ storageState: manajer.state, viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
    const pf = await mCtx3.newPage();
    pf.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    await pf.goto(BASE + `/whiteboard/${board}`);
    await saved(pf);
    await ps.waitForTimeout(800);
    const lead = async () => {
      if (phone) {
        await ps.getByRole("button", { name: "Opsi papan" }).click();
        await ps.getByRole("menuitem", { name: "Ajak ke tampilanku" }).click();
      } else {
        await ps.getByTestId("wb-lead").click();
      }
    };
    await lead();
    const fBanner = pf.getByTestId("wb-follow-banner");
    await fBanner.waitFor({ timeout: 10000 }).catch(() => {});
    expect((await fBanner.textContent().catch(() => ""))?.includes(`Mengikuti ${staf.user.name}`), `${W} banner pengikut`, await fBanner.textContent().catch(() => "tanpa banner"));
    const sBanner = ps.getByTestId("wb-follow-banner");
    await ps.waitForFunction(() => /1 orang mengikuti/.test(document.querySelector("[data-testid=wb-follow-banner]")?.textContent ?? ""), null, { timeout: 10000 }).catch(() => {});
    expect((await sBanner.textContent().catch(() => ""))?.includes("1 orang mengikuti tampilanmu"), `${W} jumlah pengikut`, await sBanner.textContent().catch(() => "tanpa banner"));

    // Pengaju zoom: pengikut langsung di tampilan yang sama (reduced motion, tanpa animasi).
    await ps.locator(".wb-canvas").focus();
    await ps.keyboard.press("Control+Equal");
    await ps.keyboard.press("Control+Equal");
    await ps.waitForTimeout(600);
    const vs = await viewOf(ps);
    const vf = await viewOf(pf);
    // Pengikut lebih lebar di ponsel; titik tengah dan zoom yang dibandingkan.
    expect(close(vs, vf), `${W} ikut zoom`, JSON.stringify({ vs, vf }));

    if (phone) {
      // Banner di atas bar bawah (Tambah dan zoom), tidak menutupinya.
      const b = await sBanner.boundingBox();
      const add = await ps.getByRole("button", { name: /^(Tambah|Menu papan)$/ }).boundingBox();
      expect(b && add && b.y + b.height <= add.y, `${W} banner ponsel`, JSON.stringify({ b, add }));
      const l = await layout(ps);
      expect(!l.overflow, `${W} ajak`, "gulir horizontal");
    }

    // Pengikut menggeser: berhenti mengikuti, pengaju melihat 0.
    const fc = await pf.locator(".wb-canvas").boundingBox();
    await pf.mouse.move(fc.x + fc.width / 2, fc.y + fc.height / 2);
    await pf.mouse.wheel(0, 200);
    await pf.waitForTimeout(500);
    expect(!(await fBanner.isVisible().catch(() => false)), `${W} geser berhenti`, "banner pengikut masih tampil");
    await ps.waitForFunction(() => /0 orang mengikuti/.test(document.querySelector("[data-testid=wb-follow-banner]")?.textContent ?? ""), null, { timeout: 5000 }).catch(() => {});
    expect((await sBanner.textContent().catch(() => ""))?.includes("0 orang mengikuti"), `${W} jumlah 0`, await sBanner.textContent().catch(() => ""));

    // Selesai lalu ajak lagi: Escape juga menghentikan.
    await sBanner.getByRole("button", { name: "Selesai" }).click();
    await ps.waitForTimeout(300);
    expect(!(await sBanner.isVisible().catch(() => false)), `${W} Selesai`, "banner pengaju masih tampil");
    await lead();
    await fBanner.waitFor({ timeout: 10000 }).catch(() => {});
    await pf.keyboard.press("Escape");
    await pf.waitForTimeout(300);
    expect(!(await fBanner.isVisible().catch(() => false)), `${W} Escape berhenti`, "Escape tidak menghentikan mengikuti");

    // Yang terakhir mengajak menang: Manajer mengajak, Staf diberi tahu dan mengikuti.
    await pf.getByTestId("wb-lead").click();
    await ps.waitForFunction((n) => (document.querySelector("[data-testid=wb-follow-banner]")?.textContent ?? "").includes(`Mengikuti ${n}`), manajer.user.name, { timeout: 10000 }).catch(() => {});
    expect((await sBanner.textContent().catch(() => ""))?.includes(`Mengikuti ${manajer.user.name}`), `${W} terakhir menang`, await sBanner.textContent().catch(() => ""));
    // Teksnya juga ada di live region pembaca layar, jadi yang dicek: toast terlihat.
    expect(await ps.getByRole("status").filter({ hasText: `${manajer.user.name} sekarang mengajak ke tampilannya.` }).first().isVisible(), `${W} diberi tahu`, "Staf tidak diberi tahu ajakan diambil alih");
    await sBanner.getByRole("button", { name: "Berhenti mengikuti" }).click({ timeout: 5000 }).catch(() => {});
    await pf.getByTestId("wb-follow-banner").getByRole("button", { name: "Selesai" }).click({ timeout: 5000 }).catch(() => {});

    expect(errors.length === 0, `${W}`, `console: ${errors.join(" | ").slice(0, 300)}`);
    await mCtx3.close();
    await sCtx.close();
  }
} finally {
  if (holders.length) await sApi.call("POST", `/whiteboard/boards/${await wbHome(sApi.call)}/cards/delete`, { ids: holders.map((h) => h.id) });
  await sApi.ctx.close();
  await mApi.ctx.close();
  await browser.close();
}

for (const f of fails) console.log("GAGAL", f);
console.log(`pemeriksaan: ${checks}, gagal: ${fails.length}, login sungguhan: ${realLogins}`);
process.exit(fails.length ? 1 : 0);
