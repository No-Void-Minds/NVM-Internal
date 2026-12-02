// Banding ukuran elemen interaktif sebelum dan sesudah revisi 59 (dari FONT_SHOT uji-font.mjs). Gagal bila kontrol
// yang sebelumnya minimal 44 px turun di bawah 44 px atau tingginya berubah lebih dari 2 px (tombol berubah ukuran).
// Elemen yang sudah di bawah 44 px sebelumnya (judul dan avatar di dalam kartu task) hanya dicatat: tingginya
// mengikuti isi, mis. judul panjang yang membungkus.
//   node banding-font.mjs <folder>
import fs from "node:fs";
import path from "node:path";

const dir = process.argv[2];
let bad = 0;
for (const f of fs.readdirSync(dir).filter((n) => n.startsWith("sebelum-") && n.endsWith(".json"))) {
  const a = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
  const bPath = path.join(dir, f.replace("sebelum-", "sesudah-"));
  if (!fs.existsSync(bPath)) continue;
  const b = JSON.parse(fs.readFileSync(bPath, "utf8"));
  const byKey = new Map();
  for (const t of b) byKey.set(t.k, [...(byKey.get(t.k) ?? []), t]);
  const seen = new Map();
  const out = [];
  const note = [];
  for (const t of a) {
    const n = seen.get(t.k) ?? 0;
    seen.set(t.k, n + 1);
    const u = byKey.get(t.k)?.[n];
    if (!u) continue;
    const line = `${t.k} ${t.w}x${t.h} -> ${u.w}x${u.h}`;
    if (t.h >= 43.5 && (u.h < 43.5 || Math.abs(u.h - t.h) > 2)) out.push(line);
    else if (Math.abs(u.h - t.h) > 2) note.push(line);
  }
  if (out.length) bad++;
  console.log(`${f.replace("sebelum-", "").replace(".json", "")}: ${a.length} elemen, kontrol berubah ${out.length}${out.length ? ": " + out.join("; ") : ""}${note.length ? `; catatan isi kartu: ${note.join("; ")}` : ""}`);
}
process.exit(bad ? 1 : 0);
