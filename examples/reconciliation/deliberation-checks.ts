import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Page } from "playwright";
import { smallTargets, violations } from "../../packages/ui/src/browser.ts";
import type { Recommendation } from "./src/responses.ts";

async function checkLayout(page: Page) {
  for (const width of [1360, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.evaluate(() => document.fonts.ready);
    assert.deepEqual(await smallTargets(page), []);
    assert.deepEqual(await violations(page), []);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
}
export async function deliberate(review: Page, one: Recommendation, two: Recommendation) {
  const open = review.context().waitForEvent("page");
  await review.getByText("Compare responses").press("Enter");
  const page = await open;
  page.setDefaultTimeout(5000);
  const input = page.getByLabel("Two individual responses");
  await input.waitFor();
  await checkLayout(page);
  const upload = (...files: unknown[]) =>
    input.setInputFiles(
      files.map((r, i) => ({
        name: `response-${i}.json`,
        mimeType: "application/json",
        buffer: Buffer.from(typeof r === "string" ? r : JSON.stringify(r)),
      })),
    );
  const alert = page.getByRole("alert");
  for (const [files, message] of [
    [[one], "exactly two"],
    [[one, "{"], "valid JSON"],
    [[one, { ...one, author: " ALEX " }], "distinct names"],
    [[one, { ...two, run: "other" }], "Evidence differs"],
    [[one, { ...two, rowCounts: {} }], "Evidence differs"],
    [[one, { ...two, followUp: { ...two.followUp, owner: "Alex" } }], "original individual"],
  ] as const) {
    await upload(...files);
    await alert.filter({ hasText: message }).waitFor();
    assert.equal(await page.locator(".position").count(), 0);
  }
  await upload(one, two);
  await page.getByText("Two different recommendations").waitFor();
  assert.ok(
    (await page.locator(".position").first().innerText()).includes("Keep my words <exactly>."),
  );
  await checkLayout(page);
  const answers = {
    common: "Fewer mistakes",
    difference: "We disagree about speed.",
    choice: "One week on desktop",
    reason: "A shorter table",
    tradeoff: "Analysts may miss a digit.",
    revisit: "One incorrect selection",
  };
  for (const [key, value] of Object.entries(answers))
    await page.locator(`textarea[name=${key}]`).fill(value);
  const propose = page.getByText("Review this account together");
  await propose.press("Enter");
  await page.getByLabel("I dispute this account").check();
  const first = page.getByText("Record my account as Alex");
  await first.click();
  assert.equal(await page.locator(":focus").getAttribute("name"), "objection");
  await page.getByLabel("What is inaccurate").fill("No timeframe agreed.");
  await first.click();
  await page.getByText("Pass the device to Rui").waitFor();
  assert.equal(await page.locator("input:checked").count(), 0);
  assert.equal(await page.locator("a[download^='discussion']").count(), 0);
  await page.getByText("Revise and request").click();
  await page.locator("textarea[name=choice]").fill("Defer until Friday");
  await propose.click();
  await page.getByText("Pass the device to Alex").waitFor();
  await page.getByLabel("Accurate account").check();
  await page.getByLabel("My remaining objection").fill("I still prefer Standard.");
  await page.getByLabel("I personally accept").check();
  await page.getByLabel("What will I check").fill("Keyboard use");
  await page.getByLabel("Who will I report").fill("Rui");
  await page.getByLabel("By when").fill("2030-01-01");
  await checkLayout(page);
  await first.click();
  assert.equal(await page.locator("input:checked").count(), 0);
  await page.getByLabel("I dispute this account").check();
  await page.getByLabel("What is inaccurate").fill("Friday was tentative.");
  await page.getByText("Record my account as Rui").click();
  await page.getByRole("heading", { name: "Disputed account" }).waitFor();
  await checkLayout(page);
  async function download() {
    const saved = page.waitForEvent("download");
    await page.getByText("Download discussion record").click();
    return JSON.parse(readFileSync(await (await saved).path(), "utf8"));
  }
  const record = await download();
  assert.deepEqual(record.originalResponses, [one, two]);
  assert.equal(record.status, "Disputed account");
  assert.equal(record.discussion.choice, "Defer until Friday");
  assert.equal(record.supersededDrafts[0].accounts[0].objection, "No timeframe agreed.");
  assert.equal(record.accounts[0].objection, "I still prefer Standard.");
  assert.equal(record.accounts[1].objection, "Friday was tentative.");
  assert.deepEqual(record.followUp, [
    { owner: "Alex", task: "Keyboard use", recipient: "Rui", due: "2030-01-01" },
  ]);
  await page.getByText("Revise and request").click();
  await propose.click();
  for (const name of ["Alex", "Rui"]) {
    await page.getByLabel("Accurate account").check();
    await page.getByText(`Record my account as ${name}`).click();
  }
  assert.equal((await download()).followUp, "Unassigned");
  await page.reload();
  await upload(one, { ...two, choice: one.choice });
  await page.getByText("Same choice. Same reasons?").waitFor();
  await page.reload();
  await page.getByText("Try a fictional pair").click();
  await page.getByText("Fictional example", { exact: true }).waitFor();
  await page.close();
}
