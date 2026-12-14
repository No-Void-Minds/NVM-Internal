// Revisi 70: menjalankan isi push (hasil dekripsi dari layanan tiruan, jadi isi yang sungguh dikirim server) di
// service worker halaman, tanpa layanan push sungguhan. Tab tersembunyi dibuat dengan meminimalkan jendela lewat CDP:
// di headless, tab lain di depan tidak membuat tab ini hidden, sedangkan jendela yang diminimalkan iya.

async function serviceWorker(page) {
  const ctx = page.context();
  await page.evaluate(() => navigator.serviceWorker.ready);
  return ctx.serviceWorkers().find((w) => w.url().endsWith("/sw.js")) ?? (await ctx.waitForEvent("serviceworker"));
}

// Mengembalikan notifikasi yang tampil untuk tag itu, keadaan tab menurut service worker, dan service worker-nya.
export async function swPush(page, base, payload, { hidden = false } = {}) {
  await page.context().grantPermissions(["notifications"], { origin: base });
  const sw = await serviceWorker(page);
  const cdp = await page.context().newCDPSession(page);
  const { windowId } = await cdp.send("Browser.getWindowForTarget");
  const seenBy = () => sw.evaluate(async () => (await self.clients.matchAll({ type: "window" })).map((c) => c.visibilityState));
  if (hidden) {
    await cdp.send("Browser.setWindowBounds", { windowId, bounds: { windowState: "minimized" } });
    for (let i = 0; i < 20 && !(await seenBy()).every((v) => v === "hidden"); i++) await page.waitForTimeout(100);
  }
  const visibility = await seenBy();
  const shown = await sw.evaluate(async (p) => {
    self.dispatchEvent(new PushEvent("push", { data: JSON.stringify(p) }));
    for (let i = 0; i < 30; i++) {
      const list = await self.registration.getNotifications({ tag: p.tag });
      if (list.length) return list.map((n) => ({ title: n.title, body: n.body, requireInteraction: n.requireInteraction }));
      await new Promise((r) => setTimeout(r, 100));
    }
    return [];
  }, payload);
  if (hidden) {
    await cdp.send("Browser.setWindowBounds", { windowId, bounds: { windowState: "normal" } });
    await page.waitForTimeout(300);
  }
  await cdp.detach();
  return { sw, shown, visibility };
}

// Klik notifikasi dengan tag itu (NotificationEvent sintetis), lalu tunggu sebentar untuk navigasi atau fokus.
export async function swClick(page, sw, tag) {
  await sw.evaluate(async (t) => {
    const [n] = await self.registration.getNotifications({ tag: t });
    if (n) self.dispatchEvent(new NotificationEvent("notificationclick", { notification: n }));
  }, tag);
  await page.waitForTimeout(800);
}

export async function swClear(sw) {
  await sw.evaluate(async () => {
    for (const n of await self.registration.getNotifications()) n.close();
  });
}
