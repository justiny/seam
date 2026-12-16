import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, type TestContext, test } from "node:test";
import { type Browser, chromium } from "playwright";
import { smallTargets, violations } from "../../packages/ui/src/browser.ts";
import { buildPilot } from "./build.ts";
import { serve } from "./serve.ts";

const dir = mkdtempSync(join(tmpdir(), "reconciliation-"));
let browser: Browser;
let server: Awaited<ReturnType<typeof serve>>;
before(async () => {
  await buildPilot(dir);
  server = await serve(dir);
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
  rmSync(dir, { recursive: true, force: true });
});
async function open(t: TestContext, width = 1360) {
  const page = await browser.newPage({ viewport: { width, height: 844 } });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.route("**/*", (r) => {
    const req = r.request();
    if (req.method() === "GET" && req.url().startsWith(server.url)) return r.continue();
    errors.push(req.url());
    return r.abort();
  });
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.goto(server.url);
  await page.waitForSelector("#TR-8701");
  await page.evaluate(() => document.fonts.ready);
  return page;
}
/**
 * Select a transfer from the keyboard and wait for focus to settle. Selecting moves focus to
 * the comparison on the next frame; a key pressed before then can lose its target to it.
 */
async function pick(page: Awaited<ReturnType<typeof open>>, id: string) {
  await page.locator(`#${id}`).press("Enter");
  await page.waitForFunction(
    () => document.activeElement?.getAttribute("aria-label") === "Invoice comparison",
  );
}
test("same amount does not authorize a match, and an incomplete transfer requires a reason", async (t) => {
  const page = await open(t);
  const action = (name: string) => page.getByRole("button", { name, exact: true });
  const match = action("Match payment");
  await pick(page, "TR-8701");
  assert.ok(await match.isDisabled());
  assert.match(await page.locator(".warning").innerText(), /Payer differs.*Reference differs/);
  await pick(page, "TR-8706");
  assert.equal(await page.locator(".warning").innerText(), "Reference differs");
  await pick(page, "TR-8703");
  await match.press("Enter");
  assert.equal(await page.locator("#TR-8703").count(), 0);
  await page.locator("#TR-8704").click();
  assert.ok(await match.isDisabled());
  assert.match(await page.locator(".warning").innerText(), /Missing bank reference/);
  await action("Hold for review").click();
  await page.locator("textarea").fill(" ");
  assert.ok(await action("Confirm hold").isDisabled());
  await page.locator("textarea").fill("Ask for remittance advice");
  await action("Confirm hold").click();
  assert.match(await page.locator(".history").innerText(), /Ask for remittance advice/);
  assert.equal(await page.locator("#TR-8704").count(), 0);
  for (const id of ["TR-8702", "TR-8701"]) {
    await page.locator(`#${id}`).click();
    await match.click();
  }
  await page.getByText("Batch reviewed").waitFor();
  assert.match(await page.getByRole("status").innerText(), /3 matched · 1 on hold/);
  assert.deepEqual(await violations(page), []);
  await action("Undo last").click();
  await page.locator("#TR-8701").waitFor();
  assert.equal(await page.locator(".history li").count(), 3);
  await page.reload();
  await page.locator("#TR-8703").waitFor();
  assert.equal(await page.locator(".history").count(), 0);
});

test("search and density preserve the intended transfer, and a new search clears stale actions", async (t) => {
  const page = await open(t);
  const input = page.getByRole("searchbox");
  await input.fill("4,820");
  assert.equal(await page.locator("tbody tr").count(), 3);
  await page.locator("#TR-8703").click();
  await page.getByText("Compact").click();
  assert.equal(await page.locator("#TR-8703").getAttribute("aria-pressed"), "true");
  await input.fill("no such transfer");
  assert.equal(await page.getByText("Match payment").count(), 0);
  await page.getByText("Clear search").click();
  assert.equal(await page.locator("tbody tr").count(), 12);
  await page.locator("#TR-8703").click();
  await page.getByText("Match payment").click();
  await page.getByText("Reset batch").click();
  await page.locator("#TR-8703").waitFor();
  assert.equal(await page.locator(".history").count(), 0);
  assert.equal(await page.getByText("Standard").getAttribute("aria-pressed"), "true");
});

test("both densities keep controls usable, the comparison in view and the page within its viewport", async (t) => {
  const page = await open(t);
  for (const width of [1360, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    let standard = 0;
    for (const size of ["Standard", "Compact"]) {
      await page.getByText(size, { exact: true }).click();
      const row = page.locator("tbody tr").first();
      const height = await row.evaluate((r) => r.getBoundingClientRect().height);
      if (size === "Standard") standard = height;
      else assert.ok(height < standard);
      // The payer button extends over the entire row, including the amount.
      await row.scrollIntoViewIfNeeded();
      const amount = await row.locator("td").last().boundingBox();
      assert.ok(amount);
      await page.mouse.click(amount.x + amount.width / 2, amount.y + amount.height / 2);
      await page.waitForSelector("aside:focus");
      assert.ok(
        await page
          .locator("aside")
          .evaluate(
            (el) =>
              el.getBoundingClientRect().top >= 0 && el.getBoundingClientRect().top < innerHeight,
          ),
      );
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert.deepEqual(await violations(page), []);
      assert.deepEqual(await smallTargets(page), []);
      await page.getByRole("button", { name: "Clear selection" }).click();
    }
  }
});

test("an exact match remains optional and a density change preserves a draft hold", async (t) => {
  const page = await open(t, 390);
  await page.goto(new URL("?fixture=payments-compact", server.url).href);
  const compact = page.getByRole("button", { name: "Compact" });
  assert.equal(await compact.getAttribute("aria-pressed"), "true");
  await pick(page, "TR-8703");
  const match = page.getByRole("button", { name: "Match payment" });
  assert.ok(await match.isEnabled());
  assert.equal(await page.locator(".history").count(), 0);
  await page.getByText("Hold for review").click();
  await page.locator("textarea").fill("Awaiting second review");
  await page.getByText("Standard").click();
  assert.equal(await page.locator("textarea").inputValue(), "Awaiting second review");
  await page.getByText("Confirm hold").click();
  const entry = await page.locator(".history li").innerText();
  for (const text of ["On hold", "INV-1048", "TR-8703", "Awaiting second review"])
    assert.ok(entry.includes(text));
  await page.getByText("Undo last").click();
  await page.locator("#TR-8703").waitFor();
  assert.match(await page.locator(".invoice").innerText(), /INV-1048/);
  await page.getByText("Reset batch").click();
  assert.equal(await compact.getAttribute("aria-pressed"), "true");
});
