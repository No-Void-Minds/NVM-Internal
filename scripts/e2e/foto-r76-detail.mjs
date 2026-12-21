// Tangkapan layar detail task (panel dan halaman /task/:id) untuk audit tata letak revisi 76 bagian B: 360, 768,
// 1280, dan 1920 px, terang dan gelap, dengan sub task pertama dibuka. Data: satu task uji "E2E r76 detail" milik
// Manajer dev dengan PIC Staf dev, dihapus lagi di akhir.
// Cara menjalankan (dari scripts/e2e): E2E_BASE=http://localhost:5178 FOTO_DIR=<folder> FOTO_TAG=sebelum node foto-r76-detail.mjs
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import { api, layout, session } from "./sesi.mjs";

const BASE = process.env.E2E_BASE || "http://localhost:5173";
const DIR = process.env.FOTO_DIR || "foto-r76";
const TAG = process.env.FOTO_TAG || "foto";
fs.mkdirSync(DIR, { recursive: true });
const browser = await chromium.launch({ channel: "msedge", headless: true });
const M = await session(browser, BASE, "manajer");
const St = await session(browser, BASE, "staf");
const mApi = await api(browser, BASE, M.state);
const notes = [];

const create = await mApi.call("POST", "/tasks", {
  title: "E2E r76 detail: poster promo akhir tahun untuk Instagram dan TikTok",
  urgency: "high",
  pic_ids: [St.user.id],
  description: "Poster promo akhir tahun.\nUkuran feed dan story.\nPakai logo versi terbaru.",
  deliverable_url: "https://contoh.test/r76/deliverable-pertama",
});
const id = create.body?.id;
if (!id) throw new Error(`task uji tidak terbuat: ${create.status} ${JSON.stringify(create.body)}`);
try {
  const v = (await mApi.call("GET", `/tasks/${id}`)).body.task.version;
  await mApi.call("POST", `/tasks/${id}/deliverable-links`, { version: v, url: "https://contoh.test/r76/deliverable-kedua" });
  await mApi.call("POST", `/tasks/${id}/subtasks`, {
    title: "Desain poster feed",
    pic_id: St.user.id,
    description: "Pakai foto produk dari folder Drive.",
    reference_url: "https://contoh.test/r76/acuan",
  });
  await mApi.call("POST", `/tasks/${id}/subtasks`, { title: "Caption dan hashtag", pic_id: St.user.id });

  for (const theme of ["terang", "gelap"]) {
    for (const width of [360, 768, 1280, 1920]) {
      const ctx = await browser.newContext({ storageState: M.state, viewport: { width, height: width < 768 ? 800 : 900 } });
      await ctx.addInitScript((t) => localStorage.setItem("nvm-tema", t), theme);
      const p = await ctx.newPage();
      const name = (kind) => path.join(DIR, `${TAG}-${kind}-${width}-${theme}.png`);

      await p.goto(`${BASE}/task/${id}`);
      await p.getByRole("heading", { name: "Deliverable", exact: true }).waitFor();
      await p.getByRole("button", { name: "Detail", exact: true }).first().click();
      await p.waitForTimeout(300);
      await p.screenshot({ path: name("halaman"), fullPage: true });
      const l = await layout(p);
      if (l.overflow || l.small.length) notes.push(`halaman ${width} ${theme}: gulir ${l.overflow}, kecil ${l.small.join("; ")}`);

      await p.goto(`${BASE}/task?q=${id}`);
      await p.locator("article h3 button").first().click();
      await p.getByRole("heading", { name: "Deliverable", exact: true }).waitFor();
      await p.getByRole("button", { name: "Detail", exact: true }).first().click();
      await p.waitForTimeout(300);
      await p.screenshot({ path: name("panel") });
      // Isi panel bergulir sendiri: tangkap bagian bawahnya juga.
      await p.getByRole("heading", { name: "Deliverable", exact: true }).scrollIntoViewIfNeeded();
      await p.screenshot({ path: name("panel-bawah") });
      await ctx.close();
    }
  }
} finally {
  const d = await mApi.call("GET", `/tasks/${id}`);
  await mApi.call("DELETE", `/tasks/${id}?version=${d.body?.task?.version}`);
  await browser.close();
}
console.log(notes.length ? notes.join("\n") : "tanpa catatan tata letak");
console.log(`selesai, folder ${DIR}`);
