// Audit keamanan revisi 68 (gerbang P6): Staf, SPV, dan Manajer sebuah divisi uji mencoba membaca data divisi lain
// (divisi Staf uji dev, "divisi B") lewat semua jalur yang ada: filter papan, Arsip, Aktivitas, dan Timeline
// (termasuk parameter ganda dan nilai aneh), id langsung (detail dan lampiran task, berkas Aktivitas, papan, berkas,
// komentar, dan aktivitas Whiteboard), ekspor Aktivitas, pencarian, Tempat sampah, template, daftar Pindahkan,
// audit log, keputusan izin dan PIC milik divisi lain, dan WebSocket Whiteboard. Akun layanan (cocom) mencoba menulis
// ke semua jalur tulis utama, membaca divisi lain tanpa izin, dan diperlakukan sebagai Manajer (revisi 73 keputusan 9).
// Realtime /tasks/ws per izin diuji di TestAksesP3TaskLive.
// Revisi 78: Direksi di divisi direksi kedua (daftar lihat kosong) ikut menembus divisi B lewat semua jalur di atas,
// dan Sekretaris Creative Marketing menembus divisi uji yang dibuat sesudah migrasi (tidak ada di daftar lihatnya),
// pengaturan daftar lihat, dan akun Direksi. Realtime per daftar lihat diuji di TestAksesR78.
//
// Prasyarat: DB dev versi 45, divisi B punya task, papan Whiteboard divisi, dan (sebaiknya) lampiran. Data uji
// (divisi "UJI R68 AUDIT", akun "uji.r68audit.*", satu permintaan akses yang dibatalkan) dibuat sendiri lalu dihapus.
//
// Cara menjalankan (dari scripts/e2e):
//   E2E_BASE=http://localhost:5175 node uji-r68-audit.mjs
import crypto from "node:crypto";
import { chromium } from "playwright-core";
import { api, realLogins, session } from "./sesi.mjs";

const BASE = process.env.E2E_BASE || "http://localhost:5173";
const browser = await chromium.launch({ channel: "msedge", headless: true });
let checks = 0;
const fails = [];
const expect = (ok, where, msg) => {
  checks++;
  if (!ok) fails.push(`${where}: ${msg}`);
};
const text = (r) => JSON.stringify(r.body)?.slice(0, 200);
const stamp = Date.now() % 1000000;
const divName = `UJI R68 AUDIT ${stamp}`;
const dir2Name = `UJI R78 DIREKSI ${stamp}`;

// Nilai di bawah key tertentu di seluruh JSON, untuk mencari id task, lampiran, dan berkas tanpa bergantung bentuknya.
function collect(obj, key, out = new Set()) {
  if (Array.isArray(obj)) for (const v of obj) collect(v, key, out);
  else if (obj && typeof obj === "object")
    for (const [k, v] of Object.entries(obj)) {
      if (k === key && (typeof v === "string" || typeof v === "number")) out.add(v);
      collect(v, key, out);
    }
  return out;
}
const taskIds = (body) => new Set([...JSON.stringify(body ?? {}).matchAll(/"T-\d{4,}"/g)].map((m) => m[0].slice(1, -1)));

const S = {};
for (const r of ["admin", "staf", "manajer", "direksi"]) S[r] = await session(browser, BASE, r);
const A = {};
for (const r of Object.keys(S)) A[r] = await api(browser, BASE, S[r].state);
const users = [];
let divId = 0;
let dir2Id = 0;
// Sampel di divisi B yang dibuat Staf uji dev, dihapus di akhir: [jenis, papan atau task, id].
const made = [];
// PNG 1x1, cukup untuk unggahan Whiteboard dan lampiran task.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64");
const upload = (url, who = "staf") =>
  A[who].ctx.request.post(BASE + "/api" + url, { headers: { Origin: BASE }, multipart: { file: { name: "uji.png", mimeType: "image/png", buffer: PNG } } });

// Akun Direksi dibuat dan dihapus lewat Direksi (sejak revisi 79 Admin juga bisa).
async function makeUser(role, label, division = divId) {
  const username = `uji.r68audit.${label}.${stamp}`;
  const temp = crypto.randomBytes(12).toString("base64url");
  const by = role === "direksi" ? A.direksi : A.admin;
  const r = await by.call("POST", "/users", {
    name: `Audit ${label} ${stamp}`,
    username,
    role,
    division_id: division,
    password: temp,
    can_manage_timeline: false,
    can_manage_notes: false,
  });
  if (r.status !== 201) throw new Error(`buat ${label}: ${r.status} ${text(r)}`);
  const ctx = await browser.newContext();
  let login;
  // 429: pembatas login per IP (10 per 30 detik) dari putaran uji sebelumnya; ditunggu satu jendela lalu diulang.
  for (let i = 0; i < 3; i++) {
    login = await ctx.request.post(BASE + "/api/auth/login", { headers: { Origin: BASE }, data: { username, password: temp } });
    if (login.status() !== 429) break;
    await new Promise((ok) => setTimeout(ok, 40000));
  }
  if (login.status() !== 200) throw new Error(`login ${label}: ${login.status()}`);
  let ch;
  for (let i = 0; i < 3; i++) {
    ch = await ctx.request.post(BASE + "/api/auth/change-password", {
      headers: { Origin: BASE },
      data: { current_password: temp, new_password: crypto.randomBytes(15).toString("base64url") },
    });
    if (ch.status() !== 429) break;
    await new Promise((ok) => setTimeout(ok, 40000));
  }
  if (ch.status() >= 300) throw new Error(`ganti sandi ${label}: ${ch.status()} ${(await ch.text()).slice(0, 160)}`);
  const u = { id: r.body.id, username, ctx, label, by };
  u.call = async (method, url, data) => {
    const x = await ctx.request.fetch(BASE + "/api" + url, {
      method,
      headers: { Origin: BASE, "Content-Type": "application/json" },
      data: data === undefined ? undefined : JSON.stringify(data),
    });
    let body = null;
    try {
      body = await x.json();
    } catch {
      // 204 atau berkas.
    }
    return { status: x.status(), body };
  };
  users.push(u);
  return u;
}

try {
  // Sampel data divisi B dibaca Admin (revisi 73: Admin yang melihat dan mengelola semua; dulu Direksi).
  const me = (await A.staf.call("GET", "/auth/me")).body.user;
  const B = me.division_id;
  const today = new Date().toISOString().slice(0, 10);
  const monthAgo = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  const bBoard = (await A.admin.call("GET", `/board?division=${B}`)).body;
  const bArchive = (await A.admin.call("GET", `/archive?division=${B}`)).body;
  const bTasks = new Set([...taskIds(bBoard), ...taskIds(bArchive)]);
  expect(bTasks.size > 0, "sampel task divisi B", "kosong");
  const someTask = [...bTasks][0];
  // Task B dari Staf uji dev dengan lampiran brief dari Manajernya (brief hanya Manajer), supaya lampiran lewat id langsung pasti teruji.
  let r0 = await A.staf.call("POST", "/tasks", { title: `Uji audit R68 ${stamp}`, urgency: "low", pic_ids: [me.id], label_ids: [], subtasks: [] });
  if (r0.status !== 201) throw new Error(`task sampel: ${r0.status} ${text(r0)}`);
  const sampleTask = r0.body.id;
  made.push(["task", sampleTask]);
  bTasks.add(sampleTask);
  const up = await upload(`/tasks/${sampleTask}/attachments?kind=brief`, "manajer");
  expect(up.status() === 201, "lampiran sampel", `${up.status()} ${(await up.text()).slice(0, 160)}`);
  const attId = up.status() === 201 ? (await up.json()).attachment?.id : null;
  const attachment = attId ? { task: sampleTask, id: attId } : null;
  const bActivities = (await A.admin.call("GET", `/activities?division=${B}&from=${monthAgo}&to=${today}`)).body;
  const activityFile = [...collect(bActivities, "file_id"), ...collect(bActivities?.files ?? {}, "id")][0] ?? null;
  const homes = (await A.admin.call("GET", "/whiteboard/homes")).body.homes;
  const BHOME = homes.find((h) => h.division_id === B).board_id;
  r0 = await A.staf.call("POST", `/whiteboard/boards/${BHOME}/cards`, { kind: "note", x: 9000, y: 9000, w: 200, h: 120 });
  if (r0.status === 201) made.push(["wb", BHOME, r0.body.card.id]);
  if (r0.status === 201) await A.staf.call("POST", `/whiteboard/boards/${BHOME}/cards/${r0.body.card.id}/comments`, { body: "Komentar uji audit" });
  const wup = await upload(`/whiteboard/boards/${BHOME}/files?x=9000&y=9300&w=200&h=120`);
  expect(wup.status() === 201, "berkas Whiteboard sampel", `${wup.status()}`);
  const fileCard = wup.status() === 201 ? (await wup.json()).card : null;
  if (fileCard) made.push(["wb", BHOME, fileCard.id]);
  const bWb = (await A.admin.call("GET", `/whiteboard/boards/${BHOME}`)).body.board;
  const wbCard = made.find((m) => m[0] === "wb")?.[2] ?? null;
  const wbFile = fileCard?.file?.id ?? null;
  console.log(`sampel B: task ${bTasks.size}, lampiran ${attachment ? "ada" : "tidak ada"}, berkas aktivitas ${activityFile ? "ada" : "tidak ada"}, kartu wb ${bWb.cards.length}, berkas wb ${wbFile ? "ada" : "tidak ada"}`);

  // Divisi dan akun uji.
  let r = await A.admin.call("POST", "/divisions", { name: divName });
  if (r.status !== 201) throw new Error(`buat divisi: ${r.status} ${text(r)}`);
  divId = r.body.id ?? r.body.division?.id;
  const probes = [await makeUser("staff", "staf"), await makeUser("spv", "spv"), await makeUser("manager", "manajer")];
  const cocom = await makeUser("staff", "cocom");
  r = await A.admin.call("POST", `/users/${cocom.id}/service`, { on: true });
  expect(r.status < 300, "nyalakan akun layanan", `${r.status} ${text(r)}`);

  r = await A.admin.call("POST", "/direksi-divisions", { name: dir2Name });
  if (r.status !== 201) throw new Error(`buat divisi direksi kedua: ${r.status} ${text(r)}`);
  dir2Id = r.body.id;
  const d2 = await makeUser("direksi", "direksi2", dir2Id);
  d2.own = dir2Id;
  const cmId = S.direksi.user.division_id;
  const sek = await makeUser("sekretaris", "sek", cmId);

  const denied = (res) => res.status === 403 || res.status === 404;
  const leaks = (res) => [...taskIds(res.body)].filter((id) => bTasks.has(id));

  for (const u of [...probes, d2]) {
    const who = u.label;
    // Kontrol positif: akun uji benar-benar bisa memakai aplikasi, jadi 403 di bawah berasal dari aturan akses.
    r = await u.call("GET", `/board?division=${u.own ?? divId}`);
    expect(r.status === 200, `${who} membaca papan divisinya sendiri`, `${r.status} ${text(r)}`);
    r = await u.call("GET", `/whiteboard/boards/root`);
    expect(r.status === 403 && r.body?.error?.code === "no_access" && !!r.body.error.home, `${who} Hub dialihkan ke papan divisinya`, `${r.status} ${text(r)}`);
    r = await u.call("GET", `/whiteboard/boards/${r.body?.error?.home}`);
    expect(r.status === 200, `${who} membuka papan divisinya`, `${r.status}`);
    // Filter papan dan Arsip.
    for (const q of [`division=${B}`, `division=${B}&scope=all`, `division=${B}&division=${divId}`, `scope=all&pic=${me.username}`]) {
      const res = await u.call("GET", `/board?${q}`);
      expect(denied(res) || (res.status === 200 && leaks(res).length === 0), `${who} /board?${q}`, `${res.status} bocor ${leaks(res).join(",")}`);
    }
    for (const q of [`division=${divId}&division=${B}`, "division=0", "division=-1", "division=abc", `division=${B}.0`, `division=%20${B}`, "scope=all"]) {
      const res = await u.call("GET", `/board?${q}`);
      expect(res.status >= 400 || leaks(res).length === 0, `${who} /board?${q}`, `${res.status} bocor ${leaks(res).join(",")}`);
    }
    for (const q of [`division=${B}`, "scope=all", `scope=all&q=${encodeURIComponent(someTask)}`]) {
      const res = await u.call("GET", `/archive?${q}`);
      expect(denied(res) || (res.status === 200 && leaks(res).length === 0), `${who} /archive?${q}`, `${res.status} bocor ${leaks(res).join(",")}`);
    }
    for (const q of ["scope=all", "scope=mine", ""]) {
      const res = await u.call("GET", `/tasks?${q}`);
      expect(res.status >= 400 || leaks(res).length === 0, `${who} /tasks?${q}`, `${res.status} bocor ${leaks(res).join(",")}`);
    }
    // Id langsung.
    r = await u.call("GET", `/tasks/${someTask}`);
    expect(r.status === 404, `${who} detail task B`, `${r.status}`);
    if (attachment) {
      r = await u.call("GET", `/tasks/${attachment.task}/attachments/${attachment.id}`);
      expect(r.status === 404, `${who} lampiran task B`, `${r.status}`);
    }
    // Aktivitas dan ekspor.
    r = await u.call("GET", `/activities?division=${B}&from=${monthAgo}&to=${today}`);
    expect(r.status === 403, `${who} aktivitas B`, `${r.status}`);
    r = await u.call("GET", `/activities/export?from=${monthAgo}&to=${today}&division=${B}`);
    expect(denied(r), `${who} ekspor aktivitas B`, `${r.status}`);
    r = await u.call("GET", `/activities/export?from=${monthAgo}&to=${today}`);
    expect(r.status !== 200 || !JSON.stringify(r.body ?? "").includes(me.name), `${who} ekspor tanpa divisi`, `${r.status}`);
    if (activityFile) {
      r = await u.call("GET", `/activities/files/${activityFile}`);
      expect(r.status === 404, `${who} berkas aktivitas B`, `${r.status}`);
    }
    // Timeline.
    for (const p of [`/timeline/events?division=${B}&month=${today.slice(0, 7)}`, `/timeline/notes?division=${B}`]) {
      r = await u.call("GET", p);
      expect(r.status === 403, `${who} ${p}`, `${r.status}`);
    }
    // Whiteboard.
    for (const p of [`/whiteboard/boards/${BHOME}`, `/whiteboard/boards/${BHOME}/activity`]) {
      r = await u.call("GET", p);
      expect(denied(r), `${who} ${p}`, `${r.status}`);
    }
    if (wbCard) {
      r = await u.call("GET", `/whiteboard/boards/${BHOME}/cards/${wbCard}/comments`);
      expect(denied(r), `${who} komentar kartu B`, `${r.status}`);
    }
    if (wbFile) {
      for (const p of [`/whiteboard/files/${wbFile}`, `/whiteboard/files/${wbFile}?thumb=1`]) {
        r = await u.call("GET", p);
        expect(r.status === 404, `${who} ${p}`, `${r.status}`);
      }
    }
    r = await u.call("GET", `/whiteboard/search?q=${encodeURIComponent(bWb.title)}`);
    expect(!JSON.stringify(r.body).includes(BHOME), `${who} pencarian papan B`, text(r));
    for (const p of ["/whiteboard/boards", "/whiteboard/trash", "/whiteboard/templates"]) {
      r = await u.call("GET", p);
      expect(r.status === 200 && !JSON.stringify(r.body).includes(BHOME), `${who} ${p} tanpa papan B`, `${r.status}`);
    }
    r = await u.call("POST", `/whiteboard/boards/${BHOME}/cards`, { kind: "note", x: 0, y: 0, w: 200, h: 120 });
    expect(denied(r), `${who} tulis kartu B`, `${r.status}`);
    // Notifikasi tidak membawa judul task B yang tidak terlihat.
    r = await u.call("GET", "/notifications");
    expect(leaks(r).length === 0, `${who} notifikasi`, `bocor ${leaks(r).join(",")}`);
  }

  // Audit log Manajer: hanya kejadian divisinya (e5). Direksi kedua: divisinya dan daftar lihat (revisi 78 e7).
  const man = probes[2];
  for (const u of [man, d2]) {
    r = await u.call("GET", `/audit-logs?division=${B}`);
    const rows = r.body?.logs ?? r.body?.items ?? [];
    expect(r.status === 403 || rows.length === 0, `${u.label} audit log divisi B`, `${r.status} ${rows.length} baris`);
  }

  // Revisi 78: Sekretaris Creative Marketing ke divisi uji di luar daftar lihatnya.
  r = await man.call("POST", "/tasks", { title: `Uji audit R78 ${stamp}`, urgency: "low", pic_ids: [probes[0].id], label_ids: [], subtasks: [] });
  expect(r.status === 201, "task divisi uji", `${r.status} ${text(r)}`);
  const uTask = r.body?.id;
  r = await sek.call("GET", `/board?division=${cmId}`);
  expect(r.status === 200, "sek membaca papan divisinya", `${r.status}`);
  for (const p of [`/board?division=${divId}`, `/archive?division=${divId}`, `/timeline/events?division=${divId}&month=${today.slice(0, 7)}`,
    `/timeline/notes?division=${divId}`, `/activities?division=${divId}&from=${monthAgo}&to=${today}`, `/activities/export?from=${monthAgo}&to=${today}&division=${divId}`]) {
    r = await sek.call("GET", p);
    expect(denied(r), `sek ${p}`, `${r.status}`);
  }
  if (uTask) {
    r = await sek.call("GET", `/tasks/${uTask}`);
    expect(denied(r), "sek detail task divisi uji", `${r.status}`);
    for (const q of ["scope=all", "", `q=${encodeURIComponent(uTask)}`]) {
      r = await sek.call("GET", `/tasks?${q}`);
      expect(!JSON.stringify(r.body ?? "").includes(uTask), `sek /tasks?${q}`, "task divisi uji bocor");
    }
    r = await sek.call("GET", "/archive?scope=all");
    expect(!JSON.stringify(r.body ?? "").includes(uTask), "sek Arsip semua", "task divisi uji bocor");
    r = await sek.call("GET", `/audit-logs?division=${divId}`);
    expect(r.status === 403 || (r.body?.logs ?? r.body?.items ?? []).length === 0, "sek audit log divisi uji", `${r.status}`);
  }
  r = await sek.call("POST", "/akses/requests", { division_id: divId, kinds: ["aktivitas"], until: today, note: "uji" });
  expect(r.status === 400, "sek minta akses Aktivitas", `${r.status} ${text(r)}`);
  r = await sek.call("POST", "/akses/requests", { division_id: divId, kinds: ["task"], until: today, note: "uji" });
  expect(r.status === 201, "sek minta akses Task di luar daftar", `${r.status} ${text(r)}`);
  if (r.body?.ids?.[0]) await sek.call("POST", `/akses/requests/${r.body.ids[0]}/cancel`, {});
  const cm = (await A.admin.call("GET", "/direksi-divisions")).body.divisions.find((d) => d.id === cmId);
  for (const [name, who, method, url, body] of [
    ["sek atur daftar lihat", sek, "PUT", `/direksi-divisions/${cmId}/views`, { division_ids: [...cm.views, divId] }],
    ["direksi2 atur daftar lihat Creative Marketing", d2, "PUT", `/direksi-divisions/${cmId}/views`, { division_ids: [...cm.views, divId] }],
    ["sek buat divisi direksi", sek, "POST", "/direksi-divisions", { name: `UJI R78 SEK ${stamp}` }],
    ["sek nonaktifkan Direksi", sek, "POST", `/users/${S.direksi.user.id}/deactivate`, undefined],
    ["sek ubah peran Direksi", sek, "PUT", `/users/${S.direksi.user.id}`, { name: S.direksi.user.name, role: "staff", division_id: divId }],
    ["sek ganti nama divisi direksi", sek, "PUT", `/divisions/${cmId}`, { name: "Coba" }],
  ]) {
    r = await who.call(method, url, body);
    expect(denied(r), name, `${r.status} ${text(r)}`);
  }
  r = await sek.call("POST", "/users", { name: "x", username: `uji.r78.x.${stamp}`, role: "direksi", division_id: cmId, password: "sementara12", can_manage_timeline: false, can_manage_notes: false });
  expect(r.status === 403 || r.status === 400, "sek membuat Direksi", `${r.status} ${text(r)}`);
  // Divisi direksi saling lihat, hanya lihat (poin 5).
  r = await d2.call("GET", `/board?division=${cmId}`);
  expect(r.status === 200, "direksi2 papan Creative Marketing", `${r.status}`);
  const cmHome = homes.find((h) => h.division_id === cmId)?.board_id;
  if (cmHome) {
    r = await d2.call("GET", `/whiteboard/boards/${cmHome}`);
    expect(r.status === 200, "direksi2 Whiteboard Creative Marketing", `${r.status}`);
    r = await d2.call("POST", `/whiteboard/boards/${cmHome}/cards`, { kind: "note", x: 0, y: 0, w: 200, h: 120 });
    expect(denied(r), "direksi2 menulis Whiteboard Creative Marketing", `${r.status}`);
  }
  if (uTask) {
    const t = (await man.call("GET", `/tasks/${uTask}`)).body?.task;
    await man.call("DELETE", `/tasks/${uTask}?version=${t?.version ?? 1}`);
  }

  // Keputusan izin dan PIC milik divisi lain.
  const staf = probes[0];
  r = await staf.call("POST", "/akses/requests", { division_id: B, kinds: ["whiteboard"], until: new Date(Date.now() + 864e5).toISOString().slice(0, 10), note: "uji audit" });
  expect(r.status === 201, "Staf uji minta akses B", `${r.status} ${text(r)}`);
  const reqId = r.body?.ids?.[0];
  if (reqId) {
    for (const act of ["approve", "revoke"]) {
      r = await man.call("POST", `/akses/requests/${reqId}/${act}`, {});
      expect(denied(r), `Manajer divisi lain ${act} permintaan ke B`, `${r.status} ${text(r)}`);
    }
    r = await probes[1].call("POST", `/akses/requests/${reqId}/cancel`, {});
    expect(denied(r), "SPV membatalkan permintaan Staf", `${r.status}`);
    r = await staf.call("POST", `/akses/requests/${reqId}/cancel`, {});
    expect(r.status < 300, "Staf membatalkan permintaannya", `${r.status} ${text(r)}`);
  }
  r = await man.call("GET", "/akses");
  expect(!JSON.stringify(r.body).includes(`"id":${reqId},`) || (r.body?.requests ?? []).every((x) => x.id !== reqId || x.requester?.id === man.id), "daftar akses Manajer lain", "memuat permintaan orang lain");
  for (const id of [1, 2, 3]) {
    r = await man.call("POST", `/akses/borrows/${id}/approve`, {});
    expect(r.status === 404, `Manajer lain setujui PIC pinjaman ${id}`, `${r.status}`);
  }

  // WebSocket Whiteboard.
  const wctx = await browser.newContext({ storageState: await staf.ctx.storageState() });
  const wp = await wctx.newPage();
  await wp.goto(BASE + "/profil");
  await wp.waitForLoadState("networkidle");
  const ws = await wp.evaluate(async (board) => {
    const sock = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/whiteboard/ws`);
    const got = [];
    sock.onmessage = (e) => got.push(JSON.parse(e.data));
    const opened = await new Promise((ok) => {
      sock.onopen = () => ok(true);
      sock.onerror = () => ok(false);
    });
    // Koneksi yang ditolak sejak jabat tangan juga berarti tidak ada data papan yang sampai.
    if (!opened) return ["koneksi ditolak", location.href];
    sock.send(JSON.stringify({ t: "join", board, tab_id: "uji-audit" }));
    await new Promise((ok) => setTimeout(ok, 1500));
    sock.send(JSON.stringify({ t: "cursor", x: 1, y: 1 }));
    sock.send(JSON.stringify({ t: "grab", ids: ["00000000-0000-4000-8000-000000000000"] }));
    await new Promise((ok) => setTimeout(ok, 1000));
    sock.close();
    return got.map((m) => m.t);
  }, BHOME);
  console.log("WS papan B:", ws.join(","));
  expect(ws.includes("no_access") && !ws.includes("joined") && !ws.includes("presence"), "WS papan B", ws.join(","));
  await wctx.close();

  // Akun layanan (revisi 73 keputusan 9): hanya divisinya (Commerce), divisi lain lewat permintaan, menulis tidak.
  const cMe = (await cocom.call("GET", "/auth/me")).body.user;
  const commerce = cMe.division_id;
  expect(commerce && commerce !== B && !cMe.sees_all && !cMe.can_see_hub && cMe.can_ask_access && !cMe.can_decide_access,
    "sesi cocom", JSON.stringify({ d: commerce, s: cMe.sees_all, h: cMe.can_see_hub, a: cMe.can_ask_access, k: cMe.can_decide_access }));
  r = await cocom.call("GET", `/board?division=${commerce}`);
  expect(r.status === 200, "cocom membaca papan Commerce", `${r.status} ${text(r)}`);
  for (const [name, url] of [
    ["papan B", `/board?division=${B}`],
    ["Whiteboard B", `/whiteboard/boards/${BHOME}`],
    ["Hub", "/whiteboard/boards/root"],
    ["Aktivitas B", `/activities?date=${today}&division=${B}`],
    ["ekspor Aktivitas B", `/activities/export?from=${today}&to=${today}&division=${B}`],
    ["Timeline B", `/timeline/events?month=${today.slice(0, 7)}&division=${B}`],
  ]) {
    r = await cocom.call("GET", url);
    expect(denied(r), `cocom ${name} tanpa izin`, `${r.status}`);
  }
  r = await cocom.call("GET", `/tasks/${someTask}`);
  expect(denied(r), "cocom task B tanpa izin", `${r.status}`);
  r = await cocom.call("GET", "/archive");
  expect(leaks(r).length === 0, "cocom Arsip tanpa task B", leaks(r).join(","));
  r = await cocom.call("POST", "/akses/requests", { division_id: B, kinds: ["task"], until: today, note: "Rekap" });
  expect(r.status === 201 && r.body.ids?.length === 1, "cocom meminta akses Task B", `${r.status} ${text(r)}`);
  const cReq = r.body.ids?.[0];
  if (cReq) {
    r = await cocom.call("POST", `/akses/requests/${cReq}/approve`);
    expect(r.status === 403, "cocom menyetujui permintaannya sendiri", `${r.status}`);
    r = await cocom.call("POST", `/akses/requests/${cReq}/cancel`);
    expect(r.status === 204, "cocom membatalkan permintaannya", `${r.status} ${text(r)}`);
  }

  // Berperan manager, tetapi tidak pernah diperlakukan sebagai Manajer.
  const cName = cMe.name;
  r = await A.direksi.call("POST", "/tasks", { title: `E2E audit cocom ${stamp}`, urgency: "low", pic_ids: [cocom.id], label_ids: [], subtasks: [] });
  expect(r.status === 400, "task Direksi ke cocom ditolak", `${r.status} ${text(r)}`);
  if (r.status === 201) await A.direksi.call("DELETE", `/tasks/${r.body.id}?version=1`);
  r = await A.staf.call("GET", `/akses/divisions/${commerce}`);
  expect(r.status === 200 && !r.body.approvers.includes(cName), "cocom bukan penyetuju akses Commerce", `${r.status} ${text(r)}`);
  r = await A.admin.call("GET", `/panggil/targets?division=${commerce}`);
  expect(r.status === 200 && !JSON.stringify(r.body).includes(cMe.username), "cocom tidak di daftar Panggil Commerce", `${r.status}`);
  r = await A.direksi.call("GET", "/people");
  const asPic = (r.body?.people ?? r.body ?? []).find?.((p) => p.id === cocom.id);
  expect(!asPic || asPic.is_service, "calon PIC menandai cocom sebagai akun layanan", JSON.stringify(asPic));
  const d = (await A.admin.call("GET", `/tasks/${someTask}`)).body.task;
  for (const [name, method, url, body] of [
    ["buat task", "POST", "/tasks", { title: "x", urgency: "low", division_id: B, pic_ids: [], label_ids: [], subtasks: [] }],
    ["ubah task", "PUT", `/tasks/${someTask}`, { title: d.title, version: d.version }],
    ["pindah task", "POST", `/tasks/${someTask}/move`, { to: "on_progress", version: d.version }],
    ["kartu Whiteboard", "POST", `/whiteboard/boards/${BHOME}/cards`, { kind: "note", x: 0, y: 0, w: 200, h: 120 }],
    ["catatan Timeline", "POST", "/timeline/notes", { title: "x", body: "", division_id: B }],
    ["acara Timeline", "POST", "/timeline/events", { title: "x", division_id: B }],
    ["label", "POST", "/labels", { name: `uji ${stamp}` }],
  ]) {
    r = await cocom.call(method, url, body);
    expect(r.status === 403 || r.status === 404, `cocom ${name}`, `${r.status} ${text(r)}`);
  }
} finally {
  for (const m of made.reverse()) {
    if (m[0] === "wb") await A.staf.call("POST", `/whiteboard/boards/${m[1]}/cards/delete`, { ids: [m[2]] });
    else {
      const d = await A.staf.call("GET", `/tasks/${m[1]}`);
      await A.staf.call("DELETE", `/tasks/${m[1]}?version=${d.body?.task?.version ?? 1}`);
    }
  }
  for (const u of users) {
    // Akun layanan tidak bisa dihapus, jadi penandanya dimatikan lebih dulu.
    if (u.label === "cocom") await A.admin.call("POST", `/users/${u.id}/service`, { on: false, role: "staff", division_id: divId });
    await u.by.call("POST", `/users/${u.id}/deactivate`);
    const del = await u.by.call("POST", `/users/${u.id}/delete`, { confirm: u.username });
    expect(del.status === 204, `hapus akun ${u.username}`, `${del.status} ${text(del)}`);
    await u.ctx.close();
  }
  if (dir2Id) {
    await A.admin.call("POST", `/divisions/${dir2Id}/deactivate`);
    const del = await A.admin.call("POST", `/divisions/${dir2Id}/delete`, { confirm: dir2Name });
    expect(del.status === 204, "hapus divisi direksi uji", `${del.status} ${text(del)}`);
  }
  if (divId) {
    await A.admin.call("POST", `/divisions/${divId}/deactivate`);
    const del = await A.admin.call("POST", `/divisions/${divId}/delete`, { confirm: divName });
    expect(del.status === 204, "hapus divisi uji", `${del.status} ${text(del)}`);
  }
  for (const a of Object.values(A)) await a.ctx.close();
  await browser.close();
}

console.log(`pemeriksaan: ${checks}, gagal: ${fails.length}, login sungguhan: ${realLogins}`);
for (const f of fails) console.log("GAGAL", f);
process.exit(fails.length ? 1 : 0);
