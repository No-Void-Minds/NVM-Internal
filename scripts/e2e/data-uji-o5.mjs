// Data uji tampilan revisi 63 tahap O5, hanya untuk DB dev: 5 divisi "UJI O5 ..." dan 50 akun "uji.o5.NN" (per divisi
// 1 Manajer, 1 SPV, 8 Staf; Staf ke-8 nonaktif supaya status Nonaktif ikut tampil). Semua nama diawali "UJI O5" supaya
// jelas bukan orang sungguhan. Dibuat lewat API dengan sesi Direksi, jadi tercatat di audit log seperti biasa. Password
// acak dan tidak dicetak; akun ini tidak dipakai login. Aman dijalankan ulang: yang sudah ada dilewati.
//
// Cara menjalankan (dari scripts/e2e; sesi Direksi dari .auth atau DEV_DIREKSI_USERNAME dan DEV_DIREKSI_PASSWORD):
//   E2E_BASE=http://localhost:5175 node data-uji-o5.mjs              membuat data
//   E2E_BASE=http://localhost:5175 node data-uji-o5.mjs --bersihkan  menonaktifkan semua akun lalu divisinya
// Menghapus permanen (akun, divisi, dan papan divisinya di Whiteboard) memakai scripts/data-uji-o5-hapus.sql, dijalankan
// Rifky dengan psql sesudah --bersihkan.
import crypto from "node:crypto";
import { chromium } from "playwright-core";
import { api, session } from "./sesi.mjs";

const BASE = process.env.E2E_BASE || "http://localhost:5173";
const CLEAN = process.argv.includes("--bersihkan");
const DIVISIONS = ["Keuangan", "Penjualan", "Produksi", "Gudang", "SDM"].map((n) => `UJI O5 ${n}`);
const PREFIX = "uji.o5.";

const browser = await chromium.launch({ channel: "msedge", headless: true });
const dir = await session(browser, BASE, "direksi");
const { ctx, call } = await api(browser, BASE, dir.state);
const must = (r, what) => {
  if (r.status >= 300) throw new Error(`${what}: HTTP ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
};

try {
  const divisions = must(await call("GET", "/divisions"), "daftar divisi").divisions;
  const users = must(await call("GET", "/users"), "daftar akun").users;
  const ours = users.filter((u) => u.username.startsWith(PREFIX));

  if (CLEAN) {
    let n = 0;
    for (const u of ours.filter((u) => u.status !== "nonaktif")) {
      must(await call("POST", `/users/${u.id}/deactivate`), `nonaktifkan ${u.username}`);
      n++;
    }
    let d = 0;
    for (const div of divisions.filter((x) => DIVISIONS.includes(x.name) && x.is_active)) {
      must(await call("POST", `/divisions/${div.id}/deactivate`), `nonaktifkan ${div.name}`);
      d++;
    }
    console.log(`${n} akun dan ${d} divisi uji dinonaktifkan.`);
  } else {
    const ids = {};
    for (const name of DIVISIONS) {
      const found = divisions.find((x) => x.name === name);
      if (found && !found.is_active) must(await call("POST", `/divisions/${found.id}/activate`), `aktifkan ${name}`);
      ids[name] = found ? found.id : must(await call("POST", "/divisions", { name }), `buat ${name}`).id;
    }
    const existing = new Map(ours.map((u) => [u.username, u]));
    let made = 0;
    let no = 0;
    for (const div of DIVISIONS) {
      const short = div.replace("UJI O5 ", "");
      const plan = [
        ["manager", `UJI O5 Manajer ${short}`],
        ["spv", `UJI O5 SPV ${short}`],
        ...Array.from({ length: 8 }, (_, i) => ["staff", `UJI O5 Staf ${short} ${i + 1}`]),
      ];
      for (const [i, [role, name]] of plan.entries()) {
        const username = `${PREFIX}${String(++no).padStart(2, "0")}`;
        let id = existing.get(username)?.id;
        if (!id) {
          id = must(
            await call("POST", "/users", {
              name,
              username,
              password: crypto.randomBytes(18).toString("base64url"),
              role,
              division_id: ids[div],
              // Staf pertama tiap divisi diberi akses Timeline supaya kotak akses di form ikut teruji.
              can_manage_timeline: role === "staff" && i === 2,
              can_manage_notes: false,
            }),
            `buat ${username}`,
          ).id;
          made++;
        }
        const inactive = i === plan.length - 1;
        const status = existing.get(username)?.status;
        if (inactive && status !== "nonaktif") must(await call("POST", `/users/${id}/deactivate`), `nonaktifkan ${username}`);
        if (!inactive && status === "nonaktif") must(await call("POST", `/users/${id}/activate`), `aktifkan ${username}`);
      }
    }
    console.log(`${DIVISIONS.length} divisi dan ${no} akun uji siap (${made} akun baru).`);
  }
} finally {
  await ctx.close();
  await browser.close();
}
