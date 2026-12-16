import assert from "node:assert/strict";
import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { chromium } from "playwright";
import { loadedFaces, targets, violations } from "./browser.ts";
import { buildDemo } from "./build-demo.ts";

test("Pages works under the project prefix with only static assets and tab-local reviews", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "seam-pages-"));
  buildDemo(dir);
  const assets = ["demo.css", "demo.js", "index.html", "seam.css", "tokens.css"];
  assert.deepEqual(readdirSync(dir).sort(), [...assets, "fonts"].sort());
  const fonts = [
    "ibm-plex-mono-OFL.txt",
    "ibm-plex-mono-latin-400-normal.woff2",
    "ibm-plex-mono-latin-500-normal.woff2",
    "inter-OFL.txt",
    "inter-latin-wght-normal.woff2",
    "space-grotesk-OFL.txt",
    "space-grotesk-latin-wght-normal.woff2",
  ];
  assert.deepEqual(readdirSync(join(dir, "fonts")).sort(), fonts);
  assets.push(...fonts.map((name) => `fonts/${name}`));
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  const base = "https://example.test/seam/demo/";
  await page.route("**/*", (route) => {
    const req = route.request();
    const asset = req.url().split("#")[0]?.slice(base.length) || "index.html";
    if (!req.url().startsWith(base) || req.method() !== "GET" || !assets.includes(asset)) {
      errors.push(req.url());
      return route.abort();
    }
    return route.fulfill({ path: join(dir, asset) });
  });
  await page.goto(base);
  assert.deepEqual(await loadedFaces(page), Array(4).fill("loaded"));
  for (const width of [1200, 320]) {
    await page.setViewportSize({ width, height: 800 });
    for (const screen of ["overview", "findings", "components", "reviews", "history", "research"]) {
      await page.locator(`nav a[href="#${screen}"]`).click();
      await page.locator(`[data-screen="${screen}"]`).waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, screen);
      assert.deepEqual(
        (await targets(page)).filter((t) => t.width < 44 || t.height < 44),
        [],
        screen,
      );
      if (width === 1200) assert.deepEqual(await violations(page), [], screen);
    }
  }
  await page.getByText("Worksheet vs usual").click();
  await page.getByText(/two more person-minutes/).waitFor();
  await page.goto(`${base}#components/proposed`);
  await page.reload();
  assert.match(await page.locator("#result").innerText(), /crosses/);
  await page.getByText("Signed fix").click();
  await page.getByText(/full renewal line fits/).waitFor({ timeout: 3000 });
  await page.getByText("Proposed", { exact: true }).click();
  await page.getByText(/crosses the visible boundary/).waitFor({ timeout: 3000 });
  await page.getByText("Less spacing").click();
  await page.getByText(/full renewal line fits/).waitFor();
  await page.getByText("Review the proposal →").click();
  await page.locator("summary").click();
  await page.getByText(/Both concerns/).waitFor();
  await page.locator("#challenge").press("Enter");
  await page.locator("#trail li").waitFor();
  assert.match(await page.locator("#trail").innerText(), /Requested/);
  await page.getByText("Return to review →").click();
  await page.locator("#approve").click();
  await page.locator("#trail li").nth(1).waitFor();
  await page.locator("#reset").click();
  await page.locator('[data-screen="overview"]').waitFor();
  assert.equal(await page.locator("#trail li").count(), 0);
  assert.deepEqual(errors, []);
});
