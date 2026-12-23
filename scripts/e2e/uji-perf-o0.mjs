// Pengukuran performa revisi 80 (O0 garis dasar, dipakai ulang di gerbang gelombang 1 dan O6). Butuh data
// scripts/e2e/seed-o0.mjs dan build produksi. Server statis di sini meniru nginx produksi (gzip level 5 untuk teks
// >= 1 KB, aset /assets immutable, HTML no-cache) dan meneruskan /api serta WebSocket ke backend.
// Profil (Chrome DevTools Protocol):
//   desktop 1280x800, CPU 2x lebih lambat, jaringan 40 ms RTT dan 10 Mbps;
//   ponsel 360x740, CPU 4x lebih lambat, jaringan 150 ms RTT, 1,6 Mbps turun, 750 kbps naik (setara "slow 4G").
// Per halaman: muat pertama (cache kosong) dan muat ulang, FCP, LCP, total blocking time, jumlah request, byte JS,
// CSS, dan API (terkirim dan asli). API p50 dan p95 dari 20 panggilan tanpa perlambatan. Whiteboard: frame p95 saat
// seret kartu dan geser kanvas. Memori: heap JS dan jumlah node DOM setelah PERF_MENIT menit berpindah halaman.
//
// Cara menjalankan (dari scripts/e2e, backend dev di 8080, sesi .auth admin dan .auth/seed-o0-manajer.json):
//   cd ../../frontend && npx vite build --outDir <DIST> --emptyOutDir && cd ../scripts/e2e
//   E2E_DIST=<DIST> PERF_OUT=<berkas.json> node uji-perf-o0.mjs
// Opsional: E2E_API (bawaan 127.0.0.1:8080), PERF_MENIT (bawaan 5), PERF_PROFIL (desktop,ponsel), PERF_ULANG (bawaan 3,
// median dicatat), PERF_HALAMAN (nama halaman dipisah koma), PERF_PROBE=prof (profil CPU) atau trace (rincian main thread Whiteboard).
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import zlib from "node:zlib";
import { chromium } from "playwright-core";
import { api, session, wbHome } from "./sesi.mjs";

const DIST = process.env.E2E_DIST;
const [apiHost, apiPort] = (process.env.E2E_API || "127.0.0.1:8080").split(":");
const PORT = 5179;
const BASE = `http://localhost:${PORT}`;
const MENIT = Number(process.env.PERF_MENIT ?? 5);
const OUT = process.env.PERF_OUT;
const SEED_STATE = path.join(import.meta.dirname, ".auth", "seed-o0-manajer.json");
if (!DIST || !fs.existsSync(path.join(DIST, "index.html"))) {
  console.error("E2E_DIST kosong atau bukan hasil vite build.");
  process.exit(2);
}
if (!fs.existsSync(SEED_STATE)) {
  console.error("Sesi Manajer seed belum ada: jalankan node seed-o0.mjs isi dulu.");
  process.exit(2);
}

const PROFILES = {
  desktop: { viewport: { width: 1280, height: 800 }, cpu: 2, net: { latency: 40, downloadThroughput: (10e6 / 8), uploadThroughput: (5e6 / 8) }, mobile: false },
  ponsel: { viewport: { width: 360, height: 740 }, cpu: 4, net: { latency: 150, downloadThroughput: (1.6e6 / 8), uploadThroughput: (750e3 / 8) }, mobile: true },
};
const chosen = (process.env.PERF_PROFIL || "desktop,ponsel").split(",");

// Server tiruan nginx. gzip mengikuti deploy/nginx.conf: gzip_types teks, min 1024 byte, level 5.
const types = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".png": "image/png", ".ico": "image/x-icon", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".ttf": "font/ttf", ".json": "application/json", ".webmanifest": "application/manifest+json" };
const gzipType = (t) => /^(text\/css|application\/javascript|application\/json|image\/svg\+xml|text\/plain)/.test(t ?? "");
const security = [...fs.readFileSync(path.join(import.meta.dirname, "../../frontend/nginx-security-headers.conf"), "utf8").matchAll(/^add_header\s+(\S+)\s+"([^"]*)"/gm)].map((m) => [m[1], m[2]]);
const server = http.createServer((req, res) => {
  const url = new URL(req.url, BASE);
  const gz = /\bgzip\b/.test(req.headers["accept-encoding"] ?? "");
  if (url.pathname.startsWith("/api/")) {
    const up = http.request({ host: apiHost, port: apiPort, method: req.method, path: req.url, headers: req.headers }, (r) => {
      const len = Number(r.headers["content-length"] ?? 1024);
      if (gz && gzipType(r.headers["content-type"]) && !r.headers["content-encoding"] && len >= 1024) {
        const h = { ...r.headers, "content-encoding": "gzip", vary: "Accept-Encoding" };
        delete h["content-length"];
        res.writeHead(r.statusCode, h);
        r.pipe(zlib.createGzip({ level: 5 })).pipe(res);
      } else {
        res.writeHead(r.statusCode, r.headers);
        r.pipe(res);
      }
    });
    up.on("error", () => res.writeHead(502).end());
    req.pipe(up);
    return;
  }
  const headers = Object.fromEntries(security);
  let file = path.join(DIST, path.normalize(url.pathname));
  if (!file.startsWith(path.resolve(DIST)) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    if (url.pathname === "/sw.js" || url.pathname.startsWith("/assets/")) return res.writeHead(404).end();
    file = path.join(DIST, "index.html");
  }
  const type = types[path.extname(file)] ?? "application/octet-stream";
  headers["Content-Type"] = type;
  headers["Cache-Control"] = url.pathname.startsWith("/assets/") ? "public, max-age=31536000, immutable" : url.pathname === "/version.json" ? "no-store" : "no-cache";
  const body = fs.readFileSync(file);
  if (gz && gzipType(type) && body.length >= 1024) {
    headers["Content-Encoding"] = "gzip";
    headers.Vary = "Accept-Encoding";
    return res.writeHead(200, headers).end(zlib.gzipSync(body, { level: 5 }));
  }
  res.writeHead(200, headers).end(body);
});
// WebSocket (papan task dan Whiteboard) diteruskan apa adanya, seperti location ws di nginx.conf.
server.on("upgrade", (req, sock, head) => {
  const up = net.connect(Number(apiPort), apiHost, () => {
    up.write(`${req.method} ${req.url} HTTP/1.1\r\n` + Object.entries(req.headers).map(([k, v]) => `${k}: ${v}`).join("\r\n") + "\r\n\r\n");
    if (head.length) up.write(head);
    up.pipe(sock).pipe(up);
  });
  up.on("error", () => sock.destroy());
  sock.on("error", () => up.destroy());
});
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));

const browser = await chromium.launch({ channel: "msedge", headless: true });
const admin = await session(browser, BASE, "admin");
const seedState = JSON.parse(fs.readFileSync(SEED_STATE, "utf8"));
const M = await api(browser, BASE, seedState);
const A = await api(browser, BASE, admin.state);
const errors = [];

const me = (await M.call("GET", "/auth/me")).body?.user;
if (!me) {
  console.error("Sesi Manajer seed tidak sah. Jalankan ulang seed (hapus lalu isi).");
  process.exit(2);
}
const tasks = (await M.call("GET", "/tasks")).body?.tasks ?? [];
const detailId = tasks.find((t) => t.title.startsWith("[Seed O0]"))?.id;
const homeId = await wbHome(M.call);
const homeView = homeId ? (await M.call("GET", `/whiteboard/boards/${homeId}`)).body?.board : null;
const seedBoard = (homeView?.cards ?? []).find((c) => c.kind === "board" && c.ref?.title?.startsWith("[Seed O0]"))?.ref?.id;
if (!detailId || !seedBoard) {
  console.error(`Data seed tidak lengkap: task ${detailId}, papan ${seedBoard}.`);
  process.exit(2);
}

// Halaman yang diukur. ready: penanda isi utama sudah tampil (bukan sekadar kerangka).
const PAGES = [
  { name: "Task", who: "manajer", url: "/task", ready: "article h3 button", full: "article h3 button" },
  { name: "Task (Admin)", who: "admin", url: "/task", ready: "article h3 button", full: "article h3 button" },
  { name: "Detail task", who: "manajer", url: `/task/${detailId}`, ready: "h1" },
  { name: "Aktivitas", who: "manajer", url: "/aktivitas", ready: "main" },
  { name: "Timeline", who: "manajer", url: "/timeline", ready: "main" },
  { name: "Arsip", who: "manajer", url: "/arsip", ready: "main" },
  { name: "Whiteboard", who: "manajer", url: `/whiteboard/${seedBoard}`, ready: "[data-card]", full: "[data-card]" },
  { name: "Pengguna", who: "manajer", url: "/pengguna", ready: "main" },
  { name: "Pengguna (Admin)", who: "admin", url: "/pengguna", ready: "main" },
  { name: "Profil", who: "manajer", url: "/profil", ready: "main" },
];
const stateOf = (who) => (who === "admin" ? admin.state : seedState);

// Dipasang sebelum skrip halaman: LCP, FCP, dan long task sejak awal navigasi.
const INIT = () => {
  window.__perf = { lcp: 0, long: [] };
  try {
    new PerformanceObserver((l) => l.getEntries().forEach((e) => (window.__perf.lcp = e.startTime))).observe({ type: "largest-contentful-paint", buffered: true });
    new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__perf.long.push(e.duration))).observe({ type: "longtask", buffered: true });
  } catch {}
};

// Gerbang notifikasi build produksi dimatikan seperti uji-r74: browser otomasi tidak punya layanan push, sedangkan
// akun tim sudah mendaftarkan perangkatnya sehingga tidak melihat gerbang itu.
const noGate = (ctx) => ctx.route("**/api/push/key", (r) => r.fulfill({ json: { enabled: false } }));

const ULANG = Number(process.env.PERF_ULANG ?? 3);
// Median per kunci untuk angka; nilai lain (daftar API, dst.) diambil dari putaran pertama.
const median = (objs) => {
  const o = objs[0];
  if (typeof o === "number" || o == null) {
    const xs = objs.filter((x) => typeof x === "number").sort((a, b) => a - b);
    return xs.length ? xs[Math.floor((xs.length - 1) / 2)] : o;
  }
  if (typeof o !== "object" || Array.isArray(o)) return o;
  return Object.fromEntries(Object.keys(o).map((k) => [k, median(objs.map((x) => x?.[k]))]));
};

// Pindah halaman lewat router Vue (popstate), seperti klik tautan di aplikasi.
const go = (page, u) =>
  page.evaluate((u) => {
    history.pushState(history.state ? { ...history.state, current: u } : {}, "", u);
    dispatchEvent(new PopStateEvent("popstate", { state: history.state }));
  }, u);

const pct = (xs, p) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * p))];
};
const r1 = (n) => (n == null ? null : Math.round(n * 10) / 10);

async function throttled(ctx, page, prof) {
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", { offline: false, ...prof.net });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: prof.cpu });
  return cdp;
}

// Satu muat halaman: kembalikan waktu dan byte dari kejadian jaringan CDP.
// PERF_PROBE=trace: jumlah durasi event main thread renderer per nama (Layout, Paint, UpdateLayoutTree, dan lain-lain).
async function traceStart(cdp) {
  const events = [];
  const onData = (e) => events.push(...e.value);
  cdp.on("Tracing.dataCollected", onData);
  await cdp.send("Tracing.start", { categories: "devtools.timeline,disabled-by-default-devtools.timeline", transferMode: "ReportEvents" });
  return async () => {
    const done = new Promise((r) => cdp.once("Tracing.tracingComplete", r));
    await cdp.send("Tracing.end");
    await done;
    cdp.off("Tracing.dataCollected", onData);
    const main = new Set(events.filter((e) => e.name === "thread_name" && e.args?.name === "CrRendererMain").map((e) => `${e.pid}:${e.tid}`));
    const mark = events.find((e) => e.name === "TimeStamp" && e.args?.data?.message === "perf-geser")?.ts ?? Infinity;
    const sum = { seret: new Map(), geser: new Map() };
    for (const e of events)
      if (e.ph === "X" && main.has(`${e.pid}:${e.tid}`)) {
        const m = sum[e.ts < mark ? "seret" : "geser"];
        m.set(e.name, (m.get(e.name) ?? 0) + (e.dur ?? 0) / 1000);
      }
    const top = (m) => [...m].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${v.toFixed(0)}ms ${k}`).join(", ");
    return `seret: ${top(sum.seret)}\ngeser: ${top(sum.geser)}`;
  };
}

async function profTop(cdp) {
  const { profile } = await cdp.send("Profiler.stop");
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const self = new Map();
  profile.samples.forEach((id, i) => {
    const f = byId.get(id).callFrame;
    const k = `${f.functionName || "(anon)"} ${f.url.split("/").pop()}:${f.lineNumber}`;
    self.set(k, (self.get(k) ?? 0) + (profile.timeDeltas[i] ?? 0) / 1000);
  });
  return [...self].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => `${v.toFixed(0)}ms ${k}`).join("\n");
}

async function load(page, cdp, url, ready, reload, full) {
  const reqs = new Map();
  let t0 = null;
  const onReq = (e) => {
    if (e.type === "Document" && t0 == null) t0 = e.timestamp;
    reqs.set(e.requestId, { url: e.request.url, type: e.type, start: e.timestamp, enc: 0, raw: 0, end: null, cached: false });
  };
  const onResp = (e) => {
    const r = reqs.get(e.requestId);
    if (r) {
      r.type = e.type;
      r.cached = e.response.fromDiskCache || e.response.fromServiceWorker || e.response.fromPrefetchCache;
      r.status = e.response.status;
    }
  };
  const onData = (e) => {
    const r = reqs.get(e.requestId);
    if (r) r.raw += e.dataLength;
  };
  const onDone = (e) => {
    const r = reqs.get(e.requestId);
    if (r) {
      r.enc = e.encodedDataLength;
      r.end = e.timestamp;
    }
  };
  cdp.on("Network.requestWillBeSent", onReq);
  cdp.on("Network.responseReceived", onResp);
  cdp.on("Network.dataReceived", onData);
  cdp.on("Network.loadingFinished", onDone);
  const w0 = Date.now();
  if (reload) await page.reload({ waitUntil: "domcontentloaded" });
  else await page.goto(BASE + url, { waitUntil: "domcontentloaded" });
  let readyMs = null;
  try {
    await page.waitForSelector(ready, { timeout: 60000 });
    readyMs = Date.now() - w0;
  } catch {
    errors.push(`${url}: penanda siap "${ready}" tidak muncul`);
  }
  await page.waitForLoadState("networkidle", { timeout: 60000 }).catch(() => {});
  // Render bertahap (revisi 80 O2) masih berjalan setelah jaringan diam: tunggu sampai jumlah kartu tidak berubah
  // selama 1 detik, lalu catat kapan terakhir berubah. TBT di bawah dihitung sampai titik ini.
  let fullMs = null;
  let fullCount = null;
  if (full) {
    let last = -1;
    let lastChange = Date.now();
    while (Date.now() - lastChange < 1000 && Date.now() - w0 < 60000) {
      // querySelectorAll asli, bukan locator: selector engine Playwright memakan main thread dan menahan idle callback.
      const n = await page.evaluate((sel) => document.querySelectorAll(sel).length, full);
      if (n !== last) {
        last = n;
        lastChange = Date.now();
      }
      await page.waitForTimeout(250);
    }
    fullMs = lastChange - w0;
    fullCount = last;
  }
  cdp.off("Network.requestWillBeSent", onReq);
  cdp.off("Network.responseReceived", onResp);
  cdp.off("Network.dataReceived", onData);
  cdp.off("Network.loadingFinished", onDone);
  const all = [...reqs.values()].filter((r) => !r.url.startsWith("data:") && !r.url.includes("/version.json"));
  const lastEnd = Math.max(...all.map((r) => r.end ?? r.start));
  const sum = (f, k) => all.filter(f).reduce((a, r) => a + r[k], 0);
  const isJs = (r) => r.type === "Script";
  const isCss = (r) => r.type === "Stylesheet";
  const isApi = (r) => new URL(r.url).pathname.startsWith("/api/") && r.type !== "WebSocket";
  // PERF_PROBE=req: urutan request (mulai, selesai, KB terkirim) untuk mencari rantai jaringan sebelum LCP.
  if (process.env.PERF_PROBE === "req" && !reload)
    for (const r of [...all].sort((a, b) => a.start - b.start))
      console.log(`REQ ${Math.round((r.start - t0) * 1000)}-${r.end ? Math.round((r.end - t0) * 1000) : "?"} ms ${r1(r.enc / 1024)} KB ${r.type} ${new URL(r.url).pathname}`);
  const vitals = await page.evaluate(() => ({
    fcp: performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? null,
    lcp: window.__perf?.lcp ?? null,
    tbt: (window.__perf?.long ?? []).reduce((a, d) => a + Math.max(0, d - 50), 0),
    longMax: Math.max(0, ...(window.__perf?.long ?? [])),
    longN: (window.__perf?.long ?? []).length,
    dom: document.getElementsByTagName("*").length,
  }));
  return {
    readyMs,
    idleMs: t0 != null && Number.isFinite(lastEnd) ? Math.round((lastEnd - t0) * 1000) : null,
    fcp: r1(vitals.fcp),
    lcp: r1(vitals.lcp),
    tbt: Math.round(vitals.tbt),
    longTasks: vitals.longN,
    longMax: Math.round(vitals.longMax),
    fullMs,
    fullCount,
    dom: vitals.dom,
    requests: all.length,
    fromCache: all.filter((r) => r.cached).length,
    jsKB: r1(sum(isJs, "enc") / 1024),
    jsRawKB: r1(sum(isJs, "raw") / 1024),
    cssKB: r1(sum(isCss, "enc") / 1024),
    cssRawKB: r1(sum(isCss, "raw") / 1024),
    apiN: all.filter(isApi).length,
    apiKB: r1(sum(isApi, "enc") / 1024),
    apiRawKB: r1(sum(isApi, "raw") / 1024),
    apis: [...new Set(all.filter(isApi).map((r) => new URL(r.url).pathname + new URL(r.url).search))],
  };
}

async function frames(page) {
  await page.evaluate(() => {
    window.__frames = [];
    let last = performance.now();
    const tick = (t) => {
      window.__frames.push(t - last);
      last = t;
      if (window.__frames.length < 2000) window.__raf = requestAnimationFrame(tick);
    };
    window.__raf = requestAnimationFrame(tick);
  });
}
async function framesStop(page) {
  const f = await page.evaluate(() => {
    cancelAnimationFrame(window.__raf);
    return window.__frames.slice(2);
  });
  return { p95: r1(pct(f, 0.95)), p50: r1(pct(f, 0.5)), n: f.length };
}

// Ponsel memakai sentuhan lewat CDP seperti pemakaian nyata: mouse memicu hit test hover di setiap gerakan, yang
// tidak terjadi pada jari. Di ponsel kartu yang belum terpilih menggeser kanvas, jadi kartu diketuk dulu.
async function whiteboardFrames(page, cdp, touch) {
  const tp = (type, x, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  await page.waitForSelector("[data-card]", { timeout: 60000 });
  await page.waitForTimeout(1500);
  const grip = await page.evaluate(() => {
    for (const el0 of document.querySelectorAll("[data-card]")) {
      const b = el0.getBoundingClientRect();
      if (b.width < 12 || b.left < 0 || b.top < 60 || b.right > innerWidth || b.bottom > innerHeight - 20) continue;
      for (const [fx, fy] of [[0.5, 0.5], [0.2, 0.2], [0.8, 0.8], [0.5, 0.15]]) {
        const x = b.left + b.width * fx;
        const y = b.top + b.height * fy;
        const el = document.elementFromPoint(x, y);
        if (el?.closest("[data-card]") === el0 && !el.closest("[data-connector], [data-handle], [contenteditable=true]")) return { x, y };
      }
    }
    return null;
  });
  const out = { cardsInDom: await page.locator("[data-card]").count() };
  if (grip) {
    if (touch) {
      await page.touchscreen.tap(grip.x, grip.y);
      await page.waitForTimeout(400);
    }
    await frames(page);
    if (touch) await tp("touchStart", grip.x, grip.y);
    else {
      await page.mouse.move(grip.x, grip.y);
      await page.mouse.down();
    }
    const t = Date.now();
    let k = 0;
    while (Date.now() - t < 3000) {
      k++;
      if (touch) await tp("touchMove", grip.x + (k % 40) * 3, grip.y + (k % 30) * 2);
      else await page.mouse.move(grip.x + (k % 40) * 3, grip.y + (k % 30) * 2);
    }
    if (touch) await tp("touchEnd");
    else await page.mouse.up();
    out.drag = await framesStop(page);
    // Kembalikan geseran supaya putaran berikutnya mulai dari keadaan yang sama.
    await page.keyboard.press("Control+z").catch(() => {});
    // Penanda trace (PERF_PROBE=trace): event sesudah ini dihitung sebagai geser.
    await page.evaluate(() => console.timeStamp("perf-geser"));
  } else {
    const why = await page.evaluate(() => [...document.querySelectorAll("[data-card]")].slice(0, 3).map((el0) => {
      const b = el0.getBoundingClientRect();
      const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      return `${Math.round(b.left)},${Math.round(b.top)} ${Math.round(b.width)}x${Math.round(b.height)} atas=${top?.tagName}.${String(top?.className).slice(0, 40)}`;
    }));
    errors.push(`whiteboard: tidak ada kartu yang bisa diseret di layar (${why.join(" | ")})`);
  }
  const canvas = page.locator(".wb-canvas");
  const cb = await canvas.boundingBox();
  if (cb) {
    const layer = () => page.evaluate(() => [...document.querySelectorAll(".wb-world")][0]?.style.transform ?? "");
    const before = await layer();
    await frames(page);
    await canvas.focus();
    // Titik kosong (bukan kartu atau garis): Spasi + seret di atas kartu memulai seret kartu, bukan geser.
    const spot = await page.evaluate(({ x, y, width: w, height: h }) => {
      for (let fy = 0.1; fy < 0.95; fy += 0.05)
        for (let fx = 0.05; fx < 0.95; fx += 0.05) {
          const el = document.elementFromPoint(x + w * fx, y + h * fy);
          if (el?.closest(".wb-canvas") && !el.closest("[data-card], [data-connector], button, [role=toolbar]")) return { x: x + w * fx, y: y + h * fy };
        }
      return null;
    }, cb);
    if (!spot) errors.push("whiteboard: tidak ada titik kosong untuk geser kanvas");
    const sp = spot ?? { x: cb.x + cb.width / 2, y: cb.y + cb.height / 2 };
    if (touch) await tp("touchStart", sp.x, sp.y);
    else {
      await page.keyboard.down("Space");
      await page.mouse.move(sp.x, sp.y);
      await page.mouse.down();
    }
    const t = Date.now();
    let k = 0;
    while (Date.now() - t < 3000) {
      k++;
      if (touch) await tp("touchMove", sp.x - (k % 60) * 3, sp.y - (k % 40) * 2);
      else await page.mouse.move(sp.x - (k % 60) * 3, sp.y - (k % 40) * 2);
    }
    if (touch) await tp("touchEnd");
    else {
      await page.mouse.up();
      await page.keyboard.up("Space");
    }
    out.pan = await framesStop(page);
    // Geser yang tidak memindah tampilan berarti angka frame-nya tidak bermakna.
    if ((await layer()) === before) errors.push("whiteboard: geser kanvas tidak memindah tampilan");
    out.cardsInDomAfterPan = await page.locator("[data-card]").count();
  }
  return out;
}

const result = { when: new Date().toISOString(), dist: path.basename(DIST), seed: { tasksVisibleManajer: tasks.length, board: seedBoard }, profiles: {}, api: {}, memory: {} };

// Ukuran bundle dari folder build: total dan chunk terbesar (asli dan gzip level 5).
const assets = fs.readdirSync(path.join(DIST, "assets")).filter((f) => /\.(js|css)$/.test(f)).map((f) => {
  const b = fs.readFileSync(path.join(DIST, "assets", f));
  return { f, kb: r1(b.length / 1024), gzKB: r1(zlib.gzipSync(b, { level: 5 }).length / 1024) };
});
result.bundle = {
  jsKB: r1(assets.filter((a) => a.f.endsWith(".js")).reduce((s, a) => s + a.kb, 0)),
  jsGzKB: r1(assets.filter((a) => a.f.endsWith(".js")).reduce((s, a) => s + a.gzKB, 0)),
  cssKB: r1(assets.filter((a) => a.f.endsWith(".css")).reduce((s, a) => s + a.kb, 0)),
  files: assets.length,
  largest: assets.sort((a, b) => b.kb - a.kb).slice(0, 8),
};

try {
  for (const pname of chosen) {
    const prof = PROFILES[pname];
    result.profiles[pname] = {};
    for (const pg of PAGES.filter((p) => !process.env.PERF_HALAMAN || process.env.PERF_HALAMAN.split(",").includes(p.name))) {
      // ULANG putaran, masing-masing konteks baru (cache kosong); yang dicatat median tiap angka.
      const runs = [];
      for (let i = 0; i < ULANG; i++) {
        const ctx = await browser.newContext({ storageState: stateOf(pg.who), viewport: prof.viewport, isMobile: prof.mobile, hasTouch: prof.mobile, deviceScaleFactor: prof.mobile ? 2 : 1 });
        await ctx.addInitScript(INIT);
        await noGate(ctx);
        const page = await ctx.newPage();
        page.on("pageerror", (e) => errors.push(`${pname} ${pg.name}: ${e}`));
        const cdp = await throttled(ctx, page, prof);
        const first = await load(page, cdp, pg.url, pg.ready, false, pg.full);
        // PERF_PROBE=prof: profil CPU muat ulang, 25 fungsi dengan self time terbesar (dipakai menemukan biaya di O2).
        if (process.env.PERF_PROBE === "prof") { await cdp.send("Profiler.enable"); await cdp.send("Profiler.setSamplingInterval", { interval: 200 }); await cdp.send("Profiler.start"); }
        const reload = await load(page, cdp, pg.url, pg.ready, true, pg.full);
        if (process.env.PERF_PROBE === "prof") console.log("PROF muat ulang\n" + (await profTop(cdp)));
        const run = { first, reload };
        if (pg.name === "Whiteboard") {
          if (process.env.PERF_PROBE === "prof") await cdp.send("Profiler.start");
          const tr = process.env.PERF_PROBE === "trace" ? await traceStart(cdp) : null;
          run.frames = await whiteboardFrames(page, cdp, prof.mobile);
          if (process.env.PERF_PROBE === "prof") console.log("PROF seret dan geser\n" + (await profTop(cdp)));
          if (tr) console.log("TRACE seret dan geser\n" + (await tr()));
        }
        runs.push(run);
        await ctx.close();
      }
      const row = median(runs);
      row.samples = runs.map((r) => ({ ready: r.first.readyMs, reload: r.reload.readyMs, tbt: r.first.tbt, drag: r.frames?.drag?.p95, pan: r.frames?.pan?.p95 }));
      const first = row.first;
      const again = row.reload;
      result.profiles[pname][pg.name] = row;
      console.log(`${pname} ${pg.name} (median ${ULANG}x): siap ${first.readyMs} ms / ulang ${again.readyMs} ms, idle ${first.idleMs} ms, LCP ${first.lcp}, TBT ${first.tbt}, long task terpanjang ${first.longMax} ms,${first.fullMs != null ? ` semua ${first.fullCount} kartu di DOM ${first.fullMs} ms,` : ""} req ${first.requests}, JS ${first.jsKB} KB (${first.jsRawKB} asli), CSS ${first.cssKB} KB, API ${first.apiN}x ${first.apiKB} KB (${first.apiRawKB} asli)${row.frames ? `, seret p95 ${row.frames.drag?.p95} ms, geser p95 ${row.frames.pan?.p95} ms, kartu di DOM ${row.frames.cardsInDom}` : ""}`);
    }
  }

  // API p50/p95 tanpa perlambatan: setiap GET yang dipanggil halaman, 20 kali berurutan.
  const seen = new Map();
  for (const pname of chosen)
    for (const pg of PAGES) for (const u of result.profiles[pname][pg.name]?.first.apis ?? []) if (!u.includes("/ws")) seen.set(`${pg.who} ${u}`, { who: pg.who, u });
  for (const { who, u } of seen.values()) {
    const C = who === "admin" ? A : M;
    const ms = [];
    let size = 0;
    for (let i = 0; i < 20; i++) {
      const t = performance.now();
      const res = await C.ctx.request.get(BASE + u, { headers: { "Accept-Encoding": "identity" } });
      const body = await res.body();
      ms.push(performance.now() - t);
      size = body.length;
    }
    result.api[`${who} ${u.replace(/T-\d+/, "T-x").replace(/[0-9a-f-]{36}/, ":id")}`] = { p50: r1(pct(ms, 0.5)), p95: r1(pct(ms, 0.95)), kb: r1(size / 1024) };
  }
  console.log("API (ms p50/p95, KB asli):");
  for (const [k, v] of Object.entries(result.api).sort((a, b) => b[1].p95 - a[1].p95)) console.log(`  ${k}: ${v.p50}/${v.p95} ms, ${v.kb} KB`);

  // Memori: satu tab berpindah halaman lewat router (tanpa muat ulang) selama MENIT menit.
  for (const pname of chosen) {
    const prof = PROFILES[pname];
    const ctx = await browser.newContext({ storageState: seedState, viewport: prof.viewport, isMobile: prof.mobile, hasTouch: prof.mobile });
    await noGate(ctx);
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(`memori ${pname}: ${e}`));
    const cdp = await ctx.newCDPSession(page);
    await cdp.send("Performance.enable");
    const metrics = async () => {
      await cdp.send("HeapProfiler.collectGarbage");
      const m = Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((x) => [x.name, x.value]));
      return { heapMB: r1(m.JSHeapUsedSize / 1048576), nodes: m.Nodes, listeners: m.JSEventListeners };
    };
    await page.goto(BASE + "/task", { waitUntil: "networkidle" });
    // Penanda di window: hilang bila tab dimuat ulang, jadi akhir sesi bisa memastikan tidak ada muat ulang.
    await page.evaluate(() => (window.__perfSameDoc = 1));
    const start = await metrics();
    const route = PAGES.filter((p) => p.who === "manajer").map((p) => p.url);
    const until = Date.now() + MENIT * 60000;
    let hops = 0;
    const titles = new Set();
    while (Date.now() < until) {
      const url = route[hops % route.length];
      await go(page, url);
      await page.waitForLoadState("networkidle", { timeout: 30000 }).catch(() => {});
      await page.waitForTimeout(1500);
      titles.add(await page.title());
      if (url.startsWith("/whiteboard/")) {
        const box = await page.locator(".wb-canvas").boundingBox().catch(() => null);
        if (box) {
          await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
          await page.mouse.wheel(0, 400);
          await page.mouse.wheel(0, -400);
        }
      } else await page.mouse.wheel(0, 1200);
      hops++;
    }
    // Akhiri di halaman yang sama dengan awal, lewat router (tanpa muat ulang), supaya angkanya sebanding.
    await go(page, "/task");
    await page.waitForLoadState("networkidle", { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(3000);
    const sameDoc = await page.evaluate(() => performance.getEntriesByType("navigation").length === 1 && window.__perfSameDoc === 1);
    // Router benar-benar berpindah: judul tab berbeda per halaman.
    if (hops >= route.length && titles.size < Math.min(route.length, 5)) errors.push(`memori ${pname}: hanya ${titles.size} judul halaman, router tidak berpindah`);
    if (!sameDoc) errors.push(`memori ${pname}: tab dimuat ulang selama sesi, angka memori tidak sah`);
    const end = await metrics();
    result.memory[pname] = { minutes: MENIT, hops, pages: titles.size, start, end };
    console.log(`memori ${pname}: ${MENIT} menit, ${hops} pindah halaman, heap ${start.heapMB} -> ${end.heapMB} MB, node DOM ${start.nodes} -> ${end.nodes}, listener ${start.listeners} -> ${end.listeners}`);
    await ctx.close();
  }
} finally {
  result.errors = errors;
  if (OUT) fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
  for (const e of errors.slice(0, 20)) console.log("GALAT", e);
  await M.ctx.close();
  await A.ctx.close();
  await browser.close();
  server.close();
}
console.log(`selesai, galat: ${errors.length}${OUT ? `, hasil: ${OUT}` : ""}`);
