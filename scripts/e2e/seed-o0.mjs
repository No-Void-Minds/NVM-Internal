// Seed sintetis revisi 80 tahap O0 untuk mengukur performa di DB dev (jangan di produksi). Semua data bertanda jelas
// dan dibuat lewat API Admin, jadi aturan server tetap berlaku:
// - 4 divisi "Seed O0 Utama", "Seed O0 Dua", "Seed O0 Tiga", "Seed O0 Empat" (ditambah Marketing dan Creative = 6);
// - 50 akun "seed.o0.uNN" (Utama 26, lainnya 8), satu Manajer dan satu SPV per divisi;
// - 2.000 task berjudul "[Seed O0] ..." (Utama 1.400), campuran status, PIC, dan sub task;
// - Aktivitas 30 hari kalender terakhir (hari kerja) untuk semua akun seed;
// - 150 jadwal Timeline di Utama;
// - papan Whiteboard "[Seed O0] Papan 500" di papan divisi Utama berisi 500 kartu dan 300 garis.
// Sesi Manajer Utama disimpan di .auth/seed-o0-manajer.json untuk uji-perf-o0.mjs.
//
// Cara menjalankan (dari scripts/e2e, backend dev di 8080 dengan sesi .auth admin yang sah):
//   E2E_BASE=http://localhost:8080 node seed-o0.mjs isi
// Hapus permanen: scripts/seed-o0-hapus.sql (psql, satu transaksi). Hapus lewat API sengaja tidak ada: hasilnya hanya
// soft delete, dan Admin tidak boleh menghapus task.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import { api, session, wbHome } from "./sesi.mjs";

const BASE = process.env.E2E_BASE || "http://localhost:8080";
const MODE = process.argv[2];
if (MODE !== "isi") {
  console.error("Pakai: node seed-o0.mjs isi (hapus: psql dengan scripts/seed-o0-hapus.sql, lihat docs/optimasi.md)");
  process.exit(2);
}
const MARK = "Seed O0";
const DIVS = ["Utama", "Dua", "Tiga", "Empat"].map((n) => `${MARK} ${n}`);
const STATE_FILE = path.join(import.meta.dirname, ".auth", "seed-o0-manajer.json");

const browser = await chromium.launch({ channel: "msedge", headless: true });
const admin = await session(browser, BASE, "admin");
const A = await api(browser, BASE, admin.state);

// Pseudo-acak tetap supaya dua kali seed menghasilkan bentuk data yang sama.
let seed = 80;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (xs) => xs[Math.floor(rnd() * xs.length)];
const officeDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" });
const day = (n) => {
  const [y, m, d] = officeDay.format(new Date()).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

async function pool(jobs, width = 8) {
  let failed = 0;
  const errs = new Map();
  for (let i = 0; i < jobs.length; i += width) {
    const rs = await Promise.all(jobs.slice(i, i + width).map((j) => j()));
    for (const r of rs) {
      if (r && r.status >= 300) {
        failed++;
        const k = `${r.status} ${JSON.stringify(r.body?.error?.message ?? r.body).slice(0, 120)}`;
        errs.set(k, (errs.get(k) ?? 0) + 1);
      }
    }
  }
  return { failed, errs: [...errs].slice(0, 5) };
}
const must = (r, what) => {
  if (r.status >= 300) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
};

async function divisions() {
  const all = must(await A.call("GET", "/divisions"), "daftar divisi").divisions;
  const out = [];
  for (const name of DIVS) {
    let d = all.find((x) => x.name === name && !x.deleted);
    if (!d && MODE === "isi") {
      d = must(await A.call("POST", "/divisions", { name }), `buat ${name}`);
      await A.call("POST", `/divisions/${d.id}/activate`);
    }
    if (d) out.push({ id: d.id, name });
  }
  return out;
}

async function isi() {
  const divs = await divisions();
  const users = must(await A.call("GET", "/users"), "daftar akun").users;
  if (users.some((u) => u.username.startsWith("seed.o0."))) throw new Error("akun seed sudah ada; jalankan hapus dulu bila ingin seed ulang");

  // 1. Akun.
  const people = [];
  for (let i = 1; i <= 50; i++) {
    const dv = i <= 26 ? divs[0] : divs[1 + Math.floor((i - 27) / 8)];
    const first = i === 1 || i === 27 || i === 35 || i === 43;
    const role = first ? "manager" : i === 2 || i === 28 || i === 36 || i === 44 ? "spv" : "staff";
    const username = `seed.o0.u${String(i).padStart(2, "0")}`;
    const password = crypto.randomBytes(12).toString("base64url");
    const b = must(await A.call("POST", "/users", { name: `${MARK} Pengguna ${String(i).padStart(2, "0")}`, username, role, division_id: dv.id, password, can_manage_timeline: false, can_manage_notes: false }), `akun ${username}`);
    people.push({ id: b.id, username, role, division: dv.id, password });
  }
  console.log(`akun: ${people.length}`);

  // Sesi Manajer Utama: login sekali, ganti password sementara, simpan cookie (bukan password).
  const mgr = people[0];
  const ctx = await browser.newContext();
  const login = await ctx.request.post(BASE + "/api/auth/login", { headers: { Origin: BASE }, data: { username: mgr.username, password: mgr.password } });
  if (login.status() !== 200) throw new Error(`login Manajer seed: ${login.status()}`);
  const np = crypto.randomBytes(15).toString("base64url");
  await ctx.request.post(BASE + "/api/auth/change-password", { headers: { Origin: BASE }, data: { current_password: mgr.password, new_password: np } });
  fs.writeFileSync(STATE_FILE, JSON.stringify(await ctx.storageState()), { mode: 0o600 });
  await ctx.close();
  const M = await api(browser, BASE, JSON.parse(fs.readFileSync(STATE_FILE, "utf8")));

  // 2. Task.
  const members = (dv) => people.filter((p) => p.division === dv);
  const made = [];
  const create = [];
  for (let i = 1; i <= 2000; i++) {
    const dv = i <= 1400 ? divs[0] : divs[1 + (i % 3)];
    const ms = members(dv.id);
    const pics = [...new Set([pick(ms).id, ...(rnd() < 0.4 ? [pick(ms).id] : [])])];
    const start = Math.floor(rnd() * 60) - 45;
    const subs = Array.from({ length: Math.floor(rnd() * 5) }, (_, k) => ({ title: `Langkah ${k + 1}` }));
    create.push(() =>
      A.call("POST", "/tasks", {
        title: `[${MARK}] Task ${String(i).padStart(4, "0")} ${pick(["konten feed", "video pendek", "brief kampanye", "laporan mingguan", "desain banner", "riset kompetitor"])}`,
        description: `Data sintetis ${MARK} untuk uji performa. `.repeat(1 + Math.floor(rnd() * 4)),
        urgency: pick(["low", "medium", "high"]),
        pic_ids: pics,
        subtasks: subs,
        label_ids: [],
        start_date: day(start),
        due_date: day(start + 3 + Math.floor(rnd() * 20)),
        deliverable_url: "",
        division_id: dv.id,
      }).then((r) => {
        if (r.status === 201) made.push(r.body.id);
        return r;
      }),
    );
  }
  console.log("task dibuat", JSON.stringify(await pool(create)), made.length);

  // Status: 25% tetap Requested, 35% On Progress, 15% Ready, 25% Completed.
  const moves = made.map((id) => async () => {
    const x = rnd();
    const path = x < 0.25 ? [] : x < 0.6 ? ["on_progress"] : x < 0.75 ? ["on_progress", "ready"] : ["on_progress", "ready", "completed"];
    let last = null;
    for (const to of path) {
      const t = (await A.call("GET", `/tasks/${id}`)).body?.task;
      // Ready butuh semua sub task tercentang (aturan papan).
      if (to === "ready") for (const st of t?.subtasks ?? []) if (!st.done) await A.call("PUT", `/tasks/${id}/subtasks/${st.id}/done`, { done: true });
      last = await A.call("POST", `/tasks/${id}/move`, { version: t?.version ?? 1, to, note: "" });
      if (last.status >= 300) return last;
    }
    return last;
  });
  console.log("status", JSON.stringify(await pool(moves)));

  // 3. Aktivitas: hari kerja 30 hari terakhir, 70 persen jam terisi.
  const acts = [];
  for (let n = -29; n <= 0; n++) {
    const d = day(n);
    const wd = new Date(d + "T00:00:00Z").getUTCDay();
    if (wd === 0 || wd === 6) continue;
    // Isian Aktivitas hanya untuk Staf dan SPV.
    for (const p of people.filter((x) => x.role === "staff" || x.role === "spv"))
      for (let slot = 1; slot <= 8; slot++)
        if (rnd() < 0.7) acts.push(() => A.call("PUT", "/activities", { user_id: p.id, date: d, slot, activity: `${MARK} ${pick(["menyusun caption", "rapat tim", "edit video", "revisi desain", "riset", "membalas DM"])}`, output: rnd() < 0.3 ? "https://example.com/hasil" : "" }));
  }
  console.log("aktivitas", acts.length, JSON.stringify(await pool(acts)));

  // 4. Timeline Utama.
  const evs = Array.from({ length: 150 }, (_, i) => () => {
    const s = Math.floor(rnd() * 60) - 30;
    return M.call("POST", "/timeline/events", { category: pick(["launching", "produksi"]), title: `[${MARK}] Jadwal ${i + 1}`, description: "", start_date: day(s), end_date: rnd() < 0.3 ? day(s + 2) : "", user_id: 0, division_id: divs[0].id });
  });
  console.log("timeline", JSON.stringify(await pool(evs)));

  // 5. Whiteboard: papan anak di papan divisi Utama, 500 kartu (60 persen catatan, sisanya bentuk) dan 300 garis.
  const home = await wbHome(M.call);
  const holder = must(await M.call("POST", `/whiteboard/boards/${home}/cards`, { kind: "board", title: `[${MARK}] Papan 500`, x: 0, y: 0, w: 200, h: 120 }), "papan seed").card;
  const board = holder.ref.id;
  const note = (text) => ({ doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] } });
  const shape = (s, text) => ({ shape: s, rotation: 0, fill: "putih", stroke: "tinta", stroke_width: 2, stroke_style: "solid", text, align: "center", font_size: 16 });
  const cards = [];
  const cjobs = Array.from({ length: 500 }, (_, i) => () => {
    const x = (i % 25) * 260;
    const y = Math.floor(i / 25) * 200;
    const body = rnd() < 0.6
      ? { kind: "note", x, y, w: 200, h: 120, content: note(`${MARK} catatan ${i + 1}: ide konten dan tautan referensi`) }
      : { kind: "shape", x, y, w: 160, h: 90, content: shape(pick(["rect", "ellipse", "diamond", "rounded"]), `B${i + 1}`) };
    return M.call("POST", `/whiteboard/boards/${board}/cards`, body).then((r) => {
      if (r.body?.card) cards.push(r.body.card);
      return r;
    });
  });
  console.log("kartu", JSON.stringify(await pool(cjobs)), cards.length);
  cards.sort((a, b) => a.y - b.y || a.x - b.x);
  const ljobs = Array.from({ length: 300 }, (_, i) => () => {
    const a = cards[i % cards.length];
    const b = cards[(i + 1 + (i % 7)) % cards.length];
    return M.call("POST", `/whiteboard/boards/${board}/connectors`, { from: a.id, to: b.id, geometry: { from: { port: "auto" }, to: { port: "auto" }, route: pick(["straight", "curved", "orthogonal"]), points: [] } });
  });
  console.log("garis", JSON.stringify(await pool(ljobs)));
  console.log(`papan seed: ${board}`);
}

try {
  await isi();
} finally {
  await browser.close();
}
