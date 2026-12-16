import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { smallTargets, violations } from "../../packages/ui/src/browser.ts";
import { deliberate } from "./deliberation-checks.ts";
import { collect } from "./evidence.ts";
import { followThrough } from "./history-checks.ts";
import { buildReview } from "./review.ts";

test("a local review connects the measured batch to an unsigned, editable response", async (t) => {
  const out = mkdtempSync(join(tmpdir(), "seam-review-"));
  t.after(() => rmSync(out, { recursive: true, force: true }));
  const result = await collect("b".repeat(40), join(out, "practice"));
  await buildReview(out, result);
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const context = await browser.newContext();
  const external: string[] = [];
  await context.route(/^https?:/, (route) => {
    external.push(route.request().url());
    return route.abort();
  });
  const page = await context.newPage();
  const url = pathToFileURL(join(out, "index.html")).href;
  await page.goto(url);
  await page.getByRole("button", { name: "Phone" }).press("Enter");
  await page.reload();
  assert.equal(
    await page.getByRole("button", { name: "Phone" }).getAttribute("aria-pressed"),
    "true",
  );
  assert.ok(
    (await page.locator(".metric").last().innerText()).includes(
      `${result.counts.get("compact-phone")} of 12`,
    ),
  );
  for (const width of [1360, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.evaluate(() => document.fonts.ready);
    assert.deepEqual(await smallTargets(page), []);
    assert.deepEqual(await violations(page), []);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  for (const name of ["Standard", "Compact"]) {
    const next = context.waitForEvent("page");
    await page.getByText(`Try ${name}`, { exact: false }).press("Enter");
    const practice = await next;
    await practice
      .locator(`table[data-density="${name.toLowerCase()}"]`)
      .waitFor({ timeout: 5000 });
    await practice.close();
  }
  await page.getByText("Try a response", { exact: false }).first().press("Enter");
  assert.equal(await page.locator("input:checked").count(), 0);
  await page.getByLabel("Defer the change").press("Space");
  await page.getByLabel("Your name").fill("Alex");
  await page.getByLabel("Why this choice").fill("   ");
  await page.getByLabel("Unresolved disagreement").fill("Keep my words <exactly>.");
  await page.getByLabel("What would").fill("A wrong selection");
  const submit = page.getByText("Preview my response");
  await submit.click();
  assert.equal(await page.locator(":focus").getAttribute("name"), "reason");
  await page.getByLabel("Why this choice").fill("Reviewers could miss a digit.");
  await submit.click();
  await page.getByText("Unassigned", { exact: true }).waitFor();
  assert.deepEqual(await violations(page), []);
  const download = async () => {
    const file = page.waitForEvent("download");
    await page.getByText("Download response").click();
    return JSON.parse(readFileSync(await (await file).path(), "utf8"));
  };
  const first = await download();
  assert.equal(first.run, result.bundle.run);
  assert.equal(first.build, result.bundle.inputs.build);
  assert.equal(first.choice, "Defer the change");
  assert.equal(first.reservation, "Keep my words <exactly>.");
  assert.equal(first.followUp, null);
  await page.getByText("Edit response").press("Enter");
  await page.getByLabel("Compact on desktop only").check();
  await page.getByLabel("I’ll take responsibility").check();
  await page.getByLabel("What will you check").fill("Keyboard comparison");
  await page.getByLabel("Who will hear").fill("Operations");
  await page.getByLabel("By when").fill("2030-03-08");
  await submit.click();
  const edited = await download();
  assert.equal(edited.choice, "Compact on desktop only");
  assert.equal(edited.reason, first.reason);
  assert.deepEqual(edited.followUp, {
    owner: "Alex",
    task: "Keyboard comparison",
    recipient: "Operations",
    due: "2030-03-08",
  });
  await page.getByText("Edit response").click();
  await page.getByLabel("Your name").fill("Rui");
  await page.getByText("What shaped your recommendation").click();
  await page.getByLabel("Which priority").fill("Accurate selection");
  await page.getByLabel("What evidence").fill("Two similar payments");
  await page.getByLabel("What remains uncertain").fill("Error rate");
  await submit.click();
  const second = await download();
  assert.equal(second.priority, "Accurate selection");
  await t.test(
    "two independent responses remain traceable through disagreement, revision and follow-up",
    () => deliberate(page, first, second),
  );
  await page.reload();
  assert.equal(await page.getByLabel("Your name").inputValue(), "");
  await t.test(
    "history preserves a V4.6 export, owner reports, evidence and linked decisions",
    () => followThrough(page),
  );
  assert.deepEqual(external, []);
  const gap = "compact-phone";
  result.bundle.coverage.checked = result.bundle.coverage.checked.filter((id) => id !== gap);
  result.bundle.coverage.notChecked.push({ scenario: gap, reason: "Fixture missing" });
  result.bundle.observations = result.bundle.observations.filter((o) => o.scenario !== gap);
  result.counts.delete(gap);
  result.complete = false;
  const incomplete = join(out, "incomplete");
  await buildReview(incomplete, result);
  await page.goto(`${pathToFileURL(join(incomplete, "index.html")).href}#phone`);
  assert.match(await page.locator(".metric").last().innerText(), /Not checked/);
  assert.match(await page.locator("main").innerText(), /Fixture missing/);
  assert.equal(await page.getByText("16 automated checks passed").count(), 0);
});
