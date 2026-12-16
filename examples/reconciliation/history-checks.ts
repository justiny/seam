import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Page } from "playwright";
import { smallTargets, violations } from "../../packages/ui/src/browser.ts";

export async function followThrough(review: Page) {
  const open = review.context().waitForEvent("page");
  await review.getByText("Follow-through").press("Enter");
  const p = await open;
  p.setDefaultTimeout(5000);
  const input = p.getByLabel("Discussion or history JSON");
  await input.waitFor();
  async function layout() {
    for (const width of [1360, 390, 320]) {
      await p.setViewportSize({ width, height: 844 });
      await p.evaluate(() => document.fonts.ready);
      assert.deepEqual(await smallTargets(p), []);
      assert.deepEqual(await violations(p), []);
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
  }
  const load = (record: unknown) =>
    input.setInputFiles({
      name: "history.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(record)),
    });
  async function download() {
    const saved = p.waitForEvent("download");
    await p.getByText("Download history").first().click();
    return JSON.parse(readFileSync(await (await saved).path(), "utf8"));
  }
  await layout();
  const original = JSON.parse(
    readFileSync(new URL("./fixtures/discussion-v46.json", import.meta.url), "utf8"),
  );
  await load(original);
  await p.getByText("Unassigned", { exact: true }).waitFor();
  await p.getByText("Original request, evidence and both accounts").click();
  assert.ok((await p.locator("main").innerText()).includes(original.run));
  assert.deepEqual((await download()).original, original);
  const actor = p.getByLabel("Who is recording");
  const kind = p.getByLabel("Type of update");
  const submit = p.getByText("Append to history");
  const fill = (name: string, text: string) => p.locator(`[name=${name}]`).fill(text);
  await actor.selectOption("Sam");
  await kind.selectOption("Accept follow-up");
  await fill("note", "Compare keyboard use");
  await fill("recipient", "Rae");
  await fill("due", "2030-01-01");
  await submit.click();
  await actor.selectOption("Rae");
  await kind.selectOption("Report completion");
  const task = p.getByLabel("My accepted task");
  assert.equal(await task.locator("option").count(), 1);
  await actor.selectOption("Sam");
  await task.selectOption("event-1");
  await fill("note", "Done");
  await submit.click();
  await p.getByText("Reported complete", { exact: true }).waitFor();
  await p.getByText("No task evidence cited").waitFor();
  await actor.selectOption("Sam");
  await kind.selectOption("Add task evidence");
  await task.selectOption("event-1");
  await fill("note", "Results sent");
  await fill("evidence", "Notes 3");
  await submit.click();
  await p.getByText("Evidence cited in #3").waitFor();
  const journal = await download();
  assert.deepEqual(journal.original, original);
  assert.equal(journal.events[1].previous, 1);
  await p.reload();
  for (const bad of [
    { ...original, status: "Disputed account" },
    { ...journal, events: journal.events.slice(1) },
    { ...journal, events: [journal.events[0], { ...journal.events[1], actor: "Rae" }] },
  ]) {
    await load(bad);
    await p.getByRole("alert").waitFor();
    assert.equal(await p.locator(".timeline").count(), 0);
  }
  await load(journal);
  await p.getByText("Reported complete", { exact: true }).waitFor();
  assert.deepEqual(await download(), journal);
  await actor.selectOption("Sam");
  await kind.selectOption("Reopen task");
  await task.selectOption("event-1");
  await fill("note", "Additional check requested");
  await submit.click();
  assert.equal(await p.getByText("Reported complete", { exact: true }).count(), 0);
  const reopened = await download();
  assert.deepEqual(reopened.events.slice(0, 3), journal.events);
  assert.equal(reopened.events.at(-1).kind, "Reopen task");
  await p.reload();
  await p.getByText("Try the fictional follow-up").press("Enter");
  await p.getByText("Review requested", { exact: true }).waitFor();
  await layout();
  const demo = await download();
  assert.equal(demo.original.mode, "Fictional example");
  for (const action of ["Reverse", "Revise", "Reaffirm", "Defer"]) {
    await actor.selectOption("Rae");
    await kind.selectOption(action);
    await fill("choice", `${action} the trial`);
    await fill("tradeoff", "More scrolling");
    await fill("revisit", "After another trial");
    await fill("note", "Wrong selection");
    await submit.click();
    await p.getByRole("heading", { level: 1, name: `${action} the trial` }).waitFor();
  }
  assert.equal(await p.getByText("Review requested", { exact: true }).count(), 0);
  assert.equal(await p.getByText("No report for this decision").count(), 2);
  const next = await download();
  assert.deepEqual(next.events.slice(0, 4), demo.events);
  assert.deepEqual(
    next.events.slice(4).map((e: { decision: number }) => e.decision),
    [0, 5, 6, 7],
  );
  await p.reload();
  await load(next);
  await p.getByRole("heading", { level: 1, name: "Defer the trial" }).waitFor();
  assert.deepEqual(await download(), next);
  await p.close();
}
