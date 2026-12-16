// P16's exit checks: reviewing, signing, declining and publishing on the Contract screen, in
// a browser, against a fake GitHub. Nothing here reaches the real one.

import assert from "node:assert/strict";
import { cpSync, mkdtempSync, writeFileSync } from "node:fs";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { type Contract, FakeGitHub, formatSigned, loadContract, saveProposal } from "@seam/core";
import { startServer } from "@seam/server";
import { type Browser, chromium, type Page } from "playwright";
import { smallTargets, targets, violations } from "./browser.ts";

const repoRoot = join(import.meta.dirname, "..", "..", "..");
const PATH = ".seam/contracts/plan-card.json";
const HEAD = "h".repeat(40);

const pilot = loadContract(join(repoRoot, PATH));
assert.ok(pilot.ok);
/** The contract on the default branch: a different person owns each group. */
const base: Contract = {
  ...pilot.contract,
  owners: { appearance: ["ana"], behavior: ["ben"], accessibility: ["cy"] },
};
const MAX = base.requirements.findIndex((r) => r.id === "features-max");
const LIMIT = base.requirements.flatMap((r) => (r.kind === "max-count" ? [r.max] : []))[0] ?? 0;
const raised: Contract = {
  ...base,
  revision: base.revision + 1,
  requirements: base.requirements.map((r) => (r.kind === "max-count" ? { ...r, max: 8 } : r)),
};

/** A repo root whose contract matches the default branch, with one saved proposal. */
function sampleRoot(): { root: string; proposal: string } {
  const root = mkdtempSync(join(tmpdir(), "seam-contract-"));
  for (const path of [".seam", "tokens", "examples/checkout/src/components"]) {
    cpSync(join(repoRoot, path), join(root, path), { recursive: true });
  }
  writeFileSync(join(root, PATH), formatSigned(base));
  const saved = saveProposal(root, {
    contract: "plan-card",
    baseRevision: base.revision,
    reason: "Team plans list eight features.",
    patch: [
      { op: "test", path: `/requirements/${MAX}/id`, value: "features-max" },
      { op: "replace", path: `/requirements/${MAX}/max`, value: 8 },
      { op: "replace", path: "/revision", value: base.revision + 1 },
    ],
  });
  return { root, proposal: saved.id };
}

/** A GitHub with pull request 7, opened by dev, raising the feature limit. */
function github(viewer: string): FakeGitHub {
  const fake = new FakeGitHub([
    { number: 7, url: "https://example.test/pull/7", body: "", title: "Raise the feature limit" },
  ]);
  fake.viewerPerson = { login: viewer, bot: false };
  fake.files.set(`main:${PATH}`, formatSigned(base));
  fake.files.set(`${HEAD}:${PATH}`, formatSigned(raised));
  fake.details.set(7, {
    number: 7,
    title: "Raise the feature limit",
    url: "https://example.test/pull/7",
    author: { login: "dev", bot: false },
    headSha: HEAD,
    changedFiles: [PATH],
    reviews: [],
    open: true,
  });
  fake.commitChecks.set(HEAD, [
    { name: "seam/contract", state: "success" },
    { name: "seam/scan", state: "failure" },
    { name: "seam/signatures", state: "pending" },
  ]);
  return fake;
}

const servers: Server[] = [];
let browser: Browser;

async function serve(fake: FakeGitHub, root = sampleRoot().root): Promise<string> {
  const started = await startServer({ root, port: 0, github: fake, signedChanges: () => [] });
  servers.push(started.server);
  return started.url;
}

before(async () => {
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  for (const server of servers) server.close();
});

/** Opens the Contract screen. Every address the page asks for is recorded. */
async function open(
  url: string,
  query = "",
  viewport = { width: 1280, height: 900 },
): Promise<{ page: Page; asked: string[] }> {
  const context = await browser.newContext({ viewport, locale: "en-US", timezoneId: "UTC" });
  const page = await context.newPage();
  const asked: string[] = [];
  page.on("request", (request) => asked.push(new URL(request.url()).host));
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${url}/contract.html${query}`);
  await page.waitForSelector("seam-contract[ready]");
  assert.deepEqual(errors, [], "the page threw");
  return { page, asked };
}

test("Reviews can inspect the signed requirement and return without acting", async () => {
  const fake = github("ana");
  const { page } = await open(await serve(fake), "?pull=7");
  const url = page.url();
  await page.getByRole("link", { name: "Current agreement for features-max" }).press("Enter");
  assert.equal(await page.locator("#requirement").inputValue(), "features-max");
  assert.match(await page.locator("seam-agreement").innerText(), /No scan available/);
  await page.getByRole("link", { name: "Back to Reviews" }).press("Enter");
  await page.waitForSelector("seam-contract[ready]");
  assert.equal(page.url(), url);
  assert.deepEqual(fake.posted, []);
  await page.close();
});

/** Each owner group as "group | who | state". */
const groups = (page: Page) =>
  page
    .locator("[data-group]")
    .evaluateAll((all) =>
      all.map((group) =>
        [
          group.getAttribute("data-group"),
          group.querySelector(".seam-row-detail")?.textContent,
          group.querySelector("seam-status")?.getAttribute("state"),
        ].join(" | "),
      ),
    );

const said = (page: Page) => page.locator("seam-contract [role=status]").textContent();
const refusals = (page: Page) => page.locator("seam-contract .seam-errors li").allTextContents();

test("the reviewer sees scope, source, failed checks and exact account before acting", async () => {
  const fake = github("ana");
  const detail = fake.details.get(7);
  assert.ok(detail);
  detail.body =
    "Keep all eight features visible.\n\n<img src=x>\n\nDrafted by an agent through Seam.";
  fake.commitChecks.set(HEAD, [
    { name: "seam/scan", state: "failure", url: "https://example.test/checks/scan" },
    { name: "another check", state: "pending", url: "javascript:alert(1)" },
  ]);
  for (const width of [390, 1366]) {
    const { page, asked } = await open(await serve(fake), "?pull=7", { width, height: 844 });
    const role = await page.locator(".seam-review-role").boundingBox();
    assert.ok(role && role.y + role.height < 844);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    assert.ok(await page.getByText("Maximum features", { exact: true }).isVisible());
    assert.deepEqual(await page.locator(".seam-comparison dd").allTextContents(), [
      String(LIMIT),
      "8",
    ]);
    assert.ok(
      await page.getByText("Keep all eight features visible.", { exact: true }).isVisible(),
    );
    assert.ok(await page.getByText(/Agent proposal/).isVisible());
    await page.getByText("Full description").click();
    assert.ok(await page.getByText(/<img src=x>/).isVisible());
    assert.equal(await page.locator("seam-contract img").count(), 0);
    assert.equal(
      await page.locator("[data-check] a").getAttribute("href"),
      "https://example.test/checks/scan",
    );
    assert.equal(
      await page.getByRole("link", { name: "View proposal on GitHub" }).getAttribute("href"),
      detail.url,
    );
    assert.ok(await page.getByText(/seam\/scan failed.*GitHub may block the merge/).isVisible());
    assert.ok(await page.getByText(`Commit ${HEAD}`).isVisible());
    assert.ok(await page.getByText("GitHub account · ana").isVisible());
    assert.equal(await page.getByLabel("Review comment").inputValue(), "");
    assert.equal(
      await page.getByRole("button", { name: "Sign" }).getAttribute("aria-disabled"),
      null,
    );
    assert.deepEqual(await violations(page), []);
    assert.deepEqual(await smallTargets(page), []);
    assert.equal(new Set(asked).size, 1);
    await page.close();
  }
});

test("approval posts the optional comment once, even with repeated or conflicting clicks", async () => {
  const fake = github("ana");
  const { page } = await open(await serve(fake), "?pull=7");
  assert.ok(await page.getByText(/No description was supplied/).isVisible());
  assert.ok(await page.getByText(/no details link/).isVisible());
  await page.getByLabel("Review comment").fill("  Check wrapping on small phones after launch.  ");
  await page.locator("[data-signs] button").evaluateAll((buttons) => {
    const [sign, decline] = buttons as HTMLButtonElement[];
    sign?.click();
    sign?.click();
    decline?.click();
  });
  await page.getByRole("status").filter({ hasText: "Signed as ana" }).waitFor();
  assert.deepEqual(fake.posted, [
    {
      number: 7,
      review: {
        event: "APPROVE",
        commitId: HEAD,
        body: "Check wrapping on small phones after launch.",
      },
    },
  ]);
  assert.equal(fake.details.get(7)?.reviews[0]?.login, "ana");
  assert.equal(await page.locator("[data-signs]").count(), 0);
  await page.close();
});

test("changing to another eligible account requires a fresh review", async () => {
  const fake = github("ana");
  const { page } = await open(await serve(fake), "?pull=7");
  fake.viewerPerson = { login: "ben", bot: false };
  await page.getByLabel("Review comment").fill("Please check the mobile layout.");
  await page.getByRole("button", { name: "Decline" }).click();
  await page.getByText(/GitHub account changed/).waitFor();
  assert.deepEqual(fake.posted, []);
  assert.equal(
    await page.getByRole("button", { name: "Sign" }).getAttribute("aria-disabled"),
    "true",
  );
  await page.getByRole("link", { name: "Reload review" }).click();
  await page.getByText("You are ben. You sign for behavior.").waitFor();
  assert.equal(await page.getByLabel("Review comment").inputValue(), "");
  await page.close();
});

test("a delegated review credits rule signers without implying they personally approved", async () => {
  const fake = github("ana");
  const url = await serve(fake);
  const page = await browser.newPage();
  // Test the UI against an explicit delegated policy result. Core tests exercise matching.
  await page.route("**/api/pulls/7", async (route) => {
    const response = await route.fetch();
    const result = await response.json();
    result.data = {
      ...result.data,
      signedFiles: [],
      contracts: [],
      author: { login: "agent", bot: true },
      checks: null,
      signatures: {
        gate: "machine-code",
        satisfied: true,
        missingGroups: [],
        reasons: [],
        rule: { name: "token-swap", signedBy: ["ana", "ben"] },
      },
    };
    await route.fulfill({ json: result });
  });
  await page.goto(`${url}/contract.html?pull=7`);
  await page.waitForSelector("seam-contract[ready]");
  assert.match(
    await page.locator(".seam-verdict").innerText(),
    /ana and ben signed the rule token-swap.*without an individual approval/,
  );
  assert.equal(await page.locator("seam-status[state=signed]").count(), 0);
  assert.ok(await page.getByText("The checks could not be read.").isVisible());
  assert.deepEqual(fake.posted, []);
  await page.close();
});

test("a review shows the diff by requirement, the base revision, the checks and each group", async () => {
  const { page } = await open(await serve(github("ana")), "?pull=7");
  assert.equal(await page.locator("h1").textContent(), "Raise the feature limit");
  assert.equal(
    await page.locator("seam-contract .seam-stack-2 > p.seam-muted").first().textContent(),
    "Pull request #7 · Opened by dev · into main · at commit hhhhhhh",
  );
  const file = page.locator(`[data-contract="${PATH}"]`);
  assert.equal(
    await file.locator("p").first().textContent(),
    `Base revision ${base.revision}, proposed revision ${base.revision + 1}.`,
  );
  assert.deepEqual(
    await file
      .locator("tbody tr")
      .evaluateAll((rows) =>
        rows.map((row) => [...row.children].map((cell) => cell.textContent).join(" | ")),
      ),
    [`features-max | Changed | max: ${LIMIT} | max: 8`],
  );
  assert.equal(
    await file.locator("p.seam-muted").last().textContent(),
    `${base.requirements.length - 1} requirements are unchanged.`,
  );
  assert.deepEqual(await groups(page), [
    "appearance | Waiting for ana | needs-person",
    "behavior | Waiting for ben | needs-person",
    "accessibility | Waiting for cy | needs-person",
  ]);
  assert.equal(
    await page.locator(".seam-verdict").textContent(),
    "Needs a personWaiting for 3 owner groups.",
  );
  assert.deepEqual(
    await page
      .locator("[data-check]")
      .evaluateAll((all) =>
        all.map(
          (c) => `${c.getAttribute("data-check")} ${c.querySelector("seam-status")?.textContent}`,
        ),
      ),
    ["seam/contract Pass", "seam/scan Fail", "seam/signatures Pending"],
  );
  assert.equal(
    await page.locator(".seam-review-role").textContent(),
    "You are ana. You sign for appearance.",
  );
  await page.close();
});

// Exit check: signing in the UI satisfies the signatures policy once every group has signed.
// The policy is the function CI runs to set seam/signatures. The live status is deferred.
test("signing in the UI satisfies the policy once every group has signed", async () => {
  const fake = github("ana");
  const url = await serve(fake);
  const expected = [
    ["ana", "Signed as ana at commit hhhhhhh. Still waiting for behavior, accessibility."],
    ["ben", "Signed as ben at commit hhhhhhh. Still waiting for accessibility."],
    ["cy", "Signed as cy at commit hhhhhhh. Every owner group has now signed."],
  ] as const;
  for (const [login, message] of expected) {
    fake.viewerPerson = { login, bot: false };
    const { page } = await open(url, "?pull=7");
    await page.getByRole("button", { name: "Sign" }).click();
    await page.waitForFunction(() => document.querySelector("[role=status]")?.textContent !== "");
    assert.equal(await said(page), message);
    if (login === "cy") {
      assert.deepEqual(await groups(page), [
        "appearance | Signed by ana | signed",
        "behavior | Signed by ben | signed",
        "accessibility | Signed by cy | signed",
      ]);
      assert.equal(
        await page.locator(".seam-verdict").textContent(),
        "SignedEvery owner group has signed.",
      );
    }
    await page.close();
  }
  // Three approving reviews, each on the head commit, each in that person's name.
  assert.deepEqual(
    fake.posted.map((p) => [p.number, p.review.event, p.review.commitId]),
    [
      [7, "APPROVE", HEAD],
      [7, "APPROVE", HEAD],
      [7, "APPROVE", HEAD],
    ],
  );
  assert.deepEqual(
    fake.details.get(7)?.reviews.map((r) => r.login),
    ["ana", "ben", "cy"],
  );
});

// Exit check: a login outside the owners is refused in the UI, with the reason shown.
test("a login outside the owners is refused in the UI, with the reason shown", async () => {
  const fake = github("mallory");
  const { page } = await open(await serve(fake), "?pull=7");
  const reason =
    "mallory is not an owner here. The owners come from contract plan-card (appearance: ana; behavior: ben; accessibility: cy).";
  assert.equal(await page.locator("#why-not").textContent(), reason);
  for (const name of ["Sign", "Decline"]) {
    const button = page.getByRole("button", { name, exact: true });
    assert.equal(await button.getAttribute("aria-disabled"), "true", name);
    assert.equal(await button.getAttribute("aria-describedby"), "why-not", name);
    // It can still be reached and pressed. Pressing it does nothing.
    await button.focus();
    await page.keyboard.press("Enter");
    await button.click({ force: true });
  }
  assert.equal(await page.getByLabel("Review comment").getAttribute("readonly"), "");
  assert.deepEqual(fake.posted, []);
  await page.close();
});

test("the server refuses too, when the person stops being allowed after the page loaded", async () => {
  const fake = github("ana");
  const { page } = await open(await serve(fake), "?pull=7");
  fake.viewerPerson = { login: "mallory", bot: false };
  await page.getByRole("button", { name: "Sign" }).click();
  await page.waitForSelector(".seam-errors li");
  assert.match((await refusals(page))[0] ?? "", /^mallory is not an owner here\./);
  assert.equal(await said(page), "");

  // A new commit since the page loaded is refused as well.
  fake.viewerPerson = { login: "ana", bot: false };
  const detail = fake.details.get(7);
  assert.ok(detail);
  detail.headSha = "n".repeat(40);
  await page.getByRole("button", { name: "Sign" }).click();
  await page.waitForFunction(() =>
    document
      .querySelector(".seam-errors li")
      ?.textContent?.startsWith("The pull request has a new commit"),
  );
  assert.equal(
    await page.getByRole("button", { name: "Sign" }).getAttribute("aria-disabled"),
    "true",
  );
  assert.ok(await page.getByRole("link", { name: "Reload review" }).isVisible());
  assert.deepEqual(fake.posted, []);
  await page.close();
});

test("a pull request that changes nothing signed shows no groups and cannot be signed", async () => {
  const fake = github("ana");
  const detail = fake.details.get(7);
  assert.ok(detail);
  detail.changedFiles = ["README.md"];
  const { page } = await open(await serve(fake), "?pull=7");
  assert.equal(
    await page.locator(".seam-verdict").textContent(),
    "Not requiredNo signature is needed.",
  );
  assert.equal(await page.locator("[data-group]").count(), 0);
  assert.match((await page.locator("#why-not").textContent()) ?? "", /\.seam/);
  await page.close();
});

test("the author cannot sign their own pull request, and is told why", async () => {
  const { page } = await open(await serve(github("dev")), "?pull=7");
  assert.match(
    (await page.locator("#why-not").textContent()) ?? "",
    /^dev opened this pull request\./,
  );
  assert.equal(
    await page.getByRole("button", { name: "Sign" }).getAttribute("aria-disabled"),
    "true",
  );
  await page.close();
});

test("declining needs a reason, and posts a review requesting changes", async () => {
  const fake = github("ana");
  const { page } = await open(await serve(fake), "?pull=7");
  await page.getByRole("button", { name: "Decline" }).click();
  assert.deepEqual(await refusals(page), ["Say why you are declining."]);
  assert.deepEqual(fake.posted, []);

  await page.getByLabel("Review comment").fill("Eight breaks the phone layout.");
  await page.getByRole("button", { name: "Decline" }).click();
  await page.waitForFunction(() => document.querySelector("[role=status]")?.textContent !== "");
  assert.equal(await said(page), "Declined as ana, with your reason.");
  assert.deepEqual(fake.posted, [
    {
      number: 7,
      review: { commitId: HEAD, event: "REQUEST_CHANGES", body: "Eight breaks the phone layout." },
    },
  ]);
  assert.equal((await groups(page))[0], "appearance | Waiting for ana | needs-person");
  await page.close();
});

// Exit check: the whole review needs no visit to GitHub.
test("a proposal is published, reviewed and signed without leaving Seam", async () => {
  const { root, proposal } = sampleRoot();
  const fake = github("dev");
  const url = await serve(fake, root);
  const local = new URL(url).host;

  // The list shows what waits, and the saved proposal.
  const { page, asked } = await open(url);
  assert.deepEqual(
    await page
      .locator("section[aria-labelledby=waiting] seam-row")
      .evaluateAll((rows) =>
        rows.map((row) => `${row.getAttribute("heading")} | ${row.getAttribute("detail")}`),
      ),
    [`Raise the feature limit | #7 by dev · ${PATH}`],
  );
  const saved = page.locator(`[data-proposal="${proposal}"]`);
  assert.equal(
    await saved.locator("seam-row").getAttribute("heading"),
    "Team plans list eight features.",
  );

  // Publish: a branch, one commit and a pull request, in dev's name.
  await saved.getByRole("button", { name: "Publish as a pull request" }).click();
  await page.waitForURL(/pull=101/);
  await page.waitForSelector("seam-contract[ready] h1");
  assert.equal(await page.locator("h1").textContent(), "Propose: Team plans list eight features.");
  assert.deepEqual(
    fake.opened.map((o) => [o.head, o.base]),
    [[`seam/proposal-${proposal}`, "main"]],
  );
  assert.equal(fake.puts.length, 1);
  assert.equal(fake.puts[0]?.text, formatSigned(raised));
  assert.deepEqual(
    await page
      .locator("tbody tr")
      .evaluateAll((rows) =>
        rows.map((row) => [...row.children].map((cell) => cell.textContent).join(" | ")),
      ),
    [`features-max | Changed | max: ${LIMIT} | max: 8`],
  );
  assert.ok(await page.getByText("Team plans list eight features.", { exact: true }).isVisible());
  // The author sees why they cannot sign their own.
  assert.match(
    (await page.locator("#why-not").textContent()) ?? "",
    /^dev opened this pull request\./,
  );

  // Back on the list, the proposal now links its pull request instead of offering to publish.
  await page.getByRole("link", { name: "Back to the list" }).click();
  await page.waitForSelector("seam-contract[ready] [data-proposal]");
  assert.equal(await page.getByRole("button", { name: "Publish as a pull request" }).count(), 0);
  await page.getByRole("link", { name: "Review pull request #101" }).click();
  await page.waitForURL(/pull=101/);

  // Each owner signs it here.
  for (const login of ["ana", "ben", "cy"]) {
    fake.viewerPerson = { login, bot: false };
    await page.reload();
    await page.waitForSelector("seam-contract[ready] h1");
    await page.getByRole("button", { name: "Sign" }).click();
    await page.waitForFunction(() => document.querySelector("[role=status]")?.textContent !== "");
  }
  assert.equal(
    await page.locator(".seam-verdict").textContent(),
    "SignedEvery owner group has signed.",
  );

  // Evidence links are optional. The full flow still contacts only the local server.
  assert.deepEqual([...new Set(asked)], [local]);
  assert.equal(
    await page.locator('a[href^="http"]').getAttribute("href"),
    fake.details.get(101)?.url,
  );
  await page.close();
});

test("a proposal GitHub would refuse is not published, and the reason is shown", async () => {
  const { root, proposal } = sampleRoot();
  const fake = github("dev");
  // The default branch has moved on since the proposal was drafted.
  fake.files.set(`main:${PATH}`, formatSigned({ ...base, revision: base.revision + 1 }));
  const { page } = await open(await serve(fake, root));
  await page.getByRole("button", { name: "Publish as a pull request" }).click();
  await page.waitForSelector(".seam-errors li");
  assert.deepEqual(await refusals(page), [
    `This proposal was written against revision ${base.revision}, but main is at revision ${base.revision + 1}. Draft it again.`,
  ]);
  assert.deepEqual([fake.opened.length, fake.puts.length], [0, 0]);
  assert.equal(
    await page.locator(`[data-proposal="${proposal}"] button`).getAttribute("aria-disabled"),
    null,
  );
  await page.close();
});

test("the screen says when GitHub cannot be read, or a pull request does not exist", async () => {
  const fake = github("ana");
  fake.openPullRequests = () => Promise.reject(new Error("GitHub answered HTTP 503"));
  const url = await serve(fake);
  const list = await open(url);
  assert.equal(
    await list.page.locator(".seam-notice").textContent(),
    "GitHub pull requests are unavailable. You can still inspect saved proposals.",
  );
  await list.page.close();
  const missing = await open(url, "?pull=99");
  assert.equal(
    await missing.page.locator(".seam-notice").textContent(),
    "This could not be read: no pull request #99",
  );
  await missing.page.close();
});

test("the list and the review pass axe and keep every target at 44 by 44 px, wide and narrow", async () => {
  const url = await serve(github("ana"));
  for (const viewport of [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
  ]) {
    for (const query of ["", "?pull=7"]) {
      const { page } = await open(url, query, viewport);
      const where = `contract.html${query} at ${viewport.width}px`;
      assert.deepEqual(await violations(page), [], where);
      assert.ok((await targets(page)).length >= 8, where);
      assert.deepEqual(await smallTargets(page), [], where);
      await page.close();
    }
  }
  // The refused state is checked too: disabled buttons and the reason.
  const refused = await open(await serve(github("mallory")), "?pull=7");
  assert.deepEqual(await violations(refused.page), []);
  await refused.page.close();
});

test("a review is chosen and signed by keyboard alone", async () => {
  const fake = github("ana");
  const { page } = await open(await serve(fake));
  await page.locator("section[aria-labelledby=waiting] a").focus();
  await page.keyboard.press("Enter");
  await page.waitForURL(/pull=7/);
  await page.waitForSelector("seam-contract[ready] h1");
  await page.getByRole("button", { name: "Sign" }).focus();
  assert.equal(
    await page.evaluate(
      () => getComputedStyle(document.activeElement ?? document.body).outlineStyle,
    ),
    "solid",
  );
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.querySelector("[role=status]")?.textContent !== "");
  assert.equal(fake.posted.length, 1);
  await page.close();
});

// P22: a machine account's code change is approved by one owner, in the same screen.
test("a machine account's code change waits for an owner, who can approve it here", async () => {
  const fake = github("ana");
  const owners = { appearance: ["ana"], behavior: ["ana"], accessibility: ["ana"] };
  fake.files.set(
    "main:.seam/owners.json",
    JSON.stringify({ allowOverlap: true, owners, agents: ["seam-bot"] }),
  );
  const detail = fake.details.get(7);
  assert.ok(detail);
  detail.author = { login: "seam-bot", bot: false };
  detail.changedFiles = ["examples/checkout/src/components/plan-card.css"];
  const { page } = await open(await serve(fake), "?pull=7");
  assert.equal(
    await page.locator(".seam-verdict").textContent(),
    "Needs a personWaiting for an approval from ana.",
  );
  assert.equal(await page.locator("[data-group]").count(), 0);
  assert.match(
    (await page.locator("section[aria-labelledby=machine]").textContent()) ?? "",
    /seam-bot wrote this change.*No rule on the base branch names seam-bot as its agent\./,
  );
  await page.getByRole("button", { name: "Sign" }).click();
  await page.locator(".seam-verdict", { hasText: "An owner approved this code change." }).waitFor();
  assert.equal(fake.posted[0]?.review.event, "APPROVE");
  await page.close();
});

test("Overview offers only the viewer's outstanding concern and falls back to team reviews", async () => {
  const fake = github("ana");
  const url = await serve(fake);
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto(url);
  await page.waitForSelector("seam-overview[ready]");
  const home = page.locator("seam-overview");
  assert.equal(await home.locator("h1").textContent(), "1 review needs you");
  assert.equal(await home.locator(".seam-concern").textContent(), "appearance");
  assert.ok(await home.getByText("Your review is needed").isVisible());
  assert.ok(await home.getByText(/Review for appearance/).isVisible());
  assert.equal(await home.locator("seam-row a").getAttribute("href"), "/contract.html?pull=7");
  assert.deepEqual(await violations(page), []);
  assert.deepEqual(await smallTargets(page), []);
  const detail = fake.details.get(7);
  assert.ok(detail);
  detail.reviews.push({
    login: "ana",
    bot: false,
    state: "APPROVED",
    commitId: HEAD,
    submittedAt: "2026-12-13T11:00:00Z",
  });
  await page.reload();
  await page.waitForSelector("seam-overview[ready]");
  assert.equal(await home.locator("h1").textContent(), "Team reviews");
  assert.equal(await home.getByText("Your review is needed").count(), 0);
  assert.ok(await home.getByText(/Waiting for behavior, accessibility/).isVisible());
  await page.route("**/api/pulls/7", (route) => route.abort());
  await page.reload();
  await page.waitForSelector("seam-overview[ready]");
  assert.equal(await home.locator("h1").textContent(), "Review assignments unconfirmed");
  assert.ok(await home.getByText(/Some review details are unavailable/).isVisible());
  assert.ok(await home.getByText("Team reviews").isVisible());
  await home.getByRole("link", { name: /Raise the feature limit/ }).click();
  await page.waitForURL(/contract.html\?pull=7/);
  await page.close();
});

test("the decision follows the evidence and owner progress stays independent of checks", async () => {
  const fake = github("ana");
  const detail = fake.details.get(7);
  assert.ok(detail);
  detail.reviews.push({
    login: "ben",
    bot: false,
    state: "APPROVED",
    commitId: HEAD,
    submittedAt: "2026-12-14T00:00:00Z",
  });
  const url = await serve(fake);
  for (const width of [320, 390, 768, 1360]) {
    const { page } = await open(url, "?pull=7", { width, height: 844 });
    assert.ok(await page.getByText("1 of 3 signed").isVisible());
    assert.ok(await page.getByText("1 of 3 passed").isVisible());
    assert.deepEqual(
      await page
        .locator(".seam-owner-progress span")
        .evaluateAll((nodes) => nodes.map((n) => n.getAttribute("data-state"))),
      ["needs-person", "signed", "needs-person"],
    );
    assert.ok(
      await page.getByRole("button", { name: "Sign for appearance", exact: true }).isVisible(),
    );
    const decision = await page.locator(".seam-decision").boundingBox();
    const checks = await page.locator("section[aria-labelledby=checks]").boundingBox();
    assert.ok(checks && decision && decision.y >= checks.y + checks.height);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    const cells = page.locator("[data-contract] tbody td");
    assert.deepEqual(
      await cells.evaluateAll((nodes) => nodes.map((n) => n.getAttribute("data-label"))),
      ["Change", "Before", "After"],
    );
    assert.equal(
      await page.locator(".seam-scroll").evaluate((n) => n.scrollWidth > n.clientWidth),
      false,
    );
    assert.deepEqual(await violations(page), []);
    assert.deepEqual(await smallTargets(page), []);
    await page.close();
  }
  assert.deepEqual(fake.posted, []);
});

test("an empty check list and multiple changed requirements get no invented totals or comparison", async () => {
  const fake = github("ana");
  fake.commitChecks.set(HEAD, []);
  fake.files.set(
    `${HEAD}:${PATH}`,
    formatSigned({
      ...raised,
      requirements: raised.requirements.map((r) =>
        r.kind === "min-size" ? { ...r, width: r.width + 2 } : r,
      ),
    }),
  );
  const { page } = await open(await serve(fake), "?pull=7", { width: 390, height: 844 });
  assert.ok(await page.getByText("No check has reported yet.").isVisible());
  assert.equal(
    await page.locator("section[aria-labelledby=checks] .seam-review-heading span").count(),
    0,
  );
  assert.equal(await page.locator(".seam-comparison").count(), 0);
  assert.equal(await page.locator("[data-contract] tbody tr").count(), 2);
  assert.equal(
    await page.locator(".seam-scroll").evaluate((n) => n.scrollWidth > n.clientWidth),
    false,
  );
  await page.close();
});
