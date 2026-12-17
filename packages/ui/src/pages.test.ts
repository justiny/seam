import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { chromium, type Page } from "playwright";
import { serve } from "../../../examples/reconciliation/serve.ts";
import { loadedFaces, targets, violations } from "./browser.ts";
import { buildCloudflare } from "./build-cloudflare.ts";
import { buildDemo } from "./build-demo.ts";

test("GitHub Pages serves the demo under the project prefix", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "seam-pages-"));
  buildDemo(dir);
  await exerciseDemo(t, dir, "https://example.test/seam/demo/");
});

test("Cloudflare Pages serves the Seam demo at the root and the Carbon pilot under /pilot/", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "seam-cloudflare-"));
  const output = join(root, "dist-cloudflare");
  mkdirSync(output);
  writeFileSync(join(output, "stale.json"), "{}");
  assert.equal(await buildCloudflare(root), output);
  const scan = readdirSync(output).filter((path) =>
    /^\d{8}T\d{9}Z-local-pilot-[0-9a-f]{7}\.json$/.test(path),
  );
  assert.equal(scan.length, 1);
  assert.deepEqual(
    readdirSync(output).sort(),
    [
      ...scan,
      "404.html",
      "index.html",
      "checkout",
      "pilot",
      "practice",
      "review.css",
      "review.js",
      "brief.md",
      "_headers",
      "_redirects",
      "tokens.css",
      "favicon.svg",
      "fonts",
    ].sort(),
  );
  assert.deepEqual(readdirSync(join(output, "pilot")).sort(), [
    "compare",
    "follow-through",
    "index.html",
  ]);
  for (const folder of ["pilot/compare", "pilot/follow-through"])
    assert.deepEqual(readdirSync(join(output, folder)), ["index.html"]);
  assert.equal(
    readFileSync(join(output, "_redirects"), "utf8"),
    [
      "/checkout/ / 301",
      "/checkout/index.html / 301",
      "/compare/ /pilot/compare/ 301",
      "/follow-through/ /pilot/follow-through/ 301",
      "",
    ].join("\n"),
  );
  for (const asset of readdirSync(join(output, "practice")))
    assert.match(
      asset,
      /^(index\.html|app\.(js|css)|[a-z-]+-LICENSE\.txt|IBMPlexSans-\w+-\w+\.woff2)$/,
    );
  await exerciseDemo(t, join(output, "checkout"), "https://example.pages.dev/checkout/");
  const server = await serve(output);
  t.after(server.close);
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const context = await browser.newContext();
  const unexpected: string[] = [];
  await context.route("**/*", (route) => {
    const req = route.request();
    if (
      req.url().startsWith(server.url) &&
      req.method() === "GET" &&
      !["xhr", "fetch"].includes(req.resourceType())
    )
      return route.continue();
    unexpected.push(req.url());
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  await page.goto(server.url);
  assert.equal(await page.locator("h1:visible").innerText(), "1 review needs you");
  assert.deepEqual(await loadedFaces(page), Array(4).fill("loaded"));
  await page.goto(`${server.url}#components/proposed`);
  await page.locator('[data-screen="components"]').waitFor();
  await page.getByText("Carbon pilot", { exact: true }).click();
  await page.waitForURL(`${server.url}pilot/`);
  await page.getByText("16 automated checks passed").waitFor();
  for (const density of ["Standard", "Compact"]) {
    const opened = context.waitForEvent("page");
    await page.getByText(`Try ${density}`).press("Enter");
    const tab = await opened;
    await tab.locator(`table[data-density="${density.toLowerCase()}"]`).waitFor({ timeout: 6000 });
    assert.equal(await tab.locator("tbody tr").count(), 12);
    await tab.close();
  }
  for (const path of ["pilot/", "pilot/compare/", "pilot/follow-through/"]) {
    await page.goto(server.url + path);
    await page.locator("nav [aria-current]").waitFor();
    assert.equal(await iconWidth(page), 16, path);
    if (path === "pilot/compare/") await page.getByText("Try a fictional pair").click();
    if (path === "pilot/follow-through/")
      await page.getByText("Try the fictional follow-up").click();
    for (const width of [1360, 390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert.deepEqual(
        (await targets(page)).filter((t) => t.width < 44 || t.height < 44),
        [],
      );
      assert.deepEqual(await violations(page), []);
    }
    await page.reload();
    await page.locator("nav [aria-current]").waitFor();
  }
  await page.getByText("Seam demo", { exact: true }).waitFor();
  assert.equal(await page.getByText("Seam demo", { exact: true }).getAttribute("href"), "/");
  assert.deepEqual(unexpected, []);
});

function iconWidth(page: Page) {
  return page.evaluate(async () => {
    const image = new Image();
    image.src = document.querySelector<HTMLLinkElement>('link[rel="icon"]')?.href ?? "";
    await image.decode();
    return image.naturalWidth;
  });
}

async function exerciseDemo(t: TestContext, dir: string, base: string) {
  const assets = ["demo.css", "demo.js", "favicon.svg", "index.html", "seam.css", "tokens.css"];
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
  // Headless Chromium never asks for a tab icon, so load it as an image under the same policy.
  assert.equal(await iconWidth(page), 16);
  for (const width of [1200, 320]) {
    await page.setViewportSize({ width, height: 800 });
    for (const screen of ["overview", "findings", "reviews", "components", "history"]) {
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
        // The queue leads: one item, one primary action, and the three heights beside it.
        assert.equal(await page.locator("h1:visible").innerText(), "1 review needs you");
        assert.equal(await page.locator('[data-screen="overview"] .primary:visible').count(), 1);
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
  await page.goto(`${base}#components/proposed`);
  await page.reload();
  assert.match(await page.locator("#result").innerText(), /crosses/);
  await page.getByText("Review the proposal →").click();
  await page.locator("summary").click();
  await page.getByText(/Both concerns/).waitFor();

  // A request for changes needs the reviewer's own reason. Nothing is recorded without one.
  const count = page.locator('nav a[href="#reviews"] .count');
  await page.locator("#challenge").press("Enter");
  await page.locator("#error").waitFor();
  assert.equal(await page.locator("#trail li").count(), 0);
  assert.equal(await count.innerText(), "1");
  await page.locator("#words").fill("Keep the renewal price visible.");
  await page.locator("#challenge").press("Enter");

  // The same page becomes the record: her words, who follows up, and what reopens it.
  const record = page.locator("#record");
  await record.waitFor();
  assert.ok(await record.evaluate((el) => el === document.activeElement));
  assert.match(await record.innerText(), /Changes requested/);
  assert.match(await record.innerText(), /“Keep the renewal price visible.”/);
  assert.match(await record.innerText(), /Luis brings back a layout/);
  assert.match(await record.innerText(), /Reopen if/i);
  assert.equal(await count.innerText(), "0");
  assert.equal(await page.locator("#approve").isVisible(), false);
  for (const width of [1200, 320]) {
    await page.setViewportSize({ width, height: 800 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    assert.deepEqual(
      (await targets(page)).filter((t) => t.width < 44 || t.height < 44),
      [],
    );
    assert.deepEqual(await violations(page), []);
  }
  await page.locator('nav a[href="#overview"]').click();
  await page.locator('[data-screen="overview"]').waitFor();
  assert.equal(await page.locator("h1:visible").innerText(), "Nothing needs you");
  assert.match(await page.locator('[data-screen="overview"]').innerText(), /Luis · Follow-up/);

  // Changing her mind adds to the trail. It never rewrites an earlier entry.
  await page.locator('nav a[href="#reviews"]').click();
  await page.locator("#withdraw").click();
  await page.locator("#words").fill("");
  await page.locator("#approve").click();
  await record.waitFor();
  assert.match(await record.innerText(), /No comment recorded/);
  assert.match(await page.locator('[data-screen="reviews"]').innerText(), /2 of 3 signed/);
  await page.getByText("See it in History →").click();
  await page.locator('[data-screen="history"]').waitFor();
  assert.deepEqual(await page.locator("#trail li p:nth-child(2)").allTextContents(), [
    "Signed Proposal 12 for appearance.",
    "Withdrew the response to Proposal 12.",
    "Requested changes to Proposal 12.",
  ]);
  // One signature does not change the agreement, and no scan speaks to mistaken taps.
  const standing = await page.locator(".standing").innerText();
  assert.match(standing, /44px minimum/);
  assert.match(standing, /2 of 3 signed/);
  assert.match(standing, /no scan or study has measured it/);
  assert.equal(await page.locator('.who[data-kind="script"]').count(), 1);
  assert.deepEqual(await violations(page), []);

  await page.locator("#reset").click();
  await page.locator('[data-screen="overview"]').waitFor();
  assert.equal(await page.locator("#trail li").count(), 0);
  assert.equal(await page.locator("h1:visible").innerText(), "1 review needs you");
  assert.equal(await count.innerText(), "1");
  assert.deepEqual(errors, []);
}
