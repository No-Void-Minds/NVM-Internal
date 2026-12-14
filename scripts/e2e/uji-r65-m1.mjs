// Uji revisi 65 M1 (kerangka mobile, docs/mobile.md bagian 4 sampai 7 dan 9).
// Ponsel 320x568, 360x800, 390x844, 412x915 (isMobile, sentuh, DPR 2, UA Chrome Android) dan desktop 1024 dan 1280:
// - bar bawah lima item (Timeline, Task, Aktivitas, Whiteboard, Lainnya) tanpa label terpotong; Arsip di Lainnya;
// - navigasi ke semua tujuan Manajer lewat bar bawah dan Lainnya: aria-current, judul 20 px dan deskripsi tersembunyi
//   di ponsel (24 px dan tampil di desktop), tanpa gulir horizontal, tap target 44 px, isian 16 px di ponsel;
// - aksi utama (Buat task, Tambah pengguna, Buat kartu) menempel tepat di atas bar bawah di ponsel, di kepala halaman
//   di desktop;
// - simulasi keyboard iPhone (visualViewport 58 persen): panel Buat task menyusut, tombol simpan di atas keyboard, bar
//   bawah disembunyikan, kembali normal sesudah keyboard tertutup; meta viewport interactive-widget untuk Android;
// - PWA: manifest (tipe, nama, ikon dengan ukuran asli), theme-color mengikuti mode, service worker aktif sesudah muat,
//   halaman cadangan offline saat jaringan putus;
// - ajakan push iPhone di tab Safari (iOS 17, tanpa PushManager) berisi langkah Tambah ke Layar Utama; iOS 15 tanpa
//   ajakan;
// - logo kecil dipakai, logo 4084 px tidak diunduh; kursor penunjuk dan tanpa kotak tap biru.
//
// Cara menjalankan (dari scripts/e2e, backend uji 8082 dan Vite 5175):
//   E2E_BASE=http://localhost:5175 node uji-r65-m1.mjs
import { chromium } from "playwright-core";
import { layout, realLogins, session } from "./sesi.mjs";

const BASE = process.env.E2E_BASE || "http://localhost:5173";
const browser = await chromium.launch({ channel: "msedge", headless: true });
let checks = 0;
const fails = [];
const expect = (ok, where, msg) => {
  checks++;
  if (!ok) fails.push(`${where}: ${msg}`);
};

const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const IOS = (v) => `Mozilla/5.0 (iPhone; CPU iPhone OS ${v} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/${v.replace("_", ".")} Mobile/15E148 Safari/604.1`;
const PHONES = [
  [320, 568],
  [360, 800],
  [390, 844],
  [412, 915],
];
const DESKTOPS = [
  [1024, 768],
  [1280, 800],
];

const S = { manajer: await session(browser, BASE, "manajer"), staf: await session(browser, BASE, "staf") };
const errors = [];
// Ajakan push revisi 64 sudah diganti gerbang (revisi 69), yang di build dev dilewati browser otomasi; penanda ini
// tidak dibaca lagi dan dibiarkan supaya uji tetap sama dengan versi sebelumnya.
const quiet = () => {
  try {
    localStorage.setItem("nvm-push-ajakan", String(Date.now() + 7 * 864e5));
  } catch {}
};

async function open(role, width, height, extra = {}) {
  const phone = width < 768;
  const ctx = await browser.newContext({
    storageState: S[role].state,
    viewport: { width, height },
    locale: "id-ID",
    timezoneId: "Asia/Jakarta",
    ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2, userAgent: ANDROID } : {}),
    ...extra,
  });
  await ctx.addInitScript(quiet);
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(`${width} ${e.message}`));
  p.on("console", (m) => m.type() === "error" && !/Failed to load resource.*(ERR_INTERNET_DISCONNECTED|net::ERR)/.test(m.text()) && errors.push(`${width} ${m.text()}`));
  return { ctx, p };
}

// Isian teks yang terlihat dengan font di bawah 16 px (di luar kanvas Whiteboard).
const smallInputs = (p) =>
  p.evaluate(() =>
    [...document.querySelectorAll("input, select, textarea")]
      .filter((el) => !["checkbox", "radio", "range", "color", "file", "hidden"].includes(el.type) && !el.closest(".wb-world"))
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 2 && r.height > 2 && getComputedStyle(el).visibility !== "hidden";
      })
      .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 16)
      .map((el) => `${el.id || el.name || el.type} ${getComputedStyle(el).fontSize}`),
  );

const heading = (p) =>
  p.evaluate(() => {
    const h = document.querySelector("main h1");
    if (!h) return null;
    const d = h.nextElementSibling;
    return { size: getComputedStyle(h).fontSize, desc: d ? getComputedStyle(d).display : null };
  });

async function checkAction(p, W, where, phone) {
  const box = await p.evaluate(() => {
    const a = [...document.querySelectorAll("[data-testid='aksi-utama']")].find((el) => el.getBoundingClientRect().height > 0);
    const nav = document.querySelector(".bar-bawah");
    if (!a) return null;
    const r = a.getBoundingClientRect();
    const n = nav && getComputedStyle(nav).display !== "none" ? nav.getBoundingClientRect() : null;
    return { pos: getComputedStyle(a).position, bottom: r.bottom, width: r.width, navTop: n?.top ?? null, btnH: a.firstElementChild.getBoundingClientRect().height };
  });
  expect(box, `${W} ${where} aksi utama ada`, "tidak ada");
  if (!box) return;
  if (phone) {
    expect(box.pos === "fixed" && Math.abs(box.bottom - box.navTop) <= 1.5, `${W} ${where} aksi utama di atas bar bawah`, JSON.stringify(box));
    expect(box.width >= W - 1 && box.btnH >= 44, `${W} ${where} aksi utama selebar layar, 44 px`, JSON.stringify(box));
  } else {
    expect(box.pos !== "fixed", `${W} ${where} aksi utama di kepala halaman`, box.pos);
  }
}

try {
  // 1. Navigasi, kepala halaman, isian, dan aksi utama di semua ukuran (Manajer: semua tujuan kecuali Status).
  for (const [width, height] of [...PHONES, ...DESKTOPS]) {
    const W = width;
    const phone = width < 768;
    const { ctx, p } = await open("manajer", width, height);
    const lay = async (where, skipTargets = false) => {
      const l = await layout(p);
      expect(!l.overflow, `${W} ${where} tanpa gulir horizontal`, "gulir");
      if (!skipTargets) expect(l.small.length === 0, `${W} ${where} tap target`, l.small.join(", "));
    };
    const logoReq = [];
    p.on("request", (r) => /\/brand\/nvm-logo/.test(r.url()) && logoReq.push(r.url().split("/").pop()));
    await p.goto(BASE + "/timeline");
    await p.locator("main h1").waitFor({ timeout: 15000 });
    const barVisible = width < 1280;
    if (barVisible) {
      const labels = (await p.locator(".bar-bawah > ul > li").allInnerTexts()).map((t) => t.trim());
      expect(labels.join(",") === "Timeline,Task,Aktivitas,Whiteboard,Lainnya", `${W} bar bawah lima item`, labels.join(","));
      const cut = await p.evaluate(() => [...document.querySelectorAll(".bar-bawah span")].filter((s) => s.scrollWidth > s.clientWidth + 0.5).map((s) => s.textContent));
      expect(cut.length === 0, `${W} label bar bawah tidak terpotong`, cut.join(","));
    } else {
      const top = (await p.getByRole("navigation", { name: "Navigasi utama" }).first().innerText()).replace(/\s+/g, " ");
      expect(/Timeline Task Aktivitas Whiteboard Akses Arsip/.test(top), `${W} menu atas tetap lengkap`, top);
    }
    expect(logoReq.includes("nvm-logo-2x.png") && !logoReq.includes("nvm-logo.png"), `${W} logo kecil`, logoReq.join(","));

    const dests = [
      ["Timeline", "/timeline", false],
      ["Task", "/task", false],
      ["Aktivitas", "/aktivitas", false],
      ["Whiteboard", "/whiteboard", false],
      ["Arsip", "/arsip", true],
      ["Pengguna", "/pengguna", true],
      ["Pengaturan", "/pengaturan", true],
      ["Audit Log", "/audit-log", true],
      ["Profil", "/profil", true],
    ];
    for (const [label, path, inMore] of dests) {
      if (barVisible) {
        if (inMore) {
          await p.locator(".bar-bawah").getByRole("button", { name: "Lainnya" }).click();
          await p.locator("#menu-lainnya").getByRole("link", { name: label, exact: true }).click();
        } else {
          await p.locator(".bar-bawah").getByRole("link", { name: label, exact: true }).click();
        }
      } else {
        await p.getByRole("navigation", { name: "Navigasi utama" }).first().getByRole("link", { name: label, exact: true }).click();
      }
      await p.waitForURL((u) => u.pathname === path, { timeout: 10000 }).catch(() => {});
      expect(new URL(p.url()).pathname === path, `${W} ke ${label}`, p.url());
      if (path === "/whiteboard") {
        await p.locator(".wb-canvas").waitFor({ timeout: 15000 }).catch(() => {});
        await lay(label, true);
        continue;
      }
      await p.locator("main h1").first().waitFor({ timeout: 15000 });
      await p.waitForLoadState("networkidle").catch(() => {});
      await p.waitForTimeout(250);
      if (barVisible) {
        const cur = inMore
          ? await p.locator(".bar-bawah").getByRole("button", { name: "Lainnya" }).evaluate((b) => b.className.includes("text-mark"))
          : (await p.locator(".bar-bawah").getByRole("link", { name: label, exact: true }).getAttribute("aria-current")) === "page";
        expect(cur, `${W} ${label} ditandai aktif di bar bawah`, "tidak");
      }
      const h = await heading(p);
      expect(h?.size === (phone ? "20px" : "24px"), `${W} ${label} ukuran judul`, h?.size);
      if (h?.desc && path === "/timeline") expect((h.desc === "none") === phone, `${W} ${label} deskripsi ${phone ? "tersembunyi" : "tampil"}`, h.desc);
      const small = phone ? await smallInputs(p) : [];
      expect(small.length === 0, `${W} ${label} isian 16 px`, small.join(", "));
      await lay(label);
      if (path === "/task" || path === "/pengguna" || path === "/timeline") await checkAction(p, W, label, phone);
    }
    // Isian desktop tetap ukuran DESIGN.md (aturan 16 px hanya di ponsel).
    if (!phone) {
      await p.goto(BASE + "/pengguna");
      const fs = await p.locator("#user-search").evaluate((el) => getComputedStyle(el).fontSize);
      expect(fs !== "16px", `${W} isian desktop bukan 16 px`, fs);
      const cursor = await p.getByRole("button", { name: "Tambah pengguna" }).evaluate((el) => getComputedStyle(el).cursor);
      expect(cursor === "pointer", `${W} kursor penunjuk di tombol`, cursor);
    } else {
      const tap = await p.evaluate(() => getComputedStyle(document.documentElement).webkitTapHighlightColor);
      expect(tap === "rgba(0, 0, 0, 0)", `${W} tanpa kotak tap biru`, tap);
    }
    await ctx.close();
  }

  // 2. Staf: bar bawah sama, Lainnya hanya Arsip dan Profil (tanpa halaman kelola).
  {
    const { ctx, p } = await open("staf", 360, 800);
    await p.goto(BASE + "/timeline");
    await p.locator("main h1").waitFor({ timeout: 15000 });
    const labels = (await p.locator(".bar-bawah > ul > li").allInnerTexts()).map((t) => t.trim());
    expect(labels.join(",") === "Timeline,Task,Aktivitas,Whiteboard,Lainnya", "Staf bar bawah", labels.join(","));
    await p.locator(".bar-bawah").getByRole("button", { name: "Lainnya" }).click();
    const more = (await p.locator("#menu-lainnya ul").first().getByRole("link").allInnerTexts()).map((t) => t.trim());
    expect(more.join(",") === "Akses,Arsip,Profil", "Staf menu Lainnya", more.join(","));
    await ctx.close();
  }

  // 3. Simulasi keyboard iPhone pada panel Buat task di setiap ukuran ponsel.
  for (const [width, height] of PHONES) {
    const W = width;
    const { ctx, p } = await open("manajer", width, height);
    await p.goto(BASE + "/task");
    const create = p.locator("[data-testid='aksi-utama']").getByRole("button", { name: "Buat task" });
    await create.click();
    const dlg = p.getByRole("dialog", { name: "Buat task" });
    await dlg.waitFor({ timeout: 10000 });
    await p.waitForTimeout(300);
    const viewport = await p.evaluate(() => document.querySelector("meta[name=viewport]").content);
    expect(/interactive-widget=resizes-content/.test(viewport), `${W} viewport interactive-widget`, viewport);
    await dlg.locator("#task-title").focus();
    const visible = Math.round(height * 0.58);
    await p.evaluate((h) => {
      Object.defineProperty(window.visualViewport, "height", { configurable: true, get: () => h });
      window.visualViewport.dispatchEvent(new Event("resize"));
    }, visible);
    await p.waitForTimeout(150);
    const kb = await p.evaluate(() => ({
      kb: getComputedStyle(document.documentElement).getPropertyValue("--kb"),
      flag: document.documentElement.hasAttribute("data-keyboard"),
      nav: getComputedStyle(document.querySelector(".bar-bawah")).display,
    }));
    expect(kb.kb.trim() === `${height - visible}px`, `${W} --kb sama dengan bagian tertutup`, kb.kb);
    expect(kb.flag && kb.nav === "none", `${W} bar bawah disembunyikan saat keyboard`, JSON.stringify(kb));
    const submit = dlg.getByRole("button", { name: "Buat task", exact: true });
    const sb = await submit.boundingBox();
    expect(sb && sb.y + sb.height <= visible + 1 && sb.y > 0, `${W} tombol Buat task di atas keyboard`, `${JSON.stringify(sb)} batas ${visible}`);
    const title = await dlg.locator("#task-title").boundingBox();
    expect(title && title.y >= 0 && title.y + title.height <= visible, `${W} judul terlihat saat keyboard`, JSON.stringify(title));
    await p.evaluate(() => {
      delete window.visualViewport.height;
      window.visualViewport.dispatchEvent(new Event("resize"));
    });
    await dlg.locator("#task-title").blur();
    await p.waitForTimeout(150);
    const after = await p.evaluate(() => ({ kb: getComputedStyle(document.documentElement).getPropertyValue("--kb").trim(), flag: document.documentElement.hasAttribute("data-keyboard") }));
    expect(after.kb === "0px" && !after.flag, `${W} keyboard tertutup kembali normal`, JSON.stringify(after));
    const sb2 = await submit.boundingBox();
    expect(sb2 && Math.abs(sb2.y + sb2.height - (height - 12)) <= 12, `${W} tombol kembali di dasar panel`, JSON.stringify(sb2));
    await p.keyboard.press("Escape");
    await ctx.close();
  }

  // 4. PWA: manifest, ikon, theme-color, service worker, offline.
  {
    const { ctx, p } = await open("manajer", 360, 800);
    await p.goto(BASE + "/timeline");
    await p.locator("main h1").waitFor({ timeout: 15000 });
    const href = await p.locator("link[rel=manifest]").getAttribute("href");
    const res = await p.request.get(BASE + href);
    expect(res.status() === 200 && /application\/manifest\+json/.test(res.headers()["content-type"]), "manifest tipe", `${res.status()} ${res.headers()["content-type"]}`);
    const m = await res.json();
    expect(m.name === "NVM Internal" && m.short_name === "NVM" && m.display === "standalone" && m.start_url === "/" && m.scope === "/", "manifest isi", JSON.stringify(m));
    expect(m.icons.filter((i) => i.purpose === "maskable").length === 2 && m.icons.filter((i) => i.purpose === "any").length === 2, "manifest ikon any dan maskable", JSON.stringify(m.icons));
    for (const icon of m.icons) {
      const size = await p.evaluate(async (src) => {
        const im = new Image();
        im.src = src;
        await im.decode();
        return `${im.naturalWidth}x${im.naturalHeight}`;
      }, icon.src);
      expect(size === icon.sizes, `ikon ${icon.src}`, size);
    }
    const tc = await p.evaluate(() => [...document.querySelectorAll("meta[name=theme-color]")].map((x) => x.content));
    expect(tc.every((c) => c === "#ffffff"), "theme-color mode terang", tc.join(","));
    await p.evaluate(() => localStorage.setItem("nvm-tema", "gelap"));
    await p.reload();
    await p.locator("main h1").waitFor({ timeout: 15000 });
    const tcDark = await p.evaluate(() => [...document.querySelectorAll("meta[name=theme-color]")].map((x) => x.content));
    expect(tcDark.every((c) => c === "#0d0f12"), "theme-color mengikuti mode gelap pilihan", tcDark.join(","));
    await p.evaluate(() => localStorage.removeItem("nvm-tema"));

    const sw = await p.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      const cache = await caches.open("nvm-offline-v1");
      return { url: reg.active?.scriptURL, offline: !!(await cache.match("/offline.html")) };
    });
    expect(sw.url === `${BASE}/sw.js` && sw.offline, "service worker aktif tanpa menunggu izin push", JSON.stringify(sw));
    await p.reload();
    await p.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 10000 }).catch(() => {});
    await ctx.setOffline(true);
    await p.goto(BASE + "/arsip").catch(() => {});
    const off = await p.locator("h1").first().textContent().catch(() => "");
    expect(off === "Tidak ada koneksi", "halaman cadangan offline", off);
    const offLay = await layout(p);
    expect(!offLay.overflow, "halaman offline tanpa gulir", "gulir");
    const link = await p.getByRole("link", { name: "Coba lagi" }).boundingBox();
    expect(link && link.height >= 44, "Coba lagi 44 px", JSON.stringify(link));
    await ctx.setOffline(false);
    await p.getByRole("link", { name: "Coba lagi" }).click();
    await p.locator("main h1").first().waitFor({ timeout: 15000 }).catch(() => {});
    expect((await p.locator("main h1").first().textContent())?.trim() === "Timeline", "Coba lagi kembali ke aplikasi", p.url());
    await ctx.close();
  }

  // 5. Notifikasi di iPhone (revisi 69: gerbang wajib menggantikan ajakan). Safari iOS 17 tanpa PushManager:
  //    gerbang berisi langkah pasang ke Layar Utama, tanpa Aktifkan; Lanjut membuka aplikasi dengan banner permanen.
  //    iOS 15: gerbang meminta pembaruan iOS (dulu ajakan tidak muncul sama sekali).
  for (const [ver, heading, banner] of [
    ["17_4", "Pasang NVM ke Layar Utama", "Pasang NVM ke Layar Utama, lalu buka dari ikonnya"],
    ["15_6", "Perbarui iOS untuk notifikasi", "Perbarui ke iOS 16.4 atau lebih baru"],
  ]) {
    const ctx = await browser.newContext({ storageState: S.staf.state, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3, userAgent: IOS(ver), locale: "id-ID" });
    await ctx.addInitScript(() => {
      delete window.PushManager;
      // Di build dev browser otomasi melewati gerbang kecuali penanda ini dipasang (PushGate.vue).
      localStorage.setItem("nvm-e2e-gerbang", "1");
    });
    await ctx.route("**/api/push/key", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ enabled: true, key: "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U" }) }));
    const p = await ctx.newPage();
    p.on("pageerror", (e) => errors.push(`iOS ${ver} ${e.message}`));
    await p.goto(BASE + "/timeline");
    const gate = p.locator("dialog[open][data-testid=push-gate]");
    await gate.waitFor({ timeout: 15000 }).catch(() => {});
    expect((await gate.count()) === 1, `iOS ${ver} gerbang tampil`, "tidak tampil");
    if (await gate.count()) {
      expect(await gate.getByRole("heading", { name: heading }).isVisible(), `iOS ${ver} judul gerbang`, await gate.innerText());
      if (ver === "17_4") expect(/Tambah ke Layar Utama/.test(await gate.innerText()), "iOS gerbang berisi langkah pasang", await gate.innerText());
      expect((await gate.getByRole("button", { name: /^Aktifkan/ }).count()) === 0, `iOS ${ver} tanpa tombol Aktifkan`, "ada");
      const l = await layout(p);
      expect(!l.overflow && l.small.length === 0, `iOS ${ver} gerbang tata letak`, JSON.stringify(l));
      await gate.getByRole("button", { name: "Lanjut ke NVM tanpa notifikasi" }).click();
      await gate.waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
      expect((await gate.count()) === 0, `iOS ${ver} Lanjut menutup gerbang`, "masih tampil");
      const bar = p.getByTestId("push-banner");
      expect(await bar.getByText(banner).isVisible(), `iOS ${ver} banner permanen`, await bar.innerText().catch(() => "tidak ada"));
      expect((await bar.getByRole("button").count()) === 0, `iOS ${ver} banner tanpa tombol tutup`, "ada tombol");
    }
    await ctx.close();
  }

  expect(errors.length === 0, "galat halaman", errors.join(" | ").slice(0, 400));
} finally {
  for (const f of fails) console.log("GAGAL", f);
  await browser.close();
}

console.log(`pemeriksaan: ${checks}, gagal: ${fails.length}, login sungguhan: ${realLogins}`);
process.exit(fails.length ? 1 : 0);
