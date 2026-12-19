// P14's exit checks: the Drift and Activity screens, in a browser, over a small sample repo.

import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import {
  type Bundle,
  FakeGitHub,
  type GitHubPort,
  type Observation,
  rebuildIndex,
  unreachableGitHub,
} from "@seam/core";
import { type SignedChange, startServer } from "@seam/server";
import { type Browser, chromium, type Page } from "playwright";
import { smallTargets, targets, violations } from "./browser.ts";

const repoRoot = join(import.meta.dirname, "..", "..", "..");

/** The signed contract's revision, read so that a contract change does not break these tests. */
const REVISION: number = JSON.parse(
  readFileSync(join(repoRoot, ".seam", "contracts", "plan-card.json"), "utf8"),
).revision;
const RUN_1 = "20261213T224510121Z-hosted-4f2c1a0";
const RUN_2 = "20261214T224510122Z-hosted-5a5a5a5";
const BUILD_1 = "4f2c1a0".padEnd(40, "0");
const BUILD_2 = "5a5a5a5".padEnd(40, "0");
const BINDING = "plan-card/padding-binding/checkout-default/token-binding";
const RENDERED = "plan-card/padding-rendered/checkout-default/style-equals-token";
const SIZE = "plan-card/target-size/checkout-default/min-size";
const SHOT = "plan-card--padding-rendered--checkout-default.png";
// A one-pixel image, standing in for a screenshot.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

function observation(
  requirement: string,
  check: string,
  expected: string,
  observed: string,
  evidence?: string,
): Observation {
  return {
    contract: "plan-card",
    requirement,
    scenario: "checkout-default",
    check,
    expected,
    observed,
    outcome: expected === observed ? "pass" : "fail",
    ...(evidence === undefined ? {} : { evidence }),
  };
}

function bundle(run: string, build: string, observations: Observation[]): Bundle {
  return {
    run,
    runner: "hosted",
    scanner: "0.1.0",
    inputs: {
      target: "https://example.test",
      build,
      contracts: [{ id: "plan-card", revision: REVISION, commit: build, tokens: "7cb1cdf156c3" }],
    },
    coverage: {
      checked: ["checkout-default"],
      // The long-list scenario did not run. It must never read as clean.
      notChecked: [{ scenario: "checkout-long-list", reason: "fixture missing" }],
    },
    observations,
  };
}

const padding = [
  observation(
    "padding-binding",
    "token-binding",
    "space.6",
    "literal 20px",
    "examples/checkout/src/components/plan-card.css:8",
  ),
  observation("padding-rendered", "style-equals-token", "24px", "20px", SHOT),
];

/** A repo root with the real signed files and the given scans, indexed. */
function sampleRoot(bundles: Bundle[]): string {
  const root = mkdtempSync(join(tmpdir(), "seam-screens-"));
  cpSync(join(repoRoot, ".seam"), join(root, ".seam"), { recursive: true });
  if (bundles.length === 0) return root;
  mkdirSync(join(root, "seam-bundles"));
  for (const b of bundles) {
    writeFileSync(join(root, "seam-bundles", `${b.run}.json`), JSON.stringify(b));
    mkdirSync(join(root, "seam-bundles", b.run));
    writeFileSync(join(root, "seam-bundles", b.run, SHOT), PNG);
  }
  assert.equal(rebuildIndex(join(root, "seam.db"), join(root, "seam-bundles")).ok, true);
  return root;
}

const changes: SignedChange[] = [
  {
    commit: "c".repeat(40),
    time: "2026-12-13T10:00:00.000Z",
    author: "Example Person",
    subject: "Raise the feature limit",
    files: [".seam/contracts/plan-card.json"],
  },
  {
    commit: "d".repeat(40),
    time: "2026-12-12T09:00:00.000Z",
    author: "Example Person",
    subject: "Add the long-list scenario",
    files: [".seam/scenarios.json"],
  },
];

/** One open pull request that names the rendered padding finding, with one review. */
function github(): FakeGitHub {
  const pull = { number: 7, url: "https://example.test/pull/7", body: `Seam-Finding: ${RENDERED}` };
  const fake = new FakeGitHub([pull]);
  fake.commitPulls.set("c".repeat(40), [pull]);
  fake.details.set(7, {
    number: 7,
    author: { login: "dev", bot: false },
    headSha: "c".repeat(40),
    changedFiles: [".seam/contracts/plan-card.json"],
    reviews: [
      {
        login: "ana",
        bot: false,
        state: "APPROVED",
        commitId: "c".repeat(40),
        submittedAt: "2026-12-13T11:00:00Z",
      },
    ],
  });
  return fake;
}

const servers: Server[] = [];
let browser: Browser;
/** The main sample: two scans, the padding fault in both, a size fault fixed in the second. */
let base: string;

/** A GitHub that exists and does not answer. No GitHub at all is a different, known state. */
const down = unreachableGitHub("GitHub answered 503");

async function serve(root: string, port?: GitHubPort): Promise<string> {
  const started = await startServer({
    root,
    port: 0,
    signedChanges: () => changes,
    ...(port === undefined ? {} : { github: port }),
  });
  servers.push(started.server);
  return started.url;
}

before(async () => {
  browser = await chromium.launch();
  base = await serve(
    sampleRoot([
      bundle(RUN_1, BUILD_1, [
        ...padding,
        observation("target-size", "min-size", "44x44", "44x40"),
      ]),
      bundle(RUN_2, BUILD_2, [
        ...padding,
        observation("target-size", "min-size", "44x44", "44x44"),
      ]),
    ]),
    github(),
  );
});
after(async () => {
  await browser?.close();
  for (const server of servers) server.close();
});

async function open(
  url: string,
  ready: string,
  viewport = { width: 1280, height: 900 },
): Promise<Page> {
  // A fixed place and time zone, so dates read the same on every machine.
  const context = await browser.newContext({ viewport, locale: "en-US", timezoneId: "UTC" });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(url);
  await page.waitForSelector(`${ready}[ready]`);
  await page.waitForFunction(
    () => !document.querySelector("seam-coverage")?.textContent?.startsWith("No scan"),
  );
  assert.deepEqual(errors, [], "the page threw");
  return page;
}

const drift = (url = base, query = "") => open(`${url}/drift.html${query}`, "seam-drift");
const ledger = (url = base, query = "?view=activity") =>
  open(`${url}/ledger.html${query}`, "seam-ledger");
const finding = (key: string) => `?finding=${encodeURIComponent(key)}`;

/** A list's rows, each as "heading | detail | state". */
const rows = (page: Page, list: string) =>
  page
    .locator(`${list} seam-row`)
    .evaluateAll((all) =>
      all.map((row) =>
        [
          row.getAttribute("heading"),
          row.getAttribute("detail") ??
            [...row.querySelectorAll(".seam-tags span")].map((tag) => tag.textContent).join(" · "),
          row.getAttribute("state"),
        ].join(" | "),
      ),
    );

/** The observations table, one string per row. */
const observations = (page: Page) =>
  page
    .locator(".seam-table tbody tr")
    .evaluateAll((all) =>
      all.map((row) =>
        [...row.children].map((cell) => (cell.textContent ?? "").trim()).join(" | "),
      ),
    );

/** The detail's facts, as "term: value". */
const facts = (page: Page) =>
  page
    .locator(".seam-facts > div")
    .evaluateAll((all) =>
      all.map((fact) => [...fact.children].map((part) => part.textContent).join(": ")),
    );

// Exit check: the padding finding shows its binding and rendered observations.
test("the padding finding shows its binding and rendered observations", async () => {
  for (const key of [RENDERED, BINDING]) {
    const page = await drift(base, finding(key));
    assert.equal(
      await page.locator(".seam-table caption").textContent(),
      "Observations of root padding in checkout-default",
    );
    assert.deepEqual(await observations(page), [
      "Binding in source | space.6 | literal 20px | examples/checkout/src/components/plan-card.css:8 | Open",
      `Rendered style | 24px | 20px | ${SHOT} | Change pending`,
    ]);
    await page.close();
  }
});

test("the detail shows expected, observed, scenario, build, state and evidence", async () => {
  const page = await drift(base, finding(RENDERED));
  const detail = page.locator(".seam-split-detail");
  assert.equal(await detail.locator("h2").textContent(), "Plan card padding differs on screen");
  assert.deepEqual(await detail.locator(".seam-pair > div").allTextContents(), [
    `Expected24pxAgreement revision ${REVISION}`,
    "Observed20pxBuild 5a5a5a5",
  ]);
  assert.deepEqual(await facts(page), [
    "Scenario: checkout-default",
    "Build: 5a5a5a5",
    "First failed: Dec 13, 10:45 PM",
    "Last failed: Dec 14, 10:45 PM",
    "Latest observation: Fail on build 5a5a5a5, Dec 14, 10:45 PM",
  ]);
  // The evidence is the screenshot the failing scan saved, served from its bundle's folder.
  const image = detail.locator("img.seam-evidence");
  assert.equal(await image.getAttribute("src"), `/evidence/${RUN_2}/${SHOT}`);
  await page.waitForFunction(
    () => (document.querySelector<HTMLImageElement>("img.seam-evidence")?.naturalWidth ?? 0) > 0,
  );
  await page.close();

  // Evidence that is a place in the source is shown as text.
  const binding = await drift(base, finding(BINDING));
  assert.equal(
    await binding.locator(".seam-split-detail > div:last-child").textContent(),
    "Evidenceexamples/checkout/src/components/plan-card.css:8",
  );
  await binding.close();
});

// Exit check: a notChecked scenario appears in the coverage line and never as a clean result.
test("a scenario that did not run is in the coverage line and listed as not checked", async () => {
  const page = await drift();
  const coverage = page.locator("seam-coverage");
  assert.match(
    (await coverage.textContent()) ?? "",
    /^1 scenario checked · 1 not checked · build 5a5a5a5 · /,
  );
  assert.equal(await coverage.locator(".seam-coverage-gap").textContent(), "1 not checked");
  assert.deepEqual(await rows(page, "section[aria-labelledby=not-checked]"), [
    "checkout-long-list | fixture missing | not-checked",
  ]);
  // It is not among the findings, and nothing on the page calls it a pass.
  assert.ok(
    (await rows(page, "ul[aria-label=Findings]")).every((row) => !row.includes("long-list")),
  );
  assert.equal(await page.locator("seam-status[state=pass]").count(), 0);
  await page.close();
});

test("with no findings but a scenario not checked, the screen does not call it clean", async () => {
  const url = await serve(
    sampleRoot([
      bundle(RUN_1, BUILD_1, [observation("target-size", "min-size", "44x44", "44x44")]),
    ]),
    new FakeGitHub([]),
  );
  const page = await drift(url);
  assert.equal(
    await page.locator(".seam-notice").textContent(),
    "No finding has been recorded in the 1 scenario checked. 1 scenario was not checked, so this is not a clean result.",
  );
  assert.deepEqual(await rows(page, "section[aria-labelledby=not-checked]"), [
    "checkout-long-list | fixture missing | not-checked",
  ]);
  assert.equal(await page.locator(".seam-split-detail").count(), 0);
  await page.close();
});

test("with no scan at all, Drift says so", async () => {
  const url = await serve(sampleRoot([]));
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`${url}/drift.html`);
  await page.waitForSelector("seam-drift[ready]");
  assert.deepEqual(await page.locator(".seam-notice").allTextContents(), [
    "No scan yet. Nothing has been checked, so nothing is known.",
  ]);
  assert.equal(
    await page.locator("seam-coverage").textContent(),
    "No scan yet · nothing has been checked",
  );
  assert.deepEqual(await violations(page), []);
  await context.close();
});

// Exit check: a finding with an open fix reads "change pending".
test('a finding with an open fix reads "change pending" and links the pull request', async () => {
  const page = await drift(base, finding(RENDERED));
  assert.deepEqual(await rows(page, "ul[aria-label=Findings]"), [
    "Plan card padding uses a hardcoded value | plan-card · checkout-default | open",
    "Plan card padding differs on screen | plan-card · checkout-default | change-pending",
    "Action target size | plan-card · checkout-default | verified",
  ]);
  const row = page.locator("ul[aria-label=Findings] seam-row[current]");
  assert.equal(await row.locator("seam-status").textContent(), "Change pending");
  const detail = page.locator(".seam-split-detail");
  assert.equal(await detail.locator("div > seam-status").first().textContent(), "Change pending");
  assert.equal(
    await detail.locator(".seam-why").textContent(),
    "Pull request #7 names this finding. It is verified only when a later scan passes.",
  );
  const link = detail.getByRole("link", { name: "Open pull request #7" });
  assert.equal(await link.getAttribute("href"), "https://example.test/pull/7");
  // The top bar counts what is open, not what is pending or verified.
  await page.waitForSelector('[href="/drift.html"] .seam-nav-count');
  assert.equal(await page.locator('[href="/drift.html"] .seam-nav-count').textContent(), "1");
  await page.close();
});

test("a verified finding says a later scan passed", async () => {
  const page = await drift(base, finding(SIZE));
  assert.equal(
    await page.locator(".seam-why").textContent(),
    "A later scan passed, on build 5a5a5a5. The values below are from the scan that last failed.",
  );
  assert.ok(
    (await facts(page)).includes("Latest observation: Pass on build 5a5a5a5, Dec 14, 10:45 PM"),
  );
  await page.close();
});

test("with GitHub unreachable, Drift says a pending fix would read open", async () => {
  const fake = github();
  const recover = fake.openPullRequests.bind(fake);
  fake.openPullRequests = () => Promise.reject(new Error("GitHub answered 503"));
  const url = await serve(sampleRoot([bundle(RUN_1, BUILD_1, padding)]), fake);
  const page = await drift(url);
  assert.equal(
    await page.locator(".seam-notice").first().textContent(),
    'GitHub pull requests are unavailable. A finding with a pending fix may appear as "open".',
  );
  assert.ok((await rows(page, "ul[aria-label=Findings]")).every((row) => row.endsWith("| open")));
  await page.goto(`${url}/drift.html${finding(RENDERED)}`);
  await page.waitForSelector("seam-drift[ready]");
  assert.match(await page.locator(".seam-why").innerText(), /could not check GitHub/);
  assert.deepEqual(await smallTargets(page), []);
  assert.deepEqual(await violations(page), []);
  fake.openPullRequests = recover;
  await page.getByRole("button", { name: "Retry" }).click();
  await page.waitForSelector('seam-row[state="change-pending"][current]');
  assert.equal(await page.locator("#finding").textContent(), "Plan card padding differs on screen");
  assert.equal(await page.getByRole("button", { name: "Retry" }).count(), 0);
  await page.close();
});

test("an approval leaves the agreement ahead of code until a later matching scan passes", async () => {
  const first = bundle(RUN_1, BUILD_1, [observation("features-max", "max-count", "5", "7")]);
  const root = sampleRoot([first]);
  const change = changes[0];
  assert.ok(change);
  const text = readFileSync(join(root, ".seam/contracts/plan-card.json"), "utf8");
  const started = await startServer({
    root,
    port: 0,
    github: github(),
    signedChanges: () => changes,
    contractVersions: () => [{ ...change, text }],
  });
  servers.push(started.server);
  const page = await open(
    `${started.url}/agreement.html?component=plan-card&requirement=features-max`,
    "seam-agreement",
  );
  assert.equal(
    await page.locator('[data-scenario="checkout-default"] seam-status').textContent(),
    "Fail",
  );
  assert.deepEqual(
    await page.locator('[data-scenario="checkout-default"] .seam-stat').allTextContents(),
    ["Expected5", "Observed7"],
  );
  await page.getByRole("link", { name: "Decision history for ccccccc" }).press("Enter");
  await page.waitForSelector("seam-ledger[ready]");
  assert.deepEqual(await entries(page), ALL.slice(2, 4));
  await page.getByRole("link", { name: "Back to agreement" }).press("Enter");
  await page.waitForSelector("seam-agreement[ready]");
  assert.doesNotMatch(await page.locator("seam-agreement").innerText(), /Pass\n/);
  const later = bundle(RUN_2, BUILD_2, [observation("features-max", "max-count", "5", "5")]);
  writeFileSync(join(root, "seam-bundles", `${RUN_2}.json`), JSON.stringify(later));
  assert.ok(rebuildIndex(join(root, "seam.db"), join(root, "seam-bundles")).ok);
  await page.reload();
  await page.waitForSelector("seam-agreement[ready]");
  assert.equal(
    await page.locator('[data-scenario="checkout-default"] seam-status').textContent(),
    "Pass",
  );
  assert.deepEqual(
    await page.locator('[data-scenario="checkout-default"] .seam-stat').allTextContents(),
    ["Expected5", "Observed5"],
  );
  assert.equal(
    await page.getByRole("link", { name: "Scan record (JSON)" }).getAttribute("href"),
    `/api/bundles/${RUN_2}`,
  );
  await page.close();
});

test("Decisions keeps unmerged requests for changes and historical delegation separate", async () => {
  const fake = github();
  fake.past.push({
    number: 8,
    url: "https://example.test/pull/8",
    body: "",
    headSha: BUILD_1,
    open: false,
    merged: false,
    headRef: "proposal",
  });
  fake.details.set(8, {
    number: 8,
    author: { login: "pat", bot: false },
    headSha: BUILD_1,
    changedFiles: [".seam/contracts/plan-card.json"],
    reviews: [
      {
        login: "sam",
        bot: false,
        state: "CHANGES_REQUESTED",
        commitId: BUILD_1,
        submittedAt: "2026-12-14T10:00:00Z",
      },
    ],
  });
  const started = await startServer({
    root: sampleRoot([bundle(RUN_1, BUILD_1, padding)]),
    port: 0,
    github: fake,
    signedChanges: () => changes,
    ruleMerges: () => [
      {
        commit: BUILD_2,
        subject: "Token swap",
        time: "2026-12-14T09:00:00Z",
        author: "seam-bot",
        rule: "token-swap",
        signedBy: ["lee"],
      },
    ],
  });
  servers.push(started.server);
  const page = await ledger(started.url, "");
  assert.match(
    await page.locator("[data-kind=delegated]").innerText(),
    /signed by lee.*\s+.*Nobody signed this merge itself/,
  );
  assert.match(
    await page.locator("seam-ledger").innerText(),
    /Requested changes on pull request #8\.\s+.*Closed without merging/,
  );
  assert.equal(await page.locator("[data-kind=scan]").count(), 0);
  await page.getByRole("button", { name: "All activity" }).press("Space");
  assert.equal(await page.locator("[data-kind=scan]").count(), 1);
  await page.getByRole("button", { name: "plan-card" }).press("Space");
  const address = page.url();
  await page.getByRole("link", { name: "Current agreement for plan-card" }).first().press("Enter");
  await page.getByRole("link", { name: "Back to History" }).press("Enter");
  await page.waitForSelector("seam-ledger[ready]");
  assert.equal(page.url(), address);
  await page.close();
});

test("a commit only links reviews through one explicit pull request", async () => {
  const commit = "c".repeat(40);
  const query = `?commit=${commit}`;
  const page = await ledger(base, query);
  assert.deepEqual(await entries(page), ALL.slice(2, 4));
  await page.close();
  const fake = github();
  fake.commitPulls.get(commit)?.push({ number: 42, url: "https://example.test/pull/42", body: "" });
  const ambiguous = await ledger(
    await serve(sampleRoot([bundle(RUN_1, BUILD_1, padding)]), fake),
    query,
  );
  assert.deepEqual(await entries(ambiguous), ALL.slice(3, 4));
  assert.match(
    await ambiguous.locator("seam-ledger").innerText(),
    /Authorization cannot be established/,
  );
  await ambiguous.close();
});

test("Findings opens the same requirement and returns to the selected finding", async () => {
  const page = await open(
    `${base}/drift.html?finding=${encodeURIComponent(RENDERED)}`,
    "seam-drift",
  );
  const address = page.url();
  await page.getByRole("link", { name: "Current agreement for padding-rendered" }).press("Enter");
  assert.equal(await page.locator("#requirement").inputValue(), "padding-rendered");
  assert.equal(new URL(page.url()).searchParams.get("scenario"), "checkout-default");
  await page.getByRole("link", { name: "Back to Findings" }).press("Enter");
  await page.waitForSelector("seam-drift[ready]");
  assert.equal(page.url(), address);
  await page.close();
});

/** Each ledger entry as "time | who | text". */
const entries = (page: Page) =>
  page
    .locator(".seam-entry")
    .evaluateAll((all) =>
      all.map((entry) =>
        [
          entry.querySelector("time")?.textContent,
          (entry.querySelector(".seam-entry-who")?.textContent ?? "").replace(/\s+/g, " ").trim(),
          entry.querySelector(".seam-entry-body > span:nth-child(2)")?.textContent,
        ].join(" | "),
      ),
    );

const ALL = [
  "10:45 PM | Scanner (hosted)· all components | Scanned build 5a5a5a5.",
  "10:45 PM | Scanner (hosted)· all components | Scanned build 4f2c1a0.",
  "11:00 AM | ana· plan-card | Approved pull request #7.",
  "10:00 AM | Example Person· plan-card | Raise the feature limit",
  "9:00 AM | Example Person· shared files | Add the long-list scenario",
];

test("saved decisions survive a restart without GitHub and preserve the reviewed commit", async () => {
  const root = sampleRoot([bundle(RUN_1, BUILD_1, padding)]);
  const fake = github();
  const detail = fake.details.get(7);
  assert.ok(detail);
  detail.author = { login: "seam-bot", bot: false, id: 77 };
  detail.title = "Raise the feature limit";
  detail.body = "Team plans list eight features.";
  detail.reviews.push({
    login: "alex",
    bot: false,
    commitId: BUILD_1,
    state: "CHANGES_REQUESTED",
    body: "Keep the plan readable on a phone.",
  });
  const first = await ledger(await serve(root, fake), "");
  await first.close();
  const offline = await serve(root);
  const page = await ledger(offline, `?commit=${detail.headSha}`);
  assert.match(await page.locator("seam-ledger").innerText(), /previously linked pull request/);
  await page.getByRole("button", { name: "Saved records" }).press("Space");
  await page.reload();
  const saved = page.locator(".seam-snapshot");
  assert.match(await saved.innerText(), /seam-bot · automation · GitHub ID 77/);
  assert.match(await saved.innerText(), /Approved · ana/);
  assert.match(await saved.innerText(), /Requested changes · alex/);
  assert.match(await saved.innerText(), /Keep the plan readable/);
  assert.ok((await saved.innerText()).includes(BUILD_1));
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    assert.deepEqual(await violations(page), []);
    assert.deepEqual(await smallTargets(page), []);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  await saved.locator("summary").press("Enter");
  assert.equal(await saved.locator("p").first().isVisible(), false);
  await page.close();
  const missing = await ledger(offline, `?view=saved&commit=${BUILD_2}`);
  assert.match(await missing.locator("seam-ledger").innerText(), /No local evidence/);
  await missing.close();
});

test("the ledger lists signed changes, reviews and scans, newest first, by day", async () => {
  const page = await ledger();
  assert.deepEqual(await entries(page), ALL);
  assert.deepEqual(await page.locator("h2.seam-day").allTextContents(), [
    "Monday, December 14, 2026",
    "Sunday, December 13, 2026",
    "Saturday, December 12, 2026",
  ]);
  assert.equal(await page.locator("[role=status]").textContent(), "5 entries.");
  assert.equal(
    await page.locator(".seam-entry .seam-row-detail").first().textContent(),
    "1 scenario checked, 1 not checked, 2 failing observations.",
  );
  // A change and its review both link the pull request.
  assert.deepEqual(
    await page
      .getByRole("link", { name: "Pull request #7" })
      .evaluateAll((links) => links.map((link) => link.getAttribute("href"))),
    ["https://example.test/pull/7", "https://example.test/pull/7"],
  );
  await page.close();
});

test("History keeps matching weekdays in different years separate", async () => {
  const started = await startServer({
    root: sampleRoot([bundle(RUN_1, BUILD_1, padding)]),
    port: 0,
    signedChanges: () =>
      changes.map((change, i) => ({
        ...change,
        time: i === 0 ? change.time : "2020-12-13T10:00:00.000Z",
      })),
  });
  servers.push(started.server);
  const page = await ledger(started.url, "");
  assert.deepEqual(await page.locator("h2.seam-day").allTextContents(), [
    "Sunday, December 13, 2026",
    "Sunday, December 13, 2020",
  ]);
  await page.close();
});

test("clearing a commit keeps the current History filters and return path", async () => {
  const from = "/agreement.html?component=plan-card";
  const page = await ledger(base, `?commit=${"c".repeat(40)}&from=${encodeURIComponent(from)}`);
  await page.setViewportSize({ width: 320, height: 844 });
  for (const name of ["All activity", "plan-card", "Scripts and agents"]) {
    await page.getByRole("button", { name, exact: true }).press("Space");
  }
  assert.deepEqual(await entries(page), []);
  await page.getByRole("link", { name: "Clear commit filter" }).press("Enter");
  await page.waitForSelector("seam-ledger[ready]");
  assert.deepEqual(Object.fromEntries(new URL(page.url()).searchParams), {
    view: "activity",
    scope: "plan-card",
    who: "automated",
    from,
  });
  assert.deepEqual(await entries(page), ALL.slice(0, 2));
  assert.equal(await page.getByText("Automated", { exact: true }).count(), 2);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.close();
});

test("the ledger filters by people or automation, and by scope", async () => {
  const page = await ledger();
  const pressed = (group: string) =>
    page.locator(`[role=group][aria-label="${group}"] [aria-pressed=true]`).allTextContents();
  assert.deepEqual([await pressed("Scope"), await pressed("By")], [["All"], ["Everyone"]]);

  await page.getByRole("button", { name: "People" }).click();
  assert.deepEqual(await entries(page), ALL.slice(2));
  assert.equal(await page.locator("[role=status]").textContent(), "3 of 5 entries shown.");
  assert.deepEqual(await pressed("By"), ["People"]);

  await page.getByRole("button", { name: "Scripts and agents" }).click();
  assert.deepEqual(await entries(page), ALL.slice(0, 2));

  await page.getByRole("button", { name: "Everyone" }).click();
  await page.getByRole("button", { name: "plan-card" }).click();
  assert.deepEqual(await entries(page), ALL.slice(0, 4));

  await page.getByRole("button", { name: "Shared files" }).click();
  assert.deepEqual(await entries(page), ALL.slice(4));

  await page.getByRole("button", { name: "Scripts and agents" }).click();
  assert.deepEqual(await entries(page), []);
  assert.equal(
    await page.locator("seam-ledger").getByText("Nothing here for this filter.").count(),
    1,
  );

  // The address keeps the filters, and a page opened at that address applies them.
  assert.equal(new URL(page.url()).search, "?view=activity&scope=shared&who=automated");
  await page.close();
  const reopened = await ledger(base, "?scope=plan-card&who=people");
  assert.deepEqual(await entries(reopened), ALL.slice(2, 4));
  await reopened.close();
});

test("with GitHub unreachable the ledger still loads, and says reviews are unavailable", async () => {
  const url = await serve(sampleRoot([bundle(RUN_1, BUILD_1, padding)]), down);
  const page = await ledger(url);
  assert.equal(
    await page.locator(".seam-notice").textContent(),
    "GitHub reviews are unavailable. Signed changes and scans are still listed.",
  );
  assert.deepEqual(
    await page
      .locator(".seam-entry")
      .evaluateAll((all) => all.map((e) => e.getAttribute("data-kind"))),
    ["scan", "change", "change"],
  );
  await page.close();
});

test("both screens pass axe and keep every target at 44 by 44 px, wide and narrow", async () => {
  for (const viewport of [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
  ]) {
    for (const page of [
      await open(`${base}/drift.html${finding(RENDERED)}`, "seam-drift", viewport),
      await open(`${base}/ledger.html`, "seam-ledger", viewport),
    ]) {
      const where = `${new URL(page.url()).pathname} at ${viewport.width}px`;
      assert.deepEqual(await violations(page), [], where);
      assert.ok((await targets(page)).length >= 8, where);
      assert.deepEqual(await smallTargets(page), [], where);
      await page.close();
    }
  }
});

test("Drift works by keyboard: a finding is chosen with Tab and Enter", async () => {
  const page = await drift();
  // Without a choice the first finding, the open one, is shown.
  assert.equal(
    await page.locator(".seam-split-detail h2").textContent(),
    "Plan card padding uses a hardcoded value",
  );
  await page.locator('ul[aria-label=Findings] seam-row[state="open"] a').focus();
  await page.keyboard.press("Tab");
  assert.equal(
    await page.evaluate(
      () => getComputedStyle(document.activeElement ?? document.body).outlineStyle,
    ),
    "solid",
  );
  await page.keyboard.press("Enter");
  await page.waitForURL(/finding=/);
  await page.waitForSelector("seam-drift[ready]");
  assert.equal(
    await page.locator(".seam-split-detail h2").textContent(),
    "Plan card padding differs on screen",
  );
  assert.equal(
    await page
      .locator("ul[aria-label=Findings] a[aria-current=true] .seam-row-heading")
      .textContent(),
    "Plan card padding differs on screen",
  );
  await page.close();
});

test("the ledger's filters work by keyboard, and focus stays on the filter", async () => {
  const page = await ledger();
  await page.getByRole("button", { name: "Everyone" }).focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Space");
  assert.deepEqual(await entries(page), ALL.slice(2));
  assert.equal(
    await page.evaluate(() =>
      [
        document.activeElement?.textContent,
        document.activeElement?.getAttribute("aria-pressed"),
      ].join(" "),
    ),
    "People true",
  );
  await page.close();
});

test("on a phone, opening a finding focuses its heading and Back restores the long list", async () => {
  const many = Array.from({ length: 20 }, (_, i) =>
    observation(`padding-${i}`, "token-binding", "space.6", "20px"),
  );
  const url = await serve(sampleRoot([bundle(RUN_1, BUILD_1, many)]), github());
  const page = await open(`${url}/drift.html`, "seam-drift", { width: 390, height: 844 });
  const last = page.locator("seam-row a").last();
  await last.focus();
  const before = await page.evaluate(() => scrollY);
  assert.ok(before > 0);
  await page.keyboard.press("Enter");
  await page.waitForURL(/finding=/);
  await page.waitForSelector("#finding:focus");
  const box = await page.locator("#finding").boundingBox();
  assert.ok(box && box.y >= 0 && box.y + box.height <= 200);
  await page.goBack();
  await page.waitForSelector("seam-drift[ready]");
  assert.ok(await last.evaluate((link) => link === document.activeElement));
  assert.equal(await page.evaluate(() => scrollY), before);
  await page.close();
});

test("a stale finding link does not silently open an unrelated detail", async () => {
  const page = await drift(base, finding("removed"));
  assert.equal(await page.locator("#finding").count(), 0);
  assert.ok(await page.locator("#missing:focus").isVisible());
  await page.close();
});

async function overview(url: string, width = 1280) {
  const page = await browser.newPage({ viewport: { width, height: 844 } });
  await page.goto(url);
  await page.waitForSelector("seam-overview[ready]");
  return page;
}

test("Overview separates open, pending and verified work from incomplete coverage", async () => {
  for (const width of [390, 1366]) {
    const page = await overview(base, width);
    const home = page.locator("seam-overview");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    assert.deepEqual(await violations(page), []);
    assert.deepEqual(await smallTargets(page), []);
    assert.match(await home.innerText(), /1 scenario checked · 1 not checked/);
    assert.ok(await home.getByText("fixture missing").isVisible());
    assert.ok(await home.getByText("2 failing observations").isVisible());
    for (const [state, key] of [
      ["open", BINDING],
      ["change-pending", RENDERED],
      ["verified", SIZE],
    ] as const) {
      assert.equal(
        await home.locator(`seam-row[state="${state}"] a`).getAttribute("href"),
        `/drift.html${finding(key)}`,
      );
    }
    await home.locator("seam-row[state=open] a").press("Enter");
    await page.waitForSelector("#finding:focus");
    assert.ok(
      await page
        .locator(".seam-split-detail")
        .getByText("padding-binding", { exact: true })
        .isVisible(),
    );
    await page.close();
  }
});

test("empty, clean and disconnected queues give different explanations", async () => {
  const empty = await overview(await serve(sampleRoot([]), new FakeGitHub([])));
  assert.ok(await empty.getByText(/No scan yet. Run/).isVisible());
  assert.equal(await empty.getByText(/0 failing/).count(), 0);
  await empty.close();
  const scan = bundle(RUN_1, BUILD_1, [observation("target-size", "min-size", "48x48", "48x48")]);
  scan.coverage = { checked: ["checkout-default", "checkout-long-list"], notChecked: [] };
  const root = sampleRoot([scan]);
  const clean = await overview(await serve(root, new FakeGitHub([])));
  assert.ok(await clean.getByText(/No open findings/).isVisible());
  assert.ok(await clean.getByText(/No open pull requests/).isVisible());
  assert.ok(await clean.getByText("0 failing observations").isVisible());
  await clean.close();
  const offline = await overview(await serve(root, down));
  assert.ok(await offline.getByText(/GitHub reviews are unavailable/).isVisible());
  assert.equal(await offline.getByText(/No open/).count(), 0);
  assert.ok(await offline.getByText("0 failing observations").isVisible());
  await offline.close();
});

test("related checks stay in their scenario and retain links, passes and signed exceptions", async () => {
  const scan = bundle(RUN_2, BUILD_2, [
    observation("padding-binding", "token-binding", "space.6", "literal 24px"),
    observation("padding-rendered", "style-equals-token", "24px", "24px"),
    ...padding.map((item) => ({ ...item, scenario: "checkout-long-list" })),
    { ...observation("features-max", "max-count", "5", "7"), scenario: "checkout-long-list" },
  ]);
  scan.coverage = { checked: ["checkout-default", "checkout-long-list"], notChecked: [] };
  const url = await serve(sampleRoot([scan]), new FakeGitHub([]));
  const home = await overview(url);
  const exception = home.locator("seam-row[state=excepted]");
  assert.match(await exception.innerText(), /seven features on purpose/);
  assert.equal(await home.locator("seam-row[state=open]").count(), 3);
  assert.deepEqual(await home.locator(".seam-stats dd").allTextContents(), [
    "0",
    "4",
    "2/2",
    "1/5",
  ]);
  // Coverage is one line per component, in the group its worst check puts it in.
  assert.deepEqual(await home.locator(".seam-bucket[open] summary").allInnerTexts(), [
    "With failed checks\n1 component",
  ]);
  assert.deepEqual(await home.locator(".seam-track-name").allInnerTexts(), [
    "plan-card\n2 scenarios",
  ]);
  assert.deepEqual(await home.locator("seam-track").allTextContents(), [
    "1 passed · 1 excepted · 3 failed",
  ]);
  assert.ok(await home.getByText("4 failing observations").isVisible());
  assert.ok(await home.getByText("1 covered by signed exceptions").isVisible());
  await home.close();
  const page = await drift(url, finding(BINDING));
  assert.equal((await observations(page)).length, 1);
  assert.ok(await page.getByText("Rendered style · 24px · padding-rendered").isVisible());
  const group = page.locator(".seam-finding-group").filter({ hasText: "Related checks" });
  assert.equal(await group.count(), 1);
  assert.deepEqual(
    await group.locator("a").evaluateAll((links) => links.map((a) => a.getAttribute("href"))),
    [BINDING, RENDERED].map((key) =>
      finding(key.replace("checkout-default", "checkout-long-list")),
    ),
  );
  await group.locator("a").last().click();
  await page.waitForSelector("#finding:focus");
  assert.equal((await observations(page)).length, 2);
  assert.equal(await page.getByText(/Passing checks/).count(), 0);
  await page.close();
});

test("an outstanding hand test and a missing bundle never look like a successful check", async () => {
  const scan = bundle(RUN_1, BUILD_1, [
    {
      ...observation("keyboard-and-screen-reader", "manual", "tested", "unknown"),
      outcome: "needs-person",
    },
  ]);
  const url = await serve(sampleRoot([scan]), new FakeGitHub([]));
  const page = await overview(url, 390);
  assert.equal(await page.locator("h1").textContent(), "No reviews waiting");
  assert.equal(await page.locator("seam-track").textContent(), "1 needs a person");
  assert.ok(await page.getByText("Manual checks for the team").isVisible());
  const hand = page.locator("seam-row[state=needs-person] a");
  assert.equal(
    await hand.getAttribute("href"),
    "/lenses.html?component=plan-card&scenario=checkout-default&lens=structure",
  );
  // A manual check reads as behavior until its requirement names another owner group. The
  // repo's own agreement may name one, so each case writes the field it is about.
  const group = "seam-row[state=needs-person] .seam-concern";
  for (const [concern, shown] of [
    [undefined, "behavior"],
    ["accessibility", "accessibility"],
  ] as const) {
    const root = sampleRoot([scan]);
    const path = join(root, ".seam/contracts/plan-card.json");
    const contract: { requirements: { id: string; concern?: string }[] } = JSON.parse(
      readFileSync(path, "utf8"),
    );
    for (const requirement of contract.requirements) {
      if (requirement.id !== "keyboard-and-screen-reader") continue;
      if (concern === undefined) delete requirement.concern;
      else requirement.concern = concern;
    }
    writeFileSync(path, JSON.stringify(contract));
    const other = await overview(await serve(root, new FakeGitHub([])), 390);
    assert.equal(await other.locator(group).getAttribute("data-concern"), shown);
    await other.close();
  }
  assert.equal(await page.locator("seam-status[state=pass]").count(), 0);
  await page.route("**/api/bundles/latest", (route) => route.abort());
  await page.reload();
  await page.waitForSelector("seam-overview[ready]");
  assert.equal(await page.locator("seam-track, .seam-stat").count(), 0);
  assert.ok(await page.getByText("Results for this scan are unavailable.").isVisible());
  assert.equal(await page.getByText(/0 failing/).count(), 0);
  await page.locator("seam-row[state=not-checked] a").click();
  await page.waitForSelector("seam-drift[ready]");
  assert.ok(await page.locator("#not-checked:focus").isVisible());
  await page.close();
});

test("different failing scans stay separate even for the same property and scenario", async () => {
  const url = await serve(
    sampleRoot([
      bundle(RUN_1, BUILD_1, [
        observation("padding-binding", "token-binding", "space.6", "not declared"),
      ]),
      bundle(RUN_2, BUILD_2, [
        observation("padding-rendered", "style-equals-token", "24px", "20px"),
      ]),
    ]),
    new FakeGitHub([]),
  );
  const page = await drift(url, finding(BINDING));
  assert.equal(
    await page.locator("#finding").textContent(),
    "Plan card padding does not use the agreed token",
  );
  assert.equal((await observations(page)).length, 1);
  assert.equal(await page.locator(".seam-finding-group").count(), 2);
  await page.close();
});

test("verified findings disclose their links and reopen on selection and Back", async () => {
  const page = await open(`${base}/drift.html`, "seam-drift", { width: 390, height: 844 });
  assert.equal(await page.locator("h1").textContent(), "1 open finding");
  const verified = page.locator("seam-row[state=verified] a");
  assert.equal(await verified.isVisible(), false);
  await page.locator(".seam-split-list summary").press("Enter");
  assert.ok(await verified.isVisible());
  await verified.press("Enter");
  await page.waitForSelector("#finding:focus");
  assert.equal(await verified.getAttribute("aria-current"), "true");
  assert.ok(await verified.isVisible());
  await page.goBack();
  await page.waitForSelector("seam-drift[ready]");
  assert.ok(await verified.evaluate((link) => link === document.activeElement));
  await page.close();
});

test("an incomplete scan and an unknown queue never get a clean headline", async () => {
  const root = sampleRoot([
    bundle(RUN_1, BUILD_1, [observation("target-size", "min-size", "44x44", "44x44")]),
  ]);
  for (const [url, label] of [
    [await serve(root, new FakeGitHub([])), "Scan coverage incomplete"],
    [await serve(root, down), "Pending fixes unconfirmed"],
  ] as const) {
    const page = await drift(url);
    assert.equal(await page.locator("h1").textContent(), label);
    await page.close();
  }
});

test("on a phone the observations stack so no caption or value is clipped", async () => {
  const page = await open(`${base}/drift.html${finding(BINDING)}`, "seam-drift", {
    width: 390,
    height: 844,
  });
  const region = page.locator(".seam-scroll:has(.seam-table-stack)");
  assert.deepEqual(
    await region.evaluate((node) => [node.scrollWidth <= node.clientWidth, node.clientWidth > 0]),
    [true, true],
  );
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  const labels = await region
    .locator("tbody tr")
    .first()
    .locator("td")
    .evaluateAll((cells) => cells.map((cell) => getComputedStyle(cell, "::before").content));
  assert.deepEqual(
    labels.map((label) => label.replaceAll('"', "").split(" / ")[0]),
    ["Expected", "Observed", "Evidence", "State"],
  );
  assert.equal(await page.getByRole("table").getByRole("row").count(), 3);
  assert.equal(await page.getByRole("columnheader").count(), 5);
  assert.deepEqual(await violations(page), []);
  await page.close();
});

test("a measurement that repeats across components folds, and each finding keeps its link", async () => {
  // A bundle lists every contract it observed (INV-5), so this one names its own.
  const elsewhere = (contract: string, run: string): Bundle => {
    const made = bundle(run, BUILD_1, [
      { ...observation("padding-rendered", "style-equals-token", "24px", "20px"), contract },
    ]);
    return {
      ...made,
      inputs: {
        ...made.inputs,
        contracts: made.inputs.contracts.map((listed) => ({ ...listed, id: contract })),
      },
    };
  };
  // One component alone is not a repeat. Its finding stays a plain row.
  const alone = await drift(
    await serve(sampleRoot([bundle(RUN_1, BUILD_1, padding)]), new FakeGitHub([])),
  );
  assert.equal(await alone.locator(".seam-measure").count(), 0);
  await alone.close();

  const url = await serve(
    sampleRoot([
      bundle(RUN_1, BUILD_1, [
        padding[1] as Observation,
        observation("target-size", "min-size", "44x44", "44x40"),
      ]),
      elsewhere("price-card", RUN_2),
    ]),
    new FakeGitHub([]),
  );
  const page = await drift(url);
  assert.match(
    (await page.locator(".seam-hero p").textContent()) ?? "",
    /^2 open in 1 shared measurement · /,
  );
  const fold = page.locator(".seam-measure details");
  assert.equal(await fold.count(), 1);
  assert.equal(await fold.getAttribute("open"), null);
  assert.equal(
    await fold.locator("summary").innerText(),
    [
      "SAME MEASUREMENT · 2 COMPONENTS",
      "Expected 24px, observed 20px",
      "Rendered style · padding-rendered",
      "2 open. They first failed in 2 different scans.",
    ].join("\n"),
  );
  // The size finding is in one component, so it stays outside the fold.
  assert.equal(await page.locator("ul[aria-label=Findings] > .seam-finding-group").count(), 1);
  assert.match(
    (await page.locator("#same").textContent()) ?? "",
    /^This measurement repeats\. 2 findings in 2 components .* not an established cause\.$/,
  );
  assert.deepEqual(await violations(page), []);

  await fold.locator("summary").click();
  await fold.locator("seam-row[component=price-card] a").click();
  await page.waitForSelector("#finding:focus");
  assert.equal(
    new URL(page.url()).searchParams.get("finding"),
    RENDERED.replace("plan-card", "price-card"),
  );
  // A chosen finding opens its fold, so the current row is on screen.
  assert.equal(await page.locator(".seam-measure details[open] seam-row[current]").count(), 1);
  await page.close();
});
