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

const PUBLIC = join(import.meta.dirname, "../public");
const FONTS = join(PUBLIC, "fonts");
const SCREENS = ["", "drift.html", "contract.html", "lenses.html", "ledger.html"];

test("GitHub Pages serves the demo under the project prefix", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "seam-pages-"));
  buildDemo(dir);
  await exerciseDemo(t, dir, "https://example.test/seam/demo/");
});

test("Cloudflare Pages serves the real screens, read-only, over the Carbon example", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "seam-cloudflare-"));
  const output = join(root, "dist-cloudflare");
  mkdirSync(output);
  writeFileSync(join(output, "stale.json"), "{}");
  assert.equal(await buildCloudflare(root), output);

  // Exactly the local app's pages, scripts and styles, and the saved data they read.
  assert.deepEqual(
    readdirSync(output).sort(),
    [
      ...SCREENS.map((path) => path || "index.html"),
      "agreement.html",
      ...readdirSync(PUBLIC).filter((name) => name.endsWith(".js")),
      "favicon.svg",
      "tokens.css",
      "seam.css",
      "fonts",
      "data",
      "404.html",
      "_headers",
      "_redirects",
    ].sort(),
  );
  assert.deepEqual(readdirSync(join(output, "data")).sort(), ["api", "evidence"]);
  assert.deepEqual(readdirSync(join(output, "fonts")).sort(), readdirSync(FONTS).sort());
  assert.equal(
    readFileSync(join(output, "_redirects"), "utf8"),
    [
      "/carbon/* / 301",
      "/checkout/* / 301",
      "/pilot/* / 301",
      "/practice/* / 301",
      "/compare/ / 301",
      "/follow-through/ / 301",
      "",
    ].join("\n"),
  );
  assert.match(readFileSync(join(output, "_headers"), "utf8"), /connect-src 'self';/);

  // A public copy names nobody's email and nobody signed in.
  const data = readdirSync(output, { recursive: true, encoding: "utf8" })
    .filter((path) => path.endsWith(".json"))
    .map((path) => readFileSync(join(output, path), "utf8"))
    .join("\n");
  assert.doesNotMatch(data, /[\w.+-]+@[\w-]+\.[a-z]{2,}/i);
  assert.doesNotMatch(data, /"viewer":\{/);
  assert.doesNotMatch(data, /"allowed":true/);

  const server = await serve(output);
  t.after(server.close);
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const context = await browser.newContext();
  const unexpected: string[] = [];
  await context.route("**/*", (route) => {
    const req = route.request();
    if (req.url().startsWith(server.url) && req.method() === "GET") return route.continue();
    unexpected.push(`${req.method()} ${req.url()}`);
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`);
  });

  for (const screen of SCREENS) {
    await page.goto(server.url + screen);
    await page.locator("h1:visible").waitFor();
    await page.waitForLoadState("networkidle");
    assert.equal(await page.locator(".seam-nav-name span").innerText(), "IBM Carbon library");
    // Every screen opens by saying whose project this is, before anything else in the page.
    assert.match(
      await page.locator("main > :first-child").innerText(),
      /^This is an example, and it is read-only\. Seam scanned IBM Carbon's React library/,
      screen,
    );
    for (const width of [1360, 390]) {
      await page.setViewportSize({ width, height: 844 });
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        `${screen} scrolls sideways at ${width}`,
      );
    }
    assert.deepEqual(await violations(page), [], screen);
  }
  assert.deepEqual(await loadedFaces(page), Array(4).fill("loaded"));

  // A whole library fits on the first screen: components in groups, a page at a time.
  await page.goto(server.url);
  await page.locator("seam-overview[ready]").waitFor();
  const failing = page.locator(".seam-bucket[open]");
  assert.match(
    await failing.locator("summary").innerText(),
    /^With failed checks\n\d+ components$/,
  );
  assert.equal(await failing.locator(".seam-tracks > div").count(), 8);
  const first = await failing.locator(".seam-track-name").first().innerText();
  await failing.getByRole("button", { name: "Next" }).click();
  assert.match(await failing.locator(".seam-pager span").innerText(), /^Page 2 of \d+$/);
  assert.notEqual(await failing.locator(".seam-track-name").first().innerText(), first);
  assert.equal(await page.locator(".seam-bucket:not([open])").count(), 1);
  // Each finding names the owner group its kind of check speaks to.
  assert.deepEqual(
    await page
      .locator(".seam-work seam-row .seam-concern")
      .evaluateAll((all) => [...new Set(all.map((label) => label.getAttribute("data-concern")))]),
    ["accessibility"],
  );

  // A screenshot comes from the saved data.
  await page.goto(`${server.url}agreement.html?component=link&requirement=target-size`);
  await page.locator("img.seam-evidence").first().waitFor();
  assert.ok(
    await page
      .locator("img.seam-evidence")
      .first()
      .evaluate((img) => img instanceof HTMLImageElement && img.naturalWidth > 0),
  );

  // Nothing can be saved, signed or published: a write is refused before it is sent.
  await page.goto(`${server.url}lenses.html?component=button`);
  await page.locator("h1:visible").waitFor();
  const refused = await page.evaluate(async () => {
    const api: { postData: (path: string, value: unknown) => Promise<unknown> } = await import(
      `${location.origin}/api.js`
    );
    return api.postData("/api/proposals", {});
  });
  assert.deepEqual(refused, {
    ok: false,
    body: {
      error: {
        code: "read-only",
        message:
          "This is a read-only copy of Seam. Run Seam on your own machine to save, sign or publish.",
      },
    },
  });
  assert.deepEqual(errors, []);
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
        // Production stays on the left. Each option is a link, measured as it is drawn.
        assert.deepEqual(await page.locator('[data-readout="now"] dd').allTextContents(), [
          "40px · 4px under 44px",
          "Visible · 6px to spare",
        ]);
        assert.equal(
          await page.locator("[data-options] [aria-current]").innerText(),
          "48px, less spacing\nAgent recommends\nChanges the agreement to 48px",
        );
        for (const [name, height, button, price, action] of [
          [
            "48px, today’s spacing",
            48,
            "48px · meets 48px",
            "Cut off · 2px below the screen",
            "Sign for appearance",
          ],
          ["44px signed fix", 44, "44px · meets 44px", "Visible · 2px to spare", ""],
          [
            "48px, less spacing",
            48,
            "48px · meets 48px",
            "Visible · 6px to spare",
            "Go with the recommendation",
          ],
        ] as const) {
          const option = page.locator("[data-options] a").filter({ hasText: name });
          await option.press("Enter");
          await page
            .locator('[data-options] a[aria-current="true"]')
            .filter({ hasText: name })
            .waitFor();
          assert.equal(
            await page
              .locator('[data-frame="next"] .choose')
              .evaluate((el) => el.getBoundingClientRect().height),
            height,
          );
          assert.deepEqual(await page.locator('[data-readout="next"] dd').allTextContents(), [
            button,
            price,
          ]);
          // Only a proposal can be signed, and the signed fix can only be asked for.
          const primary = page.locator("#compare-primary");
          assert.equal(
            action ? await primary.innerText() : await primary.isVisible(),
            action || false,
          );
        }
      }
    }
  }
  // A value nobody proposed can be tried and suggested. It cannot be signed.
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.goto(`${base}#components`);
  const queue = page.locator('nav a[href="#reviews"] .count');
  await page.locator("#try-h").fill("52");
  assert.equal(await page.locator("[data-options] [aria-current]").count(), 0);
  assert.match(
    await page.locator("#looking").innerText(),
    /52px with 12px of space, which nobody has proposed/,
  );
  assert.deepEqual(await violations(page), []);
  await page.getByText("Suggest this value to Luis").click();
  assert.equal(await queue.innerText(), "1");
  assert.deepEqual(await page.locator("#trail li p:nth-child(2)").allTextContents(), [
    "Suggested 52px with 12px of space to Luis.",
  ]);
  // Dragging back onto an option is that option again.
  await page.locator("#try-h").fill("48");
  assert.match(page.url(), /#components\/compact$/);
  for (const pressed of ["true", "false"]) {
    await page.locator("#overlay").click();
    assert.equal(await page.locator(".wipe").isVisible(), pressed === "true");
    assert.deepEqual(await violations(page), []);
  }

  // Going with the agent sends the proposal back. Her own words stay separate from its.
  await page.getByText("Go with the recommendation").click();
  const compared = page.locator("#compare-record");
  await compared.waitFor();
  assert.ok(await compared.evaluate((el) => el === document.activeElement));
  assert.match(await compared.innerText(), /Changes requested/);
  assert.match(await compared.innerText(), /Followed the agent’s recommendation/);
  assert.match(await compared.innerText(), /No comment recorded/);
  assert.equal(await queue.innerText(), "0");
  for (const width of [1200, 320]) {
    await page.setViewportSize({ width, height: 800 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    assert.deepEqual(
      (await targets(page)).filter((t) => t.width < 44 || t.height < 44),
      [],
    );
    assert.deepEqual(await violations(page), []);
  }
  await compared.getByText("Open the record →").click();
  assert.match(await page.locator("#record").innerText(), /Followed the agent’s recommendation/);
  await page.locator("#reset").click();
  await page.locator('[data-screen="overview"]').waitFor();
  assert.equal(await page.locator("#trail li").count(), 0);

  // Asking for the signed fix needs her reason, as any request for changes does.
  await page.goto(`${base}#components/signed`);
  await page.locator("#compare-changes").click();
  await page.locator("#compare-error").waitFor();
  assert.equal(await page.locator("#trail li").count(), 0);
  await page.locator("#reset").click();
  await page.locator('[data-screen="overview"]').waitFor();

  await page.goto(`${base}#components/proposed`);
  await page.reload();
  assert.match(await page.locator('[data-readout="next"]').innerText(), /Cut off/);
  await page.locator('nav a[href="#reviews"]').click();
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
