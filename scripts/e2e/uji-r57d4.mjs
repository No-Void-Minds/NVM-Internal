// Uji browser revisi 57d4 di 1280 px: BPMN event batas, penanda task, dan sub-proses terbuka sebagai wadah.
// Event antara yang dilepas di dekat tepi task menempel (letaknya ditarik ke tepi, di atas task, satu langkah undo),
// ikut saat task digeser dan pindah sepanjang sisinya saat task diubah ukurannya, lepas saat diseret jauh. Penanda
// loop dan multi-instance lewat Gaya bentuk. Sub-proses terbuka membawa task di dalamnya; sub-proses tertutup tidak,
// dan hanya yang tertutup bertanda [+].
//
// Cara menjalankan (dari scripts/e2e; sesi dari .auth atau variabel DEV_* seperti uji13.mjs):
//   E2E_BASE=http://localhost:5174 node uji-r57d4.mjs
import { chromium } from "playwright-core";
import { api, realLogins, session, wbHome } from "./sesi.mjs";

const BASE = process.env.E2E_BASE || "http://localhost:5173";
const browser = await chromium.launch({ channel: "msedge", headless: true });
let checks = 0;
const fails = [];
const expect = (ok, where, msg) => {
  checks++;
  if (!ok) fails.push(`${where}: ${msg}`);
};
// Koordinat tersimpan bisa berselisih pecahan kecil (100 dan 100.00000000000001), jadi dibandingkan dengan toleransi.
const eq = (a, b) => Math.abs(a - b) < 1e-6;

const staf = await session(browser, BASE, "staf");
const sApi = await api(browser, BASE, staf.state);
const holders = [];
const saved = (p) =>
  p.waitForFunction(() => document.querySelector("[data-testid=wb-save]")?.textContent?.trim() === "Tersimpan", null, { timeout: 15000 }).catch(() => {});
const settle = async (p) => {
  await p.waitForTimeout(400);
  await saved(p);
};
const shape = (s, text, extra = {}) => ({ shape: s, rotation: 0, fill: "putih", stroke: "tinta", stroke_width: 2, stroke_style: "solid", text, align: "center", font_size: 16, ...extra });

try {
  const holder = (await sApi.call("POST", `/whiteboard/boards/${await wbHome(sApi.call)}/cards`, { kind: "board", title: `E2E r57d4 ${Date.now()}`, x: 9900, y: 13800, w: 200, h: 120 })).body.card;
  holders.push(holder);
  const board = holder.ref.id;
  const add = async (x, y, w, h, content) => (await sApi.call("POST", `/whiteboard/boards/${board}/cards`, { kind: "shape", x, y, w, h, content })).body.card;
  const T = await add(0, 0, 200, 100, shape("bpmn_task", "Periksa pesanan", { variant: "none" }));
  const E = await add(400, 0, 40, 40, shape("bpmn_intermediate", "Batas waktu", { variant: "timer" }));
  const SP = await add(0, 400, 500, 300, shape("bpmn_subprocess", "Pengiriman", { variant: "expanded" }));
  const IN = await add(40, 480, 160, 80, shape("bpmn_task", "Kemas"));
  const SC = await add(700, 400, 200, 120, shape("bpmn_subprocess", "Tagih", { variant: "collapsed" }));
  const IN2 = await add(730, 420, 100, 60, shape("rect", "isi"));
  const view = async () => (await sApi.call("GET", `/whiteboard/boards/${board}`)).body.board;
  const until = async (pred) => {
    let v = await view();
    for (let k = 0; k < 30 && !pred(v); k++) {
      await new Promise((r) => setTimeout(r, 200));
      v = await view();
    }
    return v;
  };
  const cardOf = (v, id) => v.cards.find((c) => c.id === id);

  const ctx = await browser.newContext({ storageState: staf.state, viewport: { width: 1280, height: 800 } });
  const ps = await ctx.newPage();
  const errors = [];
  ps.on("pageerror", (e) => errors.push(String(e)));
  await ps.goto(BASE + `/whiteboard/${board}`);
  await saved(ps);
  await ps.getByRole("button", { name: "Pas ke layar" }).click();
  await ps.waitForTimeout(300);
  const unselect = async () => {
    await ps.locator(".wb-canvas").focus();
    await ps.keyboard.press("Escape");
  };
  const press = async (k) => {
    await ps.locator(".wb-canvas").focus();
    await ps.keyboard.press(k);
    await settle(ps);
  };
  // Titik dunia ke layar, dari kotak tampil kartu T (tegak) dan letaknya di server.
  const toScreen = async (ref, wx, wy) => {
    const b = await ps.locator(`[data-card="${ref.id}"]`).boundingBox();
    const z = b.width / ref.w;
    return { x: b.x + (wx - ref.x) * z, y: b.y + (wy - ref.y) * z };
  };
  // Seret kartu card (letaknya di server) dari pusatnya sampai pusatnya di titik dunia (wx, wy).
  const dragCenterTo = async (card, ref, wx, wy) => {
    await unselect();
    const from = await toScreen(ref, card.x + card.w / 2, card.y + card.h / 2);
    const to = await toScreen(ref, wx, wy);
    await ps.mouse.move(from.x, from.y);
    await ps.mouse.down();
    await ps.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
    await ps.mouse.move(to.x, to.y, { steps: 6 });
    await ps.mouse.up();
    await settle(ps);
  };

  // 1. Event dilepas dekat tepi bawah task (25 persen): menempel, ditarik tepat ke tepi, di atas task.
  let v = await view();
  await dragCenterTo(E, cardOf(v, T.id), 50, 106);
  v = await until((x) => !!cardOf(x, E.id).content.attach);
  let e1 = cardOf(v, E.id);
  const a = e1.content.attach;
  expect(a && a.card === T.id && a.side === "bottom" && Math.abs(a.at - 25) <= 2, "menempel", JSON.stringify(a));
  expect(Math.abs(e1.x + 20 - (T.x + 2 * a.at)) <= 1 && eq(e1.y, 80), "ditarik ke tepi", JSON.stringify({ x: e1.x, y: e1.y }));
  expect(e1.z > cardOf(v, T.id).z, "di atas task", `${e1.z} <= ${cardOf(v, T.id).z}`);
  expect((await ps.locator("[aria-live]").allTextContents()).some((t) => t.includes("Event menempel di tepi task.")), "diumumkan", "pengumuman tidak ada");
  await press("Control+z");
  v = await until((x) => !cardOf(x, E.id).content.attach);
  expect(!cardOf(v, E.id).content.attach && eq(cardOf(v, E.id).x, 400) && eq(cardOf(v, E.id).y, 0), "undo tempel satu langkah", JSON.stringify(cardOf(v, E.id)));
  await press("Control+Shift+z");
  v = await until((x) => !!cardOf(x, E.id).content.attach && eq(cardOf(x, E.id).y, 80));
  e1 = cardOf(v, E.id);
  expect(!!e1.content.attach && eq(e1.y, 80), "redo tempel", JSON.stringify({ a: e1.content.attach, y: e1.y }));

  // 2. Task digeser: event ikut dengan selisih yang sama.
  const t0 = cardOf(v, T.id);
  await dragCenterTo(t0, t0, t0.x + 100 + 100, t0.y + 50 + 50);
  v = await until((x) => cardOf(x, T.id).x !== t0.x);
  const t1 = cardOf(v, T.id);
  const e2 = cardOf(v, E.id);
  expect(eq(e2.x - e1.x, t1.x - t0.x) && eq(e2.y - e1.y, t1.y - t0.y) && !eq(t1.x, t0.x), "event ikut task", JSON.stringify({ t: [t1.x - t0.x, t1.y - t0.y], e: [e2.x - e1.x, e2.y - e1.y] }));

  // 3. Task diubah ukurannya lewat pegangan kanan: event tetap di 25 persen sisi bawah.
  await unselect();
  const tb = await ps.locator(`[data-card="${T.id}"]`).boundingBox();
  await ps.mouse.click(tb.x + tb.width / 2, tb.y + 10);
  await ps.waitForTimeout(200);
  const eh = await ps.locator(`[data-card="${T.id}"] [data-handle="e"]`).boundingBox();
  const z = tb.width / 200;
  await ps.mouse.move(eh.x + eh.width / 2, eh.y + eh.height / 2);
  await ps.mouse.down();
  await ps.mouse.move(eh.x + eh.width / 2 + 100 * z, eh.y + eh.height / 2, { steps: 4 });
  await ps.mouse.move(eh.x + eh.width / 2 + 200 * z, eh.y + eh.height / 2, { steps: 4 });
  await ps.mouse.up();
  await settle(ps);
  v = await until((x) => cardOf(x, T.id).w > 300);
  const t2 = cardOf(v, T.id);
  const e3 = cardOf(v, E.id);
  const at = cardOf(v, E.id).content.attach.at;
  expect(Math.abs(e3.x + 20 - (t2.x + (t2.w * at) / 100)) <= 1 && eq(e3.y + 20, t2.y + t2.h), "event ikut ubah ukuran", JSON.stringify({ t: [t2.x, t2.w], e: [e3.x, e3.y], at }));
  await press("Control+z");
  v = await until((x) => eq(cardOf(x, T.id).w, 200));
  expect(eq(cardOf(v, E.id).x, e2.x) && eq(cardOf(v, E.id).y, e2.y), "undo ubah ukuran membawa event", JSON.stringify([cardOf(v, E.id).x, e2.x]));

  // 4. Event diseret jauh dari task: lepas.
  const e4 = cardOf(v, E.id);
  await dragCenterTo(e4, cardOf(v, T.id), cardOf(v, T.id).x + 500, cardOf(v, T.id).y - 150);
  v = await until((x) => !cardOf(x, E.id).content.attach);
  expect(!cardOf(v, E.id).content.attach, "lepas dari task", JSON.stringify(cardOf(v, E.id).content.attach));
  const t3 = cardOf(v, T.id);
  const e5 = cardOf(v, E.id);
  await dragCenterTo(t3, t3, t3.x + 100 + 40, t3.y + 50);
  v = await until((x) => cardOf(x, T.id).x !== t3.x);
  expect(eq(cardOf(v, E.id).x, e5.x), "event lepas tidak ikut", JSON.stringify([cardOf(v, E.id).x, e5.x]));

  // 5. Penanda loop lewat Gaya bentuk.
  await unselect();
  const marksBefore = await ps.locator(`[data-card="${T.id}"] [data-mark]`).count();
  await ps.locator(`[data-card="${T.id}"]`).click({ button: "right", position: { x: 20, y: 10 } });
  await ps.getByRole("menuitem", { name: "Gaya bentuk" }).first().click();
  const dlg = ps.getByRole("dialog", { name: "Gaya bentuk" });
  await dlg.waitFor();
  await dlg.getByRole("button", { name: /^Penanda:/ }).click();
  await ps.getByTestId("wb-picker").getByRole("button", { name: "Multi-instance paralel", exact: true }).click();
  await settle(ps);
  v = await until((x) => cardOf(x, T.id).content.marker === "parallel");
  expect(cardOf(v, T.id).content.marker === "parallel", "penanda tersimpan", JSON.stringify(cardOf(v, T.id).content.marker));
  expect((await ps.locator(`[data-card="${T.id}"] [data-mark]`).count()) === marksBefore + 1, "penanda digambar", `${marksBefore}`);
  await ps.keyboard.press("Escape");

  // 6. Sub-proses terbuka membawa task di dalamnya; tertutup tidak membawa dan bertanda [+].
  v = await view();
  const sp0 = cardOf(v, SP.id);
  await unselect();
  const spb = await ps.locator(`[data-card="${SP.id}"]`).boundingBox();
  const sz = spb.width / 500;
  await ps.mouse.move(spb.x + spb.width - 20, spb.y + spb.height - 20);
  await ps.mouse.down();
  await ps.mouse.move(spb.x + spb.width - 20 + 30 * sz, spb.y + spb.height - 20, { steps: 4 });
  await ps.mouse.move(spb.x + spb.width - 20 + 60 * sz, spb.y + spb.height - 20, { steps: 4 });
  await ps.mouse.up();
  await settle(ps);
  v = await until((x) => cardOf(x, SP.id).x !== sp0.x);
  expect(eq(cardOf(v, IN.id).x - IN.x, cardOf(v, SP.id).x - sp0.x) && !eq(cardOf(v, SP.id).x, sp0.x), "sub-proses terbuka membawa isi", JSON.stringify([cardOf(v, IN.id).x, cardOf(v, SP.id).x]));
  expect((await ps.locator(`[data-card="${SP.id}"] [data-mark]`).count()) === 0, "terbuka tanpa [+]", "penanda tampil");
  expect((await ps.locator(`[data-card="${SC.id}"] [data-mark]`).count()) === 2, "tertutup bertanda [+]", "penanda tidak tampil");
  await unselect();
  const scb = await ps.locator(`[data-card="${SC.id}"]`).boundingBox();
  await ps.mouse.move(scb.x + scb.width - 15, scb.y + scb.height / 2);
  await ps.mouse.down();
  await ps.mouse.move(scb.x + scb.width - 15, scb.y + scb.height / 2 + 30 * sz, { steps: 4 });
  await ps.mouse.move(scb.x + scb.width - 15, scb.y + scb.height / 2 + 60 * sz, { steps: 4 });
  await ps.mouse.up();
  await settle(ps);
  v = await until((x) => cardOf(x, SC.id).y !== SC.y);
  expect(!eq(cardOf(v, SC.id).y, SC.y) && eq(cardOf(v, IN2.id).y, IN2.y), "sub-proses tertutup tidak membawa", JSON.stringify([cardOf(v, SC.id).y, cardOf(v, IN2.id).y]));
  expect(errors.length === 0, "galat halaman", errors.join(" | "));
  await ctx.close();
} finally {
  for (const f of fails) console.log("GAGAL", f);
  if (holders.length) await sApi.call("POST", `/whiteboard/boards/${await wbHome(sApi.call)}/cards/delete`, { ids: holders.map((h) => h.id) });
  await sApi.ctx.close();
  await browser.close();
}

console.log(`pemeriksaan: ${checks}, gagal: ${fails.length}, login sungguhan: ${realLogins}`);
process.exit(fails.length ? 1 : 0);
