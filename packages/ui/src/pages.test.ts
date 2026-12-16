import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { chromium } from "playwright";
import { loadedFaces, targets, violations } from "./browser.ts";
import { buildCloudflare } from "./build-cloudflare.ts";
import { buildDemo } from "./build-demo.ts";

test("GitHub Pages serves the demo under the project prefix", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "seam-pages-"));
  buildDemo(dir);
  await exerciseDemo(t, dir, "https://example.test/seam/demo/");
});

test("Cloudflare Pages serves only the demo at the root, even after a dirty build", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "seam-cloudflare-"));
  const output = join(root, "dist-cloudflare");
  mkdirSync(output);
  writeFileSync(join(output, "stale.json"), "{}");
  assert.equal(buildCloudflare(root), output);
  await exerciseDemo(t, output, "https://example.pages.dev/");
});

async function exerciseDemo(t: TestContext, dir: string, base: string) {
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
      assert.deepEqual(await violations(page), [], screen);
      if (screen === "overview") {
        assert.deepEqual(await page.locator(".measurements dd").allTextContents(), [
          "40px",
          "44px",
          "48px",
        ]);
      }
      if (screen === "components") {
        for (const [name, height, result] of [
          ["Observed", 40, "fits"],
          ["Signed fix", 44, "fits"],
          ["Proposed", 48, "crosses"],
          ["Less spacing", 48, "fits"],
        ] as const) {
          const option = page.getByRole("link", { name, exact: true });
          await option.press("Enter");
          await page
            .locator('[data-options] a[aria-current="true"]')
            .filter({ hasText: name })
            .waitFor();
          assert.equal(
            await page.locator(".sample").evaluate((el) => el.getBoundingClientRect().height),
            height,
          );
          assert.ok((await page.locator("#result").innerText()).includes(result), name);
        }
      }
    }
  }
  await page.getByText("Worksheet vs usual").click();
  await page.getByText(/two more person-minutes/).waitFor();
  await page.goto(`${base}#components/proposed`);
  await page.reload();
  assert.match(await page.locator("#result").innerText(), /crosses/);
  await page.getByText("Review the proposal →").click();
  await page.locator("summary").click();
  await page.getByText(/Both concerns/).waitFor();
  await page.locator("#challenge").press("Enter");
  await page.locator("#trail li").waitFor();
  assert.match(await page.locator("#trail").innerText(), /Requested/);
  await page.getByText("Return to review →").click();
  await page.locator("#approve").click();
  await page.locator("#trail li").nth(1).waitFor();
  assert.match(
    await page.locator('[data-screen="history"] [data-state]').innerText(),
    /Waiting for follow-up/,
  );
  await page.locator("#reset").click();
  await page.locator('[data-screen="overview"]').waitFor();
  assert.equal(await page.locator("#trail li").count(), 0);
  assert.equal(
    await page.locator('[data-screen="overview"] [data-state]').innerText(),
    "Needs your review",
  );
  assert.deepEqual(errors, []);
}
