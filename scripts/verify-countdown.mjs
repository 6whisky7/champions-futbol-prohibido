// Use a scheduled, unresolved fixture in a local production build.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const url = new URL(process.argv[2]);
assert.equal(url.hostname, "127.0.0.1");
const browser = await chromium.launch({ channel: "msedge" });
try {
  const page = await browser.newPage();
  await page.route("https://**", route => route.abort());
  await page.addInitScript(() => {
    const set = window.setInterval;
    window.ticks = 0;
    window.setInterval = (fn, delay, ...args) => set(() => {
      if (delay === 1000) window.ticks++;
      fn(...args);
    }, delay);
  });
  await page.goto(url.href);
  const deadline = await page.locator(".next-match time").first().getAttribute("datetime");
  assert.ok(deadline);
  await page.evaluate(at => {
    Date.now = () => at;
    document.dispatchEvent(new window.Event("visibilitychange"));
    window.ticks = 0;
  }, Date.parse(deadline) + 1000);
  await page.getByText(/Hora prevista alcanzada/).first().waitFor();
  await page.waitForTimeout(2200);
  assert.equal(await page.evaluate(() => window.ticks), 0);
  console.log("PASS sin pulsos de un segundo al alcanzar la hora prevista");
} finally {
  await browser.close();
}
